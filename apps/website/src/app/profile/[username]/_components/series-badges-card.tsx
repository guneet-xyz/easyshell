"use client"

import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import {
  ArrowRight,
  Award,
  ChevronDown,
  ChevronUp,
  Lock,
  Sparkles,
  Zap,
} from "lucide-react"
import Link from "next/link"
import { useMemo, useState } from "react"

import {
  getBadgeAccentStyles,
  SeriesBadgeEmblem,
} from "@/components/series-badge-emblem"
import { Progress } from "@/components/ui/progress"
import {
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  partitionBadges,
  type ComputedBadge,
  type ComputedFirstTryAchievement,
  type FirstTryAchievementsSummary,
  type SeriesBadgesSummary,
} from "@/lib/series-badges"
import { cn } from "@/lib/utils"

export function SeriesBadgesCard({
  badgesSummary,
  firstTryAchievements,
  isOwnProfile,
}: {
  badgesSummary: SeriesBadgesSummary
  firstTryAchievements?: FirstTryAchievementsSummary
  isOwnProfile: boolean
}) {
  const [showLocked, setShowLocked] = useState(false)

  const { earned, inProgress, locked } = useMemo(
    () => partitionBadges(badgesSummary.badges),
    [badgesSummary.badges],
  )

  return (
    <section
      aria-labelledby="series-badges-heading"
      className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            id="series-badges-heading"
            className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white"
          >
            {earned.length > 0 ? "Earned Badges" : "Series Badges"}
          </h2>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-geist-mono text-xs font-medium",
              earned.length > 0
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300",
            )}
          >
            <Award className="size-3.5" aria-hidden="true" />
            {badgesSummary.earnedCount} / {badgesSummary.totalCount} earned
          </span>
        </div>

        <Link
          href="/series"
          prefetch={true}
          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 transition-colors hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-300"
        >
          Browse series
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      <TooltipProvider delayDuration={120}>
        {/* Earned Badges Showcase or Clean Empty State */}
        {earned.length > 0 ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {earned.map((badge) => (
              <EarnedBadgeCard key={badge.id} badge={badge} />
            ))}
          </div>
        ) : (
          <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50/70 px-4 py-4 sm:flex-row sm:items-center dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="flex items-start gap-3 sm:items-center">
              <div
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-500 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400"
              >
                <Award className="size-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {isOwnProfile
                    ? "No badges earned yet"
                    : "No series badges earned yet"}
                </p>
                <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                  {isOwnProfile
                    ? "Complete every problem in a practice series — or all 44 LFCS Stage-A labs — to unlock collectible badges."
                    : "Badges appear here automatically once every problem in a series or the LFCS Stage-A track is solved."}
                </p>
              </div>
            </div>
            {isOwnProfile ? (
              <Link
                href="/series"
                prefetch={true}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
              >
                Explore series
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        )}

        {/* In-Progress Badges */}
        {inProgress.length > 0 ? (
          <div className="mt-5 border-t border-neutral-200/80 pt-4 dark:border-neutral-800/80">
            <div className="flex items-center justify-between gap-2">
              <span className="font-geist-mono text-[11px] font-semibold tracking-wider text-neutral-600 uppercase dark:text-neutral-400">
                In Progress ({inProgress.length})
              </span>
              <span className="text-[11px] text-neutral-600 dark:text-neutral-400">
                Closest to unlocking first
              </span>
            </div>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {inProgress.map((badge) => (
                <InProgressBadgeCard key={badge.id} badge={badge} />
              ))}
            </div>
          </div>
        ) : null}

        {/* Locked Badges Collapsible Disclosure */}
        {locked.length > 0 ? (
          <div className="mt-4 border-t border-neutral-200/80 pt-3.5 dark:border-neutral-800/80">
            <button
              type="button"
              aria-expanded={showLocked}
              onClick={() => setShowLocked((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-neutral-600 transition-colors hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100"
            >
              <Lock className="size-3.5" aria-hidden="true" />
              <span>
                {showLocked
                  ? "Hide locked badges"
                  : earned.length === 0 && inProgress.length === 0
                    ? `Preview all ${locked.length} earnable badges`
                    : `Show ${locked.length} locked ${locked.length === 1 ? "badge" : "badges"}`}
              </span>
              {showLocked ? (
                <ChevronUp className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-3.5" aria-hidden="true" />
              )}
            </button>

            {showLocked ? (
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {locked.map((badge) => (
                  <LockedBadgeCard key={badge.id} badge={badge} />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* First Try Achievements Subsection */}
        {firstTryAchievements ? (
          <div
            id="first-try-achievements"
            aria-labelledby="first-try-achievements-heading"
            className="mt-6 scroll-mt-6 border-t border-neutral-200/80 pt-5 dark:border-neutral-800/80"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  id="first-try-achievements-heading"
                  className="inline-flex items-center gap-1.5 font-clash-display text-base font-semibold text-neutral-950 dark:text-white"
                >
                  <Zap
                    className="size-4 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <span>First Try Achievements</span>
                </h3>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-geist-mono text-xs font-medium",
                    firstTryAchievements.earnedCount > 0
                      ? "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300"
                      : "border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300",
                  )}
                >
                  {firstTryAchievements.earnedCount} /{" "}
                  {firstTryAchievements.totalCount} earned
                </span>
              </div>

              <span className="font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
                {firstTryAchievements.firstTryCount} first-try{" "}
                {firstTryAchievements.firstTryCount === 1 ? "solve" : "solves"}
              </span>
            </div>

            <div className="mt-3.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {firstTryAchievements.achievements.map((achievement) => (
                <FirstTryAchievementCard
                  key={achievement.id}
                  achievement={achievement}
                />
              ))}
            </div>
          </div>
        ) : null}
      </TooltipProvider>
    </section>
  )
}

function FirstTryAchievementCard({
  achievement,
}: {
  achievement: ComputedFirstTryAchievement
}) {
  const styles = getBadgeAccentStyles(achievement.accent)
  const isEarned = achievement.status === "earned"
  const isInProgress = achievement.status === "in_progress"
  const remaining = Math.max(0, achievement.target - achievement.current)

  return (
    <TooltipPrimitive.Root>
      <TooltipTrigger asChild>
        <div
          tabIndex={0}
          data-testid={`first-try-achievement-${achievement.id}`}
          data-status={achievement.status}
          className={cn(
            "group flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 transition-all focus-visible:ring-2 focus-visible:ring-amber-500/50 focus-visible:outline-none",
            isEarned
              ? styles.card
              : isInProgress
                ? "border-neutral-200/90 bg-neutral-50/70 hover:border-amber-500/45 dark:border-neutral-800 dark:bg-neutral-900/50 dark:hover:border-amber-400/40"
                : "border-neutral-200/70 bg-neutral-50/40 dark:border-neutral-800/80 dark:bg-neutral-900/25",
          )}
        >
          <div className="flex items-center gap-3">
            <SeriesBadgeEmblem
              icon={achievement.icon}
              accent={achievement.accent}
              status={achievement.status}
              tier={achievement.tier}
              size="md"
              showCheck={isEarned}
              className={cn(
                isEarned && "transition-transform group-hover:scale-105",
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "truncate font-clash-display text-sm font-semibold",
                    isEarned
                      ? "text-neutral-950 dark:text-white"
                      : isInProgress
                        ? "text-neutral-900 dark:text-neutral-100"
                        : "text-neutral-700 dark:text-neutral-300",
                  )}
                >
                  {achievement.title}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-neutral-600 dark:text-neutral-400">
                {achievement.criteria}
              </p>
            </div>
          </div>

          {isEarned ? (
            <div className="flex items-center justify-between gap-2 font-geist-mono text-[11px]">
              <span className={cn("font-semibold", styles.text)}>Earned</span>
              <span className="text-neutral-600 dark:text-neutral-400">
                {achievement.target}/{achievement.target}
              </span>
            </div>
          ) : isInProgress ? (
            <div>
              <Progress
                value={achievement.percentage}
                className={cn("h-1.5", styles.progressBar)}
              />
              <div className="mt-1.5 flex items-center justify-between gap-2 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                <span>
                  {achievement.current}/{achievement.target} first-try solves
                </span>
                <span>{remaining} left</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
              <span className="inline-flex items-center gap-1">
                <Lock className="size-3" aria-hidden="true" />
                Locked
              </span>
              <span>
                {achievement.current}/{achievement.target}
              </span>
            </div>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent sideOffset={6} className="max-w-xs space-y-1 p-2.5">
        <p className="font-semibold">
          {achievement.title}
          {isEarned ? "" : isInProgress ? " — In Progress" : " — Locked"}
        </p>
        <p className="opacity-90">{achievement.description}</p>
        <p className="font-geist-mono text-[11px] opacity-80">
          {achievement.current}/{achievement.target} first-try solves (
          {achievement.percentage}%)
        </p>
      </TooltipContent>
    </TooltipPrimitive.Root>
  )
}

function EarnedBadgeCard({ badge }: { badge: ComputedBadge }) {
  const styles = getBadgeAccentStyles(badge.accent)
  const isMastery = badge.tier === "mastery"

  return (
    <TooltipPrimitive.Root>
      <TooltipTrigger asChild>
        <Link
          href={badge.href}
          prefetch={true}
          className={cn(
            "group flex items-center gap-3.5 rounded-xl border p-3.5 transition-all hover:shadow-xs focus-visible:ring-2 focus-visible:ring-emerald-500/50 focus-visible:outline-none",
            styles.card,
          )}
        >
          <SeriesBadgeEmblem
            icon={badge.icon}
            accent={badge.accent}
            status="earned"
            tier={badge.tier}
            size="lg"
            showCheck
            className="transition-transform group-hover:scale-105"
          />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate font-clash-display text-sm font-semibold text-neutral-950 dark:text-white">
                {badge.title}
              </span>
              {isMastery ? (
                <span
                  className={cn(
                    "py-0.2 inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 font-geist-mono text-[10px] font-semibold",
                    styles.pill,
                  )}
                >
                  <Sparkles className="size-2.5" aria-hidden="true" />
                  Mastery
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-xs text-neutral-600 dark:text-neutral-300">
              {badge.sourceName}
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 font-geist-mono text-[11px]">
              <span className={cn("font-semibold", styles.text)}>Earned</span>
              <span className="text-neutral-600 dark:text-neutral-400">
                {badge.solved}/{badge.total} solved
              </span>
            </div>
          </div>
        </Link>
      </TooltipTrigger>
      <TooltipContent sideOffset={6} className="max-w-xs space-y-1 p-2.5">
        <p className="font-semibold">{badge.title}</p>
        <p className="opacity-90">{badge.description}</p>
        <p className="font-geist-mono text-[11px] opacity-80">
          {badge.criteria} ({badge.solved}/{badge.total})
        </p>
      </TooltipContent>
    </TooltipPrimitive.Root>
  )
}

function InProgressBadgeCard({ badge }: { badge: ComputedBadge }) {
  const styles = getBadgeAccentStyles(badge.accent)
  const remaining = Math.max(0, badge.total - badge.solved)

  return (
    <TooltipPrimitive.Root>
      <TooltipTrigger asChild>
        <Link
          href={badge.href}
          prefetch={true}
          className="group flex items-center gap-3 rounded-xl border border-neutral-200/80 bg-neutral-50/50 px-3.5 py-2.5 transition-colors hover:border-emerald-500/45 hover:bg-white focus-visible:ring-2 focus-visible:ring-emerald-500/50 focus-visible:outline-none dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-emerald-500/40 dark:hover:bg-neutral-900/70"
        >
          <SeriesBadgeEmblem
            icon={badge.icon}
            accent={badge.accent}
            status="in_progress"
            tier={badge.tier}
            size="sm"
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-neutral-900 transition-colors group-hover:text-emerald-700 dark:text-neutral-100 dark:group-hover:text-emerald-300">
                {badge.title}
              </span>
              <span className="shrink-0 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                {badge.solved}/{badge.total}
              </span>
            </div>
            <Progress
              value={badge.percentage}
              className={cn("mt-1.5 h-1.5", styles.progressBar)}
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-neutral-600 dark:text-neutral-400">
              <span className="truncate">{badge.sourceName}</span>
              <span className="shrink-0 font-geist-mono">{remaining} left</span>
            </div>
          </div>
        </Link>
      </TooltipTrigger>
      <TooltipContent sideOffset={6} className="max-w-xs space-y-1 p-2.5">
        <p className="font-semibold">{badge.title} — In Progress</p>
        <p className="opacity-90">{badge.criteria}.</p>
        <p className="font-geist-mono text-[11px] opacity-80">
          {badge.solved}/{badge.total} solved ({badge.percentage}%)
        </p>
      </TooltipContent>
    </TooltipPrimitive.Root>
  )
}

function LockedBadgeCard({ badge }: { badge: ComputedBadge }) {
  return (
    <TooltipPrimitive.Root>
      <TooltipTrigger asChild>
        <Link
          href={badge.href}
          prefetch={true}
          className="group flex items-center gap-3 rounded-xl border border-neutral-200/70 bg-neutral-50/40 px-3.5 py-2.5 transition-colors hover:border-neutral-300 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-emerald-500/50 focus-visible:outline-none dark:border-neutral-800/80 dark:bg-neutral-900/25 dark:hover:border-neutral-700 dark:hover:bg-neutral-900/50"
        >
          <SeriesBadgeEmblem
            icon={badge.icon}
            accent={badge.accent}
            status="locked"
            tier={badge.tier}
            size="sm"
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-medium text-neutral-700 transition-colors group-hover:text-neutral-950 dark:text-neutral-300 dark:group-hover:text-white">
                {badge.title}
              </span>
              <span className="shrink-0 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                0/{badge.total}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-neutral-600 dark:text-neutral-400">
              {badge.sourceName}
            </p>
          </div>
        </Link>
      </TooltipTrigger>
      <TooltipContent sideOffset={6} className="max-w-xs space-y-1 p-2.5">
        <p className="font-semibold">{badge.title} — Locked</p>
        <p className="opacity-90">{badge.criteria}.</p>
      </TooltipContent>
    </TooltipPrimitive.Root>
  )
}
