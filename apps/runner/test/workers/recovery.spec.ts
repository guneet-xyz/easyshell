// ==========================================
// Unit tests for the boot-time recovery worker.
//
// `runRecovery()` walks every non-terminal `accepted_job` row and
// reconciles SQLite against `docker inspect`:
//
//   container missing       → status='lost' + enqueue cleanup_pending
//   container present, up   → promote accepted/starting rows to running
//   container present, down → status='lost' + enqueue cleanup_pending
//
// Then it drains `cleanup_pending` by calling `dockerRm` and rm -rf-ing
// the working-dir trees. We mock the docker adapter and swap a real
// in-memory better-sqlite3 instance for the SQLite singleton.
// ==========================================

import Database from "better-sqlite3"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"

const { dockerState, dbHolder } = vi.hoisted(() => ({
  dockerState: {
    inspect: vi.fn(),
    rm: vi.fn(),
    networkRm: vi.fn(),
    networkListManaged: vi.fn(),
  },
  dbHolder: { db: null as Database.Database | null },
}))

vi.mock("../../src/env", () => ({
  env: {
    RUNNER_TOKEN:
      "test-token-64hex00000000000000000000000000000000000000000000000000000",
    RUNNER_PORT: 4200,
    RUNNER_NAME: "test-runner",
    RUNNER_PUBLIC_URL: "http://localhost:4200",
    RUNNER_ID: "test-runner-id",
    COORDINATOR_URL: "http://localhost:4100",
    WORKING_DIR: "/tmp/easyshell-test-recovery",
    RUNNER_DB_PATH: ":memory:",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 64,
    RUNNER_RUNTIME_SESSION_CAPS: {} as Record<string, number>,
    RUNNER_RUNTIME_SUBMISSION_CAPS: {} as Record<string, number>,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    RUNNER_LABELS: {},
    DOCKER_REGISTRY: undefined,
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

vi.mock("../../src/docker/cli", () => ({
  dockerInspect: (...args: unknown[]) => dockerState.inspect(...args),
  dockerRm: (...args: unknown[]) => dockerState.rm(...args),
  dockerNetworkRm: (...args: unknown[]) => dockerState.networkRm(...args),
  dockerNetworkListManaged: () => dockerState.networkListManaged(),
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

function seedAcceptedJob(
  db: Database.Database,
  row: {
    job_id: string
    container_name: string
    image?: string
    mode?: "submission" | "session"
    status:
      | "accepted"
      | "starting"
      | "running"
      | "succeeded"
      | "failed"
      | "cancelled"
      | "lost"
  },
): void {
  db.prepare(
    `INSERT INTO accepted_job
       (job_id, container_name, image, mode, status, accepted_at)
     VALUES (?,?,?,?,?,?)`,
  ).run(
    row.job_id,
    row.container_name,
    row.image ?? "easyshell-foo",
    row.mode ?? "submission",
    row.status,
    Date.now(),
  )
}

const { drainCleanupQueue, runRecovery, sweepOrphanedManagedNetworks } =
  await import("../../src/workers/recovery")
const { clearInFlight, markInFlight } =
  await import("../../src/services/in-flight")

describe("workers/recovery", () => {
  beforeEach(() => {
    dockerState.inspect.mockReset()
    dockerState.rm.mockReset()
    dockerState.networkRm.mockReset().mockResolvedValue({ ok: true })
    dockerState.networkListManaged.mockReset().mockResolvedValue([])
    // Fresh in-memory DB per test → no row bleed between cases.
    dbHolder.db = makeMemDb()
  })

  it("returns cleanly when there are no orphaned jobs", async () => {
    dockerState.inspect.mockResolvedValue({ exists: true, running: true })

    await expect(runRecovery()).resolves.toBeUndefined()
    expect(dockerState.inspect).not.toHaveBeenCalled()
  })

  it("marks status='lost' and enqueues cleanup_pending when container is missing", async () => {
    seedAcceptedJob(dbHolder.db!, {
      job_id: "job-1",
      container_name: "easyshell-job-1",
      status: "running",
    })
    dockerState.inspect.mockResolvedValue({ exists: false, running: false })
    dockerState.rm.mockResolvedValue(undefined)

    await runRecovery()

    expect(dockerState.inspect).toHaveBeenCalledWith("easyshell-job-1")
    const row = dbHolder
      .db!.prepare(
        "SELECT status, error_message FROM accepted_job WHERE job_id=?",
      )
      .get("job-1") as { status: string; error_message: string | null }
    expect(row.status).toBe("lost")
    expect(row.error_message).toContain("disappeared")
    // cleanup_pending was inserted with reason='startup_recovery' but the
    // subsequent drainCleanupQueue successfully `dockerRm`-ed it and
    // removed it from the queue. So the row should be GONE after drain.
    const pending = dbHolder
      .db!.prepare(
        "SELECT container_name FROM cleanup_pending WHERE container_name=?",
      )
      .get("easyshell-job-1")
    expect(pending).toBeUndefined()
    // dockerRm was called as part of drainCleanupQueue.
    expect(dockerState.rm).toHaveBeenCalledWith("easyshell-job-1")
  })

  it("marks status='lost' when container exists but is not running", async () => {
    seedAcceptedJob(dbHolder.db!, {
      job_id: "job-2",
      container_name: "easyshell-job-2",
      status: "running",
    })
    dockerState.inspect.mockResolvedValue({ exists: true, running: false })
    dockerState.rm.mockResolvedValue(undefined)

    await runRecovery()

    const row = dbHolder
      .db!.prepare(
        "SELECT status, error_message FROM accepted_job WHERE job_id=?",
      )
      .get("job-2") as { status: string; error_message: string | null }
    expect(row.status).toBe("lost")
    expect(row.error_message).toContain("exited")
    expect(dockerState.rm).toHaveBeenCalledWith("easyshell-job-2")
  })

  // Behavior update (#585): detached `-mode hold` submission containers do not
  // self-terminate after a runner restart, so recovery sweeps any orphaned
  // running submission container as `lost` + cleanup_pending while preserving
  // running interactive `session` containers.
  it("sweeps orphaned running submission containers as lost and removes them", async () => {
    seedAcceptedJob(dbHolder.db!, {
      job_id: "job-3",
      container_name: "easyshell-job-3",
      mode: "submission",
      status: "accepted",
    })
    dockerState.inspect.mockResolvedValue({ exists: true, running: true })
    dockerState.rm.mockResolvedValue(undefined)

    await runRecovery()

    const row = dbHolder
      .db!.prepare(
        "SELECT status, error_message FROM accepted_job WHERE job_id=?",
      )
      .get("job-3") as { status: string; error_message: string | null }
    expect(row.status).toBe("lost")
    expect(row.error_message).toContain("orphaned")
    expect(dockerState.rm).toHaveBeenCalledWith("easyshell-job-3")
  })

  it("promotes accepted/starting session rows to running when container is still up", async () => {
    const { getCapacity } = await import("../../src/services/capacity")
    const before = getCapacity().session_used
    seedAcceptedJob(dbHolder.db!, {
      job_id: "sess-starting",
      container_name: "easyshell-sess-starting",
      mode: "session",
      status: "starting",
    })
    dockerState.inspect.mockResolvedValue({ exists: true, running: true })

    await runRecovery()

    const row = dbHolder
      .db!.prepare(
        "SELECT status, error_message FROM accepted_job WHERE job_id=?",
      )
      .get("sess-starting") as { status: string; error_message: string | null }
    expect(row.status).toBe("running")
    expect(row.error_message).toBeNull()
    expect(getCapacity().session_used).toBe(before + 1)
    expect(dockerState.rm).not.toHaveBeenCalled()
  })

  it("counts sessions that survived the restart", async () => {
    const { getCapacity } = await import("../../src/services/capacity")
    const before = getCapacity().session_used
    const now = Date.now()
    dbHolder
      .db!.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at)
         VALUES (?,?,?,?,?,?)`,
      )
      .run(
        "sess-1",
        "easyshell-sess-1",
        "easyshell-foo",
        "session",
        "running",
        now,
      )
    dbHolder
      .db!.prepare(
        `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at)
         VALUES (?,?,?,?,?)`,
      )
      .run("easyshell-sess-1", "sess-1", "starting", "/tmp", now)
    dockerState.inspect.mockResolvedValue({ exists: true, running: true })

    await runRecovery()

    expect(getCapacity().session_used).toBe(before + 1)
    const container = dbHolder
      .db!.prepare("SELECT docker_state FROM container WHERE container_name=?")
      .get("easyshell-sess-1") as { docker_state: string }
    expect(container.docker_state).toBe("running")
  })

  it("restores per-runtime active session counts across restarts and releases them cleanly on endSession", async () => {
    const { getCapacity, getRuntimeSessionUsed, tryReserveSession } =
      await import("../../src/services/capacity")
    const { endSession } = await import("../../src/services/session-lifecycle")
    const { env } = await import("../../src/env")

    const beforeGlobal = getCapacity().session_used
    const beforeLc = getRuntimeSessionUsed("linux-container")
    const beforeAlpine = getRuntimeSessionUsed("alpine-shell")
    const now = Date.now()

    dbHolder
      .db!.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, runtime)
         VALUES (?,?,?,?,?,?,?)`,
      )
      .run(
        "sess-lc-rec",
        "easyshell-sess-lc-rec",
        "easyshell-foo",
        "session",
        "running",
        now,
        "linux-container",
      )
    dbHolder
      .db!.prepare(
        `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at)
         VALUES (?,?,?,?,?)`,
      )
      .run("easyshell-sess-lc-rec", "sess-lc-rec", "running", "/tmp", now)

    dbHolder
      .db!.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, runtime)
         VALUES (?,?,?,?,?,?,?)`,
      )
      .run(
        "sess-alp-rec",
        "easyshell-sess-alp-rec",
        "easyshell-foo",
        "session",
        "running",
        now,
        null,
      )
    dbHolder
      .db!.prepare(
        `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at)
         VALUES (?,?,?,?,?)`,
      )
      .run("easyshell-sess-alp-rec", "sess-alp-rec", "running", "/tmp", now)

    dockerState.inspect.mockResolvedValue({ exists: true, running: true })

    await runRecovery()

    expect(getCapacity().session_used).toBe(beforeGlobal + 2)
    expect(getRuntimeSessionUsed("linux-container")).toBe(beforeLc + 1)
    expect(getRuntimeSessionUsed("alpine-shell")).toBe(beforeAlpine + 1)

    // Configure a cap equal to the recovered linux-container count and verify
    // new linux-container reservations are blocked while alpine-shell succeeds.
    const runtimeCaps = env.RUNNER_RUNTIME_SESSION_CAPS as Record<
      string,
      number
    >
    runtimeCaps["linux-container"] = beforeLc + 1
    try {
      expect(tryReserveSession("linux-container", "new-lc")).toBe(false)
      expect(tryReserveSession("alpine-shell", "new-alp")).toBe(true)

      // Ending the recovered linux-container session frees its slot cleanly.
      endSession(
        dbHolder.db!,
        "easyshell-sess-lc-rec",
        "cancelled",
        "cancelled",
      )
      expect(getRuntimeSessionUsed("linux-container")).toBe(beforeLc)
      expect(tryReserveSession("linux-container", "new-lc")).toBe(true)

      // Clean up test slots so subsequent tests stay isolated.
      endSession(
        dbHolder.db!,
        "easyshell-sess-alp-rec",
        "cancelled",
        "cancelled",
      )
      const { decrementSession } = await import("../../src/services/capacity")
      decrementSession("alpine-shell", "new-alp")
      decrementSession("linux-container", "new-lc")
    } finally {
      delete runtimeCaps["linux-container"]
    }
  })

  it("leaves already-running session rows unchanged when container is still up", async () => {
    seedAcceptedJob(dbHolder.db!, {
      job_id: "job-4",
      container_name: "easyshell-job-4",
      mode: "session",
      status: "running",
    })
    dockerState.inspect.mockResolvedValue({ exists: true, running: true })

    await runRecovery()

    const row = dbHolder
      .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
      .get("job-4") as { status: string }
    expect(row.status).toBe("running")
    expect(dockerState.rm).not.toHaveBeenCalled()
  })

  it("ignores jobs already in terminal status (no inspect performed)", async () => {
    seedAcceptedJob(dbHolder.db!, {
      job_id: "job-5",
      container_name: "easyshell-job-5",
      status: "succeeded",
    })
    seedAcceptedJob(dbHolder.db!, {
      job_id: "job-6",
      container_name: "easyshell-job-6",
      status: "failed",
    })

    await runRecovery()

    expect(dockerState.inspect).not.toHaveBeenCalled()
    const succeeded = dbHolder
      .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
      .get("job-5") as { status: string }
    expect(succeeded.status).toBe("succeeded")
  })

  it("bumps cleanup_pending.attempts when dockerRm rejects (keeps row in queue)", async () => {
    // Seed a pre-existing cleanup_pending row directly so we can test
    // the failure branch of drainCleanupQueue in isolation.
    dbHolder
      .db!.prepare(
        "INSERT INTO cleanup_pending (container_name, reason, queued_at, attempts) VALUES (?,?,?,?)",
      )
      .run("ghost-container", "orphaned", Date.now(), 0)
    dockerState.rm.mockRejectedValue(new Error("docker daemon unreachable"))

    await runRecovery()

    const pending = dbHolder
      .db!.prepare(
        "SELECT attempts, last_attempt_at FROM cleanup_pending WHERE container_name=?",
      )
      .get("ghost-container") as { attempts: number; last_attempt_at: number }
    expect(pending).toBeDefined()
    expect(pending.attempts).toBe(1)
    expect(pending.last_attempt_at).toBeGreaterThan(0)
  })

  it("does not crash when docker inspect throws (per-row error handling)", async () => {
    seedAcceptedJob(dbHolder.db!, {
      job_id: "job-7",
      container_name: "easyshell-job-7",
      status: "running",
    })
    dockerState.inspect.mockRejectedValue(new Error("docker socket broken"))

    await expect(runRecovery()).resolves.toBeUndefined()
    // Status remains unchanged because the per-row catch swallows the
    // error rather than rewriting the row.
    const row = dbHolder
      .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
      .get("job-7") as { status: string }
    expect(row.status).toBe("running")
  })

  it("drains sidecar + managed network in strict order (learner -> sidecar -> network) and retries on network rm failure", async () => {
    const order: string[] = []
    dockerState.rm.mockImplementation(async (name: string) => {
      order.push(`rm:${name}`)
    })
    dockerState.networkRm.mockImplementationOnce(async (net: string) => {
      order.push(`netrm:${net}`)
      return { ok: true }
    })

    dbHolder
      .db!.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, sidecar_name, network_name)
         VALUES (?,?,?,?,?,?,?,?)`,
      )
      .run(
        "job-sc",
        "easyshell-sc",
        "img",
        "submission",
        "lost",
        Date.now(),
        "easyshell-sc-sidecar",
        "easyshell-net-1111aaaa",
      )
    dbHolder
      .db!.prepare(
        "INSERT INTO cleanup_pending (container_name, reason, queued_at) VALUES (?,?,?)",
      )
      .run("easyshell-sc", "startup_recovery", Date.now())

    await drainCleanupQueue(dbHolder.db!)

    expect(order).toEqual([
      "rm:easyshell-sc",
      "rm:easyshell-sc-sidecar",
      "netrm:easyshell-net-1111aaaa",
    ])
    expect(
      dbHolder
        .db!.prepare("SELECT 1 FROM cleanup_pending WHERE container_name=?")
        .get("easyshell-sc"),
    ).toBeUndefined()

    // Now test retry behavior when dockerNetworkRm fails.
    dbHolder
      .db!.prepare(
        `INSERT INTO cleanup_pending (container_name, reason, queued_at, sidecar_name, network_name)
         VALUES (?,?,?,?,?)`,
      )
      .run(
        "easyshell-sc-retry",
        "orphaned",
        Date.now(),
        "easyshell-sc-retry-sidecar",
        "easyshell-net-busy",
      )
    dockerState.networkRm.mockResolvedValueOnce({
      ok: false,
      error: "has active endpoints",
    })

    await drainCleanupQueue(dbHolder.db!)

    const retryRow = dbHolder
      .db!.prepare(
        "SELECT attempts FROM cleanup_pending WHERE container_name=?",
      )
      .get("easyshell-sc-retry") as { attempts: number }
    expect(retryRow.attempts).toBe(1)
  })

  it("marks a surviving session lost on boot when its sidecar disappeared", async () => {
    dbHolder
      .db!.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, sidecar_name, network_name)
         VALUES (?,?,?,?,?,?,?,?)`,
      )
      .run(
        "sess-dead-sc",
        "easyshell-sess-dead-sc",
        "img",
        "session",
        "running",
        Date.now(),
        "easyshell-sess-dead-sc-sidecar",
        "easyshell-net-deadsc",
      )
    dockerState.inspect
      .mockResolvedValueOnce({ exists: true, running: true }) // learner up
      .mockResolvedValueOnce({ exists: false, running: false }) // sidecar gone
    dockerState.rm.mockResolvedValue(undefined)

    await runRecovery()

    const row = dbHolder
      .db!.prepare(
        "SELECT status, error_message FROM accepted_job WHERE job_id=?",
      )
      .get("sess-dead-sc") as { status: string; error_message: string }
    expect(row.status).toBe("lost")
    expect(row.error_message).toContain("sidecar")
    expect(dockerState.rm).toHaveBeenCalledWith("easyshell-sess-dead-sc")
    expect(dockerState.rm).toHaveBeenCalledWith(
      "easyshell-sess-dead-sc-sidecar",
    )
    expect(dockerState.networkRm).toHaveBeenCalledWith("easyshell-net-deadsc")
  })

  it("sweepOrphanedManagedNetworks prunes 0-container leaked networks while skipping active/in-flight owners", async () => {
    dbHolder
      .db!.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, network_name)
         VALUES (?,?,?,?,?,?,?)`,
      )
      .run(
        "job-inflight",
        "easyshell-inflight",
        "img",
        "session",
        "starting",
        Date.now(),
        "easyshell-net-inflight",
      )
    dbHolder
      .db!.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, network_name)
         VALUES (?,?,?,?,?,?,?)`,
      )
      .run(
        "job-done",
        "easyshell-done",
        "img",
        "submission",
        "succeeded",
        Date.now(),
        "easyshell-net-leaked",
      )

    markInFlight("job-inflight")
    dockerState.networkListManaged.mockResolvedValueOnce([
      {
        name: "easyshell-net-inflight",
        owner: "easyshell-inflight",
        containerCount: 0,
      },
      {
        name: "easyshell-net-busy",
        owner: "easyshell-other",
        containerCount: 2,
      },
      {
        name: "easyshell-net-leaked",
        owner: "easyshell-done",
        containerCount: 0,
      },
      {
        name: "easyshell-net-orphan",
        owner: "easyshell-unknown",
        containerCount: 0,
      },
    ])

    try {
      const removed = await sweepOrphanedManagedNetworks(dbHolder.db!)
      expect(removed).toBe(2)
    } finally {
      clearInFlight("job-inflight")
    }

    expect(dockerState.networkRm).toHaveBeenCalledTimes(2)
    expect(dockerState.networkRm).toHaveBeenCalledWith("easyshell-net-leaked")
    expect(dockerState.networkRm).toHaveBeenCalledWith("easyshell-net-orphan")
    expect(dockerState.networkRm).not.toHaveBeenCalledWith(
      "easyshell-net-inflight",
    )
    expect(dockerState.networkRm).not.toHaveBeenCalledWith("easyshell-net-busy")
  })
})
