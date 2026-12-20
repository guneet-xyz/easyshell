import { beforeEach, describe, expect, it } from "vitest"

import {
  ackRunnerMemoryReservation,
  clearAllRunnerMemoryState,
  DEFAULT_DISPATCH_RESERVATION_TTL_MS,
  DEFAULT_HOST_MEMORY_TTL_MS,
  deleteRunnerMemoryState,
  estimateRuntimeMemoryMb,
  getAllRunnerMemoryStats,
  getRunnerEffectiveFreeMemMb,
  HEARTBEAT_RACE_GRACE_MS,
  pruneRunnerMemoryState,
  releaseRunnerMemory,
  reserveRunnerMemory,
  runnerHasSnapshotFor,
  updateRunnerHostMemory,
} from "../../src/services/runner-memory-state"

beforeEach(() => {
  clearAllRunnerMemoryState()
})

describe("runner-memory-state", () => {
  it("returns null for runners that have not reported host_memory or whose snapshot exceeded the 30s TTL", () => {
    expect(getRunnerEffectiveFreeMemMb("kojiro", 1_000)).toBeNull()

    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 24_576,
        min_free_mem_mb: 6_144,
        pending_warmup_mem_mb: 0,
        effective_free_mem_mb: 18_432,
      },
      1_000,
    )

    // Fresh within 30s
    expect(getRunnerEffectiveFreeMemMb("kojiro", 31_000)).toBe(18_432)

    // Expired past 30s TTL -> falls back cleanly to null (slot-only selection)
    expect(
      getRunnerEffectiveFreeMemMb(
        "kojiro",
        1_000 + DEFAULT_HOST_MEMORY_TTL_MS + 1,
      ),
    ).toBeNull()
  })

  it("immediately deducts short-TTL burst dispatch reservations to prevent oversubscription", () => {
    const t0 = 10_000
    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 7_168,
        min_free_mem_mb: 6_144,
        effective_free_mem_mb: 1_024,
      },
      t0,
    )

    // 4 concurrent 256 MiB dispatches within the same 5s heartbeat window
    for (let i = 1; i <= 4; i++) {
      reserveRunnerMemory("kojiro", `job-${i}`, 256, undefined, t0 + i)
    }
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 100)).toBe(0)

    // Releasing a failed dispatch immediately restores its 256 MiB
    releaseRunnerMemory("kojiro", "job-4")
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 200)).toBe(256)

    // Remaining reservations expire after the 15s TTL
    expect(
      getRunnerEffectiveFreeMemMb(
        "kojiro",
        t0 + DEFAULT_DISPATCH_RESERVATION_TTL_MS + 50,
      ),
    ).toBe(1_024)
  })

  it("exposes all fresh runner stats and prunes stale / inactive runners cleanly", () => {
    const t0 = 100_000
    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 25_088,
        min_free_mem_mb: 6_144,
        pending_warmup_mem_mb: 256,
        effective_free_mem_mb: 18_688,
      },
      t0,
    )
    updateRunnerHostMemory(
      "musashi",
      {
        mem_total_mb: 4_096,
        mem_available_mb: 2_560,
        min_free_mem_mb: 512,
        effective_free_mem_mb: 2_048,
      },
      t0 - 40_000, // already stale
    )
    reserveRunnerMemory("kojiro", "job-1", 512, 15_000, t0)

    const all = getAllRunnerMemoryStats(t0 + 1_000)
    expect(all.size).toBe(1)
    expect(all.get("kojiro")).toEqual({
      mem_total_mb: 30_720,
      mem_available_mb: 25_088,
      min_free_mem_mb: 6_144,
      pending_warmup_mem_mb: 256,
      effective_free_mem_mb: 18_176,
      reserved_mem_mb: 512,
      snapshot_runtimes: [],
      updated_at: t0,
    })

    // Prune drops runners outside the active set
    pruneRunnerMemoryState(new Set(["other-runner"]), t0 + 2_000)
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 2_000)).toBeNull()
    expect(getAllRunnerMemoryStats(t0 + 2_000).size).toBe(0)

    // deleteRunnerMemoryState removes both snapshot and reservations
    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 25_088,
        min_free_mem_mb: 6_144,
        effective_free_mem_mb: 18_944,
      },
      t0 + 3_000,
    )
    reserveRunnerMemory("kojiro", "job-2", 256, 15_000, t0 + 3_000)
    deleteRunnerMemoryState("kojiro")
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 3_000)).toBeNull()
  })

  it("never double-deducts ACKed burst reservations after a fresh heartbeat while protecting in-flight heartbeats and un-ACKed dispatches", () => {
    const t0 = 50_000
    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 8_192,
        min_free_mem_mb: 6_144,
        effective_free_mem_mb: 2_048,
      },
      t0,
    )

    // Burst of 2 x 512 MiB dispatches at t0 + 10ms, both ACKed at t0 + 50ms
    reserveRunnerMemory("kojiro", "job-1", 512, undefined, t0 + 10)
    reserveRunnerMemory("kojiro", "job-2", 512, undefined, t0 + 10)
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 20)).toBe(1_024)

    ackRunnerMemoryReservation("kojiro", "job-1", t0 + 50)
    ackRunnerMemoryReservation("kojiro", "job-2", t0 + 50)

    // An in-flight heartbeat sampled right before ACK arriving within grace window
    // (t0 + 200ms < ackedAt + 1000ms) MUST NOT drop the fresh reservations.
    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 8_192,
        min_free_mem_mb: 6_144,
        effective_free_mem_mb: 2_048,
      },
      t0 + 200,
    )
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 200)).toBe(1_024)
    expect(t0 + 200).toBeLessThan(t0 + 50 + HEARTBEAT_RACE_GRACE_MS)

    // Fresh 5s heartbeat at t0 + 5000ms ALREADY reflects the 2 workloads on Runner
    // (effective_free_mem_mb = 1024 MiB). ACKed reservations are superseded -> ZERO double-deduction!
    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 8_192,
        min_free_mem_mb: 6_144,
        pending_warmup_mem_mb: 1_024,
        effective_free_mem_mb: 1_024,
      },
      t0 + 5_000,
    )
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 5_000)).toBe(1_024)
    expect(
      getAllRunnerMemoryStats(t0 + 5_000).get("kojiro")?.reserved_mem_mb,
    ).toBe(0)

    // A NEW un-ACKed burst at t0 + 6000ms IS deducted and stays deducted even if
    // another heartbeat arrives at t0 + 10000ms while the RPC is still in flight.
    reserveRunnerMemory("kojiro", "job-3", 512, undefined, t0 + 6_000)
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 6_000)).toBe(512)

    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 8_192,
        min_free_mem_mb: 6_144,
        effective_free_mem_mb: 1_024,
      },
      t0 + 10_000,
    )
    expect(getRunnerEffectiveFreeMemMb("kojiro", t0 + 10_000)).toBe(512)
  })

  it("tracks advertised snapshot_runtimes and matches Runner estimateRuntimeMemoryMb parity across all runtimes", () => {
    const t0 = 20_000
    expect(runnerHasSnapshotFor("kojiro", "k8s-cluster", t0)).toBe(false)

    updateRunnerHostMemory(
      "kojiro",
      {
        mem_total_mb: 30_720,
        mem_available_mb: 25_088,
        min_free_mem_mb: 6_144,
        effective_free_mem_mb: 18_944,
        snapshot_runtimes: ["k8s-cluster"],
      },
      t0,
    )
    expect(runnerHasSnapshotFor("kojiro", "k8s-cluster", t0 + 1_000)).toBe(true)
    expect(runnerHasSnapshotFor("kojiro", "linux-systemd", t0 + 1_000)).toBe(
      false,
    )
    // Stale snapshot expires cleanly
    expect(
      runnerHasSnapshotFor(
        "kojiro",
        "k8s-cluster",
        t0 + DEFAULT_HOST_MEMORY_TTL_MS + 1,
      ),
    ).toBe(false)

    // Parity table matching apps/runner/src/services/host-memory.ts
    expect(estimateRuntimeMemoryMb("alpine-shell", 64)).toBe(64)
    expect(estimateRuntimeMemoryMb("linux-container", 256)).toBe(256)
    expect(estimateRuntimeMemoryMb("linux-systemd", 128)).toBe(192)
    expect(estimateRuntimeMemoryMb("linux-systemd", 256)).toBe(320)
    expect(estimateRuntimeMemoryMb("linux-systemd", 512)).toBe(320)
    expect(
      estimateRuntimeMemoryMb("k8s-cluster", 768, { snapshotEnabled: true }),
    ).toBe(256)
    expect(
      estimateRuntimeMemoryMb("k8s-cluster", 768, { snapshotEnabled: false }),
    ).toBe(832)
    expect(
      estimateRuntimeMemoryMb("k8s-cluster", 1_024, { snapshotEnabled: false }),
    ).toBe(1_088)
  })
})
