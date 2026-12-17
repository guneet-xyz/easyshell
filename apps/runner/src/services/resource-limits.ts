import { createLogger } from "@easyshell/logger"

import { env } from "../env"

const log = createLogger("runner:resource-limits")

export type NetworkMode = "none" | "bridge"

export type RequestedResourceLimits = {
  memory_mb?: number
  memory?: string
  cpus?: number | string
  network_mode?: NetworkMode
  timeout_ms?: number
}

export type RunnerResourceCeilings = {
  maxMemoryMb: number
  maxCpus: number
  allowBridgeNetwork: boolean
  maxTimeoutMs: number
}

export type ValidatedResourceLimits = {
  memoryMb: number
  cpus: number
  networkMode: NetworkMode
  timeoutMs: number
  clamped: boolean
}

export const MIN_MEMORY_MB = 32
export const MIN_CPUS = 0.05
export const MIN_TIMEOUT_MS = 1_000

export const DEFAULT_MEMORY_MB = 64
export const DEFAULT_CPUS = 0.1
export const DEFAULT_NETWORK_MODE: NetworkMode = "none"
export const DEFAULT_SUBMISSION_TIMEOUT_MS = 30_000
export const DEFAULT_EXEC_TIMEOUT_MS = 5_000

const DEFAULT_MAX_MEMORY_MB = 256
const DEFAULT_MAX_CPUS = 0.5
const DEFAULT_MAX_SUBMISSION_TIMEOUT_MS = 120_000
const DEFAULT_MAX_EXEC_TIMEOUT_MS = 30_000

export class ResourceLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ResourceLimitError"
  }
}

/**
 * Parses a Docker memory string (e.g. "64m", "512M", "1g", "65536k") or numeric
 * MiB count into MiB. Throws `ResourceLimitError` on malformed inputs.
 */
export function parseMemoryMb(
  requested: Pick<RequestedResourceLimits, "memory_mb" | "memory"> | undefined,
): number {
  if (!requested) return DEFAULT_MEMORY_MB
  if (requested.memory_mb !== undefined) {
    if (
      typeof requested.memory_mb !== "number" ||
      !Number.isFinite(requested.memory_mb) ||
      requested.memory_mb <= 0
    ) {
      throw new ResourceLimitError(
        `invalid memory_mb limit: ${String(requested.memory_mb)}`,
      )
    }
    return Math.round(requested.memory_mb)
  }
  if (requested.memory !== undefined) {
    const match = /^(\d+(?:\.\d+)?)\s*([kmg])?b?$/i.exec(
      requested.memory.trim(),
    )
    if (!match) {
      throw new ResourceLimitError(
        `invalid memory limit format: ${requested.memory}`,
      )
    }
    const value = Number(match[1])
    if (!Number.isFinite(value) || value <= 0) {
      throw new ResourceLimitError(`invalid memory limit: ${requested.memory}`)
    }
    const unit = (match[2] ?? "m").toLowerCase()
    if (unit === "g") return Math.round(value * 1024)
    if (unit === "k") return Math.round(value / 1024)
    return Math.round(value)
  }
  return DEFAULT_MEMORY_MB
}

/**
 * Parses a numeric or string CPU quota (e.g. 0.5 or "0.1").
 */
export function parseCpus(cpus: number | string | undefined): number {
  if (cpus === undefined) return DEFAULT_CPUS
  const parsed = typeof cpus === "number" ? cpus : Number(cpus.trim())
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new ResourceLimitError(`invalid cpus limit: ${String(cpus)}`)
  }
  return parsed
}

export function getRunnerCeilings(
  mode: "submission" | "session",
): RunnerResourceCeilings {
  return {
    maxMemoryMb: env.RUNNER_MAX_MEMORY_MB ?? DEFAULT_MAX_MEMORY_MB,
    maxCpus: env.RUNNER_MAX_CPUS ?? DEFAULT_MAX_CPUS,
    allowBridgeNetwork: env.RUNNER_ALLOW_BRIDGE_NETWORK ?? false,
    maxTimeoutMs:
      mode === "session"
        ? (env.RUNNER_MAX_EXEC_TIMEOUT_MS ?? DEFAULT_MAX_EXEC_TIMEOUT_MS)
        : (env.RUNNER_MAX_SUBMISSION_TIMEOUT_MS ??
          DEFAULT_MAX_SUBMISSION_TIMEOUT_MS),
  }
}

/**
 * Validates and clamps incoming per-problem resource limits against runner-side
 * safety ceilings.
 *
 * - Never trusts the coordinator to exceed `RUNNER_MAX_MEMORY_MB`,
 *   `RUNNER_MAX_CPUS`, or `RUNNER_MAX_*_TIMEOUT_MS`.
 * - Rejects `network_mode: "bridge"` with `ResourceLimitError` unless
 *   `RUNNER_ALLOW_BRIDGE_NETWORK=true`.
 */
export function validateAndClampResourceLimits(
  requested: RequestedResourceLimits | undefined,
  mode: "submission" | "session",
  ceilings: RunnerResourceCeilings = getRunnerCeilings(mode),
): ValidatedResourceLimits {
  const networkMode: NetworkMode =
    requested?.network_mode ?? DEFAULT_NETWORK_MODE
  if (networkMode !== "none" && networkMode !== "bridge") {
    throw new ResourceLimitError(
      `unsupported network_mode: ${String(networkMode)}`,
    )
  }
  if (networkMode === "bridge" && !ceilings.allowBridgeNetwork) {
    throw new ResourceLimitError(
      'network_mode "bridge" is not permitted on this runner',
    )
  }

  const rawMemoryMb = parseMemoryMb(requested)
  const rawCpus = parseCpus(requested?.cpus)
  const defaultTimeoutMs =
    mode === "session" ? DEFAULT_EXEC_TIMEOUT_MS : DEFAULT_SUBMISSION_TIMEOUT_MS
  const rawTimeoutMs = requested?.timeout_ms ?? defaultTimeoutMs
  if (!Number.isFinite(rawTimeoutMs) || rawTimeoutMs <= 0) {
    throw new ResourceLimitError(
      `invalid timeout_ms limit: ${String(rawTimeoutMs)}`,
    )
  }

  const effectiveMaxMemoryMb = Math.max(MIN_MEMORY_MB, ceilings.maxMemoryMb)
  const effectiveMaxCpus = Math.max(MIN_CPUS, ceilings.maxCpus)
  const effectiveMaxTimeoutMs = Math.max(MIN_TIMEOUT_MS, ceilings.maxTimeoutMs)

  const memoryMb = Math.min(
    Math.max(rawMemoryMb, MIN_MEMORY_MB),
    effectiveMaxMemoryMb,
  )
  const clampedCpusRaw = Math.min(Math.max(rawCpus, MIN_CPUS), effectiveMaxCpus)
  const cpus = Math.round(clampedCpusRaw * 1000) / 1000
  const timeoutMs = Math.min(
    Math.max(Math.round(rawTimeoutMs), MIN_TIMEOUT_MS),
    effectiveMaxTimeoutMs,
  )

  const clamped =
    memoryMb !== rawMemoryMb || cpus !== rawCpus || timeoutMs !== rawTimeoutMs

  if (clamped) {
    log.warn(
      {
        mode,
        requested: {
          memory_mb: rawMemoryMb,
          cpus: rawCpus,
          timeout_ms: rawTimeoutMs,
        },
        applied: {
          memory_mb: memoryMb,
          cpus,
          timeout_ms: timeoutMs,
        },
      },
      "runner.resource-limits.clamped",
    )
  }

  return {
    memoryMb,
    cpus,
    networkMode,
    timeoutMs,
    clamped,
  }
}

export function clampExecTimeoutMs(
  requestedMs: number | undefined,
  maxMs: number = env.RUNNER_MAX_EXEC_TIMEOUT_MS ?? DEFAULT_MAX_EXEC_TIMEOUT_MS,
): number {
  const raw = requestedMs ?? DEFAULT_EXEC_TIMEOUT_MS
  const effectiveMax = Math.max(MIN_TIMEOUT_MS, maxMs)
  return Math.min(Math.max(Math.round(raw), MIN_TIMEOUT_MS), effectiveMax)
}

/**
 * Combines `RUNNER_LABELS`, `RUNNER_RUNTIME_LABELS`, and `RUNNER_PRIORITY`
 * into the label map reported on heartbeat. Returns `{}` when none are
 * configured so admin-set labels in Postgres are never overwritten by an
 * unlabeled runner.
 */
export function getAdvertisedRunnerLabels(): Record<string, string> {
  const labels: Record<string, string> = {}
  for (const [k, v] of Object.entries(env.RUNNER_LABELS ?? {})) {
    labels[k] = String(v)
  }
  const runtimeLabels = env.RUNNER_RUNTIME_LABELS ?? []
  if (runtimeLabels.length > 0) {
    labels.runtime = runtimeLabels.join(",")
  }
  if (env.RUNNER_PRIORITY !== undefined) {
    labels.priority = String(env.RUNNER_PRIORITY)
  }
  return labels
}
