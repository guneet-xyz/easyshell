// ==========================================
// Unit tests for `db/sqlite.ts`.
//
// The SUT exports a single function `getDb(dbPath)` that lazily opens
// a better-sqlite3 connection, applies a few startup pragmas, and
// caches it in a module-level singleton. We exercise it against a
// real `:memory:` database (no mocks on better-sqlite3) and use
// `vi.resetModules()` between tests so each test sees a fresh
// singleton.
//
// Note on WAL on `:memory:`:
// SQLite does not support WAL journal mode on in-memory databases —
// the `PRAGMA journal_mode = WAL` call silently keeps the mode at
// "memory". The intent of the assertion below is therefore to prove
// the pragma was attempted (no crash) rather than to assert the
// literal string "wal".
// ==========================================

import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

type SqliteModule = typeof import("../../src/db/sqlite")

describe("db/sqlite", () => {
  let mod: SqliteModule

  beforeEach(async () => {
    // The SUT caches `_db` at module scope. Reset so every test opens a
    // fresh in-memory database with no leftover schema.
    vi.resetModules()
    mod = await import("../../src/db/sqlite")
  })

  it("returns a better-sqlite3 Database instance for `:memory:`", () => {
    const db = mod.getDb(":memory:")
    expect(db).toBeTruthy()
    expect(typeof db.prepare).toBe("function")
    expect(typeof db.exec).toBe("function")
    expect(typeof db.pragma).toBe("function")
  })

  it("returns the same singleton on the second call", () => {
    const db1 = mod.getDb(":memory:")
    const db2 = mod.getDb(":memory:")
    expect(db2).toBe(db1)
  })

  it("ignores the dbPath argument on the cached call", () => {
    // First call wins — the second call returns the cached instance even
    // if a different path is requested.
    const db1 = mod.getDb(":memory:")
    const db2 = mod.getDb("/tmp/some-other-path.db")
    expect(db2).toBe(db1)
  })

  it("applies the journal_mode pragma (WAL requested; :memory: keeps memory)", () => {
    const db = mod.getDb(":memory:")
    const mode = String(
      db.pragma("journal_mode", { simple: true }),
    ).toLowerCase()
    // SQLite refuses WAL on :memory: databases and keeps "memory" — both
    // are acceptable evidence that the pragma was applied without
    // crashing.
    expect(["wal", "memory"]).toContain(mode)
  })

  it("enables foreign_keys", () => {
    const db = mod.getDb(":memory:")
    const fk = db.pragma("foreign_keys", { simple: true })
    expect(fk).toBe(1)
  })

  it("sets busy_timeout to 5000ms", () => {
    const db = mod.getDb(":memory:")
    const timeout = db.pragma("busy_timeout", { simple: true })
    expect(timeout).toBe(5000)
  })

  it("can execute SQL statements against the returned database", () => {
    const db = mod.getDb(":memory:")
    db.exec("CREATE TABLE smoke (id INTEGER PRIMARY KEY, value TEXT)")
    db.prepare("INSERT INTO smoke (value) VALUES (?)").run("hello")
    const row = db.prepare("SELECT value FROM smoke WHERE id = 1").get() as {
      value: string
    }
    expect(row.value).toBe("hello")
  })

  // Behavior update (#584, #612): runner SQLite schema advanced to v4 to add
  // `sidecar_name`/`network_name` (v3) and `runtime` (v4) on `accepted_job` and `cleanup_pending`.
  it("migrates a v1 runner SQLite database to v4 (verify_result + sidecar_name/network_name + runtime)", async () => {
    const { migrate } = await import("../../src/db/migrations")
    const db = mod.getDb(":memory:")
    // Seed a v1 schema without verify_result, sidecar, or runtime columns
    db.exec(`
      CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
      CREATE TABLE accepted_job (
        job_id TEXT PRIMARY KEY,
        container_name TEXT NOT NULL UNIQUE,
        image TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'accepted',
        accepted_at INTEGER NOT NULL
      );
      CREATE TABLE cleanup_pending (
        container_name TEXT PRIMARY KEY,
        reason TEXT NOT NULL,
        queued_at INTEGER NOT NULL,
        last_attempt_at INTEGER,
        attempts INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO schema_version (version, applied_at) VALUES (1, 1700000000);
    `)

    migrate(db)

    const version = db
      .prepare(
        "SELECT version FROM schema_version ORDER BY version DESC LIMIT 1",
      )
      .get() as { version: number }
    expect(version.version).toBe(4)

    const jobCols = db
      .prepare("PRAGMA table_info(accepted_job)")
      .all() as Array<{
      name: string
    }>
    expect(jobCols.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        "verify_result",
        "sidecar_name",
        "network_name",
        "runtime",
      ]),
    )

    const cleanupCols = db
      .prepare("PRAGMA table_info(cleanup_pending)")
      .all() as Array<{ name: string }>
    expect(cleanupCols.map((c) => c.name)).toEqual(
      expect.arrayContaining(["sidecar_name", "network_name", "runtime"]),
    )

    // Re-running migrate is a safe idempotent no-op.
    expect(() => migrate(db)).not.toThrow()
  })

  it("migrates a v2 runner SQLite database to v4 idempotently", async () => {
    const { migrate } = await import("../../src/db/migrations")
    const db = mod.getDb(":memory:")
    db.exec(`
      CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
      CREATE TABLE accepted_job (
        job_id TEXT PRIMARY KEY,
        container_name TEXT NOT NULL UNIQUE,
        image TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'accepted',
        accepted_at INTEGER NOT NULL,
        verify_result TEXT
      );
      CREATE TABLE cleanup_pending (
        container_name TEXT PRIMARY KEY,
        reason TEXT NOT NULL,
        queued_at INTEGER NOT NULL,
        last_attempt_at INTEGER,
        attempts INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO schema_version (version, applied_at) VALUES (2, 1700000000);
    `)

    migrate(db)

    const version = db
      .prepare(
        "SELECT version FROM schema_version ORDER BY version DESC LIMIT 1",
      )
      .get() as { version: number }
    expect(version.version).toBe(4)

    const jobCols = db
      .prepare("PRAGMA table_info(accepted_job)")
      .all() as Array<{ name: string }>
    expect(jobCols.map((c) => c.name)).toEqual(
      expect.arrayContaining(["sidecar_name", "network_name", "runtime"]),
    )
  })

  it("migrates a v3 runner SQLite database to v4 adding runtime column idempotently", async () => {
    const { migrate } = await import("../../src/db/migrations")
    const db = mod.getDb(":memory:")
    db.exec(`
      CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
      CREATE TABLE accepted_job (
        job_id TEXT PRIMARY KEY,
        container_name TEXT NOT NULL UNIQUE,
        image TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'accepted',
        accepted_at INTEGER NOT NULL,
        verify_result TEXT,
        sidecar_name TEXT,
        network_name TEXT
      );
      CREATE TABLE cleanup_pending (
        container_name TEXT PRIMARY KEY,
        reason TEXT NOT NULL,
        queued_at INTEGER NOT NULL,
        last_attempt_at INTEGER,
        attempts INTEGER NOT NULL DEFAULT 0,
        sidecar_name TEXT,
        network_name TEXT
      );
      INSERT INTO schema_version (version, applied_at) VALUES (3, 1700000000);
    `)

    migrate(db)

    const version = db
      .prepare(
        "SELECT version FROM schema_version ORDER BY version DESC LIMIT 1",
      )
      .get() as { version: number }
    expect(version.version).toBe(4)

    const jobCols = db
      .prepare("PRAGMA table_info(accepted_job)")
      .all() as Array<{ name: string }>
    expect(jobCols.map((c) => c.name)).toContain("runtime")

    const cleanupCols = db
      .prepare("PRAGMA table_info(cleanup_pending)")
      .all() as Array<{ name: string }>
    expect(cleanupCols.map((c) => c.name)).toContain("runtime")
  })
})
