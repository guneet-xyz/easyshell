// ==========================================
// Live host memory sampler, warmup reservations, and local admission gate.
//
// Reads `/proc/meminfo` (injectable for tests and non-Linux dev) to compute
// live schedulable RAM headroom after subtracting:
//   1. `RUNNER_MIN_FREE_MEM_MB` — safety floor kept free for the host OS /
//      zero-swap stability (e.g. 6144 MiB on 0-swap hosts).
//   2. Short-TTL warmup reservations (`RUNNER_MEM_WARMUP_TTL_MS`, default 15s)
//      for newly-admitted containers/microVMs whose pages are still faulting in.
//   3. Reservations held for the full duration of a Firecracker snapshot build
//      or VM start (`tryReserveMemory`), released explicitly by the caller.
//
// `hasMemoryHeadroom(requiredMb)` provides a local defense-in-depth admission
// gate inside `terminalSessions.create` and `jobs.accept` so a stale 5s
// heartbeat can never cause host OOM.
// ==========================================

import fs from "node:fs"

import type { ProblemRuntime } from "@easyshell/problems/schema"

import { env } from "../env"

export const DEFAULT_MIN_FREE_MEM_MB = 512
export const DEFAULT_MEM_WARMUP_TTL_MS = 15_000
export const WARM_K8S_SNAPSHOT_MEM_MB = 256
export const SYSTEMD_WARMUP_BASE_CAP_MB = 256
export const VM_OVERHEAD_MEM_MB = 64
export const SNAPSHOT_BUILD_OVERHEAD_MEM_MB = 128
/** Matched by the coordinator to classify a runner error as at-capacity. */
export const INSUFFICIENT_MEMORY_MESSAGE = "runner insufficient free memory"

export type RawHostMemory = {
  memTotalMb: number
  memAvailableMb: number
}

export type HostMemoryReader = () => RawHostMemory | null

export type HostMemoryStats = {
  mem_total_mb: number
  mem_available_mb: number
  min_free_mem_mb: number
  pending_warmup_mem_mb: number
  effective_free_mem_mb: number
  snapshot_runtimes?: string[]
}

type WarmupReservation = {
  memMb: number
  expiresAt: number
}

const warmupReservations = new Map<string, WarmupReservation>()
let customReader: HostMemoryReader | null = null

/**
 * Parses Linux `/proc/meminfo` content into MiB (`MemTotal` and `MemAvailable`).
 * Falls back to `MemFree + Buffers + Cached` when `MemAvailable` is absent on
 * older kernels. Returns `null` if required fields are missing or invalid.
 */
export function parseProcMeminfo(content: string): RawHostMemory | null {
  let memTotalKb: number | null = null
  let memAvailableKb: number | null = null
  let memFreeKb: number | null = null
  let buffersKb: number | null = null
  let cachedKb: number | null = null

  for (const line of content.split("\n")) {
    const match = /^([A-Za-z0-9_()]+):\s*(\d+)\s*kB\b/.exec(line.trim())
    if (!match) continue
    const key = match[1]
    const valueKb = Number.parseInt(match[2] ?? "", 10)
    if (!Number.isFinite(valueKb) || valueKb < 0) continue

    switch (key) {
      case "MemTotal":
        memTotalKb = valueKb
        break
      case "MemAvailable":
        memAvailableKb = valueKb
        break
      case "MemFree":
        memFreeKb = valueKb
        break
      case "Buffers":
        buffersKb = valueKb
        break
      case "Cached":
        cachedKb = valueKb
        break
    }
  }

  if (memTotalKb === null || memTotalKb <= 0) {
    return null
  }

  if (memAvailableKb === null) {
    if (memFreeKb === null) return null
    memAvailableKb = memFreeKb + (buffersKb ?? 0) + (cachedKb ?? 0)
  }

  const memTotalMb = Math.floor(memTotalKb / 1024)
  const memAvailableMb = Math.min(
    memTotalMb,
    Math.max(0, Math.floor(memAvailableKb / 1024)),
  )

  return { memTotalMb, memAvailableMb }
}

/**
 * Reads `/proc/meminfo` synchronously. Returns `null` on non-Linux hosts or
 * when `/proc/meminfo` is unreadable.
 */
export function readProcMeminfo(
  procPath = "/proc/meminfo",
): RawHostMemory | null {
  try {
    const raw = fs.readFileSync(procPath, "utf8")
    return parseProcMeminfo(raw)
  } catch {
    return null
  }
}

/**
 * Overrides the host memory reader (pass `null` to restore `/proc/meminfo`).
 * Primarily intended for deterministic unit tests and non-Linux dev harnesses.
 */
export function setHostMemoryReader(reader: HostMemoryReader | null): void {
  customReader = reader
}

function getConfiguredMinFreeMemMb(): number {
  const partialEnv = env as Partial<typeof env>
  const configured = partialEnv.RUNNER_MIN_FREE_MEM_MB
  if (
    typeof configured === "number" &&
    Number.isFinite(configured) &&
    configured >= 0
  ) {
    return Math.floor(configured)
  }
  return DEFAULT_MIN_FREE_MEM_MB
}

function getConfiguredWarmupTtlMs(): number {
  const partialEnv = env as Partial<typeof env>
  const configured = partialEnv.RUNNER_MEM_WARMUP_TTL_MS
  if (
    typeof configured === "number" &&
    Number.isFinite(configured) &&
    configured > 0
  ) {
    return Math.floor(configured)
  }
  return DEFAULT_MEM_WARMUP_TTL_MS
}

export function getSnapshotRuntimesFromEnv(): string[] {
  const partialEnv = env as Partial<typeof env>
  if (partialEnv.FIRECRACKER_SNAPSHOT_ENABLED !== true) {
    return []
  }
  const runtimes = partialEnv.FIRECRACKER_SNAPSHOT_RUNTIMES
  if (Array.isArray(runtimes)) {
    return Array.from(
      new Set(
        runtimes
          .map((rt) => (typeof rt === "string" ? rt.trim() : ""))
          .filter((rt) => rt.length > 0),
      ),
    )
  }
  return ["k8s-cluster"]
}

function isK8sSnapshotEnabledFromEnv(): boolean {
  return getSnapshotRuntimesFromEnv().includes("k8s-cluster")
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
 * Kept in exact parity with `apps/coordinator/src/services/runner-memory-state.ts`.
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

  const explicitSnapshotEnabled =
    typeof options === "boolean" ? options : options?.snapshotEnabled

  switch (runtime) {
    case "k8s-cluster": {
      const useSnapshot =
        explicitSnapshotEnabled !== undefined
          ? explicitSnapshotEnabled
          : isK8sSnapshotEnabledFromEnv()
      return useSnapshot
        ? WARM_K8S_SNAPSHOT_MEM_MB
        : safeRequested + VM_OVERHEAD_MEM_MB
    }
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

/**
 * Peak host RAM of a snapshot builder VM: guest RAM plus an equally large
 * `snapshot.mem` page-cache copy plus VMM overhead (its cgroup `memory.max`).
 */
export function estimateSnapshotBuildMemoryMb(memMib: number): number {
  return 2 * memMib + SNAPSHOT_BUILD_OVERHEAD_MEM_MB
}

function pruneExpiredWarmupReservations(nowMs: number): void {
  for (const [key, entry] of warmupReservations.entries()) {
    if (entry.expiresAt <= nowMs) {
      warmupReservations.delete(key)
    }
  }
}

/**
 * Records a short-TTL host RAM warmup reservation for a newly admitted
 * workload whose guest/container pages are still faulting in. Pass
 * `ttlMs: Infinity` to hold it until `releaseWarmupMemory`.
 */
export function reserveWarmupMemory(
  slotKey: string,
  estimatedMb: number,
  ttlMs?: number,
  nowMs: number = Date.now(),
): void {
  pruneExpiredWarmupReservations(nowMs)
  const safeMb =
    Number.isFinite(estimatedMb) && estimatedMb > 0
      ? Math.round(estimatedMb)
      : 0
  if (safeMb <= 0) {
    warmupReservations.delete(slotKey)
    return
  }
  const effectiveTtlMs =
    ttlMs !== undefined && ttlMs > 0
      ? Math.round(ttlMs)
      : getConfiguredWarmupTtlMs()
  warmupReservations.set(slotKey, {
    memMb: safeMb,
    expiresAt: nowMs + effectiveTtlMs,
  })
}

/**
 * Releases a previously recorded warmup reservation early (e.g. on spawn
 * failure, rollback, cancellation, or fast job completion).
 */
export function releaseWarmupMemory(slotKey: string): void {
  warmupReservations.delete(slotKey)
}

/**
 * Returns the sum (in MiB) of all non-expired warmup reservations.
 */
export function getPendingWarmupMemoryMb(nowMs: number = Date.now()): number {
  pruneExpiredWarmupReservations(nowMs)
  let total = 0
  for (const entry of warmupReservations.values()) {
    total += entry.memMb
  }
  return total
}

/**
 * Clears all in-flight warmup reservations (for test isolation).
 */
export function clearWarmupReservations(): void {
  warmupReservations.clear()
}

/**
 * Samples live host memory and computes schedulable free RAM after deducting
 * the configured safety floor (`RUNNER_MIN_FREE_MEM_MB`) and active warmup
 * reservations. Returns `null` when host memory telemetry is unavailable.
 */
export function getHostMemoryStats(
  nowMs: number = Date.now(),
): HostMemoryStats | null {
  const raw = customReader ? customReader() : readProcMeminfo()
  if (!raw) return null

  const minFree = getConfiguredMinFreeMemMb()
  const pendingWarmup = getPendingWarmupMemoryMb(nowMs)
  const effectiveFree = Math.max(
    0,
    raw.memAvailableMb - minFree - pendingWarmup,
  )
  const snapshotRuntimes = getSnapshotRuntimesFromEnv()

  return {
    mem_total_mb: raw.memTotalMb,
    mem_available_mb: raw.memAvailableMb,
    min_free_mem_mb: minFree,
    pending_warmup_mem_mb: pendingWarmup,
    effective_free_mem_mb: effectiveFree,
    ...(snapshotRuntimes.length > 0
      ? { snapshot_runtimes: snapshotRuntimes }
      : {}),
  }
}

/**
 * Defense-in-depth local admission gate. Returns `true` when host memory
 * headroom can cover `requiredMb` (or when host memory telemetry is
 * unavailable on non-Linux dev hosts), and `false` when admitting the workload
 * would dip below `RUNNER_MIN_FREE_MEM_MB`.
 */
export function hasMemoryHeadroom(
  requiredMb: number,
  nowMs: number = Date.now(),
): boolean {
  const stats = getHostMemoryStats(nowMs)
  if (!stats) return true
  const safeRequired =
    Number.isFinite(requiredMb) && requiredMb > 0 ? Math.round(requiredMb) : 0
  return stats.effective_free_mem_mb >= safeRequired
}

/**
 * Checks headroom and reserves `requiredMb` for `slotKey` in one synchronous
 * step, so concurrent callers can never both claim the same free RAM. Memory
 * `slotKey` already holds counts towards the requirement, which lets a workload
 * admitted at its warm-restore estimate grow to its cold-boot cost without being
 * charged twice. Returns `false`, leaving any existing reservation untouched,
 * when the additional memory does not fit.
 */
export function tryReserveMemory(
  slotKey: string,
  requiredMb: number,
  ttlMs?: number,
  nowMs: number = Date.now(),
): boolean {
  pruneExpiredWarmupReservations(nowMs)
  const heldMb = warmupReservations.get(slotKey)?.memMb ?? 0
  if (requiredMb > heldMb && !hasMemoryHeadroom(requiredMb - heldMb, nowMs)) {
    return false
  }
  reserveWarmupMemory(slotKey, Math.max(requiredMb, heldMb), ttlMs, nowMs)
  return true
}
