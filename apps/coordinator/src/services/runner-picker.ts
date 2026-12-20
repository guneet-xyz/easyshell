import { and, eq, isNull, sql } from "drizzle-orm"

import {
  runnerCapabilities,
  runnerHeartbeats,
  runners,
} from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"
import {
  DEFAULT_PROBLEM_RUNTIME,
  type ProblemRuntime,
} from "@easyshell/problems/schema"

import { db } from "../db"
import {
  estimateRuntimeMemoryMb,
  getRunnerEffectiveFreeMemMb,
  runnerHasSnapshotFor,
} from "./runner-memory-state"

const log = createLogger("coordinator:runner-picker")

export type PickedRunner = {
  id: string
  publicUrl: string
  secretCiphertext: string
  secretNonce: string
}

export type PickRunnerResult =
  | { status: "picked"; runner: PickedRunner }
  | { status: "no_capacity"; compatibleRunners: number }
  | { status: "no_matching_runtime"; totalActiveRunners: number }

function parseRuntimeValues(raw: unknown): string[] {
  if (typeof raw === "string") {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
  }
  if (Array.isArray(raw)) {
    return raw.flatMap((entry) =>
      typeof entry === "string" ? parseRuntimeValues(entry) : [],
    )
  }
  return []
}

/**
 * Extracts explicitly declared runtimes from a runner's `labels` JSONB object.
 * Supports `labels.runtime` (string or comma-separated string / array) and
 * `labels.runtimes` (comma-separated string or string array).
 */
export function extractRunnerRuntimes(labels: unknown): string[] {
  if (!labels || typeof labels !== "object" || Array.isArray(labels)) {
    return []
  }
  const record = labels as Record<string, unknown>
  const runtimes = new Set<string>([
    ...parseRuntimeValues(record.runtime),
    ...parseRuntimeValues(record.runtimes),
  ])
  return Array.from(runtimes)
}

/**
 * Extracts a finite numeric routing priority from `runner.labels.priority`.
 * Accepts finite numbers or numeric strings (e.g. `100` or `"100"`) and
 * defaults to `0` when omitted or invalid. Higher priority runners are picked
 * first whenever they are active and have spare capacity.
 */
export function extractRunnerPriority(labels: unknown): number {
  if (!labels || typeof labels !== "object" || Array.isArray(labels)) {
    return 0
  }
  const raw = (labels as Record<string, unknown>).priority
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : 0
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim()
    if (trimmed.length === 0) return 0
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

/**
 * Checks whether a runner's `labels` satisfy `requiredRuntime`.
 *
 * Backward compatibility: runners with `{}` or no explicit `runtime` /
 * `runtimes` label continue to match ONLY the default `"alpine-shell"` runtime.
 * Non-default runtimes (`linux-container`, `linux-systemd`, `docker-dind`,
 * `k8s-cluster`) require an explicit matching runtime label so Stage A
 * container labs (`linux-container`) remain cleanly separated from Stage B
 * VM-only labs (`linux-systemd`).
 */
export function runnerMatchesRuntime(
  labels: unknown,
  requiredRuntime: ProblemRuntime = DEFAULT_PROBLEM_RUNTIME,
): boolean {
  const declared = extractRunnerRuntimes(labels)
  if (declared.length === 0) {
    return requiredRuntime === DEFAULT_PROBLEM_RUNTIME
  }
  return declared.includes(requiredRuntime)
}

export async function pickRunnerWithReason(
  mode: "session" | "submission",
  requiredRuntime: ProblemRuntime = DEFAULT_PROBLEM_RUNTIME,
  requestedMemoryMb?: number,
  sidecarMemoryMb = 0,
): Promise<PickRunnerResult> {
  // Per-mode spare capacity from the latest heartbeat. COALESCE handles
  // runners that registered the capability but have not yet posted a
  // heartbeat — they are treated as zero-capacity until they do.
  const usedCol =
    mode === "submission"
      ? runnerHeartbeats.submissionConcurrencyUsed
      : runnerHeartbeats.sessionConcurrencyUsed
  const maxCol =
    mode === "submission"
      ? runnerHeartbeats.submissionConcurrencyMax
      : runnerHeartbeats.sessionConcurrencyMax

  const results = await db
    .select({
      id: runners.id,
      publicUrl: runners.publicUrl,
      secretCiphertext: runners.secretCiphertext,
      secretNonce: runners.secretNonce,
      labels: runners.labels,
      spareCapacity: sql<number>`COALESCE(${maxCol} - ${usedCol}, 0)`.as(
        "spare_capacity",
      ),
    })
    .from(runners)
    .innerJoin(
      runnerCapabilities,
      and(
        eq(runnerCapabilities.runnerId, runners.id),
        eq(runnerCapabilities.mode, mode),
      ),
    )
    .leftJoin(runnerHeartbeats, eq(runnerHeartbeats.runnerId, runners.id))
    .where(and(eq(runners.status, "active"), isNull(runners.revokedAt)))
    .orderBy(sql`spare_capacity DESC`)

  const compatible = results.filter((row) =>
    runnerMatchesRuntime(row.labels, requiredRuntime),
  )
  if (compatible.length === 0) {
    log.warn(
      {
        mode,
        runtime: requiredRuntime,
        compatible_runners: 0,
        total_active_runners: results.length,
      },
      "runner-picker.no-matching-runtime",
    )
    return {
      status: "no_matching_runtime",
      totalActiveRunners: results.length,
    }
  }

  const effectiveRequestedMemMb =
    requestedMemoryMb !== undefined &&
    Number.isFinite(requestedMemoryMb) &&
    requestedMemoryMb > 0
      ? Math.round(requestedMemoryMb)
      : undefined
  const safeSidecarMemMb =
    Number.isFinite(sidecarMemoryMb) && sidecarMemoryMb > 0
      ? Math.round(sidecarMemoryMb)
      : 0

  // Capture each compatible runner's live free RAM and snapshot-aware required
  // memory once so filtering and deterministic sorting observe a consistent
  // snapshot matching the runner's local admission gate to the exact MiB.
  const candidates = compatible.map((row) => {
    const effectiveFreeMemMb = getRunnerEffectiveFreeMemMb(row.id)
    const requiredMemMb =
      effectiveRequestedMemMb !== undefined
        ? estimateRuntimeMemoryMb(requiredRuntime, effectiveRequestedMemMb, {
            snapshotEnabled: runnerHasSnapshotFor(row.id, requiredRuntime),
          }) + safeSidecarMemMb
        : undefined
    return {
      row,
      priority: extractRunnerPriority(row.labels),
      effectiveFreeMemMb,
      requiredMemMb,
    }
  })

  const available = candidates
    .filter(({ row, effectiveFreeMemMb, requiredMemMb }) => {
      if (row.spareCapacity <= 0) return false
      if (
        requiredMemMb !== undefined &&
        effectiveFreeMemMb !== null &&
        effectiveFreeMemMb < requiredMemMb
      ) {
        return false
      }
      return true
    })
    .sort((a, b) => {
      const priorityDiff = b.priority - a.priority
      if (priorityDiff !== 0) return priorityDiff
      // Prefer runners reporting higher live effective free RAM; runners
      // without fresh host_memory telemetry sort cleanly after reporting
      // runners (-1) and break ties among themselves by spareCapacity DESC.
      const aMem = a.effectiveFreeMemMb ?? -1
      const bMem = b.effectiveFreeMemMb ?? -1
      const memDiff = bMem - aMem
      if (memDiff !== 0) return memDiff
      const capacityDiff = b.row.spareCapacity - a.row.spareCapacity
      if (capacityDiff !== 0) return capacityDiff
      return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0
    })

  const best = available[0]?.row
  if (!best) {
    const slotAvailableCount = candidates.filter(
      ({ row }) => row.spareCapacity > 0,
    ).length
    log.warn(
      {
        mode,
        runtime: requiredRuntime,
        ...(effectiveRequestedMemMb !== undefined
          ? { requested_memory_mb: effectiveRequestedMemMb }
          : {}),
        ...(safeSidecarMemMb > 0
          ? { sidecar_memory_mb: safeSidecarMemMb }
          : {}),
        compatible_runners: compatible.length,
        slot_available_runners: slotAvailableCount,
        total_active_runners: results.length,
        reason: slotAvailableCount > 0 ? "insufficient_host_memory" : "no_slot",
      },
      "runner-picker.no-capacity",
    )
    return {
      status: "no_capacity",
      compatibleRunners: compatible.length,
    }
  }

  return {
    status: "picked",
    runner: {
      id: best.id,
      publicUrl: best.publicUrl,
      secretCiphertext: best.secretCiphertext,
      secretNonce: best.secretNonce,
    },
  }
}

export async function pickRunner(
  mode: "session" | "submission",
  requiredRuntime: ProblemRuntime = DEFAULT_PROBLEM_RUNTIME,
  requestedMemoryMb?: number,
  sidecarMemoryMb = 0,
): Promise<PickedRunner | null> {
  const result = await pickRunnerWithReason(
    mode,
    requiredRuntime,
    requestedMemoryMb,
    sidecarMemoryMb,
  )
  return result.status === "picked" ? result.runner : null
}
