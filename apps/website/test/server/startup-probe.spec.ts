import { describe, expect, it, vi } from "vitest"

import {
  buildCoordinatorHealthUrl,
  DEFAULT_STARTUP_PROBE_TIMEOUT_MS,
  MAX_STARTUP_PROBE_TIMEOUT_MS,
  parseSkipStartupProbes,
  parseStartupProbeTimeoutMs,
  redactUrl,
  runWebsiteStartupProbes,
  sanitizeErrorMessage,
  StartupProbeError,
} from "@/server/startup-probe"

function makeOkHealthResponse(): Response {
  return new Response(
    JSON.stringify({ result: { data: { ok: true, version: "0.1.0" } } }),
    { status: 200, headers: { "content-type": "application/json" } },
  )
}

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

describe("website startup-probe helpers", () => {
  it("parses STARTUP_PROBE_TIMEOUT_MS and SKIP_STARTUP_PROBES safely", () => {
    expect(parseStartupProbeTimeoutMs(undefined)).toBe(
      DEFAULT_STARTUP_PROBE_TIMEOUT_MS,
    )
    expect(parseStartupProbeTimeoutMs("")).toBe(
      DEFAULT_STARTUP_PROBE_TIMEOUT_MS,
    )
    expect(parseStartupProbeTimeoutMs("0")).toBe(
      DEFAULT_STARTUP_PROBE_TIMEOUT_MS,
    )
    expect(parseStartupProbeTimeoutMs("-100")).toBe(
      DEFAULT_STARTUP_PROBE_TIMEOUT_MS,
    )
    expect(parseStartupProbeTimeoutMs("abc")).toBe(
      DEFAULT_STARTUP_PROBE_TIMEOUT_MS,
    )
    expect(parseStartupProbeTimeoutMs("5000")).toBe(5_000)
    expect(parseStartupProbeTimeoutMs("9999999")).toBe(
      MAX_STARTUP_PROBE_TIMEOUT_MS,
    )

    expect(parseSkipStartupProbes(undefined)).toBe(false)
    expect(parseSkipStartupProbes("false")).toBe(false)
    expect(parseSkipStartupProbes("0")).toBe(false)
    expect(parseSkipStartupProbes("true")).toBe(true)
    expect(parseSkipStartupProbes("TRUE")).toBe(true)
    expect(parseSkipStartupProbes("1")).toBe(true)
  })

  it("redacts credentials from URLs and embedded URLs in error messages", () => {
    expect(
      redactUrl(
        "postgres://easyshell:top-secret-pw@db:5432/easyshell?sslmode=require",
      ),
    ).toBe("postgres://db:5432/easyshell")
    expect(redactUrl("http://user:pass@coordinator:4100/")).toBe(
      "http://coordinator:4100",
    )
    expect(redactUrl(":::invalid:::")).toBe("[redacted-url]")
    expect(
      sanitizeErrorMessage(
        new Error(
          "Connection failed to postgres://easyshell:top-secret-pw@db:5432/easyshell",
        ),
      ),
    ).toBe("Connection failed to postgres://[redacted]@db:5432/easyshell")
  })

  it("builds Coordinator health URL and rejects non-http protocols", () => {
    expect(buildCoordinatorHealthUrl("http://coordinator:4100")).toBe(
      "http://coordinator:4100/health.ping?input=%7B%7D",
    )
    expect(buildCoordinatorHealthUrl("https://coordinator:4100/sub/")).toBe(
      "https://coordinator:4100/sub/health.ping?input=%7B%7D",
    )
    expect(() => buildCoordinatorHealthUrl("ftp://coordinator:4100")).toThrow()
  })
})

describe("runWebsiteStartupProbes", () => {
  it("succeeds immediately when PostgreSQL and Coordinator are both reachable", async () => {
    const clock = makeFakeClock()
    const queryPostgres = vi.fn().mockResolvedValue(undefined)
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())
    const logInfo = vi.fn()
    const logError = vi.fn()

    await expect(
      runWebsiteStartupProbes({
        skip: false,
        databaseUrl: "postgres://easyshell:supersecret@db:5432/easyshell",
        coordinatorUrl: "http://coordinator:4100",
        queryPostgres,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
        logInfo,
        logError,
      }),
    ).resolves.toBeUndefined()

    expect(queryPostgres).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(clock.sleeps).toEqual([])
    expect(logError).not.toHaveBeenCalled()
    expect(logInfo).toHaveBeenCalledWith(
      expect.stringContaining("postgres://db:5432/easyshell"),
    )
    // Must never leak password into info logs either
    expect(JSON.stringify(logInfo.mock.calls)).not.toContain("supersecret")
  })

  it("retries transient DB and Coordinator failures and succeeds when they recover", async () => {
    const clock = makeFakeClock()
    const queryPostgres = vi
      .fn()
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
      .mockRejectedValueOnce(
        Object.assign(new Error("the database system is starting up"), {
          code: "57P03",
        }),
      )
      .mockResolvedValue(undefined)
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
      .mockResolvedValueOnce(new Response("starting", { status: 503 }))
      .mockResolvedValue(makeOkHealthResponse())
    const logInfo = vi.fn()
    const logError = vi.fn()

    await expect(
      runWebsiteStartupProbes({
        skip: false,
        timeoutMs: 5_000,
        retryIntervalMs: 500,
        databaseUrl: "postgres://easyshell:pw@db:5432/easyshell",
        coordinatorUrl: "http://coordinator:4100",
        queryPostgres,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
        logInfo,
        logError,
      }),
    ).resolves.toBeUndefined()

    expect(queryPostgres).toHaveBeenCalledTimes(3)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(logError).not.toHaveBeenCalled()
  })

  it("fails fast without leaking DB password when PostgreSQL is unreachable", async () => {
    const clock = makeFakeClock()
    const secret = "ultra-secret-db-password-999"
    const queryPostgres = vi
      .fn()
      .mockRejectedValue(
        new Error(
          `connect ECONNREFUSED postgres://easyshell:${secret}@db:5432/easyshell`,
        ),
      )
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())
    const logInfo = vi.fn()
    const logError = vi.fn()

    let thrown: unknown
    try {
      await runWebsiteStartupProbes({
        skip: false,
        timeoutMs: 1_500,
        retryIntervalMs: 500,
        databaseUrl: `postgres://easyshell:${secret}@db:5432/easyshell`,
        coordinatorUrl: "http://coordinator:4100",
        queryPostgres,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
        logInfo,
        logError,
      })
    } catch (err) {
      thrown = err
    }

    expect(thrown).toBeInstanceOf(StartupProbeError)
    expect((thrown as Error).message).not.toContain(secret)
    expect(queryPostgres).toHaveBeenCalledTimes(3)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining("PostgreSQL (postgres://db:5432/easyshell)"),
    )
    expect(JSON.stringify(logError.mock.calls)).not.toContain(secret)
    expect(JSON.stringify(logInfo.mock.calls)).not.toContain(secret)
  })

  it("fails immediately without retrying on permanent PostgreSQL auth error (28P01)", async () => {
    const clock = makeFakeClock()
    const queryPostgres = vi.fn().mockRejectedValue(
      Object.assign(
        new Error('password authentication failed for user "easyshell"'),
        {
          code: "28P01",
        },
      ),
    )
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())
    const logError = vi.fn()

    await expect(
      runWebsiteStartupProbes({
        skip: false,
        timeoutMs: 15_000,
        retryIntervalMs: 500,
        databaseUrl: "postgres://easyshell:wrongpw@db:5432/easyshell",
        coordinatorUrl: "http://coordinator:4100",
        queryPostgres,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
        logInfo: vi.fn(),
        logError,
      }),
    ).rejects.toThrow(StartupProbeError)

    expect(queryPostgres).toHaveBeenCalledTimes(1)
    expect(clock.sleeps).toEqual([])
    expect(JSON.stringify(logError.mock.calls)).not.toContain("wrongpw")
  })

  it("fails fast when Coordinator is unreachable or returns non-200", async () => {
    const clock = makeFakeClock()
    const queryPostgres = vi.fn().mockResolvedValue(undefined)
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response("Bad Gateway", { status: 502 }))
    const logError = vi.fn()

    await expect(
      runWebsiteStartupProbes({
        skip: false,
        timeoutMs: 1_000,
        retryIntervalMs: 500,
        databaseUrl: "postgres://easyshell:pw@db:5432/easyshell",
        coordinatorUrl: "http://tokenuser:tokenpass@coordinator:4100",
        queryPostgres,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
        logInfo: vi.fn(),
        logError,
      }),
    ).rejects.toThrow(/HTTP 502/)

    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining("Coordinator (http://coordinator:4100)"),
    )
    expect(JSON.stringify(logError.mock.calls)).not.toContain("tokenpass")
  })

  it("fails immediately without invoking probes when DATABASE_URL or COORDINATOR_URL is missing or invalid", async () => {
    const queryPostgres = vi.fn()
    const fetchImpl = vi.fn()
    const logError = vi.fn()

    await expect(
      runWebsiteStartupProbes({
        skip: false,
        databaseUrl: "http://not-postgres:5432/db",
        coordinatorUrl: "",
        queryPostgres,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        logError,
      }),
    ).rejects.toThrow(StartupProbeError)

    expect(queryPostgres).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(logError).toHaveBeenCalledTimes(2)
  })

  it("skips all probes and logs a warning when skip is true (SKIP_STARTUP_PROBES=true)", async () => {
    const queryPostgres = vi.fn()
    const fetchImpl = vi.fn()
    const logWarn = vi.fn()

    await expect(
      runWebsiteStartupProbes({
        skip: true,
        databaseUrl: "",
        coordinatorUrl: "",
        queryPostgres,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        logWarn,
      }),
    ).resolves.toBeUndefined()

    expect(queryPostgres).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(logWarn).toHaveBeenCalledWith(
      expect.stringContaining("SKIP_STARTUP_PROBES"),
    )
  })
})
