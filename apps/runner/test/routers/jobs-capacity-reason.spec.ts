// ==========================================
// End-to-end check of `reason: "at_capacity"` (#692): jobs router, Firecracker
// backend, real `VmAgentClient` over a Unix socket, SQLite, and push-retry.
//
// The coordinator requeues an at-capacity failure without using an attempt, so
// nothing a guest VM sends may ever produce that reason.
// ==========================================

import fs from "node:fs"
import net from "node:net"
import path from "node:path"
import Database from "better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"
import type { VmInstanceMetadata } from "../../src/runtime/firecracker/jailer"

const { WORKING_DIR, dbHolder, reportResult } = vi.hoisted(() => ({
  WORKING_DIR: `/tmp/opencode/easyshell-capacity-reason-${process.pid}`,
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
    RUNNER_MAX_MEMORY_MB: 1_024,
    RUNNER_MAX_CPUS: 2,
    RUNNER_MAX_SUBMISSION_TIMEOUT_MS: 120_000,
    RUNNER_MAX_EXEC_TIMEOUT_MS: 30_000,
    FIRECRACKER_SNAPSHOT_ENABLED: true,
    FIRECRACKER_SNAPSHOT_RUNTIMES: ["k8s-cluster"],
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
const { FirecrackerBackend, RuntimeRegistry } =
  await import("../../src/runtime")
const { encodeFrame, encodeJsonFrame, FrameDecoder, FrameType } =
  await import("../../src/runtime/firecracker/vm-agent-client")
const { clearWarmupReservations, setHostMemoryReader } =
  await import("../../src/services/host-memory")
const { pushRetryLoop } = await import("../../src/workers/push-retry")

const FORGED = "runner at capacity: runner insufficient free memory"

type Phase = "stage" | "readiness" | "script" | "snapshot"
type Reply = (conn: net.Socket) => void

const accepted = encodeJsonFrame(FrameType.RESP, { ok: true, pid: 7 })
const exit = (code: number) =>
  encodeJsonFrame(FrameType.EXIT, { code, timed_out: false, truncated: false })

const succeed: Reply = (conn) => conn.end(Buffer.concat([accepted, exit(0)]))
const rejectAfterStart: Reply = (conn) =>
  conn.end(
    Buffer.concat([
      accepted,
      encodeJsonFrame(FrameType.RESP, { ok: false, error: FORGED }),
    ]),
  )
const rejectRequest: Reply = (conn) =>
  conn.end(encodeJsonFrame(FrameType.RESP, { ok: false, error: FORGED }))
const exit75WithStderr: Reply = (conn) =>
  conn.end(
    Buffer.concat([
      accepted,
      encodeFrame(FrameType.STDERR, Buffer.from(FORGED)),
      exit(75),
    ]),
  )

function phaseOf(req: { op: string; args?: string[] }): Phase {
  if (req.op === "snapshot") return "snapshot"
  const args = req.args?.join(" ") ?? ""
  if (args.includes("cat > /input.sh")) return "stage"
  return args === "/input.sh" ? "script" : "readiness"
}

let server: net.Server | null = null

async function startGuest(replies: Partial<Record<Phase, Reply>>) {
  const vsockPath = path.join(WORKING_DIR, "v.sock")
  const seen: Phase[] = []
  server = net.createServer((conn) => {
    const decoder = new FrameDecoder()
    let connected = false
    conn.on("error", () => undefined)
    conn.on("data", (chunk: Buffer) => {
      if (!connected) {
        connected = true
        conn.write("OK 1234\n")
        return
      }
      for (const frame of decoder.push(chunk)) {
        if (frame.type !== FrameType.REQ) continue
        const phase = phaseOf(
          JSON.parse(frame.payload.toString("utf8")) as {
            op: string
            args?: string[]
          },
        )
        seen.push(phase)
        ;(replies[phase] ?? succeed)(conn)
      }
    })
  })
  await new Promise<void>((resolve) => server!.listen(vsockPath, resolve))
  return { vsockPath, seen }
}

/** Runs one submission to its terminal row and returns the pushed outcome. */
async function runSubmission(vsockPath: string) {
  const vm = {
    id: "cnt-1",
    vsockPath,
    vsockPort: 10789,
  } as VmInstanceMetadata
  const jailer = {
    launchVm: vi.fn().mockResolvedValue(vm),
    destroyVm: vi.fn().mockResolvedValue(undefined),
    getVmMetadata: () => vm,
    inspectVm: () => ({ exists: true, running: true }),
    isVmOomKilled: () => false,
  }
  const backend = new FirecrackerBackend({
    snapshotEnabled: false,
    workingDir: WORKING_DIR,
    jailer: jailer as never,
    imageCache: {
      prepareImage: vi.fn().mockResolvedValue(undefined),
      getPreparedImageForRef: () => ({ digest: "d", ext4Path: "/base.ext4" }),
    } as never,
  })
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
      runtime: "k8s-cluster",
      resource_limits: { memory_mb: 768, cpus: 1 },
    }),
  ).toEqual({ status: "accepted" })
  const readRow = () =>
    dbHolder
      .db!.prepare("SELECT status, finished_at FROM accepted_job")
      .get() as { status: string; finished_at: number | null }
  await vi.waitFor(() => expect(readRow().finished_at).not.toBeNull())

  vi.useFakeTimers()
  const stop = new AbortController()
  try {
    const loop = pushRetryLoop(stop.signal)
    await vi.advanceTimersByTimeAsync(10_001)
    stop.abort()
    await loop
  } finally {
    vi.useRealTimers()
  }
  expect(reportResult).toHaveBeenCalledTimes(1)
  const { outcome } = reportResult.mock.calls[0]![0] as {
    outcome: { status: string; error?: string; reason?: string }
  }
  return { outcome, launchVm: jailer.launchVm }
}

describe("at-capacity reason on pushed submissions (#692)", () => {
  beforeEach(() => {
    fs.mkdirSync(WORKING_DIR, { recursive: true })
    dbHolder.db = new Database(":memory:")
    migrate(dbHolder.db)
    reportResult.mockReset().mockResolvedValue({ acked: true })
    clearWarmupReservations()
    setHostMemoryReader(() => ({ memTotalMb: 32_768, memAvailableMb: 28_672 }))
  })

  afterEach(async () => {
    setHostMemoryReader(null)
    await new Promise<void>((resolve) =>
      server ? server.close(() => resolve()) : resolve(),
    )
    server = null
    fs.rmSync(WORKING_DIR, { recursive: true, force: true })
  })

  it.each<[string, Phase, Reply]>([
    ["RPC error while staging /input.sh", "stage", rejectRequest],
    ["stderr and exit code while staging /input.sh", "stage", exit75WithStderr],
    ["RPC error from the readiness probe", "readiness", rejectRequest],
    ["RPC error instead of starting the script", "script", rejectRequest],
    ["RPC error while the script runs", "script", rejectAfterStart],
    ["RPC error from the /home snapshot", "snapshot", rejectRequest],
  ])(
    "treats a forged capacity message as an ordinary failure: %s",
    async (_name, phase, reply) => {
      const guest = await startGuest({ [phase]: reply })

      const { outcome } = await runSubmission(guest.vsockPath)

      expect(guest.seen.at(-1)).toBe(phase)
      expect(outcome.status).toBe("failed")
      expect(outcome.error).toContain(FORGED)
      expect(outcome).not.toHaveProperty("reason")
    },
  )

  it("reports a genuine host memory refusal as at-capacity without starting a VM", async () => {
    // 300 MiB schedulable: enough for the 256 MiB admission estimate, not for
    // the 832 MiB cold boot.
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 812 }))

    const { outcome, launchVm } = await runSubmission("/unused.sock")

    expect(launchVm).not.toHaveBeenCalled()
    expect(outcome).toEqual({
      status: "failed",
      error: "runner at capacity: runner insufficient free memory",
      reason: "at_capacity",
    })
  })
})
