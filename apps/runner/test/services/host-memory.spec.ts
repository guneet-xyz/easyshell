import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { envState } = vi.hoisted(() => ({
  envState: {
    RUNNER_MIN_FREE_MEM_MB: 512,
    RUNNER_MEM_WARMUP_TTL_MS: 15_000,
    FIRECRACKER_SNAPSHOT_ENABLED: false,
    FIRECRACKER_SNAPSHOT_RUNTIMES: ["k8s-cluster"] as string[],
  },
}))

vi.mock("../../src/env", () => ({ env: envState }))

const {
  clearWarmupReservations,
  estimateRuntimeMemoryMb,
  estimateSnapshotBuildMemoryMb,
  getHostMemoryStats,
  getPendingWarmupMemoryMb,
  hasMemoryHeadroom,
  parseProcMeminfo,
  readProcMeminfo,
  releaseWarmupMemory,
  reserveWarmupMemory,
  setHostMemoryReader,
  tryReserveMemory,
} = await import("../../src/services/host-memory")

const SAMPLE_MEMINFO = [
  "MemTotal:       31457280 kB",
  "MemFree:        10485760 kB",
  "MemAvailable:   25165824 kB",
  "Buffers:          524288 kB",
  "Cached:         14155776 kB",
].join("\n")

beforeEach(() => {
  envState.RUNNER_MIN_FREE_MEM_MB = 512
  envState.RUNNER_MEM_WARMUP_TTL_MS = 15_000
  envState.FIRECRACKER_SNAPSHOT_ENABLED = false
  envState.FIRECRACKER_SNAPSHOT_RUNTIMES = ["k8s-cluster"]
  clearWarmupReservations()
  setHostMemoryReader(null)
})

afterEach(() => {
  clearWarmupReservations()
  setHostMemoryReader(null)
})

describe("parseProcMeminfo & readProcMeminfo", () => {
  it("parses MemTotal and MemAvailable from Linux /proc/meminfo into MiB", () => {
    expect(parseProcMeminfo(SAMPLE_MEMINFO)).toEqual({
      memTotalMb: 30_720,
      memAvailableMb: 24_576,
    })
  })

  it("falls back to MemFree + Buffers + Cached when MemAvailable is absent and clamps to MemTotal", () => {
    const legacyMeminfo = [
      "MemTotal:        8388608 kB",
      "MemFree:         2097152 kB",
      "Buffers:         1048576 kB",
      "Cached:          1048576 kB",
    ].join("\n")

    expect(parseProcMeminfo(legacyMeminfo)).toEqual({
      memTotalMb: 8_192,
      memAvailableMb: 4_096,
    })

    const overReported = [
      "MemTotal:        1048576 kB",
      "MemAvailable:    2097152 kB",
    ].join("\n")
    expect(parseProcMeminfo(overReported)).toEqual({
      memTotalMb: 1_024,
      memAvailableMb: 1_024,
    })
  })

  it("returns null on malformed /proc/meminfo or missing file", () => {
    expect(parseProcMeminfo("")).toBeNull()
    expect(parseProcMeminfo("MemTotal: 0 kB\nMemAvailable: 0 kB")).toBeNull()
    expect(parseProcMeminfo("MemTotal: 1048576 kB\n")).toBeNull()
    expect(readProcMeminfo("/nonexistent/proc/meminfo")).toBeNull()
  })
})

describe("estimateRuntimeMemoryMb", () => {
  it("uses requestedMemMb directly for alpine-shell and linux-container", () => {
    expect(estimateRuntimeMemoryMb("alpine-shell", 64)).toBe(64)
    expect(estimateRuntimeMemoryMb("linux-container", 256)).toBe(256)
    expect(estimateRuntimeMemoryMb(undefined, 64)).toBe(64)
  })

  it("caps linux-systemd base footprint at 256 MiB plus 64 MiB VMM overhead", () => {
    expect(estimateRuntimeMemoryMb("linux-systemd", 128)).toBe(192)
    expect(estimateRuntimeMemoryMb("linux-systemd", 256)).toBe(320)
    expect(estimateRuntimeMemoryMb("linux-systemd", 512)).toBe(320)
  })

  it("uses 256 MiB for warm snapshot-restored k8s-cluster VMs vs requestedMemMb + 64 MiB for cold boot", () => {
    // Explicit override parameter (boolean and options object)
    expect(estimateRuntimeMemoryMb("k8s-cluster", 768, true)).toBe(256)
    expect(estimateRuntimeMemoryMb("k8s-cluster", 768, false)).toBe(832)
    expect(
      estimateRuntimeMemoryMb("k8s-cluster", 768, { snapshotEnabled: true }),
    ).toBe(256)
    expect(
      estimateRuntimeMemoryMb("k8s-cluster", 1_024, { snapshotEnabled: false }),
    ).toBe(1_088)

    // Env-driven detection
    envState.FIRECRACKER_SNAPSHOT_ENABLED = false
    expect(estimateRuntimeMemoryMb("k8s-cluster", 768)).toBe(832)

    envState.FIRECRACKER_SNAPSHOT_ENABLED = true
    envState.FIRECRACKER_SNAPSHOT_RUNTIMES = ["k8s-cluster"]
    expect(estimateRuntimeMemoryMb("k8s-cluster", 768)).toBe(256)

    // Enabled for linux-systemd only -> k8s-cluster still cold-boots
    envState.FIRECRACKER_SNAPSHOT_RUNTIMES = ["linux-systemd"]
    expect(estimateRuntimeMemoryMb("k8s-cluster", 768)).toBe(832)
  })

  it("advertises snapshot_runtimes in getHostMemoryStats only when FIRECRACKER_SNAPSHOT_ENABLED is true", () => {
    setHostMemoryReader(() => ({
      memTotalMb: 30_720,
      memAvailableMb: 24_576,
    }))

    envState.FIRECRACKER_SNAPSHOT_ENABLED = false
    expect(getHostMemoryStats(1_000)?.snapshot_runtimes).toBeUndefined()

    envState.FIRECRACKER_SNAPSHOT_ENABLED = true
    envState.FIRECRACKER_SNAPSHOT_RUNTIMES = ["k8s-cluster"]
    expect(getHostMemoryStats(1_000)?.snapshot_runtimes).toEqual([
      "k8s-cluster",
    ])
  })
})

describe("getHostMemoryStats, warmup reservations & hasMemoryHeadroom", () => {
  it("applies RUNNER_MIN_FREE_MEM_MB floor (e.g. 6144 MiB on 0-swap kojiro) cleanly", () => {
    envState.RUNNER_MIN_FREE_MEM_MB = 6_144
    setHostMemoryReader(() => ({
      memTotalMb: 30_720,
      memAvailableMb: 24_576,
    }))

    expect(getHostMemoryStats(1_000)).toEqual({
      mem_total_mb: 30_720,
      mem_available_mb: 24_576,
      min_free_mem_mb: 6_144,
      pending_warmup_mem_mb: 0,
      effective_free_mem_mb: 18_432,
    })

    // Below floor clamps effective_free_mem_mb to 0 (never negative)
    setHostMemoryReader(() => ({
      memTotalMb: 30_720,
      memAvailableMb: 5_000,
    }))
    expect(getHostMemoryStats(1_000)?.effective_free_mem_mb).toBe(0)
    expect(hasMemoryHeadroom(64, 1_000)).toBe(false)
  })

  it("tracks short-TTL warmup reservations, releases early, and expires cleanly after TTL", () => {
    envState.RUNNER_MIN_FREE_MEM_MB = 512
    envState.RUNNER_MEM_WARMUP_TTL_MS = 15_000
    setHostMemoryReader(() => ({
      memTotalMb: 4_096,
      memAvailableMb: 1_024,
    }))

    // Base effective free = 1024 - 512 = 512 MiB
    expect(hasMemoryHeadroom(512, 10_000)).toBe(true)

    // Admitting two 256 MiB workloads consumes the entire 512 MiB headroom
    reserveWarmupMemory("slot-1", 256, undefined, 10_000)
    reserveWarmupMemory("slot-2", 256, undefined, 10_000)
    expect(getPendingWarmupMemoryMb(10_500)).toBe(512)
    expect(getHostMemoryStats(10_500)?.effective_free_mem_mb).toBe(0)
    expect(hasMemoryHeadroom(64, 10_500)).toBe(false)

    // Early release frees 256 MiB immediately
    releaseWarmupMemory("slot-1")
    expect(getPendingWarmupMemoryMb(11_000)).toBe(256)
    expect(hasMemoryHeadroom(256, 11_000)).toBe(true)
    expect(hasMemoryHeadroom(300, 11_000)).toBe(false)

    // After 15s TTL expires (t = 25_000), slot-2 is pruned automatically
    expect(getPendingWarmupMemoryMb(25_000)).toBe(0)
    expect(getHostMemoryStats(25_000)?.effective_free_mem_mb).toBe(512)
    expect(hasMemoryHeadroom(512, 25_000)).toBe(true)
  })

  it("fails open when host memory telemetry is unavailable (non-Linux dev)", () => {
    setHostMemoryReader(() => null)
    expect(getHostMemoryStats()).toBeNull()
    expect(hasMemoryHeadroom(4_096)).toBe(true)
  })
})

describe("tryReserveMemory", () => {
  it("claims free memory at most once and counts what the key already holds", () => {
    // 1,000 MiB schedulable above the 512 MiB floor.
    setHostMemoryReader(() => ({ memTotalMb: 4_096, memAvailableMb: 1_512 }))

    expect(tryReserveMemory("a", 256)).toBe(true)
    expect(tryReserveMemory("b", 745)).toBe(false)
    expect(getPendingWarmupMemoryMb()).toBe(256)

    expect(tryReserveMemory("a", 1_001)).toBe(false)
    expect(getPendingWarmupMemoryMb()).toBe(256)
    expect(tryReserveMemory("a", 1_000)).toBe(true)
    expect(getPendingWarmupMemoryMb()).toBe(1_000)

    // A smaller requirement never shrinks the reservation or needs headroom.
    setHostMemoryReader(() => ({ memTotalMb: 4_096, memAvailableMb: 0 }))
    expect(tryReserveMemory("a", 256)).toBe(true)
    expect(getPendingWarmupMemoryMb()).toBe(1_000)
  })

  it("holds an Infinity reservation until it is released", () => {
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 8_192 }))
    const footprint = estimateSnapshotBuildMemoryMb(768)
    expect(footprint).toBe(1_664)
    expect(tryReserveMemory("build", footprint, Infinity)).toBe(true)
    expect(getPendingWarmupMemoryMb(Date.now() + 24 * 60 * 60_000)).toBe(1_664)
    releaseWarmupMemory("build")
    expect(getPendingWarmupMemoryMb()).toBe(0)
  })
})
