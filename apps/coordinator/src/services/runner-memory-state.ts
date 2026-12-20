// ==========================================
// In-memory live host RAM store & short-TTL dispatch reservations per runner.
//
// Kept in a clean dependency-free module (mirroring `runner-ping-state.ts`) so
// `runners.heartbeat`, `runner-picker`, `dispatcher`, `terminal-sessions`,
// `admin.runners.list`, and `watchdog` can share live memory state without
// circular imports or database schema migrations.
//
// Guarantees:
// - Snapshot TTL (30s): expired or absent stats return `null` so the picker
//   seamlessly falls back to slot-only selection during rolling upgrades.
// - Short-TTL dispatch reservations (default 15s): concurrent bursts arriving
//   within the same 5s heartbeat window immediately deduct from
//   `effective_free_mem_mb` so the coordinator never double-books free RAM.
// ==========================================

export const DEFAULT_HOST_MEMORY_TTL_MS = 30_000
export const DEFAULT_DISPATCH_RESERVATION_TTL_MS = 15_000

export type RunnerHostMemoryReport = {
  mem_total_mb: number
  mem_available_mb: number
  min_free_mem_mb: number
  pending_warmup_mem_mb?: number
  effective_free_mem_mb: number
}

export type RunnerMemoryStatsEntry = {
  mem_total_mb: number
  mem_available_mb: number
  min_free_mem_mb: number
  pending_warmup_mem_mb: number
  effective_free_mem_mb: number
  reserved_mem_mb: number
  updated_at: number
}

type StoredHostMemory = {
  mem_total_mb: number
  mem_available_mb: number
  min_free_mem_mb: number
  pending_warmup_mem_mb: number
  effective_free_mem_mb: number
  updatedAt: number
}

type DispatchReservation = {
  memMb: number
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

function getReservedMemoryMb(runnerId: string, nowMs: number): number {
  const reservations = dispatchReservationsByRunner.get(runnerId)
  if (!reservations) return 0

  let total = 0
  for (const [reservationId, entry] of reservations.entries()) {
    if (entry.expiresAt <= nowMs) {
      reservations.delete(reservationId)
    } else {
      total += entry.memMb
    }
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

  hostMemoryByRunner.set(runnerId, {
    mem_total_mb: memTotal,
    mem_available_mb: memAvailable,
    min_free_mem_mb: minFree,
    pending_warmup_mem_mb: pendingWarmup,
    effective_free_mem_mb: effectiveFree,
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
    expiresAt: nowMs + effectiveTtlMs,
  })
}

/**
 * Releases a coordinator-side dispatch reservation early (e.g. when dispatch
 * fails immediately or the runner replies `at_capacity`).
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
 * Returns the runner's current schedulable free RAM (in MiB) after deducting
 * active coordinator-side dispatch reservations, or `null` if the runner has
 * not reported `host_memory` within `snapshotTtlMs` (default 30s).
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
  const reservedMb = getReservedMemoryMb(runnerId, nowMs)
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
    const reservedMb = getReservedMemoryMb(runnerId, nowMs)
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
    for (const [reservationId, entry] of reservations.entries()) {
      if (entry.expiresAt <= nowMs) {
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
