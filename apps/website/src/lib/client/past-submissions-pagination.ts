import type {
  UserSubmissionsPage,
  UserSubmissionSummary,
} from "@/lib/server/queries"

export type PastSubmissionsPaginationState = {
  key: string
  generation: number
  extraSubmissions: UserSubmissionSummary[]
  isLoadingMore: boolean
  exhausted: boolean
}

export function getPaginationKey(
  problemId: number,
  totalCount: number,
): string {
  return `${problemId}:${totalCount}`
}

export function createInitialPaginationState(
  key: string,
  generation = 0,
): PastSubmissionsPaginationState {
  return {
    key,
    generation,
    extraSubmissions: [],
    isLoadingMore: false,
    exhausted: false,
  }
}

export function reconcilePaginationState(
  state: PastSubmissionsPaginationState,
  activeKey: string,
): PastSubmissionsPaginationState {
  if (state.key === activeKey) return state
  return createInitialPaginationState(activeKey, state.generation + 1)
}

export function beginLoadMore(
  state: PastSubmissionsPaginationState,
  activeKey: string,
): { state: PastSubmissionsPaginationState; requestGeneration: number } | null {
  const current = reconcilePaginationState(state, activeKey)
  if (current.isLoadingMore) return null
  return {
    state: {
      ...current,
      isLoadingMore: true,
    },
    requestGeneration: current.generation,
  }
}

export function applyLoadMoreSuccess(
  state: PastSubmissionsPaginationState,
  activeKey: string,
  requestGeneration: number,
  nextPage: UserSubmissionsPage,
): PastSubmissionsPaginationState {
  const current = reconcilePaginationState(state, activeKey)
  if (current.generation !== requestGeneration) {
    return current
  }
  if (nextPage.submissions.length === 0) {
    return {
      ...current,
      isLoadingMore: false,
      exhausted: true,
    }
  }
  const seen = new Set(current.extraSubmissions.map((s) => s.id))
  return {
    ...current,
    extraSubmissions: [
      ...current.extraSubmissions,
      ...nextPage.submissions.filter((s) => !seen.has(s.id)),
    ],
    isLoadingMore: false,
    exhausted: !nextPage.hasMore,
  }
}

export function applyLoadMoreFailure(
  state: PastSubmissionsPaginationState,
  activeKey: string,
  requestGeneration: number,
): { state: PastSubmissionsPaginationState; stale: boolean } {
  const current = reconcilePaginationState(state, activeKey)
  if (current.generation !== requestGeneration) {
    return { state: current, stale: true }
  }
  return {
    state: {
      ...current,
      isLoadingMore: false,
    },
    stale: false,
  }
}

export function mergeDisplayedSubmissions(
  pageOne: UserSubmissionSummary[],
  extraSubmissions: UserSubmissionSummary[],
): UserSubmissionSummary[] {
  if (extraSubmissions.length === 0) return pageOne
  const seen = new Set(pageOne.map((s) => s.id))
  return [...pageOne, ...extraSubmissions.filter((s) => !seen.has(s.id))]
}
