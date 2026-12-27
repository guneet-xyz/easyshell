// ==========================================
// Unit tests for the push-retry worker.
//
// `pushRetryLoop()` runs forever once started. Every 10s it scans
// `accepted_job` for terminal-status rows that have not been ack'd by
// the coordinator and replays them via `jobs.reportResult.mutate`. On
// success it sets `push_acked=1`; on failure it bumps `push_attempts`
// and `last_push_at` and lets the next tick retry.
//
// We exercise the loop with fake timers and a real in-memory SQLite
// instance.
// ==========================================

import Database from "better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"
import { AT_CAPACITY_EXIT_CODE } from "../../src/schemas"

const {
  envState,
  reportResultMock,
  createTRPCClientMock,
  httpBatchLinkMock,
  dbHolder,
  warnMock,
} = vi.hoisted(() => ({
  envState: {
    RUNNER_TOKEN: "test-token" as string | undefined,
    RUNNER_PORT: 4200,
    RUNNER_NAME: "test-runner",
    RUNNER_PUBLIC_URL: "http://localhost:4200",
    RUNNER_ID: "runner-id" as string | undefined,
    COORDINATOR_URL: "http://localhost:4100",
    WORKING_DIR: "/tmp/easyshell-test-push-retry",
    RUNNER_DB_PATH: ":memory:",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 64,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    RUNNER_LABELS: {} as Record<string, string>,
    DOCKER_REGISTRY: undefined as string | undefined,
  },
  reportResultMock: vi.fn(),
  createTRPCClientMock: vi.fn(),
  httpBatchLinkMock: vi.fn(),
  dbHolder: { db: null as Database.Database | null },
  warnMock: vi.fn(),
}))

vi.mock("../../src/env", () => ({ env: envState }))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: warnMock,
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("@trpc/client", () => ({
  createTRPCClient: (...args: unknown[]) => {
    createTRPCClientMock(...args)
    return {
      jobs: {
        reportResult: { mutate: reportResultMock },
      },
    }
  },
  httpBatchLink: httpBatchLinkMock,
  TRPCClientError: class TRPCClientError extends Error {},
}))

vi.mock("../../src/db/sqlite", () => ({
  getDb: () => {
    if (!dbHolder.db) throw new Error("test db not initialized")
    return dbHolder.db
  },
}))

function makeMemDb(): Database.Database {
  const db = new Database(":memory:")
  db.pragma("foreign_keys = ON")
  migrate(db)
  return db
}

function seedTerminalJob(
  db: Database.Database,
  row: {
    job_id: string
    status: "succeeded" | "failed" | "cancelled" | "lost"
    push_acked?: number
    stdout?: string
    stderr?: string
    exit_code?: number
    error_message?: string
    fs?: Record<string, string>
    verify_result?: {
      passed: boolean
      score: number
      max_score: number
      checks: Array<{ name: string; passed: boolean; message?: string }>
    }
    started_at?: number
    finished_at?: number
  },
): void {
  db.prepare(
    `INSERT INTO accepted_job
       (job_id, container_name, image, mode, status, accepted_at,
        stdout, stderr, exit_code, fs, verify_result, error_message,
        started_at, finished_at, push_acked)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    row.job_id,
    `container-${row.job_id}`,
    "easyshell-foo",
    "submission",
    row.status,
    Date.now() - 60_000,
    row.stdout ?? null,
    row.stderr ?? null,
    row.exit_code ?? null,
    row.fs ? JSON.stringify(row.fs) : null,
    row.verify_result ? JSON.stringify(row.verify_result) : null,
    row.error_message ?? null,
    row.started_at ?? Date.now() - 30_000,
    row.finished_at ?? Date.now() - 10_000,
    row.push_acked ?? 0,
  )
}

// Drain pending microtasks after advancing fake timers. The infinite
// loop awaits mutate → updates the DB → loops again; the assertions
// downstream need both promise resolutions to settle.
async function tick(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe("workers/push-retry", () => {
  beforeEach(() => {
    vi.resetModules()
    reportResultMock.mockReset()
    createTRPCClientMock.mockReset()
    httpBatchLinkMock.mockReset()
    warnMock.mockReset()
    envState.RUNNER_ID = "runner-id"
    envState.RUNNER_TOKEN = "secret"
    dbHolder.db = makeMemDb()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("pushes a succeeded job and marks push_acked=1", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-ok",
      status: "succeeded",
      stdout: "ok",
      stderr: "",
      exit_code: 0,
      fs: { "/foo": "bar" },
      started_at: 1_700_000_000_000,
      finished_at: 1_700_000_001_000,
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {
      /* loop is infinite */
    })
    await tick(10_001)

    expect(reportResultMock).toHaveBeenCalledTimes(1)
    expect(reportResultMock).toHaveBeenCalledWith({
      job_id: "job-ok",
      outcome: {
        status: "succeeded",
        stdout: "ok",
        stderr: "",
        exit_code: 0,
        fs: { "/foo": "bar" },
        started_at: new Date(1_700_000_000_000).toISOString(),
        finished_at: new Date(1_700_000_001_000).toISOString(),
      },
    })

    const row = dbHolder
      .db!.prepare("SELECT push_acked FROM accepted_job WHERE job_id=?")
      .get("job-ok") as { push_acked: number }
    expect(row.push_acked).toBe(1)
  })

  it("includes verify_result on succeeded jobs when stored in SQLite", async () => {
    const verifyResult = {
      passed: true,
      score: 2,
      max_score: 2,
      checks: [{ name: "file exists", passed: true }],
    }
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-verified",
      status: "succeeded",
      stdout: "done\n",
      stderr: "",
      exit_code: 0,
      fs: { "out.txt": "ok" },
      verify_result: verifyResult,
      started_at: 1_700_000_000_000,
      finished_at: 1_700_000_001_000,
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).toHaveBeenCalledWith({
      job_id: "job-verified",
      outcome: {
        status: "succeeded",
        stdout: "done\n",
        stderr: "",
        exit_code: 0,
        fs: { "out.txt": "ok" },
        verify_result: verifyResult,
        started_at: new Date(1_700_000_000_000).toISOString(),
        finished_at: new Date(1_700_000_001_000).toISOString(),
      },
    })
  })

  it("pushes an OOM-killed succeeded job with exit_code 137 and oom_killed: true", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-oom",
      status: "succeeded",
      stdout: "",
      stderr: "Process killed: out of memory (exit 137)",
      exit_code: 137,
      fs: {},
      started_at: 1_700_000_000_000,
      finished_at: 1_700_000_001_000,
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).toHaveBeenCalledWith({
      job_id: "job-oom",
      outcome: {
        status: "succeeded",
        stdout: "",
        stderr: "Process killed: out of memory (exit 137)",
        exit_code: 137,
        oom_killed: true,
        fs: {},
        started_at: new Date(1_700_000_000_000).toISOString(),
        finished_at: new Date(1_700_000_001_000).toISOString(),
      },
    })
  })

  it("pushes a failed job with the error message in the outcome", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-fail",
      status: "failed",
      error_message: "exit 137",
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).toHaveBeenCalledWith({
      job_id: "job-fail",
      outcome: { status: "failed", error: "exit 137" },
    })
  })

  it('flags a job that never ran for lack of capacity with reason "at_capacity"', async () => {
    const error = "runner at capacity: runner insufficient free memory"
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-capacity",
      status: "failed",
      exit_code: AT_CAPACITY_EXIT_CODE,
      error_message: error,
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).toHaveBeenCalledWith({
      job_id: "job-capacity",
      outcome: { status: "failed", error, reason: "at_capacity" },
    })
  })

  it("never derives the at-capacity reason from the message or from another status", async () => {
    const error = "runner at capacity: runner insufficient free memory"
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-forged",
      status: "failed",
      error_message: error,
      finished_at: 1,
    })
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-lost-75",
      status: "lost",
      exit_code: AT_CAPACITY_EXIT_CODE,
      error_message: error,
      finished_at: 2,
    })
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-exit-75",
      status: "succeeded",
      exit_code: AT_CAPACITY_EXIT_CODE,
      stderr: error,
      finished_at: 3,
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    const outcomes = reportResultMock.mock.calls.map(
      ([arg]) => (arg as { outcome: Record<string, unknown> }).outcome,
    )
    expect(outcomes).toEqual([
      { status: "failed", error },
      { status: "failed", error },
      expect.objectContaining({ status: "succeeded", exit_code: 75 }),
    ])
    expect(outcomes[2]).not.toHaveProperty("reason")
  })

  it("pushes a lost job as failed so the coordinator retries it", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-lost",
      status: "lost",
      error_message: "container gone during reconciliation",
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).toHaveBeenCalledWith({
      job_id: "job-lost",
      outcome: {
        status: "failed",
        error: "container gone during reconciliation",
      },
    })
  })

  it("pushes a cancelled job with the cancelled discriminant", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-cancel",
      status: "cancelled",
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).toHaveBeenCalledWith({
      job_id: "job-cancel",
      outcome: { status: "cancelled" },
    })
  })

  it("does not push jobs that are already push_acked=1 (idempotency)", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-already-acked",
      status: "succeeded",
      push_acked: 1,
    })
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).not.toHaveBeenCalled()
  })

  it("does not push jobs still in non-terminal status", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-running",
      // 'running' is filtered out by the SELECT — passed via cast below.
      status: "succeeded",
    })
    // Override status post-seed to a non-terminal value.
    dbHolder
      .db!.prepare("UPDATE accepted_job SET status='running' WHERE job_id=?")
      .run("job-running")
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(reportResultMock).not.toHaveBeenCalled()
  })

  it("bumps push_attempts when mutate rejects and keeps the loop alive", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-retry",
      status: "succeeded",
      stdout: "",
      stderr: "",
      exit_code: 0,
    })
    reportResultMock
      .mockRejectedValueOnce(new Error("502 bad gateway"))
      .mockResolvedValueOnce({ acked: true })

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})

    // First tick: mutate rejects → push_attempts becomes 1, push_acked still 0.
    await tick(10_001)
    expect(reportResultMock).toHaveBeenCalledTimes(1)
    const afterFail = dbHolder
      .db!.prepare(
        "SELECT push_attempts, push_acked, last_push_at FROM accepted_job WHERE job_id=?",
      )
      .get("job-retry") as {
      push_attempts: number
      push_acked: number
      last_push_at: number | null
    }
    expect(afterFail.push_attempts).toBe(1)
    expect(afterFail.push_acked).toBe(0)
    expect(afterFail.last_push_at).toBeGreaterThan(0)

    // Second tick: mutate succeeds → push_acked=1 and the loop did not crash.
    await tick(10_001)
    expect(reportResultMock).toHaveBeenCalledTimes(2)
    const afterOk = dbHolder
      .db!.prepare("SELECT push_acked FROM accepted_job WHERE job_id=?")
      .get("job-retry") as { push_acked: number }
    expect(afterOk.push_acked).toBe(1)
  })

  it("pushGradedResult pushes one graded job without waiting for the loop, which then has nothing to resend", async () => {
    for (const job_id of ["job-now", "job-other"]) {
      seedTerminalJob(dbHolder.db!, {
        job_id,
        status: "succeeded",
        push_acked: job_id === "job-other" ? 1 : 0,
        stdout: "ok",
        exit_code: 0,
      })
    }
    reportResultMock.mockResolvedValue({ acked: true })

    const { pushGradedResult, pushRetryLoop } =
      await import("../../src/workers/push-retry")
    await pushGradedResult("job-now")
    expect(reportResultMock).toHaveBeenCalledTimes(1)
    expect(reportResultMock).toHaveBeenCalledWith(
      expect.objectContaining({ job_id: "job-now" }),
    )

    void pushRetryLoop().catch(() => {})
    await tick(10_001)
    expect(reportResultMock).toHaveBeenCalledTimes(1)
  })

  it.each(["failed", "lost", "cancelled"] as const)(
    "pushGradedResult leaves a %s job to the loop",
    async (status) => {
      seedTerminalJob(dbHolder.db!, { job_id: "job-later", status })
      const { pushGradedResult } = await import("../../src/workers/push-retry")
      await pushGradedResult("job-later")
      expect(reportResultMock).not.toHaveBeenCalled()
    },
  )

  it("pushGradedResult stays quiet while the coordinator is rejecting this runner's token", async () => {
    seedTerminalJob(dbHolder.db!, { job_id: "job-auth", status: "succeeded" })
    const { TRPCClientError } = await import("@trpc/client")
    reportResultMock.mockRejectedValue(
      Object.assign(new TRPCClientError("UNAUTHORIZED"), {
        data: { httpStatus: 401 },
      }),
    )

    const { pushGradedResult } = await import("../../src/workers/push-retry")
    for (let i = 0; i < 8; i++) await pushGradedResult("job-auth")

    // Five rejects in a row start the auth backoff.
    expect(reportResultMock).toHaveBeenCalledTimes(5)
    const row = dbHolder
      .db!.prepare(
        "SELECT push_acked, push_attempts FROM accepted_job WHERE job_id=?",
      )
      .get("job-auth")
    expect(row).toEqual({ push_acked: 0, push_attempts: 0 })
  })

  it("sets the bearer + x-runner-id auth headers on the client links", async () => {
    seedTerminalJob(dbHolder.db!, {
      job_id: "job-headers",
      status: "succeeded",
      stdout: "",
      stderr: "",
      exit_code: 0,
    })
    reportResultMock.mockResolvedValue({ acked: true })
    envState.RUNNER_ID = "headers-id"
    envState.RUNNER_TOKEN = "headers-secret"

    const { pushRetryLoop } = await import("../../src/workers/push-retry")
    void pushRetryLoop().catch(() => {})
    await tick(10_001)

    expect(httpBatchLinkMock).toHaveBeenCalledTimes(1)
    const opts = httpBatchLinkMock.mock.calls[0]?.[0] as {
      url: string
      headers: Record<string, string>
    }
    expect(opts.url).toBe("http://localhost:4100")
    expect(opts.headers).toEqual({
      Authorization: "Bearer headers-secret",
      "x-runner-id": "headers-id",
    })
  })
})

describe("workers/push-retry — results that can't be delivered (#725)", () => {
  const MINUTE = 60_000
  const LEARNER_OUTPUT = "learner-output-7f3a"
  type Sent = { job_id: string; outcome: { status: string; error?: string } }

  /** What the coordinator does with each request, by job id. */
  let answer: (sent: Sent) => Promise<{ acked: true }>
  let open: number
  let mostOpen: number

  beforeEach(() => {
    vi.resetModules()
    dbHolder.db = makeMemDb()
    warnMock.mockReset()
    open = 0
    mostOpen = 0
    answer = () => Promise.resolve({ acked: true })
    reportResultMock.mockReset().mockImplementation(async (sent: Sent) => {
      open++
      mostOpen = Math.max(mostOpen, open)
      try {
        return await answer(sent)
      } finally {
        open--
      }
    })
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function refusal(code: string, httpStatus: number): Promise<Error> {
    const { TRPCClientError } = await import("@trpc/client")
    return Object.assign(
      new TRPCClientError(`Failed query: params: ${LEARNER_OUTPUT}`),
      { data: { code, httpStatus } },
    )
  }

  function seedGraded(job_id: string): void {
    seedTerminalJob(dbHolder.db!, {
      job_id,
      status: "succeeded",
      stdout: LEARNER_OUTPUT,
      exit_code: 0,
      finished_at: Date.now(),
    })
  }

  async function startLoop() {
    const pushRetry = await import("../../src/workers/push-retry")
    void pushRetry.pushRetryLoop()
    return pushRetry
  }

  function readJob(jobId: string) {
    return dbHolder
      .db!.prepare(
        "SELECT push_acked, push_attempts, stdout FROM accepted_job WHERE job_id=?",
      )
      .get(jobId) as {
      push_acked: number
      push_attempts: number
      stdout: string
    }
  }

  function sentFor(jobId: string): Sent[] {
    return reportResultMock.mock.calls
      .map(([sent]) => sent as Sent)
      .filter((sent) => sent.job_id === jobId)
  }

  function warnings(message: string): Array<Record<string, unknown>> {
    return warnMock.mock.calls
      .filter(([, msg]) => msg === message)
      .map(([fields]) => fields as Record<string, unknown>)
  }

  it.each([
    ["BAD_REQUEST", 400],
    ["PAYLOAD_TOO_LARGE", 413],
  ])(
    "ends a job whose result is always refused with %s, without calling the answer wrong",
    async (code, httpStatus) => {
      const error = await refusal(code, httpStatus)
      answer = ({ outcome }) =>
        outcome.status === "succeeded"
          ? Promise.reject(error)
          : Promise.resolve({ acked: true })
      seedGraded("job-bad")
      await startLoop()

      await tick(MINUTE)
      expect(
        sentFor("job-bad").every((s) => s.outcome.status !== "failed"),
      ).toBe(true)

      await tick(2 * MINUTE)
      const last = sentFor("job-bad").at(-1)!
      expect(last.outcome).toEqual({
        status: "failed",
        error:
          "The result couldn't be delivered. This doesn't mean your answer is wrong.",
      })
      expect(readJob("job-bad").push_acked).toBe(2)
      expect(warnings("push.result-refused")).toEqual([
        expect.objectContaining({ job_id: "job-bad", code }),
      ])

      const { length } = reportResultMock.mock.calls
      await tick(10 * MINUTE)
      expect(reportResultMock).toHaveBeenCalledTimes(length)
    },
  )

  it("stops sending a job that isn't this runner's, and never reports it as failed", async () => {
    const error = await refusal("FORBIDDEN", 403)
    answer = () => Promise.reject(error)
    seedGraded("job-taken")
    await startLoop()

    await tick(10 * MINUTE)
    expect(readJob("job-taken").push_acked).toBe(2)
    expect(
      sentFor("job-taken").every((s) => s.outcome.status === "succeeded"),
    ).toBe(true)
    expect(sentFor("job-taken").length).toBeLessThan(20)
    expect(warnings("push.gave-up")).toHaveLength(1)
  })

  // A coordinator up to v0.26.1 refuses a result with FORBIDDEN until it has
  // recorded the runner, i.e. until it has handled the runner's accept reply.
  it.each([
    ["a very fast job", 1_000],
    ["a slow accept reply", 6_000],
    ["an accept that is saved slowly", 100_000],
  ])(
    "delivers a result that is refused at first because of %s",
    async (_name, recordedAfterMs) => {
      const error = await refusal("FORBIDDEN", 403)
      const seededAt = Date.now()
      answer = () =>
        Date.now() - seededAt < recordedAfterMs
          ? Promise.reject(error)
          : Promise.resolve({ acked: true })
      seedGraded("job-early")
      const { pushGradedResult } = await startLoop()
      await pushGradedResult("job-early")
      expect(readJob("job-early").push_acked).toBe(0)

      await tick(recordedAfterMs + 11_000)

      expect(readJob("job-early").push_acked).toBe(1)
      expect(
        sentFor("job-early").every((s) => s.outcome.status === "succeeded"),
      ).toBe(true)
    },
  )

  it("keeps a given-up result for a week, and never sends it once it is deleted", async () => {
    const error = await refusal("FORBIDDEN", 403)
    answer = () => Promise.reject(error)
    seedGraded("job-kept")
    const { resumeGivenUp } = await startLoop()
    await tick(5 * MINUTE)
    vi.setSystemTime(Date.now() + 6 * 24 * 60 * MINUTE)
    await tick(10_001)
    expect(readJob("job-kept")).toMatchObject({
      push_acked: 2,
      stdout: LEARNER_OUTPUT,
    })

    vi.setSystemTime(Date.now() + 2 * 24 * 60 * MINUTE)
    await tick(10_001)
    expect(readJob("job-kept")).toMatchObject({ push_acked: 3, stdout: null })
    const { length } = reportResultMock.mock.calls
    resumeGivenUp("job-kept")
    await tick(MINUTE)
    expect(reportResultMock).toHaveBeenCalledTimes(length)
    expect(JSON.stringify(warnMock.mock.calls)).not.toContain(LEARNER_OUTPUT)
  })

  it.each([
    ["can't be reached", "ECONNREFUSED", null],
    ["answers every request with an error", "INTERNAL_SERVER_ERROR", 500],
    ["rejects this runner's token or has it revoked", "UNAUTHORIZED", 401],
    ["is behind a proxy that answers 401", "HTTP_401", null],
    ["is behind a proxy that answers 403", "HTTP_403", null],
    ["is behind a proxy that answers 503", "HTTP_503", null],
    ["is behind a proxy that takes nothing", "HTTP_413", null],
  ])(
    "delivers every result after a day in which the coordinator %s",
    async (_name, code, httpStatus) => {
      const error =
        httpStatus === null
          ? Object.assign(new Error("failed"), { code })
          : await refusal(code, httpStatus)
      answer = () => Promise.reject(error)
      const jobIds = Array.from({ length: 30 }, (_, i) => `job-${i}`)
      jobIds.forEach(seedGraded)
      await startLoop()
      // Long enough to be given up, if these answers counted as refusals.
      await tick(30 * MINUTE)
      vi.setSystemTime(Date.now() + 24 * 60 * MINUTE)
      await tick(MINUTE)
      expect(jobIds.map((id) => readJob(id).push_acked)).not.toContain(2)

      answer = () => Promise.resolve({ acked: true })
      // Rejected tokens are tried once a minute.
      await tick(MINUTE + 1_000)
      for (const id of jobIds) {
        expect(readJob(id)).toMatchObject({
          push_acked: 1,
          stdout: LEARNER_OUTPUT,
        })
        expect(sentFor(id).at(-1)!.outcome.status).toBe("succeeded")
      }
    },
  )

  it.each([
    ["breaks the coordinator", "INTERNAL_SERVER_ERROR", 500],
    ["is too large for a proxy", "HTTP_413", null],
  ])(
    "ends a job whose result %s while other results get through",
    async (_name, code, httpStatus) => {
      const error =
        httpStatus === null
          ? Object.assign(new Error("failed"), { code })
          : await refusal(code, httpStatus)
      answer = ({ job_id, outcome }) =>
        job_id === "job-bad" && outcome.status === "succeeded"
          ? Promise.reject(error)
          : Promise.resolve({ acked: true })
      seedGraded("job-bad")
      const { pushGradedResult } = await startLoop()

      for (let i = 0; i < 15; i++) {
        await tick(10_000)
        seedGraded(`job-good-${i}`)
        await pushGradedResult(`job-good-${i}`)
      }
      await tick(20_000)
      expect(sentFor("job-bad").at(-1)!.outcome.status).toBe("failed")
      expect(readJob("job-bad").push_acked).toBe(2)
    },
  )

  it("sends a failed job on the next pass, however many results are stuck", async () => {
    const error = await refusal("INTERNAL_SERVER_ERROR", 500)
    answer = ({ job_id }) =>
      job_id.startsWith("stuck")
        ? Promise.reject(error)
        : Promise.resolve({ acked: true })
    for (let i = 0; i < 25; i++) seedGraded(`stuck-${i}`)
    await startLoop()
    await tick(MINUTE)

    seedTerminalJob(dbHolder.db!, {
      job_id: "job-new",
      status: "failed",
      error_message: "boom",
      finished_at: Date.now(),
    })
    await tick(10_001)
    expect(readJob("job-new").push_acked).toBe(1)
    // The stuck ones all got the same number of tries.
    const tries = Array.from({ length: 25 }, (_, i) => readJob(`stuck-${i}`))
    expect(new Set(tries.map((row) => row.push_attempts)).size).toBe(1)
  })

  it("sends other results while some requests never get an answer", async () => {
    answer = ({ job_id }) =>
      job_id.startsWith("hangs")
        ? new Promise(() => {})
        : Promise.resolve({ acked: true })
    for (let i = 0; i < 3; i++) seedGraded(`hangs-${i}`)
    await startLoop()
    await tick(10_001)
    seedGraded("job-new")
    await tick(10_001)
    expect(readJob("job-new").push_acked).toBe(1)
  })

  it("keeps few requests open while the coordinator doesn't answer, and sends every result once it does", async () => {
    const waiting: Array<() => void> = []
    answer = () =>
      new Promise((resolve) => waiting.push(() => resolve({ acked: true })))
    const { pushGradedResult } = await startLoop()
    const jobIds = Array.from({ length: 40 }, (_, i) => `job-${i}`)
    for (const id of jobIds) {
      seedGraded(id)
      void pushGradedResult(id)
    }
    await tick(MINUTE)
    expect(mostOpen).toBeLessThanOrEqual(8)

    answer = () => Promise.resolve({ acked: true })
    waiting.forEach((finish) => finish())
    await tick(10_001)
    expect(jobIds.map((id) => readJob(id).push_acked)).toEqual(
      jobIds.map(() => 1),
    )
    // No result was sent twice.
    expect(reportResultMock).toHaveBeenCalledTimes(40)
  })

  it("gives up waiting for an answer, later for a large result", async () => {
    seedGraded("job-1")
    await startLoop()
    await tick(10_001)
    const { fetch: send } = httpBatchLinkMock.mock.calls[0]![0] as {
      fetch: (url: string, init: { body: string }) => Promise<unknown>
    }
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(Response.json([])))
    vi.stubGlobal("fetch", fetchMock)
    const timeout = vi.spyOn(AbortSignal, "timeout")
    try {
      await send("http://coordinator", { body: "small" })
      await send("http://coordinator", { body: "x".repeat(5_000_000) })
      expect(timeout.mock.calls.map(([ms]) => Math.round(ms / 1_000))).toEqual([
        10, 60,
      ])
      expect(fetchMock).toHaveBeenLastCalledWith(
        "http://coordinator",
        expect.objectContaining({ signal: timeout.mock.results[1]!.value }),
      )
    } finally {
      timeout.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it("resends even if the clock was set back", async () => {
    answer = () => Promise.reject(new Error("fetch failed"))
    seedGraded("job-clock")
    await startLoop()
    await tick(10_001)
    vi.setSystemTime(Date.now() - 60 * MINUTE)
    answer = () => Promise.resolve({ acked: true })
    await tick(10_001)
    expect(readJob("job-clock").push_acked).toBe(1)
  })

  it("reports a job whose stored files can't be read as failed", async () => {
    seedGraded("job-broken")
    dbHolder
      .db!.prepare("UPDATE accepted_job SET fs='{' WHERE job_id='job-broken'")
      .run()
    await startLoop()
    await tick(10_001)
    expect(sentFor("job-broken")).toEqual([
      expect.objectContaining({
        outcome: expect.objectContaining({ status: "failed" }) as unknown,
      }),
    ])
  })

  it("warns about stuck results every few minutes", async () => {
    answer = () => Promise.reject(new Error("fetch failed"))
    seedGraded("job-stuck")
    await startLoop()
    await tick(MINUTE)
    expect(warnings("push.stuck")).toEqual([])
    await tick(10 * MINUTE)
    const stuck = warnings("push.stuck")
    expect(stuck).toHaveLength(2)
    expect(stuck[0]).toMatchObject({
      count: 1,
      oldest: [{ job_id: "job-stuck" }],
    })
    expect(stuck[0]!.oldest_waiting_ms).toBeGreaterThanOrEqual(2 * MINUTE)
  })

  it("logs the error code and sizes, never the output that a coordinator error repeats", async () => {
    const error = await refusal("INTERNAL_SERVER_ERROR", 500)
    answer = () => Promise.reject(error)
    seedGraded("job-private")
    await startLoop()
    await tick(10 * MINUTE)

    expect(warnings("push.failed")[0]).toEqual({
      job_id: "job-private",
      attempts: 1,
      kind: "error",
      code: "INTERNAL_SERVER_ERROR",
      stdout_length: LEARNER_OUTPUT.length,
      stderr_length: 0,
      fs_length: 0,
      verify_result_length: 0,
    })
    expect(JSON.stringify(warnMock.mock.calls)).not.toContain(LEARNER_OUTPUT)
    // A long outage must not flood the logs.
    expect(warnings("push.failed").length).toBeLessThan(10)
  })
})
