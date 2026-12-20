import {
  DEFAULT_PROBLEM_RUNTIME,
  PROBLEM_RUNTIMES,
} from "@easyshell/problems/schema"

export type RunnerStatus =
  "active" | "draining" | "stale" | "deregistered" | "revoked"

export interface RunnerCapabilityRecord {
  mode: "session" | "submission"
  concurrency: number
}

export interface RunnerHeartbeatRecord {
  reportedAt: Date | string
  sessionUsed: number
  sessionMax: number
  submissionUsed: number
  submissionMax: number
}

export interface RunnerHostMemoryRecord {
  memTotalMb: number
  memAvailableMb: number
  effectiveFreeMemMb: number
  minFreeMemMb: number
}

export interface RunnerRecord {
  id: string
  name: string
  region: string | null
  labels: Record<string, string>
  version: string | null
  status: RunnerStatus
  last_seen_at: Date | string
  revoked_at: Date | string | null
  registered_at: Date | string
  capabilities: RunnerCapabilityRecord[]
  heartbeat: RunnerHeartbeatRecord | null
  hostMemory?: RunnerHostMemoryRecord | null
}

export type UtilizationLevel = "idle" | "healthy" | "elevated" | "high"

export interface UtilizationMetrics {
  used: number
  max: number
  headroom: number
  pct: number
  barWidthPct: number
  level: UtilizationLevel
}

export interface HostMemoryMetrics {
  usedMb: number
  totalMb: number
  availableMb: number
  effectiveFreeMb: number
  minFreeMb: number
  pct: number
  barWidthPct: number
  level: UtilizationLevel
}

export type HeartbeatFreshness = "fresh" | "aging" | "stale"

export interface ParsedRunnerLabels {
  explicitRuntimes: string[]
  effectiveRuntimes: string[]
  isDefaultRuntime: boolean
  priority: string | null
  metadataLabels: Array<[string, string]>
}

export interface RunnerUsageSummary {
  runner: RunnerRecord
  explicitRuntimes: string[]
  effectiveRuntimes: string[]
  isDefaultRuntime: boolean
  priority: string | null
  metadataLabels: Array<[string, string]>
  sessions: UtilizationMetrics
  submissions: UtilizationMetrics
  hostMemory: HostMemoryMetrics | null
  hasHeartbeat: boolean
  lastSeenAt: Date | null
  lastSeenRelative: string
  heartbeatFreshness: HeartbeatFreshness
  registeredRelative: string
}

export interface RuntimeCoverageItem {
  runtime: string
  activeRunnerCount: number
  totalRunnerCount: number
  online: boolean
}

export interface FleetSummary {
  totalRunners: number
  activeCount: number
  staleCount: number
  drainingCount: number
  revokedCount: number
  deregisteredCount: number
  sessions: UtilizationMetrics
  submissions: UtilizationMetrics
  runtimeCoverage: RuntimeCoverageItem[]
  onlineRuntimeCount: number
}

const SENSITIVE_LABEL_KEY_RE =
  /secret|token|password|passwd|hash|private[_-]?key|api[_-]?key|credential|auth/i

const STATUS_SORT_ORDER: Record<RunnerStatus, number> = {
  active: 0,
  draining: 1,
  stale: 2,
  deregistered: 3,
  revoked: 4,
}

const HEARTBEAT_FRESH_THRESHOLD_MS = 30_000
const HEARTBEAT_AGING_THRESHOLD_MS = 120_000

export function isSensitiveLabelKey(key: string): boolean {
  return SENSITIVE_LABEL_KEY_RE.test(key)
}

export function parseRunnerLabels(
  labels: Record<string, string>,
): ParsedRunnerLabels {
  const runtimeSet = new Set<string>()
  const metadataLabels: Array<[string, string]> = []
  let priority: string | null = null

  for (const [key, rawValue] of Object.entries(labels)) {
    const value = rawValue.trim()
    if (key === "runtime" || key === "runtimes") {
      for (const part of value.split(",")) {
        const trimmed = part.trim()
        if (trimmed.length > 0) runtimeSet.add(trimmed)
      }
      continue
    }
    if (key === "priority") {
      if (value.length > 0) {
        priority = value
      }
      continue
    }
    if (isSensitiveLabelKey(key)) {
      continue
    }
    if (value.length > 0) {
      metadataLabels.push([key, value])
    }
  }

  metadataLabels.sort(([a], [b]) => a.localeCompare(b))

  const explicitRuntimes = Array.from(runtimeSet)
  const isDefaultRuntime = explicitRuntimes.length === 0
  const effectiveRuntimes = isDefaultRuntime
    ? [DEFAULT_PROBLEM_RUNTIME]
    : explicitRuntimes

  return {
    explicitRuntimes,
    effectiveRuntimes,
    isDefaultRuntime,
    priority,
    metadataLabels,
  }
}

export function computeUtilization(
  used: number,
  max: number,
): UtilizationMetrics {
  const safeUsed = Number.isFinite(used) && used > 0 ? Math.floor(used) : 0
  const safeMax = Number.isFinite(max) && max > 0 ? Math.floor(max) : 0
  const headroom = Math.max(0, safeMax - safeUsed)
  const pct = safeMax > 0 ? Math.round((safeUsed / safeMax) * 100) : 0
  const barWidthPct = Math.min(100, Math.max(0, pct))
  const level: UtilizationLevel =
    safeMax === 0 || safeUsed === 0
      ? "idle"
      : pct >= 85
        ? "high"
        : pct >= 60
          ? "elevated"
          : "healthy"

  return {
    used: safeUsed,
    max: safeMax,
    headroom,
    pct,
    barWidthPct,
    level,
  }
}

export function computeHostMemoryMetrics(
  hostMemory: RunnerHostMemoryRecord | null | undefined,
): HostMemoryMetrics | null {
  if (!hostMemory) return null

  const totalMb =
    Number.isFinite(hostMemory.memTotalMb) && hostMemory.memTotalMb > 0
      ? Math.floor(hostMemory.memTotalMb)
      : 0
  const availableMb =
    Number.isFinite(hostMemory.memAvailableMb) && hostMemory.memAvailableMb > 0
      ? Math.floor(hostMemory.memAvailableMb)
      : 0
  const effectiveFreeMb =
    Number.isFinite(hostMemory.effectiveFreeMemMb) &&
    hostMemory.effectiveFreeMemMb > 0
      ? Math.floor(hostMemory.effectiveFreeMemMb)
      : 0
  const minFreeMb =
    Number.isFinite(hostMemory.minFreeMemMb) && hostMemory.minFreeMemMb > 0
      ? Math.floor(hostMemory.minFreeMemMb)
      : 0

  const usedMb = Math.max(0, totalMb - availableMb)
  const pct = totalMb > 0 ? Math.round((usedMb / totalMb) * 100) : 0
  const barWidthPct = Math.min(100, Math.max(0, pct))
  const level: UtilizationLevel =
    totalMb === 0 || usedMb === 0
      ? "idle"
      : pct >= 85 || effectiveFreeMb === 0
        ? "high"
        : pct >= 60
          ? "elevated"
          : "healthy"

  return {
    usedMb,
    totalMb,
    availableMb,
    effectiveFreeMb,
    minFreeMb,
    pct,
    barWidthPct,
    level,
  }
}

export function formatMemoryGiB(mb: number): string {
  const safeMb = Number.isFinite(mb) && mb > 0 ? mb : 0
  return (safeMb / 1024).toFixed(1)
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const parsed = value instanceof Date ? value : new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function formatRelativeAge(
  value: Date | string | null | undefined,
  now: Date = new Date(),
): string {
  const date = toValidDate(value)
  if (!date) return "unknown"

  const diffMs = now.getTime() - date.getTime()
  if (diffMs < 5_000) return "just now"

  const seconds = Math.floor(diffMs / 1000)
  if (seconds < 60) return `${seconds}s ago`

  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`

  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export function classifyHeartbeatFreshness(
  value: Date | string | null | undefined,
  now: Date = new Date(),
): HeartbeatFreshness {
  const date = toValidDate(value)
  if (!date) return "stale"
  const diffMs = Math.max(0, now.getTime() - date.getTime())
  if (diffMs < HEARTBEAT_FRESH_THRESHOLD_MS) return "fresh"
  if (diffMs < HEARTBEAT_AGING_THRESHOLD_MS) return "aging"
  return "stale"
}

function capabilityConcurrency(
  capabilities: RunnerCapabilityRecord[],
  mode: "session" | "submission",
): number {
  return capabilities.find((cap) => cap.mode === mode)?.concurrency ?? 0
}

export function computeRunnerUsage(
  runner: RunnerRecord,
  now: Date = new Date(),
): RunnerUsageSummary {
  const parsedLabels = parseRunnerLabels(runner.labels)
  const hasHeartbeat = runner.heartbeat !== null

  const sessionUsed = runner.heartbeat ? runner.heartbeat.sessionUsed : 0
  const sessionMax = runner.heartbeat
    ? runner.heartbeat.sessionMax
    : capabilityConcurrency(runner.capabilities, "session")

  const submissionUsed = runner.heartbeat ? runner.heartbeat.submissionUsed : 0
  const submissionMax = runner.heartbeat
    ? runner.heartbeat.submissionMax
    : capabilityConcurrency(runner.capabilities, "submission")

  const lastSeenAt = toValidDate(runner.last_seen_at)

  return {
    runner,
    ...parsedLabels,
    sessions: computeUtilization(sessionUsed, sessionMax),
    submissions: computeUtilization(submissionUsed, submissionMax),
    hostMemory: computeHostMemoryMetrics(runner.hostMemory),
    hasHeartbeat,
    lastSeenAt,
    lastSeenRelative: formatRelativeAge(lastSeenAt, now),
    heartbeatFreshness: classifyHeartbeatFreshness(lastSeenAt, now),
    registeredRelative: formatRelativeAge(runner.registered_at, now),
  }
}

export function sortRunnersForDashboard(
  summaries: RunnerUsageSummary[],
): RunnerUsageSummary[] {
  return [...summaries].sort((a, b) => {
    const statusDiff =
      STATUS_SORT_ORDER[a.runner.status] - STATUS_SORT_ORDER[b.runner.status]
    if (statusDiff !== 0) return statusDiff
    const nameDiff = a.runner.name.localeCompare(b.runner.name)
    if (nameDiff !== 0) return nameDiff
    return a.runner.id.localeCompare(b.runner.id)
  })
}

export function computeFleetSummary(
  runners: RunnerRecord[],
  now: Date = new Date(),
): { fleet: FleetSummary; runners: RunnerUsageSummary[] } {
  const summaries = sortRunnersForDashboard(
    runners.map((runner) => computeRunnerUsage(runner, now)),
  )

  let activeCount = 0
  let staleCount = 0
  let drainingCount = 0
  let revokedCount = 0
  let deregisteredCount = 0

  let activeSessionUsed = 0
  let activeSessionMax = 0
  let activeSubmissionUsed = 0
  let activeSubmissionMax = 0

  const extraRuntimes = new Set<string>()
  const knownRuntimeSet = new Set<string>(PROBLEM_RUNTIMES)
  const activeRuntimeCounts = new Map<string, number>()
  const totalRuntimeCounts = new Map<string, number>()

  for (const summary of summaries) {
    switch (summary.runner.status) {
      case "active":
        activeCount += 1
        activeSessionUsed += summary.sessions.used
        activeSessionMax += summary.sessions.max
        activeSubmissionUsed += summary.submissions.used
        activeSubmissionMax += summary.submissions.max
        break
      case "stale":
        staleCount += 1
        break
      case "draining":
        drainingCount += 1
        break
      case "revoked":
        revokedCount += 1
        break
      case "deregistered":
        deregisteredCount += 1
        break
    }

    for (const runtime of summary.effectiveRuntimes) {
      if (!knownRuntimeSet.has(runtime)) {
        extraRuntimes.add(runtime)
      }
      totalRuntimeCounts.set(
        runtime,
        (totalRuntimeCounts.get(runtime) ?? 0) + 1,
      )
      if (summary.runner.status === "active") {
        activeRuntimeCounts.set(
          runtime,
          (activeRuntimeCounts.get(runtime) ?? 0) + 1,
        )
      }
    }
  }

  const orderedRuntimes = [
    ...PROBLEM_RUNTIMES,
    ...Array.from(extraRuntimes).sort((a, b) => a.localeCompare(b)),
  ]

  const runtimeCoverage: RuntimeCoverageItem[] = orderedRuntimes.map(
    (runtime) => {
      const activeRunnerCount = activeRuntimeCounts.get(runtime) ?? 0
      return {
        runtime,
        activeRunnerCount,
        totalRunnerCount: totalRuntimeCounts.get(runtime) ?? 0,
        online: activeRunnerCount > 0,
      }
    },
  )

  const onlineRuntimeCount = runtimeCoverage.filter((r) => r.online).length

  return {
    fleet: {
      totalRunners: summaries.length,
      activeCount,
      staleCount,
      drainingCount,
      revokedCount,
      deregisteredCount,
      sessions: computeUtilization(activeSessionUsed, activeSessionMax),
      submissions: computeUtilization(
        activeSubmissionUsed,
        activeSubmissionMax,
      ),
      runtimeCoverage,
      onlineRuntimeCount,
    },
    runners: summaries,
  }
}
