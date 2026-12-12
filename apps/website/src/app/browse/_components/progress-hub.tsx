import {
  ArrowRight,
  Award,
  CheckCircle2,
  Flame,
  Layers,
  UserRound,
} from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import type {
  ActiveTrackOrSeriesCard,
  BrowseHubModel,
  BrowseProblemSummary,
} from "@/lib/browse-hub"
import { cn } from "@/lib/utils"

import { SavedActivityDialog } from "./activity"

const RING_RADIUS = 38
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export function ProgressHub({
  hub,
  isAnonymous,
  username,
  bookmarkedProblems,
  attemptedProblems,
}: {
  hub: BrowseHubModel
  isAnonymous: boolean
  username?: string
  bookmarkedProblems: ReadonlyArray<BrowseProblemSummary>
  attemptedProblems: ReadonlyArray<BrowseProblemSummary>
}) {
  const { difficulty, streak, activeItems } = hub
  const total = difficulty.totalProblems
  const easyArc = total > 0 ? (difficulty.easy / total) * RING_CIRCUMFERENCE : 0
  const mediumArc =
    total > 0 ? (difficulty.medium / total) * RING_CIRCUMFERENCE : 0
  const hardArc = total > 0 ? (difficulty.hard / total) * RING_CIRCUMFERENCE : 0

  const difficultyRows = [
    {
      label: "Easy",
      solved: difficulty.easy,
      total: difficulty.totalEasy,
      textClass: "text-emerald-700 dark:text-emerald-400",
      barClass:
        "bg-emerald-100 *:bg-emerald-500 dark:bg-emerald-950/70 dark:*:bg-emerald-500",
    },
    {
      label: "Medium",
      solved: difficulty.medium,
      total: difficulty.totalMedium,
      textClass: "text-amber-700 dark:text-amber-400",
      barClass:
        "bg-amber-100 *:bg-amber-500 dark:bg-amber-950/70 dark:*:bg-amber-500",
    },
    {
      label: "Hard",
      solved: difficulty.hard,
      total: difficulty.totalHard,
      textClass: "text-rose-700 dark:text-rose-400",
      barClass:
        "bg-rose-100 *:bg-rose-500 dark:bg-rose-950/70 dark:*:bg-rose-500",
    },
  ] as const

  const currentStreak = streak?.currentStreak ?? 0
  const longestStreak = streak?.longestStreak ?? 0
  const solvedToday = streak?.solvedToday ?? false

  return (
    <section
      aria-labelledby="browse-progress-hub-heading"
      className="rounded-2xl border border-neutral-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/75"
    >
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            id="browse-progress-hub-heading"
            className="font-clash-display text-xl font-semibold text-neutral-950 dark:text-white"
          >
            Your Progress
          </h2>
          {isAnonymous ? (
            <Link
              href="/login?callback=/browse"
              prefetch={true}
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-500/15 dark:text-amber-300"
            >
              Guest session &middot; Sign in to save progress
            </Link>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <SavedActivityDialog
            bookmarkedProblems={bookmarkedProblems}
            attemptedProblems={attemptedProblems}
          />
          {!isAnonymous && username ? (
            <Link
              href={`/profile/${encodeURIComponent(username.toLowerCase())}`}
              prefetch={true}
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-600 transition-colors hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
            >
              <UserRound className="size-3.5" aria-hidden="true" />
              Profile
            </Link>
          ) : null}
          <Link
            href="/tracks/lfcs"
            prefetch={true}
            className="inline-flex items-center gap-1 text-xs font-medium text-neutral-600 transition-colors hover:text-emerald-600 dark:text-neutral-400 dark:hover:text-emerald-400"
          >
            <Award className="size-3.5" aria-hidden="true" />
            LFCS Track
          </Link>
          <Link
            href="/series"
            prefetch={true}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            Browse all series
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Body: Stats Panel + Active Series / LFCS Track */}
      <div className="mt-5 grid gap-5 lg:grid-cols-12">
        {/* Overall Progress & Streak */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-neutral-200/70 bg-neutral-50/70 p-4 lg:col-span-5 dark:border-neutral-800/80 dark:bg-neutral-900/40">
          <div className="flex items-center gap-4 sm:gap-5">
            {/* Multi-segment progress ring */}
            <div className="relative flex size-24 shrink-0 items-center justify-center">
              <svg
                viewBox="0 0 96 96"
                className="size-full -rotate-90"
                role="img"
                aria-label={`${difficulty.totalSolved} of ${difficulty.totalProblems} problems solved`}
              >
                <circle
                  cx="48"
                  cy="48"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="8"
                  className="stroke-neutral-200/80 dark:stroke-neutral-800"
                />
                {easyArc > 0 ? (
                  <circle
                    cx="48"
                    cy="48"
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth="8"
                    strokeDasharray={`${easyArc} ${RING_CIRCUMFERENCE}`}
                    strokeDashoffset={0}
                    strokeLinecap="butt"
                    className="stroke-emerald-500"
                  />
                ) : null}
                {mediumArc > 0 ? (
                  <circle
                    cx="48"
                    cy="48"
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth="8"
                    strokeDasharray={`${mediumArc} ${RING_CIRCUMFERENCE}`}
                    strokeDashoffset={-easyArc}
                    strokeLinecap="butt"
                    className="stroke-amber-500"
                  />
                ) : null}
                {hardArc > 0 ? (
                  <circle
                    cx="48"
                    cy="48"
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth="8"
                    strokeDasharray={`${hardArc} ${RING_CIRCUMFERENCE}`}
                    strokeDashoffset={-(easyArc + mediumArc)}
                    strokeLinecap="butt"
                    className="stroke-rose-500"
                  />
                ) : null}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-clash-display text-xl leading-none font-bold text-neutral-950 dark:text-white">
                  {difficulty.totalSolved}
                </span>
                <span className="mt-0.5 font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                  / {difficulty.totalProblems}
                </span>
              </div>
            </div>

            {/* Easy / Medium / Hard Bars */}
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              {difficultyRows.map((row) => {
                const pct =
                  row.total > 0 ? Math.round((row.solved / row.total) * 100) : 0
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={cn("font-semibold", row.textClass)}>
                        {row.label}
                      </span>
                      <span className="font-geist-mono text-neutral-600 dark:text-neutral-300">
                        <strong className="font-semibold text-neutral-950 dark:text-white">
                          {row.solved}
                        </strong>
                        <span className="text-neutral-400">/{row.total}</span>
                      </span>
                    </div>
                    <Progress
                      value={pct}
                      className={cn("h-1.5 w-full", row.barClass)}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          {/* Streak & Completion Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200/70 pt-3 text-xs dark:border-neutral-800/80">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium",
                  currentStreak > 0
                    ? "bg-orange-100 text-orange-700 dark:bg-orange-950/70 dark:text-orange-300"
                    : "bg-neutral-200/70 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
                )}
              >
                <Flame className="size-3.5" aria-hidden="true" />
                {currentStreak > 0
                  ? `${currentStreak} ${currentStreak === 1 ? "day" : "days"} streak`
                  : "0-day streak"}
              </span>
              {solvedToday ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  Active today
                </span>
              ) : longestStreak > 0 ? (
                <span className="font-geist-mono text-neutral-500 dark:text-neutral-400">
                  Best: {longestStreak}d
                </span>
              ) : (
                <span className="text-neutral-500 dark:text-neutral-400">
                  Solve 1 lab to start
                </span>
              )}
            </div>
            <span className="font-geist-mono text-neutral-500 dark:text-neutral-400">
              {difficulty.completionPercentage}% solved
            </span>
          </div>
        </div>

        {/* Active Series & LFCS Track Cards */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
              {hub.allSolved
                ? "Completed Tracks & Series"
                : "Continue Learning"}
            </span>
            <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
              {hub.completedSeriesCount}/{hub.totalSeriesCount} series completed
            </span>
          </div>

          {activeItems.length > 0 ? (
            <div className="flex flex-1 flex-col gap-2.5">
              {activeItems.map((item) => (
                <ActiveProgressRow
                  key={`${item.kind}:${item.slug}`}
                  item={item}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-start justify-center gap-2 rounded-xl border border-dashed border-neutral-200 bg-neutral-50/50 p-4 text-sm text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/30 dark:text-neutral-400">
              <p>Pick a structured practice series or start the LFCS track.</p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href="/series" prefetch={true}>
                    Browse all series
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/tracks/lfcs" prefetch={true}>
                    LFCS Track
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function ActiveProgressRow({ item }: { item: ActiveTrackOrSeriesCard }) {
  const isTrack = item.kind === "track"
  const isCompleted = item.status === "completed"

  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-neutral-200/80 bg-white px-4 py-3 transition-colors hover:border-emerald-500/40 sm:flex-row sm:items-center dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-emerald-500/40">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-geist-mono text-[10px] font-semibold",
              isTrack
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-neutral-200 bg-neutral-100 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
            )}
          >
            {isTrack ? (
              <Award className="size-3" aria-hidden="true" />
            ) : (
              <Layers className="size-3" aria-hidden="true" />
            )}
            {item.badgeLabel}
          </span>
          <Link
            href={item.href}
            prefetch={true}
            className="truncate font-clash-display text-sm font-semibold text-neutral-950 transition-colors hover:text-emerald-600 sm:text-base dark:text-white dark:hover:text-emerald-400"
          >
            {item.title}
          </Link>
          {isCompleted ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 font-geist-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              Done
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-3">
          <Progress
            value={item.percentage}
            className="h-1.5 flex-1 bg-neutral-100 *:bg-emerald-600 dark:bg-neutral-800 dark:*:bg-emerald-500"
          />
          <span className="shrink-0 font-geist-mono text-xs text-neutral-600 dark:text-neutral-300">
            <strong className="font-semibold text-neutral-950 dark:text-white">
              {item.solved}
            </strong>
            /{item.total}
            {isTrack && item.weightedReadiness !== undefined ? (
              <span className="ml-1.5 text-emerald-700 dark:text-emerald-400">
                ({item.weightedReadiness}% ready)
              </span>
            ) : (
              <span className="ml-1 text-neutral-400">
                ({item.percentage}%)
              </span>
            )}
          </span>
        </div>

        {item.status === "in_progress" && item.nextProblemTitle ? (
          <div className="truncate text-xs text-neutral-500 dark:text-neutral-400">
            Next: <span className="font-medium">{item.nextProblemTitle}</span>
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center">
        <Button
          asChild
          size="sm"
          variant={item.ctaLabel === "Continue" ? "default" : "outline"}
          className="h-8 w-full gap-1.5 text-xs sm:w-auto"
        >
          <Link href={item.ctaHref} prefetch={true}>
            <span>{item.ctaLabel}</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </div>
  )
}
