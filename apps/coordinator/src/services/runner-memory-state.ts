// ==========================================
// In-memory live host RAM store, runtime memory estimator & short-TTL dispatch
// reservations per runner.
//
// Kept in a clean dependency-free module (mirroring `runner-ping-state.ts`) so
// `runners.heartbeat`, `runner-picker`, `dispatcher`, `terminal-sessions`,
// `admin.runners.list`, and `watchdog` can share live memory state without
// circular imports or database schema migrations.
//
// Guarantees:
// - Snapshot TTL (30s): expired or absent stats return `null` so the picker
//   seamlessly falls back to slot-only selection during rolling upgrades.
// - Short-TTL dispatch reservations (default 15s) with ACK superseding:
//   - Concurrent bursts arriving within the same 5s heartbeat window immediately
//     deduct from `effective_free_mem_mb` so the coordinator never double-books
//     free RAM.
//   - Once the runner ACKs (`ackRunnerMemoryReservation`) and sends a fresh
//     heartbeat strictly after `ackedAt + HEARTBEAT_RACE_GRACE_MS` (1s grace for
//     an in-flight heartbeat sampled right before the RPC landed), the runner's
//     live `effective_free_mem_mb` already accounts for the workload (warmup
//     reservation + faulted RSS) and the coordinator supersedes & prunes its
//     local reservation — eliminating double-deduction.
//   - Un-ACKed (still in-flight) reservations remain deducted until ACKed,
//     released on failure, or TTL expiry.
// ==========================================

import type { ProblemRuntime } from "@easyshell/problems/schema"

export const DEFAULT_HOST_MEMORY_TTL_MS = 30_000
export const DEFAULT_DISPATCH_RESERVATION_TTL_MS = 15_000
/**
 * Grace window (ms) after a runner ACKs a dispatch before a subsequent
 * heartbeat is guaranteed to have been sampled after the runner recorded its
 * local warmup reservation. Prevents an in-flight heartbeat from dropping a
 * fresh reservation while letting the next 5s heartbeat cleanly supersede it.
 */
export const HEARTBEAT_RACE_GRACE_MS = 1_000

export const WARM_K8S_SNAPSHOT_MEM_MB = 256
export const SYSTEMD_WARMUP_BASE_CAP_MB = 256
export const VM_OVERHEAD_MEM_MB = 64

export type RunnerHostMemoryReport = {
  mem_total_mb: number
  mem_available_mb: number
  min_free_mem_mb: number
  pending_warmup_mem_mb?: number
  effective_free_mem_mb: number
  snapshot_runtimes?: string[]
}

export type RunnerMemoryStatsEntry = {
  mem_total_mb: number
  mem_available_mb: number
  min_free_mem_mb: number
  pending_warmup_mem_mb: number
  effective_free_mem_mb: number
  reserved_mem_mb: number
  snapshot_runtimes: string[]
  updated_at: number
}

type StoredHostMemory = {
  mem_total_mb: number
  mem_available_mb: number
  min_free_mem_mb: number
  pending_warmup_mem_mb: number
  effective_free_mem_mb: number
  snapshot_runtimes: string[]
  updatedAt: number
}

type DispatchReservation = {
  memMb: number
  createdAt: number
  ackedAt?: number
  expiresAt: number
}

const hostMemoryByRunner = new Map<string, StoredHostMemory>()
const dispatchReservationsByRunner = new Map<
  string,
  Map<string, DispatchReservation>
>()

function sanitizeNonNegInt(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0
  }
  return Math.floor(value)
}

function normalizeSnapshotRuntimes(
  raw: readonly string[] | undefined,
): string[] {
  if (!Array.isArray(raw)) return []
  return Array.from(
    new Set(
      raw
        .map((rt) => (typeof rt === "string" ? rt.trim() : ""))
        .filter((rt) => rt.length > 0),
    ),
  )
}

/**
 * Estimates the realistic host RAM footprint (in MiB) required to admit a
 * workload for the given runtime:
 *
 * - `alpine-shell` / `linux-container`: `requestedMemMb` (e.g. 64 / 256 MiB)
 * - `linux-systemd`: `Math.min(requestedMemMb, 256) + 64` MiB
 * - `k8s-cluster` with warm Firecracker snapshots enabled: `256` MiB
 *   (empirically ~134–147 MiB PSS per restored `k3s` microVM)
 * - `k8s-cluster` cold boot: `requestedMemMb + 64` MiB
 *
 * Kept in exact parity with `apps/runner/src/services/host-memory.ts`.
 */
export function estimateRuntimeMemoryMb(
  runtime?: ProblemRuntime | string | null,
  requestedMemMb = 64,
  options?: boolean | { snapshotEnabled?: boolean },
): number {
  const safeRequested =
    Number.isFinite(requestedMemMb) && requestedMemMb > 0
      ? Math.round(requestedMemMb)
      : 0

  const snapshotEnabled =
    typeof options === "boolean" ? options : (options?.snapshotEnabled ?? false)

  switch (runtime) {
    case "k8s-cluster":
      return snapshotEnabled
        ? WARM_K8S_SNAPSHOT_MEM_MB
        : safeRequested + VM_OVERHEAD_MEM_MB
    case "linux-systemd":
      return (
        Math.min(safeRequested, SYSTEMD_WARMUP_BASE_CAP_MB) + VM_OVERHEAD_MEM_MB
      )
    case "alpine-shell":
    case "linux-container":
    default:
      return safeRequested
  }
}

function getReservedMemoryMb(
  runnerId: string,
  nowMs: number,
  snapshotUpdatedAt?: number,
): number {
  const reservations = dispatchReservationsByRunner.get(runnerId)
  if (!reservations) return 0

  let total = 0
  for (const [reservationId, entry] of reservations.entries()) {
    if (entry.expiresAt <= nowMs) {
      reservations.delete(reservationId)
      continue
    }
    if (
      snapshotUpdatedAt !== undefined &&
      entry.ackedAt !== undefined &&
      snapshotUpdatedAt >= entry.ackedAt + HEARTBEAT_RACE_GRACE_MS
    ) {
      // A fresh heartbeat sampled after the runner ACKed this dispatch already
      // reflects the workload's warmup reservation / faulted RSS; drop the
      // coordinator-side reservation so we never double-deduct.
      reservations.delete(reservationId)
      continue
    }
    total += entry.memMb
  }

  if (reservations.size === 0) {
    dispatchReservationsByRunner.delete(runnerId)
  }

  return total
}

/**
 * Records the latest live `host_memory` telemetry reported by a runner on
 * `runners.heartbeat`.
 */
export function updateRunnerHostMemory(
  runnerId: string,
  report: RunnerHostMemoryReport,
  nowMs: number = Date.now(),
): void {
  const memTotal = sanitizeNonNegInt(report.mem_total_mb)
  const memAvailable = sanitizeNonNegInt(report.mem_available_mb)
  const minFree = sanitizeNonNegInt(report.min_free_mem_mb)
  const pendingWarmup = sanitizeNonNegInt(report.pending_warmup_mem_mb)
  const effectiveFree = sanitizeNonNegInt(report.effective_free_mem_mb)
  const snapshotRuntimes = normalizeSnapshotRuntimes(report.snapshot_runtimes)

  hostMemoryByRunner.set(runnerId, {
    mem_total_mb: memTotal,
    mem_available_mb: memAvailable,
    min_free_mem_mb: minFree,
    pending_warmup_mem_mb: pendingWarmup,
    effective_free_mem_mb: effectiveFree,
    snapshot_runtimes: snapshotRuntimes,
    updatedAt: nowMs,
  })
}

/**
 * Reserves `requiredMb` against a runner's live `effective_free_mem_mb` for
 * `ttlMs` (default 15s) immediately upon selection so concurrent bursts within
 * the same 5s heartbeat window cannot oversubscribe host RAM.
 */
export function reserveRunnerMemory(
  runnerId: string,
  reservationId: string,
  requiredMb: number,
  ttlMs: number = DEFAULT_DISPATCH_RESERVATION_TTL_MS,
  nowMs: number = Date.now(),
): void {
  const safeMb = sanitizeNonNegInt(requiredMb)
  if (safeMb <= 0) {
    releaseRunnerMemory(runnerId, reservationId)
    return
  }

  let reservations = dispatchReservationsByRunner.get(runnerId)
  if (!reservations) {
    reservations = new Map<string, DispatchReservation>()
    dispatchReservationsByRunner.set(runnerId, reservations)
  }

  const effectiveTtlMs =
    Number.isFinite(ttlMs) && ttlMs > 0
      ? Math.round(ttlMs)
      : DEFAULT_DISPATCH_RESERVATION_TTL_MS

  reservations.set(reservationId, {
    memMb: safeMb,
    createdAt: nowMs,
    expiresAt: nowMs + effectiveTtlMs,
  })
}

/**
 * Marks a coordinator-side dispatch reservation as ACKed by the runner (once
 * `jobs.accept` returns `"accepted"` or `terminalSessions.create` resolves).
 * Once the runner sends a fresh heartbeat past `ackedAt + HEARTBEAT_RACE_GRACE_MS`,
 * the reservation is superseded so the workload is never double-deducted.
 */
export function ackRunnerMemoryReservation(
  runnerId: string,
  reservationId: string,
  nowMs: number = Date.now(),
): void {
  const entry = dispatchReservationsByRunner.get(runnerId)?.get(reservationId)
  if (!entry) return
  entry.ackedAt = nowMs
}

/**
 * Releases a coordinator-side dispatch reservation early (e.g. when dispatch
 * fails immediately, the runner replies `at_capacity`, or `jobs.accept` returns
 * `duplicate`).
 */
export function releaseRunnerMemory(
  runnerId: string,
  reservationId: string,
): void {
  const reservations = dispatchReservationsByRunner.get(runnerId)
  if (!reservations) return
  reservations.delete(reservationId)
  if (reservations.size === 0) {
    dispatchReservationsByRunner.delete(runnerId)
  }
}

/**
 * Returns `true` if the runner has a fresh (`<= snapshotTtlMs`) heartbeat
 * advertising warm Firecracker snapshot support for `runtime`.
 */
export function runnerHasSnapshotFor(
  runnerId: string,
  runtime: string,
  nowMs: number = Date.now(),
  snapshotTtlMs: number = DEFAULT_HOST_MEMORY_TTL_MS,
): boolean {
  const entry = hostMemoryByRunner.get(runnerId)
  if (!entry) return false
  if (nowMs - entry.updatedAt > snapshotTtlMs) {
    hostMemoryByRunner.delete(runnerId)
    return false
  }
  return entry.snapshot_runtimes.includes(runtime)
}

/**
 * Returns the runner's current schedulable free RAM (in MiB) after deducting
 * active coordinator-side dispatch reservations not yet superseded by a fresh
 * heartbeat, or `null` if the runner has not reported `host_memory` within
 * `snapshotTtlMs` (default 30s).
 */
export function getRunnerEffectiveFreeMemMb(
  runnerId: string,
  nowMs: number = Date.now(),
  snapshotTtlMs: number = DEFAULT_HOST_MEMORY_TTL_MS,
): number | null {
  const entry = hostMemoryByRunner.get(runnerId)
  if (!entry) return null
  if (nowMs - entry.updatedAt > snapshotTtlMs) {
    hostMemoryByRunner.delete(runnerId)
    return null
  }
  const reservedMb = getReservedMemoryMb(runnerId, nowMs, entry.updatedAt)
  return Math.max(0, entry.effective_free_mem_mb - reservedMb)
}

/**
 * Returns full non-secret live memory stats for all runners with fresh
 * (`<= snapshotTtlMs`) telemetry, pruning stale entries along the way.
 */
export function getAllRunnerMemoryStats(
  nowMs: number = Date.now(),
  snapshotTtlMs: number = DEFAULT_HOST_MEMORY_TTL_MS,
): Map<string, RunnerMemoryStatsEntry> {
  const result = new Map<string, RunnerMemoryStatsEntry>()

  for (const [runnerId, entry] of hostMemoryByRunner.entries()) {
    if (nowMs - entry.updatedAt > snapshotTtlMs) {
      hostMemoryByRunner.delete(runnerId)
      continue
    }
    const reservedMb = getReservedMemoryMb(runnerId, nowMs, entry.updatedAt)
    result.set(runnerId, {
      mem_total_mb: entry.mem_total_mb,
      mem_available_mb: entry.mem_available_mb,
      min_free_mem_mb: entry.min_free_mem_mb,
      pending_warmup_mem_mb: entry.pending_warmup_mem_mb,
      effective_free_mem_mb: Math.max(
        0,
        entry.effective_free_mem_mb - reservedMb,
      ),
      reserved_mem_mb: reservedMb,
      snapshot_runtimes: [...entry.snapshot_runtimes],
      updated_at: entry.updatedAt,
    })
  }

  return result
}

/**
 * Removes all memory telemetry and reservations for a specific runner (e.g. on
 * deregistration or when marked stale).
 */
export function deleteRunnerMemoryState(runnerId: string): void {
  hostMemoryByRunner.delete(runnerId)
  dispatchReservationsByRunner.delete(runnerId)
}

/**
 * Prunes stale host memory snapshots (> `snapshotTtlMs`), expired dispatch
 * reservations, and (when `activeRunnerIds` is provided) entries belonging to
 * runners that are no longer active.
 */
export function pruneRunnerMemoryState(
  activeRunnerIds?: ReadonlySet<string>,
  nowMs: number = Date.now(),
  snapshotTtlMs: number = DEFAULT_HOST_MEMORY_TTL_MS,
): void {
  for (const [runnerId, entry] of hostMemoryByRunner.entries()) {
    if (
      (activeRunnerIds && !activeRunnerIds.has(runnerId)) ||
      nowMs - entry.updatedAt > snapshotTtlMs
    ) {
      hostMemoryByRunner.delete(runnerId)
    }
  }

  for (const [
    runnerId,
    reservations,
  ] of dispatchReservationsByRunner.entries()) {
    if (activeRunnerIds && !activeRunnerIds.has(runnerId)) {
      dispatchReservationsByRunner.delete(runnerId)
      continue
    }
    const snapshotUpdatedAt = hostMemoryByRunner.get(runnerId)?.updatedAt
    for (const [reservationId, entry] of reservations.entries()) {
      if (
        entry.expiresAt <= nowMs ||
        (snapshotUpdatedAt !== undefined &&
          entry.ackedAt !== undefined &&
          snapshotUpdatedAt >= entry.ackedAt + HEARTBEAT_RACE_GRACE_MS)
      ) {
        reservations.delete(reservationId)
      }
    }
    if (reservations.size === 0) {
      dispatchReservationsByRunner.delete(runnerId)
    }
  }
}

/**
 * Clears all stored host memory snapshots and dispatch reservations (for test
 * isolation).
 */
export function clearAllRunnerMemoryState(): void {
  hostMemoryByRunner.clear()
  dispatchReservationsByRunner.clear()
}
