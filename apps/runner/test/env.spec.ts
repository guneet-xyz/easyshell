import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// env.ts calls createEnv() at module-load time. Each test resets the module
// cache and stubs process.env explicitly so host environment variables never
// leak into assertions.
const BASE_ENV: Record<string, string | undefined> = {
  RUNNER_ID: "test-runner-id",
  RUNNER_TOKEN: "test-runner-token",
  RUNNER_NAME: "test-runner",
  RUNNER_PUBLIC_URL: "http://100.106.99.23:4200",
  COORDINATOR_URL: "http://localhost:4100",
  RUNNER_HOST: undefined,
  NODE_ENV: "test",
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

describe("runner env — RUNNER_HOST parsing", () => {
  it("returns undefined when RUNNER_HOST is omitted", async () => {
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBeUndefined()
  })

  it("returns undefined when RUNNER_HOST is empty string", async () => {
    vi.stubEnv("RUNNER_HOST", "")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBeUndefined()
  })

  it("returns undefined when RUNNER_HOST is whitespace-only", async () => {
    vi.stubEnv("RUNNER_HOST", "   \t  ")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBeUndefined()
  })

  it("parses an explicit IPv4 bind address such as a Tailscale IP", async () => {
    vi.stubEnv("RUNNER_HOST", "100.106.99.23")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBe("100.106.99.23")
  })

  it("trims surrounding whitespace around RUNNER_HOST", async () => {
    vi.stubEnv("RUNNER_HOST", "  100.106.99.23  ")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBe("100.106.99.23")
  })
})
