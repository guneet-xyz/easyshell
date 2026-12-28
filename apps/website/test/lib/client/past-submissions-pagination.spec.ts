import { describe, expect, it } from "vitest"

import {
  applyLoadMoreFailure,
  applyLoadMoreSuccess,
  beginLoadMore,
  createInitialPaginationState,
  getPaginationKey,
  mergeDisplayedSubmissions,
  reconcilePaginationState,
} from "@/lib/client/past-submissions-pagination"
import type { UserSubmissionSummary } from "@/lib/server/queries"

function makeSubmission(
  id: number,
  attemptNumber: number,
  status: UserSubmissionSummary["status"] = "passed",
): UserSubmissionSummary {
  return {
    id,
    input: `echo ${id}`,
    submittedAt: new Date("2026-12-10T12:00:00Z"),
    status,
    passedCount: status === "passed" ? 1 : 0,
    notGradedCount: 0,
    totalCount: 1,
    score: null,
    maxScore: null,
    attemptNumber,
  }
}

describe("past submissions pagination state", () => {
  it("happy path: appends older pages, deduplicates ids, and marks exhausted when hasMore is false", () => {
    const key = getPaginationKey(1, 60)
    const initial = createInitialPaginationState(key, 1)

    const started = beginLoadMore(initial, key)
    expect(started).not.toBeNull()
    expect(started!.state.isLoadingMore).toBe(true)
    expect(started!.requestGeneration).toBe(1)

    // Duplicate click while loading is ignored
    expect(beginLoadMore(started!.state, key)).toBeNull()

    const afterLoad = applyLoadMoreSuccess(
      started!.state,
      key,
      started!.requestGeneration,
      {
        submissions: [makeSubmission(10, 10), makeSubmission(9, 9)],
        totalCount: 60,
        hasMore: false,
      },
    )

    expect(afterLoad.isLoadingMore).toBe(false)
    expect(afterLoad.exhausted).toBe(true)
    expect(afterLoad.extraSubmissions.map((s) => s.id)).toEqual([10, 9])

    const merged = mergeDisplayedSubmissions(
      [makeSubmission(60, 60), makeSubmission(10, 10)],
      afterLoad.extraSubmissions,
    )
    expect(merged.map((s) => s.id)).toEqual([60, 10, 9])
  })

  it("preserves loaded older submissions during status-only polls when totalCount is unchanged", () => {
    const key = getPaginationKey(1, 60)
    const initial = createInitialPaginationState(key, 1)
    const started = beginLoadMore(initial, key)!
    const loaded = applyLoadMoreSuccess(
      started.state,
      key,
      started.requestGeneration,
      {
        submissions: [makeSubmission(10, 10)],
        totalCount: 60,
        hasMore: true,
      },
    )

    const reconciled = reconcilePaginationState(loaded, getPaginationKey(1, 60))
    expect(reconciled).toBe(loaded)
    expect(reconciled.extraSubmissions.map((s) => s.id)).toEqual([10])
  })

  it("resets extraSubmissions and exhausted when a new submission shifts totalCount", () => {
    const keyBefore = getPaginationKey(1, 60)
    const started = beginLoadMore(
      createInitialPaginationState(keyBefore, 1),
      keyBefore,
    )!
    const exhaustedState = applyLoadMoreSuccess(
      started.state,
      keyBefore,
      started.requestGeneration,
      {
        submissions: [makeSubmission(10, 10), makeSubmission(1, 1)],
        totalCount: 60,
        hasMore: false,
      },
    )
    expect(exhaustedState.exhausted).toBe(true)

    // Attempt #61 arrives via router.refresh(): totalCount changes from 60 -> 61
    const keyAfter = getPaginationKey(1, 61)
    const reset = reconcilePaginationState(exhaustedState, keyAfter)
    expect(reset.key).toBe(keyAfter)
    expect(reset.generation).toBe(exhaustedState.generation + 1)
    expect(reset.extraSubmissions).toEqual([])
    expect(reset.exhausted).toBe(false)
    expect(reset.isLoadingMore).toBe(false)
  })

  it("ignores stale async responses after switching problemId or shifting totalCount", () => {
    const keyA = getPaginationKey(1, 60)
    const startedOnA = beginLoadMore(
      createInitialPaginationState(keyA, 1),
      keyA,
    )!

    // User switches to problem 2 before problem 1's request resolves
    const keyB = getPaginationKey(2, 55)
    const stateOnB = reconcilePaginationState(startedOnA.state, keyB)
    expect(stateOnB.isLoadingMore).toBe(false)
    expect(stateOnB.extraSubmissions).toEqual([])

    // Stale response from problem 1 arrives
    const afterStaleSuccess = applyLoadMoreSuccess(
      stateOnB,
      keyB,
      startedOnA.requestGeneration,
      {
        submissions: [makeSubmission(10, 10)],
        totalCount: 60,
        hasMore: false,
      },
    )
    expect(afterStaleSuccess).toBe(stateOnB)
    expect(afterStaleSuccess.extraSubmissions).toEqual([])
    expect(afterStaleSuccess.exhausted).toBe(false)

    // Even if user switches back to problem 1 before the original request settles,
    // generation has advanced so the stale response is still ignored.
    const backOnA = reconcilePaginationState(stateOnB, keyA)
    const afterBackStale = applyLoadMoreSuccess(
      backOnA,
      keyA,
      startedOnA.requestGeneration,
      {
        submissions: [makeSubmission(10, 10)],
        totalCount: 60,
        hasMore: false,
      },
    )
    expect(afterBackStale).toBe(backOnA)
    expect(afterBackStale.extraSubmissions).toEqual([])
  })

  it("failure path: clears isLoadingMore for current request and marks stale failures without mutating new problem state", () => {
    const keyA = getPaginationKey(1, 60)
    const startedOnA = beginLoadMore(
      createInitialPaginationState(keyA, 1),
      keyA,
    )!

    const currentFailure = applyLoadMoreFailure(
      startedOnA.state,
      keyA,
      startedOnA.requestGeneration,
    )
    expect(currentFailure.stale).toBe(false)
    expect(currentFailure.state.isLoadingMore).toBe(false)

    // Stale failure after switching to problem 2 while problem 2 has its own load in flight
    const keyB = getPaginationKey(2, 55)
    const startedOnB = beginLoadMore(
      reconcilePaginationState(startedOnA.state, keyB),
      keyB,
    )!
    const staleFailure = applyLoadMoreFailure(
      startedOnB.state,
      keyB,
      startedOnA.requestGeneration,
    )
    expect(staleFailure.stale).toBe(true)
    expect(staleFailure.state.isLoadingMore).toBe(true)
  })

  it("marks exhausted when an empty page is returned", () => {
    const key = getPaginationKey(1, 60)
    const started = beginLoadMore(createInitialPaginationState(key, 1), key)!
    const afterEmpty = applyLoadMoreSuccess(
      started.state,
      key,
      started.requestGeneration,
      {
        submissions: [],
        totalCount: 0,
        hasMore: false,
      },
    )
    expect(afterEmpty.isLoadingMore).toBe(false)
    expect(afterEmpty.exhausted).toBe(true)
    expect(afterEmpty.extraSubmissions).toEqual([])
  })
})
