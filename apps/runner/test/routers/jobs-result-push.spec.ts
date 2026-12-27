// ==========================================
// A graded submission must reach the coordinator straight away (#723): jobs
// router, SQLite, and the real push code, with only the network mocked.
//
// `pushRetryLoop` is not started unless a test says so, and teardown is held
// open, so a result can only arrive if it is pushed as soon as it is stored.
// ==========================================

import fs from "node:fs"
import Database from "better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"
import type { RuntimeBackend } from "../../src/runtime"

const { WORKING_DIR, dbHolder, reportResult } = vi.hoisted(() => ({
  WORKING_DIR: `/tmp/easyshell-test-result-push-${process.pid}`,
  dbHolder: { db: null as Database.Database | null },
  reportResult: vi.fn(),
}))

vi.mock("../../src/env", () => ({
  env: {
    RUNNER_TOKEN: "token",
    RUNNER_ID: "runner-id",
    COORDINATOR_URL: "http://localhost:4100",
    WORKING_DIR,
    RUNNER_DB_PATH: ":memory:",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 4,
    RUNNER_MAX_MEMORY_MB: 256,
    RUNNER_MAX_CPUS: 0.5,
    RUNNER_MAX_SUBMISSION_TIMEOUT_MS: 120_000,
    RUNNER_MAX_EXEC_TIMEOUT_MS: 30_000,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    RUNNER_LABELS: {},
  },
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("../../src/db/sqlite", () => ({ getDb: () => dbHolder.db }))

vi.mock("@trpc/client", () => ({
  createTRPCClient: () => ({
    jobs: { reportResult: { mutate: reportResult } },
  }),
  httpBatchLink: vi.fn(),
  TRPCClientError: class TRPCClientError extends Error {},
}))

const { createJobsRouter } = await import("../../src/routers/jobs")
const { RuntimeRegistry } = await import("../../src/runtime")
const { setHostMemoryReader } = await import("../../src/services/host-memory")
const { pushRetryLoop } = await import("../../src/workers/push-retry")

const ok = { stdout: "", stderr: "", exitCode: 0 }

function readRow() {
  return dbHolder
    .db!.prepare(
      "SELECT status, push_acked, push_attempts FROM accepted_job WHERE job_id='job-1'",
    )
    .get() as { status: string; push_acked: number; push_attempts: number }
}

let finishTeardown: () => void

/** Accepts one submission whose teardown blocks until `finishTeardown()`. */
async function submit(overrides: Partial<RuntimeBackend> = {}) {
  const teardown = new Promise<{ networkRemoved: boolean }>((resolve) => {
    finishTeardown = () => resolve({ networkRemoved: true })
  })
  const destroyInstance = vi.fn(() => teardown)
  const backend = {
    name: "docker",
    supportedRuntimes: ["alpine-shell"],
    prepareImage: vi.fn().mockResolvedValue(undefined),
    startInstance: vi.fn().mockResolvedValue({ ...ok, hasTrustedShell: false }),
    exec: vi.fn(({ command }: { command: string[] }) =>
      Promise.resolve(
        command[1] === "/input.sh" ? { ...ok, stdout: "hi\n" } : ok,
      ),
    ),
    isOomKilled: vi.fn().mockResolvedValue(false),
    snapshotHome: vi.fn().mockResolvedValue({ status: "ok", fs: {} }),
    destroyInstance,
    ...overrides,
  } as unknown as RuntimeBackend

  const caller = createJobsRouter(new RuntimeRegistry([backend])).createCaller({
    actor: "coordinator",
  })
  expect(
    await caller.accept({
      job_id: "job-1",
      container_name: "cnt-1",
      mode: "submission",
      image: "easyshell-lab",
      input: "echo hi",
      runtime: "alpine-shell",
      resource_limits: { memory_mb: 64, cpus: 0.1 },
    }),
  ).toEqual({ status: "accepted" })
  await vi.waitFor(() => expect(destroyInstance).toHaveBeenCalled())
  return caller
}

describe("graded results are pushed immediately (#723)", () => {
  beforeEach(() => {
    dbHolder.db = new Database(":memory:")
    migrate(dbHolder.db)
    reportResult.mockReset().mockResolvedValue({ acked: true })
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 8_192 }))
  })

  afterEach(() => {
    finishTeardown()
    vi.useRealTimers()
    setHostMemoryReader(null)
    fs.rmSync(WORKING_DIR, { recursive: true, force: true })
  })

  it("reports the result with no retry loop running and before teardown finishes", async () => {
    await submit()

    await vi.waitFor(() => expect(readRow().push_acked).toBe(1))
    expect(reportResult).toHaveBeenCalledTimes(1)
    expect(reportResult.mock.calls[0]![0]).toMatchObject({
      job_id: "job-1",
      outcome: { status: "succeeded", stdout: "hi\n", exit_code: 0 },
    })
  })

  it.each([
    ["timed out", { ...ok, timedOut: true }, -1],
    ["was killed for using too much memory", { ...ok, exitCode: 137 }, 137],
  ])(
    "reports a script that %s immediately",
    async (_name, scriptResult, exitCode) => {
      await submit({
        exec: vi.fn(({ command }: { command: string[] }) =>
          Promise.resolve(command[1] === "/input.sh" ? scriptResult : ok),
        ) as never,
      })

      await vi.waitFor(() => expect(readRow().push_acked).toBe(1))
      expect(reportResult.mock.calls[0]![0]).toMatchObject({
        outcome: { status: "succeeded", exit_code: exitCode },
      })
    },
  )

  it("resends from the retry loop when the coordinator cannot be reached", async () => {
    reportResult.mockRejectedValueOnce(new Error("fetch failed"))
    await submit()
    await vi.waitFor(() => expect(readRow().push_attempts).toBe(1))
    expect(readRow().push_acked).toBe(0)

    vi.useFakeTimers()
    const stop = new AbortController()
    const loop = pushRetryLoop(stop.signal)
    await vi.advanceTimersByTimeAsync(10_001)
    stop.abort()
    await loop

    expect(reportResult).toHaveBeenCalledTimes(2)
    expect(reportResult.mock.calls[1]).toEqual(reportResult.mock.calls[0])
    expect(readRow().push_acked).toBe(1)
  })

  // The coordinator only asks about a job while it expects its result.
  it("sends a given-up result again when the coordinator asks about the job", async () => {
    const { TRPCClientError } = await import("@trpc/client")
    reportResult.mockRejectedValue(
      Object.assign(new TRPCClientError("not yours"), {
        data: { code: "FORBIDDEN", httpStatus: 403 },
      }),
    )
    const caller = await submit()
    vi.useFakeTimers()
    const stop = new AbortController()
    const loop = pushRetryLoop(stop.signal)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(readRow()).toMatchObject({ status: "succeeded", push_acked: 2 })

    reportResult.mockReset().mockResolvedValue({ acked: true })
    await caller.get({ job_id: "job-1" })
    await vi.advanceTimersByTimeAsync(10_001)
    stop.abort()
    await loop

    expect(reportResult.mock.calls).toEqual([
      [
        {
          job_id: "job-1",
          outcome: expect.objectContaining({
            status: "succeeded",
            stdout: "hi\n",
          }) as unknown,
        },
      ],
    ])
    expect(readRow().push_acked).toBe(1)
  })

  it("leaves an infrastructure failure to the retry loop, so retries stay spaced out", async () => {
    await submit({
      startInstance: vi.fn().mockResolvedValue({
        stdout: "",
        stderr: "daemon is restarting",
        exitCode: 125,
        hasTrustedShell: false,
      }),
    })
    expect(readRow()).toMatchObject({ status: "failed", push_acked: 0 })
    expect(reportResult).not.toHaveBeenCalled()

    vi.useFakeTimers()
    const stop = new AbortController()
    const loop = pushRetryLoop(stop.signal)
    await vi.advanceTimersByTimeAsync(9_000)
    expect(reportResult).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_001)
    stop.abort()
    await loop

    expect(reportResult).toHaveBeenCalledTimes(1)
    expect(reportResult.mock.calls[0]![0]).toMatchObject({
      outcome: { status: "failed" },
    })
  })
})
