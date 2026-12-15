// Session lifecycle: ending a session releases capacity exactly once, expired
// session containers are reaped, and finished working directories are drained
// during normal operation (not only at boot).
import fs from "node:fs"
import Database from "better-sqlite3"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"

const { WORKING_DIR, dockerState, dbHolder, capacity } = vi.hoisted(() => ({
  WORKING_DIR: `/tmp/easyshell-test-session-expiry-${process.pid}`,
  dockerState: {
    kill: vi.fn(),
    rm: vi.fn(),
    networkRm: vi.fn(),
    networkListManaged: vi.fn(),
    expired: vi.fn(),
  },
  dbHolder: { db: null as Database.Database | null },
  capacity: { decrementSession: vi.fn() },
}))

vi.mock("../../src/env", () => ({
  env: {
    WORKING_DIR,
    RUNNER_DB_PATH: ":memory:",
    SESSION_IDLE_TIMEOUT_MS: 15 * 60 * 1000,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}))

vi.mock("../../src/docker/cli", () => ({
  dockerKill: (...args: unknown[]) => dockerState.kill(...args),
  dockerRm: (...args: unknown[]) => dockerState.rm(...args),
  dockerNetworkRm: (...args: unknown[]) => dockerState.networkRm(...args),
  dockerNetworkListManaged: () => dockerState.networkListManaged(),
  dockerInspect: vi.fn(),
  listExpiredSessions: () => dockerState.expired(),
}))

vi.mock("../../src/db/sqlite", () => ({
  getDb: () => {
    if (!dbHolder.db) throw new Error("test db not initialized")
    return dbHolder.db
  },
}))

vi.mock("../../src/services/capacity", () => ({
  decrementSession: () => capacity.decrementSession(),
}))

const { endSession } = await import("../../src/services/session-lifecycle")
const { markInFlight, clearInFlight } =
  await import("../../src/services/in-flight")
const { reapExpiredSessions, reapIdleSessions } =
  await import("../../src/workers/reconciliation")
const { drainCleanupQueue } = await import("../../src/workers/recovery")

function seedSession(
  db: Database.Database,
  name: string,
  opts: {
    createdAt?: number
    lastExecAt?: number | null
    status?: string
    dockerState?: string
  } = {},
): void {
  const createdAt = opts.createdAt ?? Date.now()
  const status = opts.status ?? "running"
  const dockerState = opts.dockerState ?? "running"
  db.prepare(
    "INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)",
  ).run(
    `session-${name}`,
    name,
    "easyshell-foo-1",
    "session",
    status,
    createdAt,
  )
  db.prepare(
    "INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at) VALUES (?,?,?,?,?)",
  ).run(
    name,
    `session-${name}`,
    dockerState,
    `${WORKING_DIR}/sessions/${name}`,
    createdAt,
  )
  db.prepare(
    "INSERT INTO terminal_session (container_name, job_id, socket_path, created_at, last_exec_at) VALUES (?,?,?,?,?)",
  ).run(
    name,
    `session-${name}`,
    `${WORKING_DIR}/sessions/${name}/main.sock`,
    createdAt,
    opts.lastExecAt ?? null,
  )
}

afterAll(() => fs.rmSync(WORKING_DIR, { recursive: true, force: true }))

describe("session lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dbHolder.db = new Database(":memory:")
    dbHolder.db.pragma("foreign_keys = ON")
    migrate(dbHolder.db)
  })

  it("releases the capacity slot only on the first end", () => {
    const db = dbHolder.db!
    seedSession(db, "sess-a")
    expect(endSession(db, "sess-a", "cancelled", "cancelled")).toBe(true)
    expect(endSession(db, "sess-a", "cancelled", "cancelled")).toBe(false)
    expect(endSession(db, "sess-a", "lost", "orphaned")).toBe(false)
    expect(capacity.decrementSession).toHaveBeenCalledTimes(1)
    const job = db
      .prepare("SELECT status FROM accepted_job WHERE container_name='sess-a'")
      .get() as { status: string }
    expect(job.status).toBe("cancelled")
    const pending = db
      .prepare(
        "SELECT reason FROM cleanup_pending WHERE container_name='sess-a'",
      )
      .get()
    expect(pending).toEqual({ reason: "cancelled" })
  })

  it("does not release a slot for a session that never started", () => {
    const db = dbHolder.db!
    seedSession(db, "sess-starting")
    db.prepare(
      "UPDATE container SET docker_state='starting' WHERE container_name='sess-starting'",
    ).run()
    expect(endSession(db, "sess-starting", "cancelled", "cancelled")).toBe(true)
    expect(capacity.decrementSession).not.toHaveBeenCalled()
  })

  it("reaps expired session containers and kills associated sidecars", async () => {
    const db = dbHolder.db!
    seedSession(db, "sess-old")
    db.prepare(
      "UPDATE accepted_job SET sidecar_name=?, network_name=? WHERE container_name=?",
    ).run("sess-old-sidecar", "easyshell-net-old", "sess-old")
    seedSession(db, "sess-new")
    dockerState.expired.mockResolvedValue(["sess-old"])
    dockerState.kill.mockResolvedValue({ ok: true })

    await reapExpiredSessions()

    expect(dockerState.kill).toHaveBeenCalledWith("sess-old")
    expect(dockerState.kill).toHaveBeenCalledWith("sess-old-sidecar")
    expect(capacity.decrementSession).toHaveBeenCalledTimes(1)
    const pending = db
      .prepare(
        "SELECT sidecar_name, network_name FROM cleanup_pending WHERE container_name='sess-old'",
      )
      .get()
    expect(pending).toEqual({
      sidecar_name: "sess-old-sidecar",
      network_name: "easyshell-net-old",
    })
    const states = db
      .prepare("SELECT container_name, docker_state FROM container ORDER BY 1")
      .all()
    expect(states).toEqual([
      { container_name: "sess-new", docker_state: "running" },
      { container_name: "sess-old", docker_state: "removed" },
    ])
  })

  it("drains finished working directories", async () => {
    const db = dbHolder.db!
    seedSession(db, "sess-done")
    const dir = `${WORKING_DIR}/sessions/sess-done`
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(`${dir}/leftover`, "x")
    endSession(db, "sess-done", "cancelled", "cancelled")

    await drainCleanupQueue(db)

    expect(dockerState.rm).toHaveBeenCalledWith("sess-done")
    expect(fs.existsSync(dir)).toBe(false)
    expect(
      db.prepare("SELECT count(*) AS n FROM cleanup_pending").get(),
    ).toEqual({ n: 0 })
  })

  describe("reapIdleSessions", () => {
    const NOW = 1_700_000_000_000
    const IDLE_MS = 15 * 60 * 1000

    it("reaps sessions whose last_exec_at is older than SESSION_IDLE_TIMEOUT_MS", async () => {
      const db = dbHolder.db!
      seedSession(db, "sess-idle-exec", {
        createdAt: NOW - 40 * 60 * 1000,
        lastExecAt: NOW - IDLE_MS - 1_000,
      })
      seedSession(db, "sess-active-exec", {
        createdAt: NOW - 40 * 60 * 1000,
        lastExecAt: NOW - 5 * 60 * 1000,
      })
      dockerState.kill.mockResolvedValue({ ok: true })

      const reaped = await reapIdleSessions(NOW)

      expect(reaped).toBe(1)
      expect(dockerState.kill).toHaveBeenCalledExactlyOnceWith("sess-idle-exec")
      expect(capacity.decrementSession).toHaveBeenCalledTimes(1)

      const idleJob = db
        .prepare(
          "SELECT status, error_message, push_acked FROM accepted_job WHERE container_name='sess-idle-exec'",
        )
        .get() as {
        status: string
        error_message: string | null
        push_acked: number
      }
      expect(idleJob).toEqual({
        status: "cancelled",
        error_message: "session reaped due to inactivity",
        push_acked: 0,
      })

      const activeJob = db
        .prepare(
          "SELECT status FROM accepted_job WHERE container_name='sess-active-exec'",
        )
        .get() as { status: string }
      expect(activeJob.status).toBe("running")

      const pending = db
        .prepare(
          "SELECT reason FROM cleanup_pending WHERE container_name='sess-idle-exec'",
        )
        .get()
      expect(pending).toEqual({ reason: "cancelled" })
    })

    it("falls back to created_at when no command has ever run (last_exec_at is null)", async () => {
      const db = dbHolder.db!
      seedSession(db, "sess-never-used-old", {
        createdAt: NOW - IDLE_MS,
        lastExecAt: null,
      })
      seedSession(db, "sess-never-used-fresh", {
        createdAt: NOW - IDLE_MS + 60_000,
        lastExecAt: null,
      })
      dockerState.kill.mockResolvedValue({ ok: true })

      const reaped = await reapIdleSessions(NOW)

      expect(reaped).toBe(1)
      expect(dockerState.kill).toHaveBeenCalledExactlyOnceWith(
        "sess-never-used-old",
      )
      expect(capacity.decrementSession).toHaveBeenCalledTimes(1)
    })

    it("skips starting and in-flight sessions even if created_at is old", async () => {
      const db = dbHolder.db!
      seedSession(db, "sess-starting", {
        createdAt: NOW - IDLE_MS - 60_000,
        status: "starting",
        dockerState: "starting",
      })
      seedSession(db, "sess-inflight", {
        createdAt: NOW - IDLE_MS - 60_000,
      })
      markInFlight("session-sess-inflight")
      try {
        const reaped = await reapIdleSessions(NOW)
        expect(reaped).toBe(0)
        expect(dockerState.kill).not.toHaveBeenCalled()
        expect(capacity.decrementSession).not.toHaveBeenCalled()
      } finally {
        clearInFlight("session-sess-inflight")
      }
    })

    it("continues reaping remaining idle sessions if dockerKill throws for one", async () => {
      const db = dbHolder.db!
      seedSession(db, "sess-bad", { createdAt: NOW - IDLE_MS - 10_000 })
      seedSession(db, "sess-good", { createdAt: NOW - IDLE_MS - 10_000 })
      dockerState.kill
        .mockRejectedValueOnce(new Error("docker daemon hiccup"))
        .mockResolvedValueOnce({ ok: true })

      const reaped = await reapIdleSessions(NOW)

      expect(reaped).toBe(1)
      expect(dockerState.kill).toHaveBeenCalledTimes(2)
      expect(capacity.decrementSession).toHaveBeenCalledTimes(1)
    })
  })
})
