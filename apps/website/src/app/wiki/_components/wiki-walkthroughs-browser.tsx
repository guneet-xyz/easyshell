"use client"

import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Search,
  Terminal,
  X,
} from "lucide-react"
import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"

import { useWikiTextSearch } from "@/lib/client/wiki-text-search"
import { cn, straightenQuotes } from "@/lib/utils"

export type WalkthroughDifficultyFilter = "all" | "easy" | "medium" | "hard"

export interface WikiWalkthroughItem {
  slug: string
  title: string
  lastEditedIso: string
  problemId: number | null
  difficulty: "easy" | "medium" | "hard" | null
  description: string | null
  tags: Array<string>
  /** Study guides have their own section, so they are listed only in searches. */
  isGuide?: boolean
}

const PAGE_SIZE = 24
const ANNOUNCE_DELAY_MS = 500

function difficultyBadgeClass(difficulty: "easy" | "medium" | "hard"): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300"
    case "medium":
      return "border-amber-600/30 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/70 dark:text-amber-300"
    case "hard":
      return "border-rose-600/30 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/70 dark:text-rose-300 gruvbox:text-rose-200"
  }
}

/**
 * Pages matching by title, slug, number, summary or tag keep their order and
 * come first. Pages found only by their text (`textMatches`) follow, so common
 * words don't bury the obvious page.
 */
export function filterWikiWalkthroughs(
  items: ReadonlyArray<WikiWalkthroughItem>,
  filters: {
    query: string
    difficulty: WalkthroughDifficultyFilter
    textMatches?: ReadonlyArray<string> | null
  },
): Array<WikiWalkthroughItem> {
  const normalize = (text: string) => straightenQuotes(text).toLowerCase()
  const normalizedQuery = normalize(filters.query.trim())
  const numericQuery = normalizedQuery.startsWith("#")
    ? normalizedQuery.slice(1)
    : normalizedQuery

  const candidates = items.filter(
    (item) =>
      filters.difficulty === "all" || item.difficulty === filters.difficulty,
  )
  if (!normalizedQuery) return candidates.filter((item) => !item.isGuide)

  const matchesDetails = (item: WikiWalkthroughItem) => {
    if (normalize(item.title).includes(normalizedQuery)) return true
    if (item.slug.toLowerCase().includes(normalizedQuery)) return true
    if (
      item.problemId !== null &&
      String(item.problemId).includes(numericQuery)
    ) {
      return true
    }
    if (
      item.description &&
      normalize(item.description).includes(normalizedQuery)
    ) {
      return true
    }
    if (item.tags.some((tag) => normalize(tag).includes(normalizedQuery))) {
      return true
    }
    return false
  }

  const textMatches = new Set(filters.textMatches)
  return [
    ...candidates.filter(matchesDetails),
    ...candidates.filter(
      (item) => !matchesDetails(item) && textMatches.has(item.slug),
    ),
  ]
}

export function WikiWalkthroughsBrowser({
  items,
}: {
  items: ReadonlyArray<WikiWalkthroughItem>
}) {
  const [query, setQuery] = useState("")
  const [difficulty, setDifficulty] =
    useState<WalkthroughDifficultyFilter>("all")
  const [page, setPage] = useState(1)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const textSearch = useWikiTextSearch(query.trim().toLowerCase())

  const counts = useMemo(() => {
    let easy = 0
    let medium = 0
    let hard = 0
    let all = 0
    for (const item of items) {
      if (!item.isGuide) all += 1
      if (item.difficulty === "easy") easy += 1
      else if (item.difficulty === "medium") medium += 1
      else if (item.difficulty === "hard") hard += 1
    }
    return { all, easy, medium, hard }
  }, [items])

  const filtered = useMemo(
    () =>
      filterWikiWalkthroughs(items, {
        query,
        difficulty,
        textMatches: textSearch.slugs,
      }),
    [items, query, difficulty, textSearch.slugs],
  )
  const resultNoun = filtered.some((item) => item.isGuide)
    ? "page"
    : "walkthrough"
  const resultCount = `${filtered.length} ${resultNoun}${filtered.length === 1 ? "" : "s"}`

  const trimmedQuery = query.trim()
  let searchStatus = ""
  if (textSearch.status === "loading") {
    searchStatus = "Searching page text…"
  } else if (trimmedQuery) {
    searchStatus =
      filtered.length === 0
        ? `No matching guides or walkthroughs for “${trimmedQuery}”`
        : `${resultCount} found for “${trimmedQuery}”`
  }

  // Wait for a pause so screen readers don't hear every keystroke.
  const [announcement, setAnnouncement] = useState("")
  useEffect(() => {
    const timer = window.setTimeout(
      () => setAnnouncement(searchStatus),
      ANNOUNCE_DELAY_MS,
    )
    return () => window.clearTimeout(timer)
  }, [searchStatus, trimmedQuery])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const startIndex = (safePage - 1) * PAGE_SIZE
  const pageItems = filtered.slice(startIndex, startIndex + PAGE_SIZE)

  const filterButtons: ReadonlyArray<{
    value: WalkthroughDifficultyFilter
    label: string
    count: number
  }> = [
    { value: "all", label: "All", count: counts.all },
    { value: "easy", label: "Easy", count: counts.easy },
    { value: "medium", label: "Medium", count: counts.medium },
    { value: "hard", label: "Hard", count: counts.hard },
  ]

  return (
    <div className="space-y-4">
      {/* Search + Difficulty Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          {textSearch.status === "loading" ? (
            <span className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400">
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
            </span>
          ) : (
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400"
              aria-hidden="true"
            />
          )}
          <span role="status" className="sr-only">
            {announcement}
          </span>
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(1)
            }}
            placeholder="Search all guides and walkthroughs..."
            aria-label="Search guides and walkthroughs"
            className="h-9 w-full rounded-lg border border-neutral-300 bg-background py-1.5 pr-9 pl-9 text-sm text-neutral-900 placeholder:text-neutral-500 focus-visible:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/30 focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-100 dark:placeholder:text-neutral-400 dark:focus-visible:border-emerald-400 dark:focus-visible:ring-emerald-400/30"
          />
          {query.length > 0 ? (
            <button
              type="button"
              aria-label="Clear wiki search"
              onClick={() => {
                setQuery("")
                setPage(1)
              }}
              className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-neutral-500 hover:bg-neutral-200/80 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Filter walkthroughs by difficulty"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filterButtons.map((option) => {
            const active = difficulty === option.value
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setDifficulty(option.value)
                  setPage(1)
                }}
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-600/60 focus-visible:outline-none dark:focus-visible:ring-emerald-400/60",
                  active
                    ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-200"
                    : "border-neutral-300 bg-neutral-50 text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white",
                )}
              >
                <span>{option.label}</span>
                <span
                  className={cn(
                    "font-geist-mono text-[11px] tabular-nums",
                    active
                      ? "text-white/90 dark:text-emerald-200"
                      : "text-neutral-500 dark:text-neutral-400",
                  )}
                >
                  {option.count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {textSearch.status === "error" ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 text-xs text-amber-800 dark:text-amber-300"
        >
          <span>
            Couldn&apos;t search the page text. Showing title, summary and tag
            matches only.
          </span>
          <button
            type="button"
            onClick={() => {
              textSearch.retry()
              searchInputRef.current?.focus()
            }}
            className="cursor-pointer rounded font-semibold underline underline-offset-4 hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Try again
          </button>
        </div>
      ) : null}

      {/* Results List */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-300 px-6 py-12 text-center dark:border-neutral-800">
          <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {textSearch.status === "loading"
              ? "Searching page text…"
              : "No matching guides or walkthroughs"}
          </p>
          {textSearch.status === "loading" ? null : (
            <p className="max-w-sm text-xs text-neutral-600 dark:text-neutral-400">
              Try clearing your search query or switching the difficulty filter.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setQuery("")
              setDifficulty("all")
              setPage(1)
            }}
            className="mt-1 inline-flex h-8 cursor-pointer items-center rounded-md border border-neutral-300 bg-background px-3 text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-neutral-200 bg-card shadow-2xs dark:border-neutral-800">
            <ul className="divide-y divide-neutral-200/80 dark:divide-neutral-800">
              {pageItems.map((item) => (
                <li
                  key={item.slug}
                  className="flex flex-col justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-neutral-50/90 sm:flex-row sm:items-center dark:hover:bg-neutral-900/50"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.problemId !== null ? (
                        <span className="shrink-0 font-geist-mono text-xs font-medium text-neutral-500 tabular-nums dark:text-neutral-400">
                          #{item.problemId}
                        </span>
                      ) : null}
                      <Link
                        href={`/wiki/${item.slug}`}
                        prefetch={false}
                        className="truncate font-clash-display text-base font-semibold text-neutral-950 transition-colors hover:text-emerald-700 focus-visible:rounded-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-neutral-100 dark:hover:text-emerald-300"
                      >
                        {item.title}
                      </Link>
                      {item.difficulty ? (
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
                            difficultyBadgeClass(item.difficulty),
                          )}
                        >
                          {item.difficulty}
                        </span>
                      ) : null}
                      {item.isGuide ? (
                        <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-100/80 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                          Study Guide
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100/90 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                          Spoilers
                        </span>
                      )}
                    </div>
                    {item.description ? (
                      <p className="line-clamp-1 text-xs text-neutral-600 dark:text-neutral-400">
                        {item.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Link
                      href={`/wiki/${item.slug}`}
                      prefetch={false}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-neutral-300 bg-background px-2.5 text-xs font-medium text-neutral-800 transition-colors hover:border-emerald-600/40 hover:bg-emerald-50/70 hover:text-emerald-900 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-200 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-200"
                    >
                      <BookOpen className="size-3.5" aria-hidden="true" />
                      <span>{item.isGuide ? "Read guide" : "Walkthrough"}</span>
                    </Link>
                    {item.isGuide ? null : (
                      <Link
                        href={`/problems/${item.slug}`}
                        prefetch={false}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-700 px-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
                      >
                        <Terminal className="size-3.5" aria-hidden="true" />
                        <span>Practice</span>
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-neutral-600 dark:text-neutral-400">
            <span className="font-geist-mono tabular-nums">
              Showing {startIndex + 1}–
              {Math.min(startIndex + PAGE_SIZE, filtered.length)} of{" "}
              {resultCount}
            </span>
            {totalPages > 1 ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-neutral-300 bg-background px-2.5 font-medium text-neutral-800 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <ChevronLeft className="size-3.5" aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <span className="px-2 font-geist-mono tabular-nums">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-neutral-300 bg-background px-2.5 font-medium text-neutral-800 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <span>Next</span>
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
