import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// env.ts calls createEnv() at module-load time. Each test clears the module
// cache and stubs process.env explicitly so host environment variables never
// leak into assertions.
const BASE_ENV: Record<string, string> = {
  DATABASE_URL: "postgres://test/test",
  WEBSITE_TOKEN: "test-website-token",
  NODE_ENV: "test",
  COORDINATOR_SECRET_KEY: "",
}

beforeEach(() => {
  vi.resetModules()
  for (const [k, v] of Object.entries(BASE_ENV)) {
    vi.stubEnv(k, v)
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("coordinator env — COORDINATOR_SECRET_KEY validation", () => {
  it("allows omitting COORDINATOR_SECRET_KEY in test and development", async () => {
    const { env: testEnv } = await import("../src/env")
    expect(testEnv.NODE_ENV).toBe("test")
    expect(testEnv.COORDINATOR_SECRET_KEY).toBeUndefined()

    vi.resetModules()
    vi.stubEnv("NODE_ENV", "development")
    const { env: devEnv } = await import("../src/env")
    expect(devEnv.NODE_ENV).toBe("development")
    expect(devEnv.COORDINATOR_SECRET_KEY).toBeUndefined()
  })

  it("loads cleanly in production when COORDINATOR_SECRET_KEY is a valid 64-char hex string", async () => {
    const validKey = "0123456789abcdefABCDEF0123456789".repeat(2)
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("COORDINATOR_SECRET_KEY", validKey)

    const { env } = await import("../src/env")
    expect(env.NODE_ENV).toBe("production")
    expect(env.COORDINATOR_SECRET_KEY).toBe(validKey)
  })

  it("fails fast in production when COORDINATOR_SECRET_KEY is missing", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("COORDINATOR_SECRET_KEY", undefined)

    await expect(import("../src/env")).rejects.toThrow(
      /COORDINATOR_SECRET_KEY is required when NODE_ENV=production/,
    )
  })

  it("fails fast in production when COORDINATOR_SECRET_KEY is empty string", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("COORDINATOR_SECRET_KEY", "")

    await expect(import("../src/env")).rejects.toThrow(
      /COORDINATOR_SECRET_KEY is required when NODE_ENV=production/,
    )
  })

  it("rejects non-64-char COORDINATOR_SECRET_KEY in production", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("COORDINATOR_SECRET_KEY", "a".repeat(32))

    await expect(import("../src/env")).rejects.toThrow()
  })

  it("rejects 64 non-hex characters in COORDINATOR_SECRET_KEY in production", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("COORDINATOR_SECRET_KEY", "g".repeat(64))

    await expect(import("../src/env")).rejects.toThrow()
  })

  it("rejects malformed non-hex COORDINATOR_SECRET_KEY even in development", async () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("COORDINATOR_SECRET_KEY", "z".repeat(64))

    await expect(import("../src/env")).rejects.toThrow()
  })
})

describe("coordinator env — MAX_IN_FLIGHT_DISPATCHES validation", () => {
  it("defaults to 16 when unset and parses positive integers", async () => {
    const { env: defaultEnv } = await import("../src/env")
    expect(defaultEnv.MAX_IN_FLIGHT_DISPATCHES).toBe(16)

    vi.resetModules()
    vi.stubEnv("MAX_IN_FLIGHT_DISPATCHES", "32")
    const { env: customEnv } = await import("../src/env")
    expect(customEnv.MAX_IN_FLIGHT_DISPATCHES).toBe(32)
  })

  it("rejects non-positive MAX_IN_FLIGHT_DISPATCHES values", async () => {
    vi.stubEnv("MAX_IN_FLIGHT_DISPATCHES", "0")
    await expect(import("../src/env")).rejects.toThrow()
  })
})

describe("coordinator env — startup probe configuration", () => {
  it("defaults STARTUP_PROBE_TIMEOUT_MS to 15000 and SKIP_STARTUP_PROBES to false", async () => {
    const { env } = await import("../src/env")
    expect(env.STARTUP_PROBE_TIMEOUT_MS).toBe(15_000)
    expect(env.SKIP_STARTUP_PROBES).toBe(false)
  })

  it("parses custom STARTUP_PROBE_TIMEOUT_MS and SKIP_STARTUP_PROBES values", async () => {
    vi.stubEnv("STARTUP_PROBE_TIMEOUT_MS", "5000")
    vi.stubEnv("SKIP_STARTUP_PROBES", "true")
    const { env } = await import("../src/env")
    expect(env.STARTUP_PROBE_TIMEOUT_MS).toBe(5_000)
    expect(env.SKIP_STARTUP_PROBES).toBe(true)
  })

  it("rejects non-positive STARTUP_PROBE_TIMEOUT_MS", async () => {
    vi.stubEnv("STARTUP_PROBE_TIMEOUT_MS", "0")
    await expect(import("../src/env")).rejects.toThrow()
  })
})

describe("coordinator env — watchdog ping & PTY keepalive configuration", () => {
  it("defaults watchdog ping and PTY keepalive values sensibly", async () => {
    const { env } = await import("../src/env")
    expect(env.WATCHDOG_PING_INTERVAL_MS).toBe(3_000)
    expect(env.WATCHDOG_PING_TIMEOUT_MS).toBe(2_000)
    expect(env.WATCHDOG_MAX_MISSED_PINGS).toBe(3)
    expect(env.PTY_UPSTREAM_PING_INTERVAL_MS).toBe(3_000)
    expect(env.PTY_UPSTREAM_MAX_MISSED_PONGS).toBe(3)
  })

  it("parses custom watchdog ping and PTY keepalive values", async () => {
    vi.stubEnv("WATCHDOG_PING_INTERVAL_MS", "5000")
    vi.stubEnv("WATCHDOG_PING_TIMEOUT_MS", "1500")
    vi.stubEnv("WATCHDOG_MAX_MISSED_PINGS", "4")
    vi.stubEnv("PTY_UPSTREAM_PING_INTERVAL_MS", "4000")
    vi.stubEnv("PTY_UPSTREAM_MAX_MISSED_PONGS", "2")
    const { env } = await import("../src/env")
    expect(env.WATCHDOG_PING_INTERVAL_MS).toBe(5_000)
    expect(env.WATCHDOG_PING_TIMEOUT_MS).toBe(1_500)
    expect(env.WATCHDOG_MAX_MISSED_PINGS).toBe(4)
    expect(env.PTY_UPSTREAM_PING_INTERVAL_MS).toBe(4_000)
    expect(env.PTY_UPSTREAM_MAX_MISSED_PONGS).toBe(2)
  })

  it("rejects invalid watchdog ping bounds", async () => {
    vi.stubEnv("WATCHDOG_PING_INTERVAL_MS", "0")
    await expect(import("../src/env")).rejects.toThrow()
  })
})

describe("coordinator env — COORDINATOR_DRAIN_DELAY_MS validation", () => {
  it("defaults to 2000ms and accepts 0 or custom values up to 60000ms", async () => {
    const { env: defaultEnv } = await import("../src/env")
    expect(defaultEnv.COORDINATOR_DRAIN_DELAY_MS).toBe(2_000)

    vi.resetModules()
    vi.stubEnv("COORDINATOR_DRAIN_DELAY_MS", "0")
    const { env: zeroEnv } = await import("../src/env")
    expect(zeroEnv.COORDINATOR_DRAIN_DELAY_MS).toBe(0)

    vi.resetModules()
    vi.stubEnv("COORDINATOR_DRAIN_DELAY_MS", "5000")
    const { env: customEnv } = await import("../src/env")
    expect(customEnv.COORDINATOR_DRAIN_DELAY_MS).toBe(5_000)
  })

  it("rejects negative or excessively large COORDINATOR_DRAIN_DELAY_MS", async () => {
    vi.stubEnv("COORDINATOR_DRAIN_DELAY_MS", "-1")
    await expect(import("../src/env")).rejects.toThrow()

    vi.resetModules()
    vi.stubEnv("COORDINATOR_DRAIN_DELAY_MS", "60001")
    await expect(import("../src/env")).rejects.toThrow()
  })
})
