import { beforeEach, describe, expect, it, vi } from "vitest"

const { envState, loggerMock } = vi.hoisted(() => ({
  envState: {
    RUNNER_MAX_MEMORY_MB: 256,
    RUNNER_MAX_CPUS: 0.5,
    RUNNER_MAX_SUBMISSION_TIMEOUT_MS: 120_000,
    RUNNER_MAX_EXEC_TIMEOUT_MS: 30_000,
    RUNNER_ALLOW_BRIDGE_NETWORK: false,
    RUNNER_LABELS: {} as Record<string, string>,
    RUNNER_RUNTIME_LABELS: [] as string[],
    RUNNER_PRIORITY: undefined as number | undefined,
  },
  loggerMock: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock("../../src/env", () => ({ env: envState }))
vi.mock("@easyshell/logger", () => ({
  createLogger: () => loggerMock,
}))

const {
  clampExecTimeoutMs,
  getAdvertisedRunnerLabels,
  parseCpus,
  parseMemoryMb,
  ResourceLimitError,
  validateAndClampResourceLimits,
} = await import("../../src/services/resource-limits")

beforeEach(() => {
  envState.RUNNER_MAX_MEMORY_MB = 256
  envState.RUNNER_MAX_CPUS = 0.5
  envState.RUNNER_MAX_SUBMISSION_TIMEOUT_MS = 120_000
  envState.RUNNER_MAX_EXEC_TIMEOUT_MS = 30_000
  envState.RUNNER_ALLOW_BRIDGE_NETWORK = false
  envState.RUNNER_LABELS = {}
  envState.RUNNER_RUNTIME_LABELS = []
  envState.RUNNER_PRIORITY = undefined
  loggerMock.warn.mockReset()
})

describe("parseMemoryMb & parseCpus", () => {
  it("parses numeric memory_mb and legacy Docker memory strings", () => {
    expect(parseMemoryMb(undefined)).toBe(64)
    expect(parseMemoryMb({ memory_mb: 128 })).toBe(128)
    expect(parseMemoryMb({ memory: "64m" })).toBe(64)
    expect(parseMemoryMb({ memory: "512M" })).toBe(512)
    expect(parseMemoryMb({ memory: "1g" })).toBe(1024)
    expect(parseMemoryMb({ memory: "65536k" })).toBe(64)
  })

  it("throws ResourceLimitError on malformed memory or cpu values", () => {
    expect(() => parseMemoryMb({ memory: "abc" })).toThrow(ResourceLimitError)
    expect(() => parseMemoryMb({ memory: "-10m" })).toThrow(ResourceLimitError)
    expect(() => parseMemoryMb({ memory_mb: 0 })).toThrow(ResourceLimitError)
    expect(() => parseCpus("not-a-number")).toThrow(ResourceLimitError)
    expect(() => parseCpus(-0.5)).toThrow(ResourceLimitError)
  })
})

describe("validateAndClampResourceLimits", () => {
  it("returns safe defaults when no limits are requested", () => {
    expect(validateAndClampResourceLimits(undefined, "submission")).toEqual({
      memoryMb: 64,
      cpus: 0.1,
      networkMode: "none",
      timeoutMs: 30_000,
      clamped: false,
    })
    expect(validateAndClampResourceLimits(undefined, "session")).toEqual({
      memoryMb: 64,
      cpus: 0.1,
      networkMode: "none",
      timeoutMs: 5_000,
      clamped: false,
    })
  })

  it("passes through valid limits within runner ceilings without clamping", () => {
    const result = validateAndClampResourceLimits(
      { memory_mb: 192, cpus: 0.25, network_mode: "none", timeout_ms: 45_000 },
      "submission",
    )
    expect(result).toEqual({
      memoryMb: 192,
      cpus: 0.25,
      networkMode: "none",
      timeoutMs: 45_000,
      clamped: false,
    })
    expect(loggerMock.warn).not.toHaveBeenCalled()
  })

  it("clamps requested limits that exceed runner ceilings and logs a warning", () => {
    const result = validateAndClampResourceLimits(
      {
        memory_mb: 2048,
        cpus: 4,
        timeout_ms: 300_000,
      },
      "submission",
    )
    expect(result).toEqual({
      memoryMb: 256,
      cpus: 0.5,
      networkMode: "none",
      timeoutMs: 120_000,
      clamped: true,
    })
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "submission",
        applied: { memory_mb: 256, cpus: 0.5, timeout_ms: 120_000 },
      }),
      "runner.resource-limits.clamped",
    )
  })

  it("clamps values below minimums up to floor bounds", () => {
    const result = validateAndClampResourceLimits(
      { memory_mb: 8, cpus: 0.01, timeout_ms: 100 },
      "session",
    )
    expect(result).toEqual({
      memoryMb: 32,
      cpus: 0.05,
      networkMode: "none",
      timeoutMs: 1_000,
      clamped: true,
    })
  })

  it("rejects network_mode='bridge' when RUNNER_ALLOW_BRIDGE_NETWORK is false", () => {
    envState.RUNNER_ALLOW_BRIDGE_NETWORK = false
    expect(() =>
      validateAndClampResourceLimits({ network_mode: "bridge" }, "submission"),
    ).toThrow(ResourceLimitError)
    expect(() =>
      validateAndClampResourceLimits({ network_mode: "bridge" }, "session"),
    ).toThrow(/bridge/)
  })

  it("allows network_mode='bridge' when RUNNER_ALLOW_BRIDGE_NETWORK is true", () => {
    envState.RUNNER_ALLOW_BRIDGE_NETWORK = true
    const result = validateAndClampResourceLimits(
      { memory_mb: 128, cpus: 0.5, network_mode: "bridge" },
      "session",
    )
    expect(result.networkMode).toBe("bridge")
    expect(result.memoryMb).toBe(128)
    expect(result.cpus).toBe(0.5)
  })
})

describe("clampExecTimeoutMs", () => {
  it("defaults to 5000ms and clamps to [1000, RUNNER_MAX_EXEC_TIMEOUT_MS]", () => {
    expect(clampExecTimeoutMs(undefined)).toBe(5_000)
    expect(clampExecTimeoutMs(200)).toBe(1_000)
    expect(clampExecTimeoutMs(15_000)).toBe(15_000)
    expect(clampExecTimeoutMs(90_000)).toBe(30_000)
  })
})

describe("getAdvertisedRunnerLabels", () => {
  it("returns empty object when neither RUNNER_LABELS nor RUNNER_RUNTIME_LABELS is set", () => {
    expect(getAdvertisedRunnerLabels()).toEqual({})
  })

  it("merges RUNNER_LABELS with RUNNER_RUNTIME_LABELS", () => {
    envState.RUNNER_LABELS = { tier: "dedicated" }
    envState.RUNNER_RUNTIME_LABELS = ["linux-systemd", "docker-dind"]
    expect(getAdvertisedRunnerLabels()).toEqual({
      tier: "dedicated",
      runtime: "linux-systemd,docker-dind",
    })
  })

  it("advertises priority from RUNNER_LABELS and lets RUNNER_PRIORITY override it as a string", () => {
    envState.RUNNER_LABELS = { priority: "100" }
    envState.RUNNER_RUNTIME_LABELS = [
      "alpine-shell",
      "linux-container",
      "linux-systemd",
    ]
    expect(getAdvertisedRunnerLabels()).toEqual({
      priority: "100",
      runtime: "alpine-shell,linux-container,linux-systemd",
    })

    envState.RUNNER_PRIORITY = 250
    expect(getAdvertisedRunnerLabels()).toEqual({
      priority: "250",
      runtime: "alpine-shell,linux-container,linux-systemd",
    })
  })
})
