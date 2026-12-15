"use client"

import { useEffect, useSyncExternalStore } from "react"

import type { ProblemSolveStatus } from "@/lib/series"

export const PROBLEM_STATUS_EVENT = "easyshell:problem-solved"

export interface ProblemStatusEventDetail {
  problemSlug: string
  status: ProblemSolveStatus
}

const EMPTY_SNAPSHOT: Readonly<Record<string, ProblemSolveStatus>> =
  Object.freeze({})

let statusOverridesOwnerId: string | null = null
let statusOverridesSnapshot: Readonly<Record<string, ProblemSolveStatus>> =
  EMPTY_SNAPSHOT

const listeners = new Set<() => void>()
const newlyCreatedSubmissionIds = new Set<number>()
const refreshedSubmissionIds = new Set<number>()

let windowListenerAttached = false

function normalizeUserId(userId: string | null | undefined): string | null {
  if (typeof userId !== "string") return null
  const trimmed = userId.trim()
  return trimmed.length > 0 ? trimmed : null
}

function statusRank(status: ProblemSolveStatus | null | undefined): number {
  if (status === "solved") return 2
  if (status === "attempted") return 1
  return 0
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener()
  }
}

/**
 * Monotonically merges a server-provided status with an optimistic client status.
 * `solved` strictly outranks `attempted`, which outranks `null`/`undefined`.
 */
export function mergeProblemStatus(
  serverStatus: ProblemSolveStatus | null | undefined,
  optimisticStatus: ProblemSolveStatus | null | undefined,
): ProblemSolveStatus | null {
  if (serverStatus === "solved" || optimisticStatus === "solved") {
    return "solved"
  }
  if (serverStatus === "attempted" || optimisticStatus === "attempted") {
    return "attempted"
  }
  return null
}

function applyStatusUpdate(
  problemSlug: string,
  status: ProblemSolveStatus,
): boolean {
  const normalizedSlug = problemSlug.trim()
  if (normalizedSlug.length === 0) return false

  const current = statusOverridesSnapshot[normalizedSlug]
  if (statusRank(current) >= statusRank(status)) {
    return false
  }

  statusOverridesSnapshot = {
    ...statusOverridesSnapshot,
    [normalizedSlug]: status,
  }

  notifyListeners()

  return true
}

function handleWindowProblemStatusEvent(event: Event): void {
  const customEvent = event as CustomEvent<Partial<ProblemStatusEventDetail>>
  const detail = customEvent.detail
  if (
    !detail ||
    typeof detail.problemSlug !== "string" ||
    (detail.status !== "solved" && detail.status !== "attempted")
  ) {
    return
  }

  applyStatusUpdate(detail.problemSlug, detail.status)
}

function ensureWindowListener(): void {
  if (windowListenerAttached || typeof window === "undefined") return
  window.addEventListener(PROBLEM_STATUS_EVENT, handleWindowProblemStatusEvent)
  windowListenerAttached = true
}

function detachWindowListenerIfIdle(): void {
  if (
    !windowListenerAttached ||
    listeners.size > 0 ||
    typeof window === "undefined"
  ) {
    return
  }
  window.removeEventListener(
    PROBLEM_STATUS_EVENT,
    handleWindowProblemStatusEvent,
  )
  windowListenerAttached = false
}

/**
 * Clears all optimistic problem status overrides and per-submission client
 * tracking state (called on logout or account switch).
 */
export function clearProblemStatusOverrides(): void {
  const hadOverrides = statusOverridesSnapshot !== EMPTY_SNAPSHOT
  statusOverridesOwnerId = null
  statusOverridesSnapshot = EMPTY_SNAPSHOT
  newlyCreatedSubmissionIds.clear()
  refreshedSubmissionIds.clear()
  if (hadOverrides) {
    notifyListeners()
  }
}

/**
 * Scopes client-side optimistic overrides to the active authenticated user ID.
 *
 * - `userA -> null` (logout): clears overrides and resets owner to `null`.
 * - `userA -> userB` (account switch): clears overrides and sets owner to `userB`.
 * - `null -> anonUserId` (guest auto-creation during the same session): preserves
 *   any in-flight optimistic override and binds it to `anonUserId`.
 */
export function syncProblemStatusOwner(userId: string | null): void {
  const nextOwnerId = normalizeUserId(userId)

  if (statusOverridesOwnerId === nextOwnerId) {
    return
  }

  if (statusOverridesOwnerId !== null) {
    const hadOverrides = statusOverridesSnapshot !== EMPTY_SNAPSHOT
    statusOverridesOwnerId = nextOwnerId
    statusOverridesSnapshot = EMPTY_SNAPSHOT
    newlyCreatedSubmissionIds.clear()
    refreshedSubmissionIds.clear()
    if (hadOverrides) {
      notifyListeners()
    }
    return
  }

  // Previous owner was null (unauthenticated -> newly created guest/signed-in user):
  // bind any in-flight optimistic status updates to the new session owner.
  statusOverridesOwnerId = nextOwnerId
}

export function getProblemStatusOwner(): string | null {
  return statusOverridesOwnerId
}

/**
 * Records and broadcasts a client-side problem status transition (e.g. the exact
 * moment confetti fires on a passing script or live_verify submission).
 * Returns `true` if the optimistic client status upgraded.
 */
export function notifyProblemStatusChange(
  problemSlug: string,
  status: ProblemSolveStatus = "solved",
): boolean {
  const normalizedSlug = problemSlug.trim()
  if (normalizedSlug.length === 0) return false

  const changed = applyStatusUpdate(normalizedSlug, status)

  if (typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(
      new CustomEvent<ProblemStatusEventDetail>(PROBLEM_STATUS_EVENT, {
        detail: { problemSlug: normalizedSlug, status },
      }),
    )
  }

  return changed
}

export function getProblemStatusOverridesSnapshot(): Readonly<
  Record<string, ProblemSolveStatus>
> {
  return statusOverridesSnapshot
}

export function subscribeProblemStatusOverrides(
  listener: () => void,
): () => void {
  ensureWindowListener()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    detachWindowListenerIfIdle()
  }
}

export function markNewlyCreatedSubmission(submissionId: number): void {
  if (Number.isInteger(submissionId) && submissionId > 0) {
    newlyCreatedSubmissionIds.add(submissionId)
  }
}

export function isNewlyCreatedSubmission(submissionId: number): boolean {
  return newlyCreatedSubmissionIds.has(submissionId)
}

export function markSubmissionRefreshed(submissionId: number): void {
  if (Number.isInteger(submissionId) && submissionId > 0) {
    refreshedSubmissionIds.add(submissionId)
  }
}

export function hasSubmissionRefreshed(submissionId: number): boolean {
  return refreshedSubmissionIds.has(submissionId)
}

export function clearSubmissionRefreshed(submissionId: number): void {
  refreshedSubmissionIds.delete(submissionId)
}

export function resetProblemStatusSyncForTest(): void {
  statusOverridesOwnerId = null
  statusOverridesSnapshot = EMPTY_SNAPSHOT
  newlyCreatedSubmissionIds.clear()
  refreshedSubmissionIds.clear()
  notifyListeners()
  listeners.clear()
  if (windowListenerAttached && typeof window !== "undefined") {
    window.removeEventListener(
      PROBLEM_STATUS_EVENT,
      handleWindowProblemStatusEvent,
    )
    windowListenerAttached = false
  }
}

export function useProblemStatusOverrides(
  userId?: string | null,
): Readonly<Record<string, ProblemSolveStatus>> {
  const hasExplicitOwner = userId !== undefined
  const normalizedUserId = normalizeUserId(userId)

  useEffect(() => {
    if (!hasExplicitOwner) return
    syncProblemStatusOwner(normalizedUserId)
  }, [hasExplicitOwner, normalizedUserId])

  const snapshot = useSyncExternalStore(
    subscribeProblemStatusOverrides,
    getProblemStatusOverridesSnapshot,
    () => EMPTY_SNAPSHOT,
  )

  if (!hasExplicitOwner) {
    return snapshot
  }

  // Never expose stale overrides to unauthenticated visitors or after a user switch.
  if (normalizedUserId === null) {
    return EMPTY_SNAPSHOT
  }
  if (
    statusOverridesOwnerId !== null &&
    statusOverridesOwnerId !== normalizedUserId
  ) {
    return EMPTY_SNAPSHOT
  }

  return snapshot
}

export function useProblemStatus(
  problemSlug: string,
  serverStatus: ProblemSolveStatus | null | undefined,
  userId?: string | null,
): ProblemSolveStatus | null {
  const overrides = useProblemStatusOverrides(userId)
  return mergeProblemStatus(serverStatus, overrides[problemSlug])
}
