"use client"

import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { PiCaretDown, PiCaretUp } from "react-icons/pi"

import type { GradingMode, ProblemRuntime } from "@easyshell/problems/schema"

import { DesktopContainer, MobileContainer } from "@/components/media"
import { Problems } from "@/components/problems"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  BROWSE_DIFFICULTIES,
  BROWSE_PAGE_SIZES,
  BROWSE_STATUS_FILTERS,
  BROWSE_STATUS_LABELS,
  countActiveBrowseFilters,
  createDefaultBrowseFilterState,
  DEFAULT_VISIBLE_TAG_LIMIT,
  filterAndSortBrowseProblems,
  formatBrowseResultCount,
  getDifficultyCounts,
  getGradingModeCounts,
  getGradingModeLabel,
  getPaginationPageNumbers,
  getRuntimeCounts,
  getRuntimeLabel,
  getStatusCounts,
  getTagCounts,
  getVisibleTags,
  hasActiveBrowseFilters,
  paginateItems,
  parseBrowseSearchParams,
  serializeBrowseSearchParams,
  type BrowseDifficulty,
  type BrowseFilterState,
  type BrowsePageSize,
  type BrowseProblemItem,
  type BrowseSortOption,
  type BrowseStatusFilter,
} from "@/lib/browse-filters"
import { cn } from "@/lib/utils"

export interface BrowseSeriesOption {
  slug: string
  name: string
  count: number
}

export interface BrowseTrackOption {
  slug: string
  code: string
  name: string
  count: number
}

const FOCUS_RING =
  "focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none"

const SEARCH_DEBOUNCE_MS = 220

const SORT_LABELS: Record<BrowseSortOption, string> = {
  "id-asc": "ID (Ascending)",
  "id-desc": "ID (Descending)",
  "difficulty-asc": "Difficulty (Easy → Hard)",
  "difficulty-desc": "Difficulty (Hard → Easy)",
}

function difficultyActiveClass(difficulty: BrowseDifficulty): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300"
    case "medium":
      return "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-300"
    case "hard":
      return "border-rose-500/40 bg-rose-500/15 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/20 dark:text-rose-300"
  }
}

export function ProblemList({
  problems,
  tags,
  seriesOptions = [],
  trackOptions = [],
  hasSession = false,
}: {
  problems: Array<BrowseProblemItem>
  tags: Array<string>
  seriesOptions?: Array<BrowseSeriesOption>
  trackOptions?: Array<BrowseTrackOption>
  hasSession?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const sectionTopRef = useRef<HTMLDivElement>(null)
  const searchParamsString = searchParams.toString()

  const validOptions = useMemo(
    () => ({
      validTags: new Set(tags),
      validSeries: new Set(seriesOptions.map((s) => s.slug)),
      validTracks: new Set(trackOptions.map((t) => t.slug)),
    }),
    [tags, seriesOptions, trackOptions],
  )

  const urlState = useMemo(
    () =>
      parseBrowseSearchParams(
        new URLSearchParams(searchParamsString),
        validOptions,
      ),
    [searchParamsString, validOptions],
  )

  // Local input buffer so typing is zero-latency while URL sync is debounced.
  const [searchInput, setSearchInput] = useState(urlState.search)
  const [tagsExpanded, setTagsExpanded] = useState(false)
  const pendingQueriesRef = useRef<Set<string>>(new Set())
  const searchDebounceTimerRef = useRef<number | null>(null)
  // Latest committed state until the URL catches up, so a debounced search
  // update cannot bring back filters that were just reset.
  const pendingStateRef = useRef<BrowseFilterState | null>(null)

  const cancelPendingSearchDebounce = useCallback(() => {
    if (searchDebounceTimerRef.current !== null) {
      window.clearTimeout(searchDebounceTimerRef.current)
      searchDebounceTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (pendingQueriesRef.current.has(searchParamsString)) {
      pendingQueriesRef.current.delete(searchParamsString)
      if (
        pendingStateRef.current &&
        serializeBrowseSearchParams(pendingStateRef.current).toString() ===
          searchParamsString
      ) {
        pendingStateRef.current = null
      }
      return
    }
    // External navigation (e.g. browser Back/Forward): sync search input from URL.
    pendingQueriesRef.current.clear()
    pendingStateRef.current = null
    cancelPendingSearchDebounce()
    setSearchInput(urlState.search)
  }, [cancelPendingSearchDebounce, searchParamsString, urlState.search])

  const commitState = useCallback(
    (
      nextState: BrowseFilterState,
      options?: { replace?: boolean; scrollToTop?: boolean },
    ) => {
      cancelPendingSearchDebounce()
      const serialized = serializeBrowseSearchParams(nextState).toString()
      if (serialized === searchParamsString) {
        return
      }
      if (pendingQueriesRef.current.size > 16) {
        pendingQueriesRef.current.clear()
      }
      pendingQueriesRef.current.add(serialized)
      pendingStateRef.current = nextState
      const nextUrl = serialized ? `${pathname}?${serialized}` : pathname
      if (options?.replace) {
        router.replace(nextUrl, { scroll: false })
      } else {
        router.push(nextUrl, { scroll: false })
      }
      if (options?.scrollToTop && sectionTopRef.current) {
        sectionTopRef.current.scrollIntoView({
          behavior: "smooth",
          block: "start",
        })
      }
    },
    [cancelPendingSearchDebounce, pathname, router, searchParamsString],
  )

  // Debounce free-text search changes into the URL without polluting history.
  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === (pendingStateRef.current ?? urlState).search) {
      cancelPendingSearchDebounce()
      return
    }
    cancelPendingSearchDebounce()
    searchDebounceTimerRef.current = window.setTimeout(() => {
      searchDebounceTimerRef.current = null
      commitState(
        {
          ...(pendingStateRef.current ?? urlState),
          search: trimmed,
          page: 1,
        },
        { replace: true },
      )
    }, SEARCH_DEBOUNCE_MS)
    return () => cancelPendingSearchDebounce()
  }, [cancelPendingSearchDebounce, commitState, searchInput, urlState])

  // Apply live searchInput immediately for instant client filtering while typing,
  // and immediately preview page 1 when the search query differs from the URL.
  const effectiveState = useMemo<BrowseFilterState>(() => {
    const trimmedSearch = searchInput.trim()
    return {
      ...urlState,
      search: trimmedSearch,
      page: trimmedSearch !== urlState.search ? 1 : urlState.page,
    }
  }, [searchInput, urlState])

  const updateFilter = useCallback(
    (
      updater: (prev: BrowseFilterState) => BrowseFilterState,
      options?: {
        preservePage?: boolean
        replace?: boolean
        scrollToTop?: boolean
      },
    ) => {
      const draft = updater({
        ...effectiveState,
        difficulties: new Set(effectiveState.difficulties),
        tags: new Set(effectiveState.tags),
      })
      const next: BrowseFilterState = {
        ...draft,
        page: options?.preservePage ? draft.page : 1,
      }
      commitState(next, options)
    },
    [commitState, effectiveState],
  )

  const resetAllFilters = useCallback(() => {
    setSearchInput("")
    const defaults = createDefaultBrowseFilterState()
    defaults.showTags = effectiveState.showTags
    defaults.pageSize = effectiveState.pageSize
    commitState(defaults)
  }, [commitState, effectiveState.pageSize, effectiveState.showTags])

  const tagCounts = useMemo(() => {
    const computed = getTagCounts(problems)
    const seen = new Set(computed.map((entry) => entry.tag))
    const missing = tags
      .filter((tag) => !seen.has(tag))
      .sort((a, b) => a.localeCompare(b))
      .map((tag) => ({ tag, count: 0 }))
    return [...computed, ...missing]
  }, [problems, tags])

  const statusCounts = useMemo(() => getStatusCounts(problems), [problems])
  const difficultyCounts = useMemo(
    () => getDifficultyCounts(problems),
    [problems],
  )
  const runtimeCounts = useMemo(() => getRuntimeCounts(problems), [problems])
  const gradingCounts = useMemo(
    () => getGradingModeCounts(problems),
    [problems],
  )

  const visibleTags = useMemo(
    () =>
      getVisibleTags(
        tagCounts,
        effectiveState.tags,
        tagsExpanded,
        DEFAULT_VISIBLE_TAG_LIMIT,
      ),
    [tagCounts, effectiveState.tags, tagsExpanded],
  )

  const hasHiddenTags = tagCounts.length > DEFAULT_VISIBLE_TAG_LIMIT

  const filteredProblems = useMemo(
    () =>
      filterAndSortBrowseProblems(problems, effectiveState, {
        hasSession,
      }),
    [problems, effectiveState, hasSession],
  )

  const pagination = useMemo(
    () =>
      paginateItems(
        filteredProblems,
        effectiveState.page,
        effectiveState.pageSize,
      ),
    [filteredProblems, effectiveState.page, effectiveState.pageSize],
  )

  const pageNumbers = useMemo(
    () => getPaginationPageNumbers(pagination.page, pagination.totalPages),
    [pagination.page, pagination.totalPages],
  )

  const activeFilterCount = useMemo(
    () => countActiveBrowseFilters(effectiveState, { hasSession }),
    [effectiveState, hasSession],
  )

  const hasAnyActiveFilter = useMemo(
    () => hasActiveBrowseFilters(effectiveState, { hasSession }),
    [effectiveState, hasSession],
  )

  const resultSummary = useMemo(
    () => formatBrowseResultCount(pagination, problems.length),
    [pagination, problems.length],
  )

  const seriesNameBySlug = useMemo(
    () => new Map(seriesOptions.map((s) => [s.slug, s.name])),
    [seriesOptions],
  )
  const trackNameBySlug = useMemo(
    () => new Map(trackOptions.map((t) => [t.slug, `${t.code} Track`])),
    [trackOptions],
  )

  const selectedCollectionValue = effectiveState.track
    ? `track:${effectiveState.track}`
    : effectiveState.series
      ? `series:${effectiveState.series}`
      : "all"

  const handleCollectionChange = (value: string) => {
    updateFilter((prev) => {
      if (value.startsWith("track:")) {
        return {
          ...prev,
          track: value.slice("track:".length),
          series: null,
        }
      }
      if (value.startsWith("series:")) {
        return {
          ...prev,
          series: value.slice("series:".length),
          track: null,
        }
      }
      return { ...prev, series: null, track: null }
    })
  }

  const toggleDifficulty = (difficulty: BrowseDifficulty) => {
    updateFilter((prev) => {
      const next = new Set(prev.difficulties)
      if (next.has(difficulty)) {
        next.delete(difficulty)
      } else {
        next.add(difficulty)
      }
      if (next.size === BROWSE_DIFFICULTIES.length) {
        next.clear()
      }
      return { ...prev, difficulties: next }
    })
  }

  const toggleTag = (tag: string) => {
    updateFilter((prev) => {
      const next = new Set(prev.tags)
      if (next.has(tag)) {
        next.delete(tag)
      } else {
        next.add(tag)
      }
      return { ...prev, tags: next }
    })
  }

  const setStatus = (status: BrowseStatusFilter) => {
    updateFilter((prev) => ({ ...prev, status }))
  }

  const setRuntime = (runtime: "all" | ProblemRuntime) => {
    updateFilter((prev) => ({ ...prev, runtime }))
  }

  const setGrading = (grading: "all" | GradingMode) => {
    updateFilter((prev) => ({ ...prev, grading }))
  }

  const setSort = (sort: BrowseSortOption) => {
    updateFilter((prev) => ({ ...prev, sort }))
  }

  const setPageSize = (pageSize: BrowsePageSize) => {
    updateFilter((prev) => ({ ...prev, pageSize }))
  }

  const goToPage = (nextPage: number) => {
    if (
      nextPage < 1 ||
      nextPage > pagination.totalPages ||
      nextPage === pagination.page
    ) {
      return
    }
    updateFilter((prev) => ({ ...prev, page: nextPage }), {
      preservePage: true,
      scrollToTop: true,
    })
  }

  // Active filter removable chips shown above the table
  const activeChips: Array<{
    key: string
    label: string
    onRemove: () => void
  }> = []
  if (effectiveState.search.length > 0) {
    activeChips.push({
      key: "search",
      label: `Search: "${effectiveState.search}"`,
      onRemove: () => {
        setSearchInput("")
        commitState({ ...effectiveState, search: "", page: 1 })
      },
    })
  }
  if (hasSession && effectiveState.status !== "all") {
    activeChips.push({
      key: "status",
      label: `Status: ${BROWSE_STATUS_LABELS[effectiveState.status]}`,
      onRemove: () => setStatus("all"),
    })
  }
  if (effectiveState.track) {
    activeChips.push({
      key: "track",
      label: `Track: ${trackNameBySlug.get(effectiveState.track) ?? effectiveState.track}`,
      onRemove: () => updateFilter((prev) => ({ ...prev, track: null })),
    })
  }
  if (effectiveState.series) {
    activeChips.push({
      key: "series",
      label: `Series: ${seriesNameBySlug.get(effectiveState.series) ?? effectiveState.series}`,
      onRemove: () => updateFilter((prev) => ({ ...prev, series: null })),
    })
  }
  for (const d of BROWSE_DIFFICULTIES) {
    if (effectiveState.difficulties.has(d)) {
      activeChips.push({
        key: `difficulty:${d}`,
        label: `Difficulty: ${d[0]!.toUpperCase()}${d.slice(1)}`,
        onRemove: () => toggleDifficulty(d),
      })
    }
  }
  if (effectiveState.grading !== "all") {
    activeChips.push({
      key: "grading",
      label: `Grading: ${getGradingModeLabel(effectiveState.grading)}`,
      onRemove: () => setGrading("all"),
    })
  }
  if (effectiveState.runtime !== "all") {
    activeChips.push({
      key: "runtime",
      label: `Runtime: ${getRuntimeLabel(effectiveState.runtime)}`,
      onRemove: () => setRuntime("all"),
    })
  }
  for (const tag of Array.from(effectiveState.tags).sort((a, b) =>
    a.localeCompare(b),
  )) {
    activeChips.push({
      key: `tag:${tag}`,
      label: `Tag: ${tag}`,
      onRemove: () => toggleTag(tag),
    })
  }

  const linkContext = useMemo(() => {
    if (effectiveState.series) return { series: effectiveState.series }
    if (effectiveState.track) return { track: effectiveState.track }
    return undefined
  }, [effectiveState.series, effectiveState.track])

  const signInHref = useMemo(() => {
    const callback = searchParamsString
      ? `${pathname}?${searchParamsString}`
      : pathname
    return `/login?callback=${encodeURIComponent(callback)}`
  }, [pathname, searchParamsString])

  const renderFiltersContent = (showHeader: boolean) => (
    <div className="flex w-full flex-col gap-3.5">
      {showHeader ? (
        <div className="flex items-center justify-between px-1">
          <span className="font-geist-mono text-xs font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
            Filters
          </span>
          {hasAnyActiveFilter ? (
            <button
              type="button"
              onClick={resetAllFilters}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-emerald-700 transition-colors hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300",
                FOCUS_RING,
              )}
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              Reset all
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Status Filter (signed-in & guest sessions) */}
      {hasSession ? (
        <Card className="rounded-xl border-neutral-200/80 p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/75">
          <div className="mb-2.5 text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
            Status
          </div>
          <div
            role="group"
            aria-label="Filter by solve status"
            className="flex flex-wrap gap-1.5"
          >
            {BROWSE_STATUS_FILTERS.map((statusOption) => {
              const active = effectiveState.status === statusOption
              return (
                <button
                  key={statusOption}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatus(statusOption)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                    FOCUS_RING,
                    active
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300"
                      : "border-neutral-200 bg-neutral-50/70 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:bg-neutral-800",
                  )}
                >
                  <span>{BROWSE_STATUS_LABELS[statusOption]}</span>
                  <span
                    className={cn(
                      "font-geist-mono text-[10px] tabular-nums",
                      active
                        ? "text-emerald-800 dark:text-emerald-200"
                        : "text-neutral-600 dark:text-neutral-400",
                    )}
                  >
                    {statusCounts[statusOption]}
                  </span>
                </button>
              )
            })}
          </div>
        </Card>
      ) : null}

      {/* Series / Track Filter */}
      {seriesOptions.length > 0 || trackOptions.length > 0 ? (
        <Card className="rounded-xl border-neutral-200/80 p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/75">
          <div className="mb-2 flex items-center justify-between">
            <label
              htmlFor="browse-collection-filter"
              className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400"
            >
              Series / Track
            </label>
            {selectedCollectionValue !== "all" ? (
              <button
                type="button"
                onClick={() => handleCollectionChange("all")}
                className={cn(
                  "cursor-pointer rounded text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-100",
                  FOCUS_RING,
                )}
              >
                Clear
              </button>
            ) : null}
          </div>
          <select
            id="browse-collection-filter"
            value={selectedCollectionValue}
            onChange={(e) => handleCollectionChange(e.target.value)}
            className={cn(
              "h-9 w-full rounded-lg border border-neutral-200 bg-neutral-50/80 px-2.5 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-700",
              FOCUS_RING,
            )}
          >
            <option value="all">All Series &amp; Tracks</option>
            {trackOptions.length > 0 ? (
              <optgroup label="Certification Tracks">
                {trackOptions.map((track) => (
                  <option key={track.slug} value={`track:${track.slug}`}>
                    {track.code} Track ({track.count})
                  </option>
                ))}
              </optgroup>
            ) : null}
            {seriesOptions.length > 0 ? (
              <optgroup label="Practice Series">
                {seriesOptions.map((series) => (
                  <option key={series.slug} value={`series:${series.slug}`}>
                    {series.name} ({series.count})
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </Card>
      ) : null}

      {/* Difficulty Filter */}
      <Card className="rounded-xl border-neutral-200/80 p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/75">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
            Difficulty
          </span>
          {effectiveState.difficulties.size > 0 ? (
            <button
              type="button"
              onClick={() =>
                updateFilter((prev) => ({
                  ...prev,
                  difficulties: new Set<BrowseDifficulty>(),
                }))
              }
              className={cn(
                "cursor-pointer rounded text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-100",
                FOCUS_RING,
              )}
            >
              Clear
            </button>
          ) : null}
        </div>
        <div
          role="group"
          aria-label="Filter by difficulty"
          className="grid grid-cols-3 gap-1.5"
        >
          {BROWSE_DIFFICULTIES.map((difficulty) => {
            const active = effectiveState.difficulties.has(difficulty)
            return (
              <button
                key={difficulty}
                type="button"
                aria-pressed={active}
                onClick={() => toggleDifficulty(difficulty)}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-medium capitalize transition-colors",
                  FOCUS_RING,
                  active
                    ? difficultyActiveClass(difficulty)
                    : "border-neutral-200 bg-neutral-50/70 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:bg-neutral-800",
                )}
              >
                <span>{difficulty}</span>
                <span
                  className={cn(
                    "font-geist-mono text-[10px] tabular-nums",
                    active
                      ? "text-current"
                      : "text-neutral-600 dark:text-neutral-400",
                  )}
                >
                  {difficultyCounts[difficulty]}
                </span>
              </button>
            )
          })}
        </div>
      </Card>

      {/* Environment & Grading Mode */}
      {gradingCounts.length > 1 || runtimeCounts.length > 1 ? (
        <Card className="rounded-xl border-neutral-200/80 p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/75">
          <div className="mb-2.5 text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
            Lab Mode &amp; Runtime
          </div>
          <div className="flex flex-col gap-3">
            {gradingCounts.length > 1 ? (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Grading
                </div>
                <div
                  role="group"
                  aria-label="Filter by grading mode"
                  className="flex flex-wrap gap-1.5"
                >
                  <button
                    type="button"
                    aria-pressed={effectiveState.grading === "all"}
                    onClick={() => setGrading("all")}
                    className={cn(
                      "inline-flex cursor-pointer items-center rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                      FOCUS_RING,
                      effectiveState.grading === "all"
                        ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950"
                        : "border-neutral-200 bg-neutral-50/70 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-300 dark:hover:border-neutral-700",
                    )}
                  >
                    All
                  </button>
                  {gradingCounts.map(({ grading, label, count }) => {
                    const active = effectiveState.grading === grading
                    return (
                      <button
                        key={grading}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setGrading(active ? "all" : grading)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                          FOCUS_RING,
                          active
                            ? "border-violet-500/40 bg-violet-500/15 text-violet-700 dark:border-violet-500/40 dark:bg-violet-500/20 dark:text-violet-300"
                            : "border-neutral-200 bg-neutral-50/70 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-300 dark:hover:border-neutral-700",
                        )}
                      >
                        <span>{label}</span>
                        <span
                          className={cn(
                            "font-geist-mono text-[10px] tabular-nums",
                            active
                              ? "text-current"
                              : "text-neutral-600 dark:text-neutral-400",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {runtimeCounts.length > 1 ? (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Runtime
                </div>
                <div
                  role="group"
                  aria-label="Filter by runtime environment"
                  className="flex flex-wrap gap-1.5"
                >
                  <button
                    type="button"
                    aria-pressed={effectiveState.runtime === "all"}
                    onClick={() => setRuntime("all")}
                    className={cn(
                      "inline-flex cursor-pointer items-center rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                      FOCUS_RING,
                      effectiveState.runtime === "all"
                        ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950"
                        : "border-neutral-200 bg-neutral-50/70 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-300 dark:hover:border-neutral-700",
                    )}
                  >
                    All
                  </button>
                  {runtimeCounts.map(({ runtime, label, count }) => {
                    const active = effectiveState.runtime === runtime
                    return (
                      <button
                        key={runtime}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRuntime(active ? "all" : runtime)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                          FOCUS_RING,
                          active
                            ? "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-300"
                            : "border-neutral-200 bg-neutral-50/70 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-300 dark:hover:border-neutral-700",
                        )}
                      >
                        <span>{label}</span>
                        <span
                          className={cn(
                            "font-geist-mono text-[10px] tabular-nums",
                            active
                              ? "text-current"
                              : "text-neutral-600 dark:text-neutral-400",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {/* Canonical Tags */}
      <Card className="rounded-xl border-neutral-200/80 p-3.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/75">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
            Tags
          </span>
          {effectiveState.tags.size > 0 ? (
            <button
              type="button"
              className={cn(
                "cursor-pointer rounded text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-100",
                FOCUS_RING,
              )}
              onClick={() =>
                updateFilter((prev) => ({
                  ...prev,
                  tags: new Set<string>(),
                }))
              }
            >
              Clear ({effectiveState.tags.size})
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {visibleTags.map(({ tag, count }) => {
            const isSelected = effectiveState.tags.has(tag)
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleTag(tag)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors",
                  FOCUS_RING,
                  isSelected
                    ? "border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-800 dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
                    : "border-neutral-200 bg-neutral-100/80 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-200/80 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-neutral-600 dark:hover:bg-neutral-800",
                )}
              >
                <span>{tag}</span>
                <span
                  className={cn(
                    "font-geist-mono text-[10px] tabular-nums",
                    isSelected
                      ? "text-neutral-200 dark:text-neutral-700"
                      : "text-neutral-600 dark:text-neutral-400",
                  )}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>
        {hasHiddenTags ? (
          <button
            type="button"
            className={cn(
              "mt-2 flex w-full cursor-pointer items-center justify-center gap-1 rounded-md py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200",
              FOCUS_RING,
            )}
            onClick={() => setTagsExpanded((prev) => !prev)}
          >
            {tagsExpanded ? (
              <>
                <PiCaretUp className="size-3.5" />
                <span>Show fewer tags</span>
              </>
            ) : (
              <>
                <PiCaretDown className="size-3.5" />
                <span>Show all {tagCounts.length} tags</span>
              </>
            )}
          </button>
        ) : null}
      </Card>

      {/* Display Option */}
      <button
        type="button"
        aria-pressed={effectiveState.showTags}
        onClick={() =>
          updateFilter((prev) => ({ ...prev, showTags: !prev.showTags }), {
            preservePage: true,
          })
        }
        className={cn(
          "flex w-full cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium transition-colors",
          FOCUS_RING,
          effectiveState.showTags
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "border-neutral-200/80 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950/75 dark:text-neutral-300 dark:hover:bg-neutral-900",
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <Tag className="size-3.5" aria-hidden="true" />
          Show tags &amp; slugs in rows
        </span>
        <span className="font-geist-mono text-[11px]">
          {effectiveState.showTags ? "ON" : "OFF"}
        </span>
      </button>
    </div>
  )

  return (
    <section
      ref={sectionTopRef}
      aria-labelledby="browse-problems-heading"
      className="scroll-mt-4"
    >
      {/* Header Row */}
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2
            id="browse-problems-heading"
            className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white"
          >
            Problems
          </h2>
          <p
            aria-live="polite"
            className="mt-0.5 font-geist-mono text-xs text-neutral-500 sm:text-sm dark:text-neutral-400"
          >
            {resultSummary}
          </p>
        </div>

        <MobileContainer className="w-fit">
          <Dialog>
            <DialogTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn("relative gap-1.5", FOCUS_RING)}
                aria-label="Open problem filters"
              >
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                <span>Filters</span>
                {activeFilterCount > 0 ? (
                  <span className="ml-0.5 flex size-5 items-center justify-center rounded-full bg-emerald-700 font-geist-mono text-[10px] font-semibold text-white dark:bg-emerald-500 dark:text-neutral-950">
                    {activeFilterCount}
                  </span>
                ) : null}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] w-[calc(100%-1.5rem)] overflow-y-auto p-4 sm:max-w-sm">
              <div className="flex items-center justify-between pr-8">
                <DialogTitle className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white">
                  Problem Filters
                </DialogTitle>
                {hasAnyActiveFilter ? (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-emerald-700 transition-colors hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300",
                      FOCUS_RING,
                    )}
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    Reset all
                  </button>
                ) : null}
              </div>
              {renderFiltersContent(false)}
            </DialogContent>
          </Dialog>
        </MobileContainer>
      </div>

      <div className="flex items-start gap-5">
        {/* Main Column: Toolbar + Active Chips + Table + Pagination */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {/* Search, Sort & Page Size Toolbar */}
          <div className="flex flex-col gap-2.5 rounded-2xl border border-neutral-200/80 bg-white p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between dark:border-neutral-800 dark:bg-neutral-950/75">
            <div className="relative flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400"
              />
              <Input
                type="text"
                role="searchbox"
                inputMode="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    commitState(
                      {
                        ...(pendingStateRef.current ?? urlState),
                        search: searchInput.trim(),
                        page: 1,
                      },
                      { replace: true },
                    )
                  }
                }}
                placeholder="Search by #ID, title, slug, tag, or series..."
                aria-label="Search problems"
                className="h-9 border-neutral-200 bg-neutral-50/80 pr-8 pl-9 text-sm text-neutral-900 placeholder:text-neutral-400 focus-visible:ring-2 focus-visible:ring-emerald-500/60 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-100 dark:placeholder:text-neutral-500 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
              />
              {searchInput.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchInput("")
                    commitState(
                      {
                        ...(pendingStateRef.current ?? urlState),
                        search: "",
                        page: 1,
                      },
                      { replace: true },
                    )
                  }}
                  className={cn(
                    "absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-neutral-400 transition-colors hover:text-neutral-700 dark:hover:text-neutral-200",
                    FOCUS_RING,
                  )}
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="browse-sort-select"
                  className="inline-flex items-center gap-1 font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400"
                >
                  <ArrowUpDown className="size-3.5" aria-hidden="true" />
                  <span className="sr-only sm:not-sr-only">Sort</span>
                </label>
                <select
                  id="browse-sort-select"
                  aria-label="Sort problems"
                  value={effectiveState.sort}
                  onChange={(e) => setSort(e.target.value as BrowseSortOption)}
                  className={cn(
                    "h-9 rounded-lg border border-neutral-200 bg-neutral-50/80 px-2.5 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-700",
                    FOCUS_RING,
                  )}
                >
                  {(Object.keys(SORT_LABELS) as Array<BrowseSortOption>).map(
                    (option) => (
                      <option key={option} value={option}>
                        {SORT_LABELS[option]}
                      </option>
                    ),
                  )}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="browse-pagesize-select"
                  className="sr-only font-geist-mono text-[11px] text-neutral-500 sm:not-sr-only dark:text-neutral-400"
                >
                  Per page
                </label>
                <select
                  id="browse-pagesize-select"
                  aria-label="Problems per page"
                  value={effectiveState.pageSize}
                  onChange={(e) =>
                    setPageSize(Number(e.target.value) as BrowsePageSize)
                  }
                  className={cn(
                    "h-9 rounded-lg border border-neutral-200 bg-neutral-50/80 px-2.5 font-geist-mono text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-700",
                    FOCUS_RING,
                  )}
                >
                  {BROWSE_PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Unauthenticated shared-URL status notice */}
          {!hasSession && effectiveState.status !== "all" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200">
              <span>
                Personal status filters (
                {BROWSE_STATUS_LABELS[effectiveState.status]}) require a
                session. Showing all matching problems instead.
              </span>
              <div className="flex shrink-0 items-center gap-3">
                <Link
                  href={signInHref}
                  prefetch={true}
                  className={cn(
                    "rounded font-semibold underline underline-offset-4 hover:opacity-80",
                    FOCUS_RING,
                  )}
                >
                  Sign in
                </Link>
                <button
                  type="button"
                  onClick={() => setStatus("all")}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-medium text-amber-900/90 transition-colors hover:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/20",
                    FOCUS_RING,
                  )}
                >
                  <X className="size-3" aria-hidden="true" />
                  Dismiss
                </button>
              </div>
            </div>
          ) : null}

          {/* Active filter chips & Reset button */}
          {activeChips.length > 0 || effectiveState.sort !== "id-asc" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onRemove}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300",
                    FOCUS_RING,
                  )}
                >
                  <span>{chip.label}</span>
                  <X className="size-3" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={resetAllFilters}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100",
                  FOCUS_RING,
                )}
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                Reset filters
              </button>
            </div>
          ) : null}

          {/* Problems Table */}
          <Problems
            problems={pagination.items}
            showTags={effectiveState.showTags}
            hasSession={hasSession}
            linkContext={linkContext}
            hasActiveFilters={hasAnyActiveFilter}
            onResetFilters={resetAllFilters}
          />

          {/* Pagination Controls */}
          {pagination.totalItems > 0 && pagination.totalPages > 1 ? (
            <nav
              aria-label="Problems pagination"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200/80 bg-white px-4 py-2.5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/75"
            >
              <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                Page{" "}
                <strong className="font-semibold text-neutral-900 dark:text-neutral-100">
                  {pagination.page}
                </strong>{" "}
                of {pagination.totalPages}
              </span>

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!pagination.hasPreviousPage}
                  onClick={() => goToPage(pagination.page - 1)}
                  className={cn("h-8 gap-1 px-2.5 text-xs", FOCUS_RING)}
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                  <span>Prev</span>
                </Button>

                <div className="hidden items-center gap-1 sm:flex">
                  {pageNumbers.map((entry, idx) =>
                    entry === "ellipsis" ? (
                      <span
                        key={`ellipsis-${idx}`}
                        aria-hidden="true"
                        className="px-1.5 font-geist-mono text-xs text-neutral-400 dark:text-neutral-500"
                      >
                        &hellip;
                      </span>
                    ) : (
                      <button
                        key={entry}
                        type="button"
                        aria-current={
                          entry === pagination.page ? "page" : undefined
                        }
                        onClick={() => goToPage(entry)}
                        className={cn(
                          "inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border px-2 font-geist-mono text-xs font-medium tabular-nums transition-colors",
                          FOCUS_RING,
                          entry === pagination.page
                            ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-neutral-950"
                            : "border-neutral-200 bg-transparent text-neutral-700 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800",
                        )}
                      >
                        {entry}
                      </button>
                    ),
                  )}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!pagination.hasNextPage}
                  onClick={() => goToPage(pagination.page + 1)}
                  className={cn("h-8 gap-1 px-2.5 text-xs", FOCUS_RING)}
                >
                  <span>Next</span>
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </nav>
          ) : null}
        </div>

        {/* Desktop Sidebar */}
        <DesktopContainer className="shrink-0 md:w-68">
          {renderFiltersContent(true)}
        </DesktopContainer>
      </div>
    </section>
  )
}

export function ProblemListSkeleton() {
  return (
    <div className="flex items-start gap-5">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="h-14 animate-pulse rounded-2xl border border-neutral-200/80 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60" />
        <div className="flex h-fit w-full flex-col divide-y divide-neutral-200/80 overflow-hidden rounded-2xl border border-neutral-200/80 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-950/75">
          <div className="flex items-center bg-neutral-50/90 text-xs font-semibold text-neutral-500 uppercase dark:bg-neutral-900/70">
            <div className="w-16 p-2.5 text-center">#</div>
            <div className="flex-1 p-2.5">Problem</div>
            <div className="w-24 p-2.5 text-center">Difficulty</div>
            <div className="w-20 p-2.5 text-center">Status</div>
          </div>
          <div className="divide-y divide-neutral-200/70 dark:divide-neutral-800/80">
            {Array.from({ length: 10 }).map((_, idx) => (
              <ProblemSkeleton key={idx} />
            ))}
          </div>
        </div>
      </div>
      <div className="hidden w-68 shrink-0 flex-col gap-3.5 lg:flex">
        <div className="h-28 animate-pulse rounded-xl border border-neutral-200/80 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60" />
        <div className="h-24 animate-pulse rounded-xl border border-neutral-200/80 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60" />
        <div className="h-44 animate-pulse rounded-xl border border-neutral-200/80 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60" />
      </div>
    </div>
  )
}

function ProblemSkeleton() {
  return (
    <div className="flex items-center px-2 py-3">
      <div className="flex w-14 justify-center">
        <div className="h-4 w-7 animate-pulse rounded bg-neutral-100 dark:bg-neutral-800" />
      </div>
      <div className="flex-1 px-3">
        <div className="h-4 w-48 animate-pulse rounded bg-neutral-100 dark:bg-neutral-800" />
      </div>
      <div className="flex w-24 justify-center">
        <div className="h-5 w-14 animate-pulse rounded bg-neutral-100 dark:bg-neutral-800" />
      </div>
      <div className="flex w-20 justify-center">
        <div className="size-4 animate-pulse rounded-full bg-neutral-100 dark:bg-neutral-800" />
      </div>
    </div>
  )
}
