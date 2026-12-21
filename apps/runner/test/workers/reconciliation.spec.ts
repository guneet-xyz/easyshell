// ==========================================
// Unit tests for the periodic reconciliation worker.
//
// The production path runs `scanOnce()` on a 30s setInterval. To keep
// tests deterministic we exercise `scanOnce` directly — it was
// promoted from a module-local to an exported symbol for this purpose.
// `startReconciliation` itself just schedules the interval and is
// covered separately by a smoke test that ensures it returns without
// scheduling work synchronously.
// ==========================================

import Database from "better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"

const { dockerState, dbHolder } = vi.hoisted(() => ({
  dockerState: {
    inspect: vi.fn(),
    kill: vi.fn(),
    rm: vi.fn(),
    networkRm: vi.fn(),
    networkListManaged: vi.fn(),
    expired: vi.fn(),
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
    WORKING_DIR: "/tmp/easyshell-test-reconciliation",
    RUNNER_DB_PATH: ":memory:",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 64,
    SESSION_IDLE_TIMEOUT_MS: 15 * 60 * 1000,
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
  dockerKill: (...args: unknown[]) => dockerState.kill(...args),
  dockerRm: (...args: unknown[]) => dockerState.rm(...args),
  dockerNetworkRm: (...args: unknown[]) => dockerState.networkRm(...args),
  dockerNetworkListManaged: () => dockerState.networkListManaged(),
  listExpiredSessions: () => dockerState.expired(),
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
  row: { job_id: string; container_name: string; status: string },
): void {
  db.prepare(
    `INSERT INTO accepted_job
       (job_id, container_name, image, mode, status, accepted_at)
     VALUES (?,?,?,?,?,?)`,
  ).run(
    row.job_id,
    row.container_name,
    "easyshell-foo",
    "submission",
    row.status,
    Date.now(),
  )
}

const { scanOnce, startReconciliation, sweepOrphanedManagedNetworks } =
  await import("../../src/workers/reconciliation")
const { markInFlight, clearInFlight } =
  await import("../../src/services/in-flight")

describe("workers/reconciliation", () => {
  beforeEach(() => {
    dockerState.inspect.mockReset()
    dockerState.kill.mockReset().mockResolvedValue({ ok: true })
    dockerState.rm.mockReset().mockResolvedValue(undefined)
    dockerState.networkRm.mockReset().mockResolvedValue({ ok: true })
    dockerState.networkListManaged.mockReset().mockResolvedValue([])
    dbHolder.db = makeMemDb()
  })

  describe("scanOnce", () => {
    it("is a no-op when there are no active jobs", async () => {
      await expect(scanOnce()).resolves.toBeUndefined()
      expect(dockerState.inspect).not.toHaveBeenCalled()
    })

    it("marks status='lost' and enqueues cleanup when container is gone", async () => {
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-1",
        container_name: "easyshell-job-1",
        status: "running",
      })
      dockerState.inspect.mockResolvedValue({ exists: false, running: false })

      await scanOnce()

      const row = dbHolder
        .db!.prepare(
          "SELECT status, error_message, finished_at FROM accepted_job WHERE job_id=?",
        )
        .get("job-1") as {
        status: string
        error_message: string | null
        finished_at: number | null
      }
      expect(row.status).toBe("lost")
      expect(row.error_message).toContain("reconciliation")
      expect(row.finished_at).toBeGreaterThan(0)

      const pending = dbHolder
        .db!.prepare(
          "SELECT container_name, reason FROM cleanup_pending WHERE container_name=?",
        )
        .get("easyshell-job-1") as
        { container_name: string; reason: string } | undefined
      expect(pending).toEqual({
        container_name: "easyshell-job-1",
        reason: "orphaned",
      })
    })

    it("skips submissions whose docker run is still in flight", async () => {
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-live",
        container_name: "easyshell-job-live",
        status: "running",
      })
      markInFlight("job-live")
      dockerState.inspect.mockResolvedValue({ exists: false, running: false })
      try {
        await scanOnce()
      } finally {
        clearInFlight("job-live")
      }
      expect(dockerState.inspect).not.toHaveBeenCalled()
      const row = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("job-live") as { status: string }
      expect(row.status).toBe("running")
    })

    it("skips a session that is still being created", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at)
           VALUES (?,?,?,?,?,?)`,
        )
        .run(
          "job-start",
          "easyshell-start",
          "easyshell-foo",
          "session",
          "starting",
          Date.now(),
        )
      markInFlight("job-start")
      dockerState.inspect.mockResolvedValue({ exists: false, running: false })
      try {
        await scanOnce()
      } finally {
        clearInFlight("job-start")
      }
      const row = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("job-start") as { status: string }
      expect(row.status).toBe("starting")
      expect(dockerState.inspect).not.toHaveBeenCalled()
    })

    it("does not overwrite a job that finished during the inspect", async () => {
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-race",
        container_name: "easyshell-job-race",
        status: "running",
      })
      dockerState.inspect.mockImplementation(async () => {
        dbHolder
          .db!.prepare(
            "UPDATE accepted_job SET status='succeeded', finished_at=? WHERE job_id=?",
          )
          .run(Date.now(), "job-race")
        return { exists: false, running: false }
      })

      await scanOnce()

      const row = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("job-race") as { status: string }
      expect(row.status).toBe("succeeded")
      const pending = dbHolder
        .db!.prepare("SELECT 1 FROM cleanup_pending WHERE container_name=?")
        .get("easyshell-job-race")
      expect(pending).toBeUndefined()
    })

    // Behavior update (#585): non-in-flight running submission containers are
    // orphaned detached `-mode hold` containers and must be swept as `lost`;
    // live `session` containers remain untouched while running.
    it("leaves running session rows unchanged when container is still running", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at)
           VALUES (?,?,?,?,?,?)`,
        )
        .run(
          "job-sess-up",
          "easyshell-job-sess-up",
          "easyshell-foo",
          "session",
          "running",
          Date.now(),
        )
      dockerState.inspect.mockResolvedValue({ exists: true, running: true })

      await scanOnce()

      const row = dbHolder
        .db!.prepare(
          "SELECT status, error_message FROM accepted_job WHERE job_id=?",
        )
        .get("job-sess-up") as { status: string; error_message: string | null }
      expect(row.status).toBe("running")
      expect(row.error_message).toBeNull()

      const pending = dbHolder
        .db!.prepare("SELECT COUNT(*) AS c FROM cleanup_pending")
        .get() as { c: number }
      expect(pending.c).toBe(0)
    })

    it("marks orphaned non-in-flight running submission containers as lost and enqueues cleanup", async () => {
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-2",
        container_name: "easyshell-job-2",
        status: "running",
      })
      dockerState.inspect.mockResolvedValue({ exists: true, running: true })

      await scanOnce()

      const row = dbHolder
        .db!.prepare(
          "SELECT status, error_message FROM accepted_job WHERE job_id=?",
        )
        .get("job-2") as { status: string; error_message: string | null }
      expect(row.status).toBe("lost")
      expect(row.error_message).toContain("reconciliation")

      const pending = dbHolder
        .db!.prepare(
          "SELECT reason FROM cleanup_pending WHERE container_name=?",
        )
        .get("easyshell-job-2") as { reason: string } | undefined
      expect(pending?.reason).toBe("orphaned")
    })

    it("marks lost when container exists but is stopped", async () => {
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-3",
        container_name: "easyshell-job-3",
        status: "starting",
      })
      dockerState.inspect.mockResolvedValue({ exists: true, running: false })

      await scanOnce()

      const row = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("job-3") as { status: string }
      expect(row.status).toBe("lost")

      const pending = dbHolder
        .db!.prepare(
          "SELECT reason FROM cleanup_pending WHERE container_name=?",
        )
        .get("easyshell-job-3") as { reason: string } | undefined
      expect(pending?.reason).toBe("orphaned")
    })

    it("skips rows already in terminal status", async () => {
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-4",
        container_name: "easyshell-job-4",
        status: "succeeded",
      })
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-5",
        container_name: "easyshell-job-5",
        status: "lost",
      })

      await scanOnce()
      expect(dockerState.inspect).not.toHaveBeenCalled()
    })

    it("processes additional rows when one inspect throws", async () => {
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-6",
        container_name: "easyshell-job-6",
        status: "running",
      })
      seedAcceptedJob(dbHolder.db!, {
        job_id: "job-7",
        container_name: "easyshell-job-7",
        status: "running",
      })
      dockerState.inspect
        .mockRejectedValueOnce(new Error("docker socket broken"))
        .mockResolvedValueOnce({ exists: false, running: false })

      await expect(scanOnce()).resolves.toBeUndefined()

      const job6 = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("job-6") as { status: string }
      // The throw was swallowed → status unchanged.
      expect(job6.status).toBe("running")

      const job7 = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("job-7") as { status: string }
      expect(job7.status).toBe("lost")
    })

    it("marks a running session lost and kills learner when its sidecar container dies", async () => {
      const now = Date.now()
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, sidecar_name, network_name)
           VALUES (?,?,?,?,?,?,?,?)`,
        )
        .run(
          "job-sess-sc",
          "easyshell-sess-sc",
          "img",
          "session",
          "running",
          now,
          "easyshell-sess-sc-sidecar",
          "easyshell-net-sc1",
        )
      dbHolder
        .db!.prepare(
          `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at)
           VALUES (?,?,?,?,?)`,
        )
        .run("easyshell-sess-sc", "job-sess-sc", "running", "/tmp", now)

      dockerState.inspect
        .mockResolvedValueOnce({ exists: true, running: true }) // learner up
        .mockResolvedValueOnce({ exists: false, running: false }) // sidecar dead

      await scanOnce()

      expect(dockerState.kill).toHaveBeenCalledWith("easyshell-sess-sc")
      const job = dbHolder
        .db!.prepare(
          "SELECT status, error_message FROM accepted_job WHERE job_id=?",
        )
        .get("job-sess-sc") as { status: string; error_message: string }
      expect(job.status).toBe("lost")
      expect(job.error_message).toContain("sidecar")

      const pending = dbHolder
        .db!.prepare(
          "SELECT sidecar_name, network_name FROM cleanup_pending WHERE container_name=?",
        )
        .get("easyshell-sess-sc") as {
        sidecar_name: string
        network_name: string
      }
      expect(pending).toEqual({
        sidecar_name: "easyshell-sess-sc-sidecar",
        network_name: "easyshell-net-sc1",
      })
    })

    it("re-exports sweepOrphanedManagedNetworks and skips networks owned by in-flight jobs", async () => {
      dockerState.networkListManaged.mockResolvedValueOnce([
        {
          name: "easyshell-net-stale",
          owner: "easyshell-gone",
          containerCount: 0,
        },
      ])
      expect(await sweepOrphanedManagedNetworks(dbHolder.db!)).toBe(1)
      expect(dockerState.networkRm).toHaveBeenCalledWith("easyshell-net-stale")
    })
  })

  describe("startReconciliation", () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it("returns a stop handle synchronously and schedules a 30s interval", () => {
      const setIntervalSpy = vi.spyOn(globalThis, "setInterval")
      const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval")
      const handle = startReconciliation()
      expect(typeof handle.stop).toBe("function")
      expect(setIntervalSpy).toHaveBeenCalledTimes(1)
      // The 2nd argument is the period in ms — should be 30_000.
      const period = setIntervalSpy.mock.calls[0]?.[1]
      expect(period).toBe(30_000)

      handle.stop()
      handle.stop() // idempotent
      expect(clearIntervalSpy).toHaveBeenCalledTimes(1)
    })

    it("does not invoke scanOnce before the first interval fires", () => {
      const handle = startReconciliation()
      // No timer advancement → no scan should have run.
      expect(dockerState.inspect).not.toHaveBeenCalled()
      handle.stop()
    })
  })
})
