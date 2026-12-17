import { beforeEach, describe, expect, it, vi } from "vitest"

const { envState, loggerMock } = vi.hoisted(() => ({
  envState: {
    RUNNER_MAX_MEMORY_MB: 256,
    RUNNER_MAX_CPUS: 0.5,
    RUNNER_MAX_SUBMISSION_TIMEOUT_MS: 120_000,
    RUNNER_MAX_EXEC_TIMEOUT_MS: 30_000,
    RUNNER_ALLOW_BRIDGE_NETWORK: false,
    FIRECRACKER_MAX_EXTRA_DISKS: 4,
    FIRECRACKER_MAX_EXTRA_DISK_MB: 1_024,
    FIRECRACKER_MAX_ROOTFS_SIZE_MB: 8_192,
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
  envState.FIRECRACKER_MAX_EXTRA_DISKS = 4
  envState.FIRECRACKER_MAX_EXTRA_DISK_MB = 1_024
  envState.FIRECRACKER_MAX_ROOTFS_SIZE_MB = 8_192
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

  it("validates and clamps extra_disks and rootfs_size_mb against runner ceilings", () => {
    // Pass-through within ceilings
    const ok = validateAndClampResourceLimits(
      {
        memory_mb: 256,
        cpus: 0.5,
        extra_disks: [{ size_mb: 256 }, { size_mb: 512 }],
        rootfs_size_mb: 4096,
      },
      "session",
    )
    expect(ok).toEqual({
      memoryMb: 256,
      cpus: 0.5,
      networkMode: "none",
      timeoutMs: 5_000,
      extraDisks: [{ size_mb: 256 }, { size_mb: 512 }],
      rootfsSizeMb: 4096,
      clamped: false,
    })

    // Clamps count to FIRECRACKER_MAX_EXTRA_DISKS, per-disk size to [16, FIRECRACKER_MAX_EXTRA_DISK_MB],
    // and rootfs_size_mb to [512, FIRECRACKER_MAX_ROOTFS_SIZE_MB]
    envState.FIRECRACKER_MAX_EXTRA_DISKS = 2
    envState.FIRECRACKER_MAX_EXTRA_DISK_MB = 512
    envState.FIRECRACKER_MAX_ROOTFS_SIZE_MB = 4096
    const clamped = validateAndClampResourceLimits(
      {
        memory_mb: 128,
        cpus: 0.5,
        extra_disks: [{ size_mb: 8 }, { size_mb: 2048 }, { size_mb: 128 }],
        rootfs_size_mb: 8192,
      },
      "session",
    )
    expect(clamped.extraDisks).toEqual([{ size_mb: 16 }, { size_mb: 512 }])
    expect(clamped.rootfsSizeMb).toBe(4096)
    expect(clamped.clamped).toBe(true)

    // Floor clamping for rootfs_size_mb
    const floor = validateAndClampResourceLimits(
      { memory_mb: 128, cpus: 0.5, rootfs_size_mb: 128 },
      "session",
    )
    expect(floor.rootfsSizeMb).toBe(512)
    expect(floor.clamped).toBe(true)

    // Rejects non-positive extra_disks size_mb or rootfs_size_mb
    expect(() =>
      validateAndClampResourceLimits(
        { extra_disks: [{ size_mb: 0 }] },
        "session",
      ),
    ).toThrow(ResourceLimitError)
    expect(() =>
      validateAndClampResourceLimits({ rootfs_size_mb: -1 }, "session"),
    ).toThrow(ResourceLimitError)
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
