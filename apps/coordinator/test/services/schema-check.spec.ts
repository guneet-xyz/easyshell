import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────
const { envState, loggerMock, dbExecuteMock } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://easyshell:supersecret@db:5432/easyshell",
    WEBSITE_TOKEN: "test-token",
    COORDINATOR_PORT: 4100,
    MAX_ATTEMPTS: 3,
    MAX_IN_FLIGHT_DISPATCHES: 16,
    STARTUP_PROBE_TIMEOUT_MS: 15_000,
    SKIP_STARTUP_PROBES: false,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    COORDINATOR_SECRET_KEY: undefined,
  },
  loggerMock: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  },
  dbExecuteMock: vi.fn(),
}))

vi.mock("../../src/env", () => ({ env: envState }))
vi.mock("@easyshell/logger", () => ({
  createLogger: () => loggerMock,
}))
vi.mock("../../src/db", () => ({
  db: {
    execute: dbExecuteMock,
  },
}))

// ── Import the SUT after mocks are registered ─────────────────────────────
const {
  assertMigrationsApplied,
  redactUrl,
  sanitizeErrorMessage,
  StartupProbeError,
} = await import("../../src/services/schema-check")

function makeFakeClock() {
  let time = 0
  const sleeps: number[] = []
  return {
    now: () => time,
    sleep: async (ms: number) => {
      sleeps.push(ms)
      time += ms
    },
    sleeps,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  envState.DATABASE_URL = "postgres://easyshell:supersecret@db:5432/easyshell"
  envState.STARTUP_PROBE_TIMEOUT_MS = 15_000
  envState.SKIP_STARTUP_PROBES = false
})

describe("coordinator schema-check URL & error redaction", () => {
  it("redacts credentials from DATABASE_URL and error messages", () => {
    expect(
      redactUrl("postgres://easyshell:supersecret@db:5432/easyshell?ssl=1"),
    ).toBe("postgres://db:5432/easyshell")
    expect(redactUrl("bad-url")).toBe("[redacted-url]")
    expect(
      sanitizeErrorMessage(
        new Error("failed postgres://user:pass@db:5432/easyshell"),
      ),
    ).toBe("failed postgres://[redacted]@db:5432/easyshell")
  })
})

describe("assertMigrationsApplied", () => {
  it("succeeds when PostgreSQL is reachable and required migrations/grants are present", async () => {
    const clock = makeFakeClock()
    const execute = vi
      .fn()
      .mockResolvedValueOnce([{ "?column?": 1 }]) // SELECT 1
      .mockResolvedValueOnce([{ oid: "easyshell_runner" }]) // to_regclass
      .mockResolvedValueOnce([{ "?column?": 1 }]) // pg_attribute
      .mockResolvedValueOnce([]) // SELECT * LIMIT 0

    await expect(
      assertMigrationsApplied({
        execute,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).resolves.toBeUndefined()

    expect(execute).toHaveBeenCalledTimes(4)
    expect(clock.sleeps).toEqual([])
    expect(loggerMock.fatal).not.toHaveBeenCalled()
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({
        dependency: "postgres",
        database_url: "postgres://db:5432/easyshell",
        attempts: 1,
      }),
      "coordinator.boot.schema-ok",
    )
    expect(JSON.stringify(loggerMock.info.mock.calls)).not.toContain(
      "supersecret",
    )
  })

  it("retries transient DB startup errors and succeeds once Postgres accepts queries", async () => {
    const clock = makeFakeClock()
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
      .mockRejectedValueOnce(
        Object.assign(new Error("the database system is starting up"), {
          code: "57P03",
        }),
      )
      .mockResolvedValueOnce([{ "?column?": 1 }]) // SELECT 1 succeeds on 3rd try
      .mockResolvedValueOnce([{ oid: "easyshell_runner" }])
      .mockResolvedValueOnce([{ "?column?": 1 }])
      .mockResolvedValueOnce([])

    await expect(
      assertMigrationsApplied({
        timeoutMs: 5_000,
        retryIntervalMs: 500,
        execute,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).resolves.toBeUndefined()

    expect(execute).toHaveBeenCalledTimes(6)
    expect(clock.sleeps).toEqual([500, 500])
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 3 }),
      "coordinator.boot.schema-ok",
    )
  })

  it("fails fast with redacted logs when PostgreSQL remains unreachable after timeout", async () => {
    const clock = makeFakeClock()
    const execute = vi
      .fn()
      .mockRejectedValue(
        new Error(
          "connect ECONNREFUSED postgres://easyshell:supersecret@db:5432/easyshell",
        ),
      )

    let thrown: unknown
    try {
      await assertMigrationsApplied({
        timeoutMs: 1_500,
        retryIntervalMs: 500,
        execute,
        now: clock.now,
        sleep: clock.sleep,
      })
    } catch (err) {
      thrown = err
    }

    expect(thrown).toBeInstanceOf(StartupProbeError)
    expect((thrown as Error).message).not.toContain("supersecret")
    expect(execute).toHaveBeenCalledTimes(3)
    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        dependency: "postgres",
        database_url: "postgres://db:5432/easyshell",
        attempts: 3,
        timeout_ms: 1_500,
      }),
      expect.stringContaining("coordinator.boot.db-unreachable"),
    )
    expect(JSON.stringify(loggerMock.fatal.mock.calls)).not.toContain(
      "supersecret",
    )
  })

  it("fails immediately without retrying on permanent PostgreSQL auth error (28P01)", async () => {
    const clock = makeFakeClock()
    const execute = vi.fn().mockRejectedValue(
      Object.assign(new Error("password authentication failed"), {
        code: "28P01",
      }),
    )

    await expect(
      assertMigrationsApplied({
        timeoutMs: 15_000,
        retryIntervalMs: 500,
        execute,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(StartupProbeError)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(clock.sleeps).toEqual([])
    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        database_url: "postgres://db:5432/easyshell",
        attempts: 1,
      }),
      expect.stringContaining("coordinator.boot.db-unreachable"),
    )
  })

  it("fails immediately without retrying on Drizzle-wrapped permanent PostgreSQL auth error (cause.code=28P01)", async () => {
    const clock = makeFakeClock()
    const pgCause = Object.assign(new Error("password authentication failed"), {
      code: "28P01",
    })
    const drizzleErr = new Error("Failed query: SELECT 1\nparams: ", {
      cause: pgCause,
    })
    const execute = vi.fn().mockRejectedValue(drizzleErr)

    await expect(
      assertMigrationsApplied({
        timeoutMs: 15_000,
        retryIntervalMs: 500,
        execute,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(/password authentication failed/)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(clock.sleeps).toEqual([])
    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        database_url: "postgres://db:5432/easyshell",
        attempts: 1,
        error: "password authentication failed",
      }),
      expect.stringContaining("coordinator.boot.db-unreachable"),
    )
  })

  it("fails fast when easyshell_runner table is missing", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([{ "?column?": 1 }])
      .mockResolvedValueOnce([{ oid: null }])

    await expect(assertMigrationsApplied({ execute })).rejects.toThrow(
      /easyshell_runner table missing/,
    )

    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({ database_url: "postgres://db:5432/easyshell" }),
      expect.stringContaining("coordinator.boot.table-missing"),
    )
  })

  it("fails fast when easyshell_runner.revoked_at migration column is missing", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([{ "?column?": 1 }])
      .mockResolvedValueOnce([{ oid: "easyshell_runner" }])
      .mockResolvedValueOnce([])

    await expect(assertMigrationsApplied({ execute })).rejects.toThrow(
      /revoked_at migration missing/,
    )

    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({ database_url: "postgres://db:5432/easyshell" }),
      expect.stringContaining("coordinator.boot.migration-missing"),
    )
  })

  it("fails fast when coordinator DB user lacks SELECT grant on easyshell_runner", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([{ "?column?": 1 }])
      .mockResolvedValueOnce([{ oid: "easyshell_runner" }])
      .mockResolvedValueOnce([{ "?column?": 1 }])
      .mockRejectedValueOnce(
        new Error("permission denied for table easyshell_runner"),
      )

    await expect(assertMigrationsApplied({ execute })).rejects.toThrow(
      /SELECT grant probe failed/,
    )

    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        database_url: "postgres://db:5432/easyshell",
        error: "permission denied for table easyshell_runner",
      }),
      expect.stringContaining("coordinator.boot.schema-probe-failed"),
    )
  })

  it("skips probes and emits a warning when SKIP_STARTUP_PROBES is true", async () => {
    envState.SKIP_STARTUP_PROBES = true
    const execute = vi.fn()

    await expect(assertMigrationsApplied({ execute })).resolves.toBeUndefined()

    expect(execute).not.toHaveBeenCalled()
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.stringContaining("coordinator.boot.startup-probes-skipped"),
    )
  })
})
