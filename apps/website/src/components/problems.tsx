import {
  Bookmark,
  CheckCircle2,
  Circle,
  CircleDot,
  RotateCcw,
  SearchX,
} from "lucide-react"
import Link from "next/link"

import {
  type BrowseDifficulty,
  type BrowseProblemItem,
} from "@/lib/browse-filters"
import { buildProblemHref } from "@/lib/problem-navigation"
import { getTrackBySlug } from "@/lib/tracks"
import { cn } from "@/lib/utils"

import { FirstTryBadge } from "./first-try-badge"
import { RuntimeBadge } from "./runtime-badge"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { EasyTooltip } from "./ui/tooltip"

function difficultyPillClass(difficulty: BrowseDifficulty): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    case "medium":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
    case "hard":
      return "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
  }
}

export function Problems({
  problems,
  showTags = false,
  hasSession = true,
  linkContext,
  hasActiveFilters = false,
  onResetFilters,
}: {
  problems: ReadonlyArray<BrowseProblemItem>
  showTags?: boolean
  hasSession?: boolean
  linkContext?: { series?: string | null; track?: string | null }
  hasActiveFilters?: boolean
  onResetFilters?: () => void
}) {
  return (
    <div className="flex h-fit w-full flex-col overflow-hidden rounded-2xl border border-neutral-200/80 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-950/75">
      <div className="flex items-center border-b border-neutral-200/80 bg-neutral-50/90 text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-400">
        <div className="w-10 shrink-0 px-2 py-2.5 text-center sm:w-16">#</div>
        <div className="min-w-0 flex-1 px-3 py-2.5">Problem</div>
        <div className="w-20 shrink-0 px-2 py-2.5 text-center sm:w-24">
          Difficulty
        </div>
        <div
          className={cn(
            "w-14 shrink-0 px-2 py-2.5 text-center sm:w-20",
            !hasSession && "hidden sm:block",
          )}
        >
          Status
        </div>
      </div>

      {problems.length > 0 ? (
        <div className="divide-y divide-neutral-200/70 dark:divide-neutral-800/80">
          {problems.map((problem) => (
            <ProblemRow
              key={problem.id}
              info={problem}
              showTags={showTags}
              hasSession={hasSession}
              linkContext={linkContext}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <div className="flex size-11 items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-500">
            <SearchX className="size-5" aria-hidden="true" />
          </div>
          <p className="mt-3 font-clash-display text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            No problems match your filters
          </p>
          <p className="mt-1 max-w-md text-xs text-neutral-500 sm:text-sm dark:text-neutral-400">
            Try clearing a tag, broadening difficulty or status, or searching by
            problem number, title word or tag.
          </p>
          {hasActiveFilters && onResetFilters ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onResetFilters}
              className="mt-4 gap-1.5"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset filters
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}

function ProblemRow({
  info,
  showTags,
  hasSession,
  linkContext,
}: {
  info: BrowseProblemItem
  showTags: boolean
  hasSession: boolean
  linkContext?: { series?: string | null; track?: string | null }
}) {
  const primarySeriesName = info.seriesNames?.[0] ?? null
  const trackEntries = (info.trackSlugs ?? []).map((slug) => ({
    slug,
    code: getTrackBySlug(slug)?.code ?? slug.toUpperCase(),
  }))
  const dedicatedTrack =
    trackEntries.find((track) =>
      Boolean(info.seriesSlugs?.includes(`${track.slug}-labs`)),
    ) ?? null
  const isLiveVerify = info.grading_mode === "live_verify"
  const showRuntimeBadge = info.runtime !== "alpine-shell"
  const hasMetadataPills = Boolean(
    dedicatedTrack ||
    primarySeriesName ||
    trackEntries.length > 0 ||
    isLiveVerify ||
    showRuntimeBadge,
  )

  return (
    <Link
      href={buildProblemHref(info.slug, linkContext)}
      className="group flex items-center text-sm transition-colors hover:bg-neutral-50/90 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none focus-visible:ring-inset dark:hover:bg-neutral-900/70"
      prefetch={true}
    >
      {/* Problem ID */}
      <div className="flex w-10 shrink-0 items-center justify-center px-2 py-3 font-geist-mono text-xs text-neutral-500 tabular-nums sm:w-16 dark:text-neutral-400">
        {info.id}
      </div>

      {/* Title, Context Badges (consistently on line 2) & Optional Tags */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-3 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="line-clamp-2 min-w-0 font-medium text-neutral-950 transition-colors group-hover:text-emerald-600 sm:truncate dark:text-neutral-100 dark:group-hover:text-emerald-400">
            {info.title}
          </span>

          {info.status === "solved" && info.firstTry ? (
            <FirstTryBadge size="xs" />
          ) : null}
        </div>

        {hasMetadataPills ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {dedicatedTrack ? (
              <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-geist-mono text-[10px] leading-none font-semibold text-emerald-700 dark:text-emerald-300">
                {dedicatedTrack.code}
              </span>
            ) : (
              <>
                {primarySeriesName ? (
                  <span className="hidden items-center rounded-md border border-neutral-200/90 bg-neutral-100/80 px-1.5 py-0.5 text-[10px] leading-none font-medium text-neutral-600 sm:inline-flex dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                    {primarySeriesName}
                  </span>
                ) : null}
                {trackEntries.map((track) => (
                  <span
                    key={track.slug}
                    className="inline-flex items-center rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-geist-mono text-[10px] leading-none font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    {track.code}
                  </span>
                ))}
              </>
            )}

            {isLiveVerify ? (
              <span className="hidden items-center rounded-md border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 font-geist-mono text-[10px] leading-none font-medium text-violet-700 sm:inline-flex dark:text-violet-300">
                Live Verify
              </span>
            ) : null}

            {showRuntimeBadge ? (
              <RuntimeBadge
                runtime={info.runtime}
                size="xs"
                className="inline-flex"
              />
            ) : null}
          </div>
        ) : null}

        {showTags ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="font-geist-mono text-[11px] text-neutral-400 dark:text-neutral-500">
              {info.slug}
            </span>
            {info.tags.map((t) => (
              <Badge
                key={t}
                className="rounded-md bg-neutral-100 px-1.5 py-0 text-[10px] font-medium text-neutral-600 hover:bg-neutral-100 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800"
              >
                {t}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>

      {/* Difficulty */}
      <div className="flex w-20 shrink-0 items-center justify-center px-2 py-3 sm:w-24">
        <span
          className={cn(
            "inline-flex items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
            difficultyPillClass(info.difficulty),
          )}
        >
          {info.difficulty}
        </span>
      </div>

      {/* Status + Bookmark */}
      <div
        className={cn(
          "flex w-14 shrink-0 items-center justify-center gap-1.5 px-2 py-3 sm:w-20",
          !hasSession && "hidden sm:flex",
        )}
      >
        {info.bookmarked ? (
          <EasyTooltip dontInterceptClick tip="Bookmarked">
            <span className="inline-flex" aria-label="Bookmarked">
              <Bookmark className="size-3.5 fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400" />
            </span>
          </EasyTooltip>
        ) : null}
        <RowStatusIcon status={info.status} />
      </div>
    </Link>
  )
}

function RowStatusIcon({ status }: { status?: "attempted" | "solved" }) {
  if (status === "solved") {
    return (
      <EasyTooltip dontInterceptClick tip="Solved">
        <span className="inline-flex" aria-label="Solved">
          <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
        </span>
      </EasyTooltip>
    )
  }

  if (status === "attempted") {
    return (
      <EasyTooltip dontInterceptClick tip="Attempted">
        <span className="inline-flex" aria-label="Attempted">
          <CircleDot className="size-4 text-amber-600 dark:text-amber-400" />
        </span>
      </EasyTooltip>
    )
  }

  return (
    <EasyTooltip dontInterceptClick tip="Unsolved">
      <span className="inline-flex" aria-label="Unsolved">
        <Circle className="size-4 text-neutral-300 dark:text-neutral-700" />
      </span>
    </EasyTooltip>
  )
}
