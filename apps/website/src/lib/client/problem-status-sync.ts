"use client"

import { useSyncExternalStore } from "react"

import type { ProblemSolveStatus } from "@/lib/series"

export const PROBLEM_STATUS_EVENT = "easyshell:problem-solved"

export interface ProblemStatusEventDetail {
  problemSlug: string
  status: ProblemSolveStatus
}

const EMPTY_SNAPSHOT: Readonly<Record<string, ProblemSolveStatus>> =
  Object.freeze({})

let statusOverridesSnapshot: Readonly<Record<string, ProblemSolveStatus>> =
  EMPTY_SNAPSHOT

const listeners = new Set<() => void>()
const newlyCreatedSubmissionIds = new Set<number>()
const refreshedSubmissionIds = new Set<number>()

let windowListenerAttached = false

function statusRank(status: ProblemSolveStatus | null | undefined): number {
  if (status === "solved") return 2
  if (status === "attempted") return 1
  return 0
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

  for (const listener of listeners) {
    listener()
  }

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
  statusOverridesSnapshot = EMPTY_SNAPSHOT
  newlyCreatedSubmissionIds.clear()
  refreshedSubmissionIds.clear()
  for (const listener of listeners) {
    listener()
  }
  listeners.clear()
  if (windowListenerAttached && typeof window !== "undefined") {
    window.removeEventListener(
      PROBLEM_STATUS_EVENT,
      handleWindowProblemStatusEvent,
    )
    windowListenerAttached = false
  }
}

export function useProblemStatusOverrides(): Readonly<
  Record<string, ProblemSolveStatus>
> {
  return useSyncExternalStore(
    subscribeProblemStatusOverrides,
    getProblemStatusOverridesSnapshot,
    () => EMPTY_SNAPSHOT,
  )
}

export function useProblemStatus(
  problemSlug: string,
  serverStatus: ProblemSolveStatus | null | undefined,
): ProblemSolveStatus | null {
  const overrides = useProblemStatusOverrides()
  return mergeProblemStatus(serverStatus, overrides[problemSlug])
}
