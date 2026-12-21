// ==========================================
// In-memory capacity service.
//
// Single source of truth for the runner's live capacity (both global and
// per-runtime concurrency caps). Both the heartbeat loop (workers/heartbeat.ts)
// and the health.capacity tRPC procedure (router.ts) read from `getCapacity()`.
// Job-accept, session-create, session-end, and recovery paths mutate the
// counters via the reserve/increment/decrement helpers — never by touching
// module-level state directly.
//
// Invariants:
// - Global `sessionUsed` always equals the sum of all per-runtime session
//   counts, and global `submissionUsed` always equals the sum of all
//   per-runtime submission counts (zero counter drift).
// - When a `slotKey` (container name / job id) is supplied, acquire and
//   release are tracked per key so duplicate releases are strictly idempotent
//   even when other slots of the same runtime remain active.
// - Counters reset to 0 on process restart; `workers/recovery.ts` restores
//   both global and per-runtime active session counts for surviving sessions.
// ==========================================

import { DEFAULT_PROBLEM_RUNTIME } from "@easyshell/problems/schema"

import { env } from "../env"

let submissionUsed = 0
let sessionUsed = 0
let draining = false

const runtimeSessionUsed = new Map<string, number>()
const runtimeSubmissionUsed = new Map<string, number>()

const heldSessionSlots = new Map<string, string>()
const heldSubmissionSlots = new Map<string, string>()

/**
 * Marks the runner as draining (or clears draining). While draining is `true`,
 * `tryReserveSession` and `tryReserveSubmission` reject all new reservations
 * immediately so late-arriving requests fail cleanly without starting new work.
 */
export function setDraining(value: boolean): void {
  draining = value
}

export function isDraining(): boolean {
  return draining
}

function normalizeRuntime(runtime?: string | null): string {
  const trimmed = runtime?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_PROBLEM_RUNTIME
}

export function getRuntimeSessionCap(
  runtime?: string | null,
): number | undefined {
  const rt = normalizeRuntime(runtime)
  const caps = env.RUNNER_RUNTIME_SESSION_CAPS as
    Record<string, number | undefined> | undefined
  return caps?.[rt]
}

export function getRuntimeSubmissionCap(
  runtime?: string | null,
): number | undefined {
  const rt = normalizeRuntime(runtime)
  const caps = env.RUNNER_RUNTIME_SUBMISSION_CAPS as
    Record<string, number | undefined> | undefined
  return caps?.[rt]
}

export function getRuntimeSessionUsed(runtime?: string | null): number {
  return runtimeSessionUsed.get(normalizeRuntime(runtime)) ?? 0
}

export function getRuntimeSubmissionUsed(runtime?: string | null): number {
  return runtimeSubmissionUsed.get(normalizeRuntime(runtime)) ?? 0
}

function addRuntimeCount(map: Map<string, number>, rt: string): void {
  map.set(rt, (map.get(rt) ?? 0) + 1)
}

function subRuntimeCount(map: Map<string, number>, rt: string): boolean {
  const current = map.get(rt) ?? 0
  if (current <= 0) return false
  if (current === 1) {
    map.delete(rt)
  } else {
    map.set(rt, current - 1)
  }
  return true
}

/**
 * Atomically checks and reserves one submission slot against BOTH
 * `env.SUBMISSION_MAX_CONCURRENCY` and optional
 * `env.RUNNER_RUNTIME_SUBMISSION_CAPS[runtime]`.
 */
export function tryReserveSubmission(
  runtime?: string | null,
  slotKey?: string,
): boolean {
  if (draining) {
    return false
  }
  const rt = normalizeRuntime(runtime)
  if (slotKey && heldSubmissionSlots.has(slotKey)) {
    return true
  }
  if (submissionUsed >= env.SUBMISSION_MAX_CONCURRENCY) {
    return false
  }
  const runtimeCap = getRuntimeSubmissionCap(rt)
  const runtimeUsed = runtimeSubmissionUsed.get(rt) ?? 0
  if (runtimeCap !== undefined && runtimeUsed >= runtimeCap) {
    return false
  }
  submissionUsed++
  addRuntimeCount(runtimeSubmissionUsed, rt)
  if (slotKey) {
    heldSubmissionSlots.set(slotKey, rt)
  }
  return true
}

export function incrementSubmission(
  runtime?: string | null,
  slotKey?: string,
): void {
  const rt = normalizeRuntime(runtime)
  if (slotKey && heldSubmissionSlots.has(slotKey)) {
    return
  }
  submissionUsed++
  addRuntimeCount(runtimeSubmissionUsed, rt)
  if (slotKey) {
    heldSubmissionSlots.set(slotKey, rt)
  }
}

export function decrementSubmission(
  runtime?: string | null,
  slotKey?: string,
): void {
  if (slotKey) {
    const heldRt = heldSubmissionSlots.get(slotKey)
    if (!heldRt) return
    heldSubmissionSlots.delete(slotKey)
    if (subRuntimeCount(runtimeSubmissionUsed, heldRt)) {
      submissionUsed = Math.max(0, submissionUsed - 1)
    }
    return
  }
  const rt = normalizeRuntime(runtime)
  if (subRuntimeCount(runtimeSubmissionUsed, rt)) {
    submissionUsed = Math.max(0, submissionUsed - 1)
  }
}

export function incrementSession(
  runtime?: string | null,
  slotKey?: string,
): void {
  const rt = normalizeRuntime(runtime)
  if (slotKey && heldSessionSlots.has(slotKey)) {
    return
  }
  sessionUsed++
  addRuntimeCount(runtimeSessionUsed, rt)
  if (slotKey) {
    heldSessionSlots.set(slotKey, rt)
  }
}

/**
 * Atomically checks and reserves one session slot against BOTH
 * `env.SESSION_MAX_CONCURRENCY` and optional
 * `env.RUNNER_RUNTIME_SESSION_CAPS[runtime]`. Returns `true` if a slot was
 * reserved (caller must release it via `decrementSession(runtime, slotKey)` on
 * failure or when the session ends), or `false` if global or per-runtime
 * capacity is exhausted.
 */
export function tryReserveSession(
  runtime?: string | null,
  slotKey?: string,
): boolean {
  if (draining) {
    return false
  }
  const rt = normalizeRuntime(runtime)
  if (slotKey && heldSessionSlots.has(slotKey)) {
    return true
  }
  if (sessionUsed >= env.SESSION_MAX_CONCURRENCY) {
    return false
  }
  const runtimeCap = getRuntimeSessionCap(rt)
  const runtimeUsed = runtimeSessionUsed.get(rt) ?? 0
  if (runtimeCap !== undefined && runtimeUsed >= runtimeCap) {
    return false
  }
  sessionUsed++
  addRuntimeCount(runtimeSessionUsed, rt)
  if (slotKey) {
    heldSessionSlots.set(slotKey, rt)
  }
  return true
}

export function decrementSession(
  runtime?: string | null,
  slotKey?: string,
): void {
  if (slotKey) {
    const heldRt = heldSessionSlots.get(slotKey)
    if (!heldRt) return
    heldSessionSlots.delete(slotKey)
    if (subRuntimeCount(runtimeSessionUsed, heldRt)) {
      sessionUsed = Math.max(0, sessionUsed - 1)
    }
    return
  }
  const rt = normalizeRuntime(runtime)
  if (subRuntimeCount(runtimeSessionUsed, rt)) {
    sessionUsed = Math.max(0, sessionUsed - 1)
  }
}

export interface CapacitySnapshot {
  session_used: number
  session_max: number
  submission_used: number
  submission_max: number
}

export interface RuntimeSlotSnapshot {
  used: number
  max?: number
}

export interface RuntimeCapacitySnapshot {
  sessions: Record<string, RuntimeSlotSnapshot>
  submissions: Record<string, RuntimeSlotSnapshot>
}

export function getCapacity(): CapacitySnapshot {
  return {
    session_used: sessionUsed,
    session_max: env.SESSION_MAX_CONCURRENCY,
    submission_used: submissionUsed,
    submission_max: env.SUBMISSION_MAX_CONCURRENCY,
  }
}

export function getRuntimeCapacity(): RuntimeCapacitySnapshot {
  const sessionCaps = (env.RUNNER_RUNTIME_SESSION_CAPS ?? {}) as Record<
    string,
    number | undefined
  >
  const submissionCaps = (env.RUNNER_RUNTIME_SUBMISSION_CAPS ?? {}) as Record<
    string,
    number | undefined
  >

  const sessions: Record<string, RuntimeSlotSnapshot> = {}
  const sessionKeys = new Set([
    ...runtimeSessionUsed.keys(),
    ...Object.keys(sessionCaps),
  ])
  for (const rt of sessionKeys) {
    const max = sessionCaps[rt]
    sessions[rt] = {
      used: runtimeSessionUsed.get(rt) ?? 0,
      ...(max !== undefined ? { max } : {}),
    }
  }

  const submissions: Record<string, RuntimeSlotSnapshot> = {}
  const submissionKeys = new Set([
    ...runtimeSubmissionUsed.keys(),
    ...Object.keys(submissionCaps),
  ])
  for (const rt of submissionKeys) {
    const max = submissionCaps[rt]
    submissions[rt] = {
      used: runtimeSubmissionUsed.get(rt) ?? 0,
      ...(max !== undefined ? { max } : {}),
    }
  }

  return { sessions, submissions }
}
