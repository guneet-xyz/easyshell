import {
  GRADING_MODES,
  PROBLEM_RUNTIMES,
  type GradingMode,
  type ProblemRuntime,
} from "@easyshell/problems/schema"

export type TagCount = {
  tag: string
  count: number
}

export const DEFAULT_VISIBLE_TAG_LIMIT = 12

export const BROWSE_DIFFICULTIES = ["easy", "medium", "hard"] as const
export type BrowseDifficulty = (typeof BROWSE_DIFFICULTIES)[number]

export const BROWSE_STATUS_FILTERS = [
  "all",
  "unsolved",
  "attempted",
  "solved",
  "bookmarked",
] as const
export type BrowseStatusFilter = (typeof BROWSE_STATUS_FILTERS)[number]

export const BROWSE_SORT_OPTIONS = [
  "id-asc",
  "id-desc",
  "difficulty-asc",
  "difficulty-desc",
] as const
export type BrowseSortOption = (typeof BROWSE_SORT_OPTIONS)[number]

export const BROWSE_PAGE_SIZES = [25, 50, 100] as const
export type BrowsePageSize = (typeof BROWSE_PAGE_SIZES)[number]
export const DEFAULT_BROWSE_PAGE_SIZE: BrowsePageSize = 25

export type BrowseRuntimeFilter = "all" | ProblemRuntime
export type BrowseGradingFilter = "all" | GradingMode

export interface BrowseProblemItem {
  id: number
  slug: string
  title: string
  description: string
  difficulty: BrowseDifficulty
  tags: ReadonlyArray<string>
  runtime: ProblemRuntime
  grading_mode: GradingMode
  status?: "attempted" | "solved"
  firstTry?: boolean
  bookmarked?: boolean
  seriesSlugs?: ReadonlyArray<string>
  seriesNames?: ReadonlyArray<string>
  trackSlugs?: ReadonlyArray<string>
}

export interface BrowseFilterState {
  search: string
  status: BrowseStatusFilter
  difficulties: Set<BrowseDifficulty>
  tags: Set<string>
  series: string | null
  track: string | null
  runtime: BrowseRuntimeFilter
  grading: BrowseGradingFilter
  sort: BrowseSortOption
  page: number
  pageSize: BrowsePageSize
  showTags: boolean
}

export interface BrowseValidFilterOptions {
  validTags?: ReadonlySet<string>
  validSeries?: ReadonlySet<string>
  validTracks?: ReadonlySet<string>
}

export interface PaginationResult<T> {
  items: Array<T>
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
  startIndex: number
  endIndex: number
  hasPreviousPage: boolean
  hasNextPage: boolean
}

export const BROWSE_RUNTIME_LABELS: Record<ProblemRuntime, string> = {
  "alpine-shell": "Alpine",
  "linux-container": "Ubuntu",
  "linux-systemd": "Linux VM",
  "docker-dind": "Docker",
  "k8s-cluster": "Kubernetes",
}

export const BROWSE_GRADING_LABELS: Record<GradingMode, string> = {
  script: "Script",
  live_verify: "Live Verify",
}

export const BROWSE_STATUS_LABELS: Record<BrowseStatusFilter, string> = {
  all: "All",
  unsolved: "Unsolved",
  attempted: "Attempted",
  solved: "Solved",
  bookmarked: "Bookmarked",
}

export function getRuntimeLabel(runtime: ProblemRuntime): string {
  return BROWSE_RUNTIME_LABELS[runtime] ?? runtime
}

export function getGradingModeLabel(gradingMode: GradingMode): string {
  return BROWSE_GRADING_LABELS[gradingMode] ?? gradingMode
}

export function createDefaultBrowseFilterState(): BrowseFilterState {
  return {
    search: "",
    status: "all",
    difficulties: new Set<BrowseDifficulty>(),
    tags: new Set<string>(),
    series: null,
    track: null,
    runtime: "all",
    grading: "all",
    sort: "id-asc",
    page: 1,
    pageSize: DEFAULT_BROWSE_PAGE_SIZE,
    showTags: false,
  }
}

/**
 * Matches a problem against the browse page's opt-in tag filter.
 *
 * When no tags are selected (`selectedTags.size === 0`), every problem matches.
 * Selecting one or more tags narrows the list to problems carrying at least one
 * selected tag.
 */
export function matchesProblemTagFilter(
  problemTags: ReadonlyArray<string>,
  selectedTags: ReadonlySet<string>,
): boolean {
  if (selectedTags.size === 0) {
    return true
  }
  return problemTags.some((tag) => selectedTags.has(tag))
}

/**
 * Counts how many problems carry each tag and sorts deterministically by
 * problem count descending, breaking ties alphabetically.
 */
export function getTagCounts(
  problems: ReadonlyArray<{ tags: ReadonlyArray<string> }>,
): Array<TagCount> {
  const counts = new Map<string, number>()

  for (const problem of problems) {
    for (const tag of new Set(problem.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/**
 * Returns the tags to display in the sidebar filter card.
 *
 * When collapsed, shows the top `limit` tags plus any currently selected tags
 * that fall beyond the cutoff so active filters never disappear from view.
 */
export function getVisibleTags(
  tagCounts: ReadonlyArray<TagCount>,
  selectedTags: ReadonlySet<string>,
  expanded: boolean,
  limit: number = DEFAULT_VISIBLE_TAG_LIMIT,
): Array<TagCount> {
  if (expanded || tagCounts.length <= limit) {
    return [...tagCounts]
  }

  return tagCounts.filter(
    (entry, index) => index < limit || selectedTags.has(entry.tag),
  )
}

function normalizeCompact(text: string): string {
  return text.toLowerCase().replaceAll("-", "").replaceAll(" ", "")
}

/**
 * Matches a problem against a free-text search query.
 *
 * Splits multi-word queries on whitespace; every token must match at least one
 * searchable field (problem ID / `#ID`, title, slug, description, tags,
 * series names/slugs, or track slugs).
 */
export function matchesProblemSearch(
  problem: Pick<
    BrowseProblemItem,
    | "id"
    | "slug"
    | "title"
    | "description"
    | "tags"
    | "seriesSlugs"
    | "seriesNames"
    | "trackSlugs"
  >,
  query: string,
): boolean {
  const trimmed = query.trim().toLowerCase()
  if (trimmed.length === 0) {
    return true
  }

  const tokens = trimmed.split(/\s+/).filter((t) => t.length > 0)
  if (tokens.length === 0) {
    return true
  }

  const idString = String(problem.id)
  const hashIdString = `#${idString}`
  const titleLower = problem.title.toLowerCase()
  const titleCompact = normalizeCompact(problem.title)
  const slugLower = problem.slug.toLowerCase()
  const slugCompact = normalizeCompact(problem.slug)
  const descLower = problem.description.toLowerCase().replaceAll("`", "")
  const tagsLower = problem.tags.map((t) => t.toLowerCase())
  const seriesSlugsLower = (problem.seriesSlugs ?? []).map((s) =>
    s.toLowerCase(),
  )
  const seriesNamesLower = (problem.seriesNames ?? []).map((s) =>
    s.toLowerCase(),
  )
  const trackSlugsLower = (problem.trackSlugs ?? []).map((t) => t.toLowerCase())

  return tokens.every((token) => {
    const cleanToken = token.startsWith("#") ? token.slice(1) : token
    const compactToken = normalizeCompact(token)

    if (token.startsWith("#") && cleanToken.length > 0) {
      if (idString === cleanToken || hashIdString === token) {
        return true
      }
      if (idString.includes(cleanToken)) {
        return true
      }
    }

    if (idString === token) return true
    if (titleLower.includes(token) || slugLower.includes(token)) return true
    if (
      compactToken.length > 0 &&
      (titleCompact.includes(compactToken) ||
        slugCompact.includes(compactToken))
    ) {
      return true
    }
    if (descLower.includes(token)) return true
    if (tagsLower.some((t) => t.includes(token))) return true
    if (seriesSlugsLower.some((s) => s.includes(token))) return true
    if (seriesNamesLower.some((s) => s.includes(token))) return true
    if (trackSlugsLower.some((t) => t.includes(token))) return true
    return false
  })
}

export function matchesProblemStatusFilter(
  problem: Pick<BrowseProblemItem, "status" | "bookmarked">,
  statusFilter: BrowseStatusFilter,
  hasSession: boolean,
): boolean {
  if (!hasSession || statusFilter === "all") {
    return true
  }
  switch (statusFilter) {
    case "solved":
      return problem.status === "solved"
    case "attempted":
      return problem.status === "attempted"
    case "unsolved":
      return problem.status !== "solved"
    case "bookmarked":
      return Boolean(problem.bookmarked)
  }
}

export function filterAndSortBrowseProblems<T extends BrowseProblemItem>(
  problems: ReadonlyArray<T>,
  state: BrowseFilterState,
  options?: { hasSession?: boolean },
): Array<T> {
  const hasSession = options?.hasSession ?? true
  const hasDifficultyFilter =
    state.difficulties.size > 0 &&
    state.difficulties.size < BROWSE_DIFFICULTIES.length

  const filtered = problems.filter((problem) => {
    if (!matchesProblemSearch(problem, state.search)) return false
    if (!matchesProblemStatusFilter(problem, state.status, hasSession)) {
      return false
    }
    if (hasDifficultyFilter && !state.difficulties.has(problem.difficulty)) {
      return false
    }
    if (!matchesProblemTagFilter(problem.tags, state.tags)) return false
    if (
      state.series !== null &&
      !(problem.seriesSlugs ?? []).includes(state.series)
    ) {
      return false
    }
    if (
      state.track !== null &&
      !(problem.trackSlugs ?? []).includes(state.track)
    ) {
      return false
    }
    if (state.runtime !== "all" && problem.runtime !== state.runtime) {
      return false
    }
    if (state.grading !== "all" && problem.grading_mode !== state.grading) {
      return false
    }
    return true
  })

  return filtered.sort((a, b) => {
    switch (state.sort) {
      case "id-desc":
        return b.id - a.id
      case "difficulty-asc": {
        const diff =
          BROWSE_DIFFICULTIES.indexOf(a.difficulty) -
          BROWSE_DIFFICULTIES.indexOf(b.difficulty)
        return diff !== 0 ? diff : a.id - b.id
      }
      case "difficulty-desc": {
        const diff =
          BROWSE_DIFFICULTIES.indexOf(b.difficulty) -
          BROWSE_DIFFICULTIES.indexOf(a.difficulty)
        return diff !== 0 ? diff : a.id - b.id
      }
      case "id-asc":
      default:
        return a.id - b.id
    }
  })
}

export function paginateItems<T>(
  items: ReadonlyArray<T>,
  requestedPage: number,
  pageSize: number = DEFAULT_BROWSE_PAGE_SIZE,
): PaginationResult<T> {
  const safePageSize =
    Number.isInteger(pageSize) && pageSize > 0
      ? pageSize
      : DEFAULT_BROWSE_PAGE_SIZE
  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize))
  const safeRequested =
    Number.isFinite(requestedPage) && requestedPage >= 1
      ? Math.floor(requestedPage)
      : 1
  const page = Math.min(safeRequested, totalPages)

  if (totalItems === 0) {
    return {
      items: [],
      page: 1,
      pageSize: safePageSize,
      totalItems: 0,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
      hasPreviousPage: false,
      hasNextPage: false,
    }
  }

  const zeroStart = (page - 1) * safePageSize
  const sliced = items.slice(zeroStart, zeroStart + safePageSize)

  return {
    items: sliced,
    page,
    pageSize: safePageSize,
    totalItems,
    totalPages,
    startIndex: zeroStart + 1,
    endIndex: zeroStart + sliced.length,
    hasPreviousPage: page > 1,
    hasNextPage: page < totalPages,
  }
}

export function getPaginationPageNumbers(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 1) return [1]
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1)
  }

  const clamped = Math.max(1, Math.min(currentPage, totalPages))
  const pages: Array<number | "ellipsis"> = [1]

  const windowStart = Math.max(2, clamped - 1)
  const windowEnd = Math.min(totalPages - 1, clamped + 1)

  if (windowStart > 2) {
    pages.push("ellipsis")
  }

  for (let p = windowStart; p <= windowEnd; p += 1) {
    pages.push(p)
  }

  if (windowEnd < totalPages - 1) {
    pages.push("ellipsis")
  }

  pages.push(totalPages)
  return pages
}

export function formatBrowseResultCount(
  pagination: Pick<
    PaginationResult<unknown>,
    "totalItems" | "startIndex" | "endIndex"
  >,
  totalCatalogCount: number,
): string {
  const noun = totalCatalogCount === 1 ? "problem" : "problems"
  if (pagination.totalItems === 0) {
    return `0 of ${totalCatalogCount} ${noun}`
  }

  if (pagination.totalItems < totalCatalogCount) {
    return `Showing ${pagination.startIndex}–${pagination.endIndex} of ${pagination.totalItems} matching (${totalCatalogCount} total)`
  }

  return `Showing ${pagination.startIndex}–${pagination.endIndex} of ${totalCatalogCount} ${noun}`
}

type SearchParamsInput =
  | URLSearchParams
  | { get: (key: string) => string | null }
  | Record<string, string | string[] | undefined>

function readParam(params: SearchParamsInput, key: string): string | null {
  if (typeof (params as { get?: unknown }).get === "function") {
    return (params as { get: (k: string) => string | null }).get(key)
  }
  const raw = (params as Record<string, string | string[] | undefined>)[key]
  if (Array.isArray(raw)) return raw[0] ?? null
  return typeof raw === "string" ? raw : null
}

function isBrowseStatusFilter(value: string): value is BrowseStatusFilter {
  return (BROWSE_STATUS_FILTERS as ReadonlyArray<string>).includes(value)
}

function isBrowseDifficulty(value: string): value is BrowseDifficulty {
  return (BROWSE_DIFFICULTIES as ReadonlyArray<string>).includes(value)
}

function isBrowseSortOption(value: string): value is BrowseSortOption {
  return (BROWSE_SORT_OPTIONS as ReadonlyArray<string>).includes(value)
}

function isProblemRuntime(value: string): value is ProblemRuntime {
  return (PROBLEM_RUNTIMES as ReadonlyArray<string>).includes(value)
}

function isGradingMode(value: string): value is GradingMode {
  return (GRADING_MODES as ReadonlyArray<string>).includes(value)
}

function isBrowsePageSize(value: number): value is BrowsePageSize {
  return (BROWSE_PAGE_SIZES as ReadonlyArray<number>).includes(value)
}

export function parseBrowseSearchParams(
  params: SearchParamsInput,
  validOptions?: BrowseValidFilterOptions,
): BrowseFilterState {
  const state = createDefaultBrowseFilterState()

  const rawQuery = readParam(params, "q")
  if (rawQuery !== null) {
    state.search = rawQuery.trim()
  }

  const rawStatus = readParam(params, "status")?.trim().toLowerCase()
  if (rawStatus && isBrowseStatusFilter(rawStatus)) {
    state.status = rawStatus
  }

  const rawDifficulty = readParam(params, "difficulty")
  if (rawDifficulty) {
    const parsedDiffs = new Set<BrowseDifficulty>()
    for (const part of rawDifficulty.split(",")) {
      const normalized = part.trim().toLowerCase()
      if (isBrowseDifficulty(normalized)) {
        parsedDiffs.add(normalized)
      }
    }
    if (parsedDiffs.size > 0 && parsedDiffs.size < BROWSE_DIFFICULTIES.length) {
      state.difficulties = parsedDiffs
    }
  }

  const rawTags = readParam(params, "tags")
  if (rawTags) {
    const parsedTags = new Set<string>()
    for (const part of rawTags.split(",")) {
      const normalized = part.trim().toLowerCase()
      if (!normalized) continue
      if (validOptions?.validTags && !validOptions.validTags.has(normalized)) {
        continue
      }
      parsedTags.add(normalized)
    }
    state.tags = parsedTags
  }

  const rawSeries = readParam(params, "series")?.trim().toLowerCase()
  if (rawSeries) {
    if (!validOptions?.validSeries || validOptions.validSeries.has(rawSeries)) {
      state.series = rawSeries
    }
  }

  const rawTrack = readParam(params, "track")?.trim().toLowerCase()
  if (rawTrack) {
    if (!validOptions?.validTracks || validOptions.validTracks.has(rawTrack)) {
      state.track = rawTrack
    }
  }

  const rawRuntime = readParam(params, "runtime")?.trim().toLowerCase()
  if (rawRuntime && isProblemRuntime(rawRuntime)) {
    state.runtime = rawRuntime
  }

  const rawGrading = readParam(params, "grading")?.trim().toLowerCase()
  if (rawGrading && isGradingMode(rawGrading)) {
    state.grading = rawGrading
  }

  const rawSort = readParam(params, "sort")?.trim().toLowerCase()
  if (rawSort && isBrowseSortOption(rawSort)) {
    state.sort = rawSort
  }

  const rawPage = readParam(params, "page")?.trim()
  if (rawPage && /^\d+$/.test(rawPage)) {
    const parsedPage = Number.parseInt(rawPage, 10)
    if (Number.isSafeInteger(parsedPage) && parsedPage >= 1) {
      state.page = parsedPage
    }
  }

  const rawPageSize = readParam(params, "pageSize")?.trim()
  if (rawPageSize && /^\d+$/.test(rawPageSize)) {
    const parsedPageSize = Number.parseInt(rawPageSize, 10)
    if (isBrowsePageSize(parsedPageSize)) {
      state.pageSize = parsedPageSize
    }
  }

  const rawShowTags = readParam(params, "showTags")?.trim().toLowerCase()
  if (rawShowTags === "1" || rawShowTags === "true") {
    state.showTags = true
  }

  return state
}

export function serializeBrowseSearchParams(
  state: BrowseFilterState,
): URLSearchParams {
  const params = new URLSearchParams()

  const trimmedSearch = state.search.trim()
  if (trimmedSearch.length > 0) {
    params.set("q", trimmedSearch)
  }

  if (state.status !== "all") {
    params.set("status", state.status)
  }

  if (
    state.difficulties.size > 0 &&
    state.difficulties.size < BROWSE_DIFFICULTIES.length
  ) {
    const orderedDiffs = BROWSE_DIFFICULTIES.filter((d) =>
      state.difficulties.has(d),
    )
    params.set("difficulty", orderedDiffs.join(","))
  }

  if (state.tags.size > 0) {
    const sortedTags = Array.from(state.tags).sort((a, b) => a.localeCompare(b))
    params.set("tags", sortedTags.join(","))
  }

  if (state.series) {
    params.set("series", state.series)
  }

  if (state.track) {
    params.set("track", state.track)
  }

  if (state.runtime !== "all") {
    params.set("runtime", state.runtime)
  }

  if (state.grading !== "all") {
    params.set("grading", state.grading)
  }

  if (state.sort !== "id-asc") {
    params.set("sort", state.sort)
  }

  if (state.page > 1) {
    params.set("page", String(Math.floor(state.page)))
  }

  if (state.pageSize !== DEFAULT_BROWSE_PAGE_SIZE) {
    params.set("pageSize", String(state.pageSize))
  }

  if (state.showTags) {
    params.set("showTags", "1")
  }

  return params
}

export function countActiveBrowseFilters(
  state: BrowseFilterState,
  options?: { hasSession?: boolean },
): number {
  const hasSession = options?.hasSession ?? true
  let count = 0
  if (state.search.trim().length > 0) count += 1
  if (hasSession && state.status !== "all") count += 1
  if (
    state.difficulties.size > 0 &&
    state.difficulties.size < BROWSE_DIFFICULTIES.length
  ) {
    count += state.difficulties.size
  }
  count += state.tags.size
  if (state.series !== null) count += 1
  if (state.track !== null) count += 1
  if (state.runtime !== "all") count += 1
  if (state.grading !== "all") count += 1
  return count
}

export function hasActiveBrowseFilters(
  state: BrowseFilterState,
  options?: { hasSession?: boolean },
): boolean {
  return countActiveBrowseFilters(state, options) > 0 || state.sort !== "id-asc"
}

export function getStatusCounts(
  problems: ReadonlyArray<Pick<BrowseProblemItem, "status" | "bookmarked">>,
): Record<BrowseStatusFilter, number> {
  let solved = 0
  let attempted = 0
  let unsolved = 0
  let bookmarked = 0

  for (const problem of problems) {
    if (problem.status === "solved") {
      solved += 1
    } else {
      unsolved += 1
      if (problem.status === "attempted") {
        attempted += 1
      }
    }
    if (problem.bookmarked) {
      bookmarked += 1
    }
  }

  return {
    all: problems.length,
    unsolved,
    attempted,
    solved,
    bookmarked,
  }
}

export function getDifficultyCounts(
  problems: ReadonlyArray<Pick<BrowseProblemItem, "difficulty">>,
): Record<BrowseDifficulty, number> {
  const counts: Record<BrowseDifficulty, number> = {
    easy: 0,
    medium: 0,
    hard: 0,
  }
  for (const problem of problems) {
    counts[problem.difficulty] += 1
  }
  return counts
}

export function getRuntimeCounts(
  problems: ReadonlyArray<Pick<BrowseProblemItem, "runtime">>,
): Array<{ runtime: ProblemRuntime; label: string; count: number }> {
  const counts = new Map<ProblemRuntime, number>()
  for (const problem of problems) {
    counts.set(problem.runtime, (counts.get(problem.runtime) ?? 0) + 1)
  }

  return PROBLEM_RUNTIMES.filter(
    (runtime) => (counts.get(runtime) ?? 0) > 0,
  ).map((runtime) => ({
    runtime,
    label: getRuntimeLabel(runtime),
    count: counts.get(runtime) ?? 0,
  }))
}

export function getGradingModeCounts(
  problems: ReadonlyArray<Pick<BrowseProblemItem, "grading_mode">>,
): Array<{ grading: GradingMode; label: string; count: number }> {
  const counts = new Map<GradingMode, number>()
  for (const problem of problems) {
    counts.set(
      problem.grading_mode,
      (counts.get(problem.grading_mode) ?? 0) + 1,
    )
  }

  return GRADING_MODES.filter((mode) => (counts.get(mode) ?? 0) > 0).map(
    (mode) => ({
      grading: mode,
      label: getGradingModeLabel(mode),
      count: counts.get(mode) ?? 0,
    }),
  )
}
