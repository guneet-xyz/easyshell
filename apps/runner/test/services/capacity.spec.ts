import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../src/env", () => ({
  env: {
    RUNNER_TOKEN:
      "test-token-64hex00000000000000000000000000000000000000000000000000000",
    RUNNER_PORT: 4200,
    RUNNER_NAME: "test-runner",
    RUNNER_PUBLIC_URL: "http://localhost:4200",
    RUNNER_ID: "test-runner-id",
    COORDINATOR_URL: "http://localhost:4100",
    WORKING_DIR: "/tmp/easyshell-test",
    RUNNER_DB_PATH: ":memory:",
    SESSION_MAX_CONCURRENCY: 64,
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

type CapacityModule = typeof import("../../src/services/capacity")

describe("services/capacity", () => {
  let cap: CapacityModule

  beforeEach(async () => {
    vi.resetModules()
    cap = await import("../../src/services/capacity")
  })

  it("getCapacity starts at zero and surfaces env SESSION_MAX_CONCURRENCY with 0 submission capacity", () => {
    expect(cap.getCapacity()).toEqual({
      session_used: 0,
      session_max: 64,
      submission_used: 0,
      submission_max: 0,
    })
  })

  it("tryReserveSession reserves slots atomically up to SESSION_MAX_CONCURRENCY", () => {
    for (let i = 0; i < 64; i++) {
      expect(cap.tryReserveSession()).toBe(true)
    }
    expect(cap.getCapacity().session_used).toBe(64)
    expect(cap.tryReserveSession()).toBe(false)
    expect(cap.getCapacity().session_used).toBe(64)

    cap.decrementSession()
    expect(cap.getCapacity().session_used).toBe(63)
    expect(cap.tryReserveSession()).toBe(true)
    expect(cap.getCapacity().session_used).toBe(64)
    expect(cap.tryReserveSession()).toBe(false)
  })

  describe("session counters", () => {
    it("incrementSession increases session_used by 1 per call", () => {
      cap.incrementSession()
      expect(cap.getCapacity().session_used).toBe(1)
      cap.incrementSession()
      cap.incrementSession()
      expect(cap.getCapacity().session_used).toBe(3)
    })

    it("decrementSession reduces session_used", () => {
      cap.incrementSession()
      cap.incrementSession()
      cap.decrementSession()
      expect(cap.getCapacity().session_used).toBe(1)
    })

    it("decrementSession floors at 0 when already at 0", () => {
      cap.decrementSession()
      cap.decrementSession()
      expect(cap.getCapacity().session_used).toBe(0)
    })
  })
})
