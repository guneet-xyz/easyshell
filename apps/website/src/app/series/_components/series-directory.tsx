"use client"

import {
  ArrowRight,
  ArrowUpDown,
  Award,
  Box,
  CheckCircle2,
  FolderOpen,
  Play,
  RotateCcw,
  Search,
  X,
} from "lucide-react"
import Link from "next/link"
import { useMemo, useState } from "react"

import {
  getBadgeAccentStyles,
  SeriesBadgeEmblem,
} from "@/components/series-badge-emblem"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import {
  filterAndSortSeries,
  getSeriesCardCta,
  type SeriesDirectoryItem,
  type SeriesLevel,
  type SeriesLevelFilter,
  type SeriesSortOption,
  type SeriesStatusFilter,
} from "@/lib/series"
import {
  getFallbackSeriesBadgeDefinition,
  getSeriesBadgeDefinition,
  type BadgeStatus,
} from "@/lib/series-badges"
import { cn } from "@/lib/utils"

export interface SeriesTrackPill {
  slug: string
  code: string
  shortTitle: string
}

interface SeriesDirectoryProps {
  items: Array<SeriesDirectoryItem>
  hasSession: boolean
  tracksBySeriesSlug?: Readonly<Record<string, ReadonlyArray<SeriesTrackPill>>>
}

const LEVEL_ORDER: ReadonlyArray<SeriesLevel> = [
  "Beginner",
  "Intermediate",
  "Advanced",
  "Mixed",
]

function levelBadgeClasses(level: SeriesLevel): string {
  switch (level) {
    case "Beginner":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    case "Intermediate":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
    case "Advanced":
      return "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
    case "Mixed":
    default:
      return "border-neutral-300 bg-neutral-100 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
  }
}

export function SeriesDirectory({
  items,
  hasSession,
  tracksBySeriesSlug = {},
}: SeriesDirectoryProps) {
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<SeriesStatusFilter>("all")
  const [level, setLevel] = useState<SeriesLevelFilter>("all")
  const [sort, setSort] = useState<SeriesSortOption>("default")

  const statusCounts = useMemo(() => {
    let inProgress = 0
    let notStarted = 0
    let completed = 0

    for (const item of items) {
      if (item.progress.status === "completed") completed += 1
      else if (item.progress.status === "in_progress") inProgress += 1
      else notStarted += 1
    }

    return {
      all: items.length,
      in_progress: inProgress,
      not_started: notStarted,
      completed,
    }
  }, [items])

  const availableLevels = useMemo(() => {
    const present = new Set(items.map((item) => item.progress.level))
    return LEVEL_ORDER.filter((lvl) => present.has(lvl))
  }, [items])

  const filteredItems = useMemo(
    () =>
      filterAndSortSeries(items, {
        search,
        status: hasSession ? status : "all",
        level,
        sort,
      }),
    [items, search, status, level, sort, hasSession],
  )

  const hasActiveFilters =
    search.trim().length > 0 ||
    (hasSession && status !== "all") ||
    level !== "all" ||
    sort !== "default"

  function resetFilters() {
    setSearch("")
    setStatus("all")
    setLevel("all")
    setSort("default")
  }

  const statusTabs: ReadonlyArray<{
    value: SeriesStatusFilter
    label: string
    count: number
  }> = [
    { value: "all", label: "All", count: statusCounts.all },
    {
      value: "in_progress",
      label: "In Progress",
      count: statusCounts.in_progress,
    },
    {
      value: "not_started",
      label: "Not Started",
      count: statusCounts.not_started,
    },
    { value: "completed", label: "Completed", count: statusCounts.completed },
  ]

  return (
    <div className="flex flex-col gap-6">
      {/* Search, Filter & Sort Controls */}
      <div className="rounded-2xl border border-neutral-200/80 bg-white p-4 shadow-xs sm:p-5 dark:border-neutral-800 dark:bg-neutral-950/70">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Search input */}
          <div className="relative flex-1 md:max-w-md">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400"
            />
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search series, tools, or sections..."
              aria-label="Search series"
              className="h-9 border-neutral-200 bg-neutral-50/70 pr-9 pl-9 text-sm text-neutral-900 placeholder:text-neutral-400 focus-visible:ring-emerald-500/40 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-100 dark:placeholder:text-neutral-500"
            />
            {search.length > 0 ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-neutral-400 transition-colors hover:text-neutral-700 dark:hover:text-neutral-200"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>

          {/* Sort selector */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="series-sort"
              className="inline-flex shrink-0 items-center gap-1.5 font-geist-mono text-xs text-neutral-500 dark:text-neutral-400"
            >
              <ArrowUpDown className="size-3.5" />
              Sort
            </label>
            <select
              id="series-sort"
              value={sort}
              onChange={(event) =>
                setSort(event.target.value as SeriesSortOption)
              }
              className="h-9 rounded-lg border border-neutral-200 bg-neutral-50/70 px-3 text-sm font-medium text-neutral-800 transition-colors outline-none hover:border-neutral-300 focus:border-emerald-500 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-200 dark:hover:border-neutral-700"
            >
              <option value="default">Default Order</option>
              {hasSession ? <option value="progress">Progress</option> : null}
              <option value="name">Name (A–Z)</option>
              <option value="problems">Most Problems</option>
            </select>
          </div>
        </div>

        {/* Filter pills row */}
        <div className="mt-4 flex flex-col gap-3 border-t border-neutral-100 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-neutral-800/80">
          {hasSession ? (
            <div
              role="group"
              aria-label="Filter by progress status"
              className="flex flex-wrap items-center gap-1.5"
            >
              {statusTabs.map((tab) => {
                const active = status === tab.value
                return (
                  <button
                    key={tab.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatus(tab.value)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300"
                        : "border-neutral-200 bg-neutral-50/70 text-neutral-600 hover:border-neutral-300 hover:text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900/50 dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:text-neutral-200",
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        "py-0.2 rounded-full px-1.5 font-geist-mono text-[11px]",
                        active
                          ? "bg-emerald-500/20 text-emerald-800 dark:text-emerald-200"
                          : "bg-neutral-200/70 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : null}

          {availableLevels.length > 1 ? (
            <div
              role="group"
              aria-label="Filter by difficulty level"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                aria-pressed={level === "all"}
                onClick={() => setLevel("all")}
                className={cn(
                  "cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                  level === "all"
                    ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950"
                    : "border-neutral-200 bg-neutral-50/70 text-neutral-600 hover:border-neutral-300 hover:text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900/50 dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:text-neutral-200",
                )}
              >
                All Levels
              </button>
              {availableLevels.map((lvl) => {
                const active = level === lvl
                return (
                  <button
                    key={lvl}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLevel(lvl)}
                    className={cn(
                      "cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? levelBadgeClasses(lvl)
                        : "border-neutral-200 bg-neutral-50/70 text-neutral-600 hover:border-neutral-300 hover:text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900/50 dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:text-neutral-200",
                    )}
                  >
                    {lvl}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>
      </div>

      {/* Results count & reset bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
        <span className="font-geist-mono">
          Showing {filteredItems.length} of {items.length} series
        </span>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex cursor-pointer items-center gap-1 font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            <RotateCcw className="size-3" />
            Reset filters
          </button>
        ) : null}
      </div>

      {/* Card Grid or Empty State */}
      {filteredItems.length > 0 ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => (
            <SeriesDirectoryCard
              key={item.slug}
              item={item}
              hasSession={hasSession}
              tracks={tracksBySeriesSlug[item.slug] ?? []}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-300 bg-neutral-50/70 px-6 py-14 text-center dark:border-neutral-800 dark:bg-neutral-950/40">
          <div className="flex size-11 items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-500">
            <FolderOpen className="size-5" />
          </div>
          <h2 className="mt-4 font-clash-display text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            No series match your filters
          </h2>
          <p className="mt-1 max-w-md text-sm text-neutral-500 dark:text-neutral-400">
            Try clearing your search query or switching to a different status or
            difficulty level.
          </p>
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="outline"
              onClick={resetFilters}
              className="mt-4"
            >
              <RotateCcw className="mr-1.5 size-3.5" />
              Reset filters
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}

function SeriesDirectoryCard({
  item,
  hasSession,
  tracks,
}: {
  item: SeriesDirectoryItem
  hasSession: boolean
  tracks: ReadonlyArray<SeriesTrackPill>
}) {
  const { progress } = item
  const { difficulties } = progress
  const totalWithDifficulty =
    difficulties.easy + difficulties.medium + difficulties.hard
  const cta = getSeriesCardCta(item)
  const isCompleted = hasSession && progress.status === "completed"
  const badgeDef =
    getSeriesBadgeDefinition(item.slug) ??
    getFallbackSeriesBadgeDefinition(item)
  const badgeStatus: BadgeStatus = isCompleted
    ? "earned"
    : hasSession && progress.solved > 0
      ? "in_progress"
      : "locked"
  const badgeStyles = getBadgeAccentStyles(badgeDef.accent)
  const badgeHint = isCompleted
    ? `Earned badge: ${badgeDef.title}`
    : `Complete all ${progress.total} ${progress.total === 1 ? "problem" : "problems"} to earn the ${badgeDef.title} badge`

  return (
    <article
      className={cn(
        "group flex h-full flex-col justify-between overflow-hidden rounded-2xl border bg-white shadow-xs transition-all hover:shadow-md dark:bg-neutral-950/70",
        isCompleted
          ? "border-emerald-500/40 hover:border-emerald-500/65 dark:border-emerald-400/35 dark:hover:border-emerald-400/60"
          : "border-neutral-200 hover:border-emerald-500/50 dark:border-neutral-800 dark:hover:border-emerald-500/40",
      )}
    >
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        {/* Header badges */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-geist-mono text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {String(item.order + 1).padStart(2, "0")}
            </span>
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 font-geist-mono text-[11px] font-medium",
                levelBadgeClasses(progress.level),
              )}
            >
              {progress.level}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {isCompleted ? (
              <span
                title={badgeHint}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-geist-mono text-[11px] font-semibold",
                  badgeStyles.pill,
                )}
              >
                <CheckCircle2 className="size-3" aria-hidden="true" />
                {badgeDef.shortTitle}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 font-geist-mono text-[11px] text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
              <Box className="size-3 text-emerald-500" aria-hidden="true" />
              {progress.total} {progress.total === 1 ? "problem" : "problems"}
            </span>
          </div>
        </div>

        {/* Title, Badge Emblem & Description */}
        <div className="mt-3 flex items-center gap-3">
          <div title={badgeHint} className="shrink-0">
            <SeriesBadgeEmblem
              icon={badgeDef.icon}
              accent={badgeDef.accent}
              status={badgeStatus}
              tier={badgeDef.tier}
              size="sm"
              showCheck={isCompleted}
              className="transition-transform group-hover:scale-105"
            />
          </div>
          <h2 className="min-w-0 font-clash-display text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
            <Link
              href={`/series/${item.slug}`}
              prefetch={true}
              className="transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
            >
              {item.name}
            </Link>
          </h2>
        </div>
        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          {item.cleanDescription}
        </p>

        {/* Difficulty mix bar & breakdown */}
        {totalWithDifficulty > 0 ? (
          <div className="mt-4">
            <div
              aria-hidden="true"
              className="flex h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900"
            >
              {difficulties.easy > 0 ? (
                <div
                  style={{
                    width: `${(difficulties.easy / totalWithDifficulty) * 100}%`,
                  }}
                  className="bg-emerald-500"
                />
              ) : null}
              {difficulties.medium > 0 ? (
                <div
                  style={{
                    width: `${(difficulties.medium / totalWithDifficulty) * 100}%`,
                  }}
                  className="bg-amber-500"
                />
              ) : null}
              {difficulties.hard > 0 ? (
                <div
                  style={{
                    width: `${(difficulties.hard / totalWithDifficulty) * 100}%`,
                  }}
                  className="bg-rose-500"
                />
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
              {difficulties.easy > 0 ? (
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  {difficulties.easy} easy
                </span>
              ) : null}
              {difficulties.medium > 0 ? (
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-amber-500" />
                  {difficulties.medium} medium
                </span>
              ) : null}
              {difficulties.hard > 0 ? (
                <span className="inline-flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-rose-500" />
                  {difficulties.hard} hard
                </span>
              ) : null}
              <span className="ml-auto text-neutral-400 dark:text-neutral-500">
                {item.sectionCount}{" "}
                {item.sectionCount === 1 ? "section" : "sections"}
              </span>
            </div>
          </div>
        ) : null}

        {/* Certification track pills (many-to-many Series <-> Tracks) */}
        {tracks.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tracks.map((track) => (
              <Link
                key={track.slug}
                href={`/tracks/${track.slug}`}
                prefetch={true}
                title={`Part of ${track.shortTitle}`}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
              >
                <Award className="size-3" aria-hidden="true" />
                {track.code} Track
              </Link>
            ))}
          </div>
        ) : null}

        {/* Section tags preview */}
        {item.sectionTitles.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {item.sectionTitles.slice(0, 2).map((title) => (
              <span
                key={title}
                className="rounded-md bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300"
              >
                {title}
              </span>
            ))}
            {item.sectionTitles.length > 2 ? (
              <span className="rounded-md bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                +{item.sectionTitles.length - 2} more
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Per-user progress bar (signed-in and guest users) */}
        {hasSession ? (
          <div className="mt-auto pt-5">
            <div className="flex items-center justify-between gap-2 font-geist-mono text-xs">
              <span className="text-neutral-600 dark:text-neutral-400">
                {progress.solved} / {progress.total} solved
                {progress.attempted > 0 && !isCompleted ? (
                  <span className="text-amber-600 dark:text-amber-400">
                    {" "}
                    · {progress.attempted} in progress
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  "font-semibold",
                  progress.percentage > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-neutral-500 dark:text-neutral-400",
                )}
              >
                {progress.percentage}%
              </span>
            </div>
            <Progress
              value={progress.percentage}
              className="mt-1.5 h-2 bg-emerald-100 *:bg-emerald-600 dark:bg-emerald-950 dark:*:bg-emerald-500"
            />
          </div>
        ) : null}
      </div>

      {/* Footer CTA row */}
      <div className="flex items-center justify-between gap-2 border-t border-neutral-100 bg-neutral-50/70 px-5 py-3.5 sm:px-6 dark:border-neutral-800/80 dark:bg-neutral-900/40">
        {hasSession && cta.kind === "continue" ? (
          <>
            <Link
              href={cta.href}
              prefetch={true}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
            >
              <Play className="size-3.5 fill-current" />
              {cta.label}
            </Link>
            <Link
              href={`/series/${item.slug}`}
              prefetch={true}
              className="inline-flex items-center justify-center rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:text-neutral-950 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:text-white"
            >
              Overview
            </Link>
          </>
        ) : hasSession && cta.kind === "review" ? (
          <Link
            href={cta.href}
            prefetch={true}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
          >
            {cta.label}
            <ArrowRight className="size-3.5" />
          </Link>
        ) : (
          <Link
            href={`/series/${item.slug}`}
            prefetch={true}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
          >
            Start Series
            <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
    </article>
  )
}
