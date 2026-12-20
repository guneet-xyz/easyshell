import {
  ArrowLeft,
  ArrowRight,
  Award,
  Box,
  CheckCircle2,
  ChevronRight,
  Circle,
  Layers,
  Play,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { FirstTryBadge } from "@/components/first-try-badge"
import {
  getBadgeAccentStyles,
  SeriesBadgeEmblem,
} from "@/components/series-badge-emblem"
import { Progress } from "@/components/ui/progress"
import { buildProblemHref } from "@/lib/problem-navigation"
import { buildSeriesMetadata, stripInlineMarkdown } from "@/lib/seo"
import {
  computeSectionProgress,
  computeSeriesProgress,
  getUniqueSeriesProblems,
  type Difficulty,
  type ProblemSolveStatus,
  type SeriesLevel,
} from "@/lib/series"
import {
  getFallbackSeriesBadgeDefinition,
  getSeriesBadgeDefinition,
  type BadgeStatus,
} from "@/lib/series-badges"
import { auth } from "@/lib/server/auth"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getUserSubmissionStats } from "@/lib/server/queries"
import { getSeries } from "@/lib/server/series"
import { getTracksForSeries } from "@/lib/tracks"
import { cn } from "@/lib/utils"

interface SeriesProblemMeta {
  id: number
  slug: string
  title: string
  description: string
  difficulty: Difficulty
}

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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const series = await getSeries(slug)
  return buildSeriesMetadata(series)
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const series = await getSeries(slug)
  if (!series) {
    notFound()
  }

  const session = await auth()
  const userId = session?.user.id
  const isAnonymous = Boolean(session?.user.isAnonymous)

  const [availableProblems, submissionStats] = await Promise.all([
    getProblems(),
    userId ? getUserSubmissionStats(userId) : Promise.resolve(null),
  ])

  const availableSet = new Set(availableProblems)
  const uniqueSlugs = getUniqueSeriesProblems(series).filter((problemSlug) =>
    availableSet.has(problemSlug),
  )

  const problemEntries = await Promise.all(
    uniqueSlugs.map(
      async (problemSlug): Promise<[string, SeriesProblemMeta]> => {
        const info = await getPublicProblemInfo(problemSlug)
        return [
          problemSlug,
          {
            id: info.id,
            slug: info.slug,
            title: info.title,
            description: info.description,
            difficulty: info.difficulty,
          },
        ]
      },
    ),
  )

  const problemMap = new Map<string, SeriesProblemMeta>(problemEntries)
  const difficultyBySlug = new Map<string, Difficulty>(
    problemEntries.map(([problemSlug, meta]) => [problemSlug, meta.difficulty]),
  )

  const progress = computeSeriesProgress(
    series,
    submissionStats?.problems ?? null,
    difficultyBySlug,
  )

  const nextProblem = progress.nextUnsolvedSlug
    ? (problemMap.get(progress.nextUnsolvedSlug) ?? null)
    : null
  const firstProblem = progress.firstProblemSlug
    ? (problemMap.get(progress.firstProblemSlug) ?? null)
    : null
  const hasSession = submissionStats !== null
  const isCompleted = hasSession && progress.status === "completed"
  const isInProgress = hasSession && progress.status === "in_progress"
  const badgeDef =
    getSeriesBadgeDefinition(series.slug) ??
    getFallbackSeriesBadgeDefinition(series)
  const badgeStatus: BadgeStatus = isCompleted
    ? "earned"
    : hasSession && progress.solved > 0
      ? "in_progress"
      : "locked"
  const badgeStyles = getBadgeAccentStyles(badgeDef.accent)
  const matchingTracks = getTracksForSeries(series.slug)
  const profileHref =
    session?.user && !isAnonymous && session.user.username
      ? `/profile/${encodeURIComponent(session.user.username.toLowerCase())}`
      : null

  return (
    <div className="flex flex-1 flex-col">
      {/* Hero / Header */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.06),transparent_50%)]"
        />
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-12">
          {/* Breadcrumb / Back-link */}
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400"
          >
            <Link
              href="/series"
              prefetch={true}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-neutral-900 dark:hover:text-white"
            >
              <ArrowLeft className="size-3.5" />
              All Series
            </Link>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 text-neutral-400 dark:text-neutral-600"
            />
            <span
              aria-current="page"
              className="text-neutral-900 dark:text-neutral-200"
            >
              {series.name}
            </span>
          </nav>

          <div className="mt-5 grid gap-8 lg:grid-cols-12 lg:items-start">
            {/* Series Summary */}
            <div className="min-w-0 lg:col-span-8">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center rounded-full border px-2.5 py-0.5 font-geist-mono text-xs font-semibold",
                    levelBadgeClasses(progress.level),
                  )}
                >
                  {progress.level}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white/80 px-2.5 py-0.5 font-geist-mono text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-300">
                  <Box className="size-3 text-emerald-500" />
                  {progress.total}{" "}
                  {progress.total === 1 ? "problem" : "problems"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white/80 px-2.5 py-0.5 font-geist-mono text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-300">
                  <Layers className="size-3 text-emerald-500" />
                  {series.sections.length}{" "}
                  {series.sections.length === 1 ? "section" : "sections"}
                </span>
                {matchingTracks.map((track) => (
                  <Link
                    key={track.slug}
                    href={`/tracks/${track.slug}`}
                    prefetch={true}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                  >
                    <Award className="size-3" aria-hidden="true" />
                    {track.code} Track
                  </Link>
                ))}
                {isCompleted ? (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border py-0.5 pr-3 pl-1.5 font-geist-mono text-xs font-semibold shadow-2xs",
                      badgeStyles.pill,
                    )}
                  >
                    <SeriesBadgeEmblem
                      icon={badgeDef.icon}
                      accent={badgeDef.accent}
                      status="earned"
                      tier={badgeDef.tier}
                      size="xs"
                    />
                    <span>Badge Earned &middot; {badgeDef.title}</span>
                  </span>
                ) : null}
              </div>

              <div className="mt-3 flex min-w-0 items-center gap-3.5">
                <SeriesBadgeEmblem
                  icon={badgeDef.icon}
                  accent={badgeDef.accent}
                  status={badgeStatus}
                  tier={badgeDef.tier}
                  size="lg"
                  showCheck={isCompleted}
                />
                <h1 className="min-w-0 font-clash-display text-3xl font-semibold tracking-tight break-words text-neutral-950 sm:text-4xl lg:text-5xl dark:text-white">
                  {series.name}
                </h1>
              </div>

              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-neutral-600 sm:text-base dark:text-neutral-300">
                {stripInlineMarkdown(series.description)}
              </p>

              {/* Difficulty mix badges */}
              <div className="mt-5 flex flex-wrap gap-2">
                {progress.difficulties.easy > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    {progress.difficulties.easy} Easy
                  </span>
                ) : null}
                {progress.difficulties.medium > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-amber-700 dark:text-amber-300">
                    <span className="size-1.5 rounded-full bg-amber-500" />
                    {progress.difficulties.medium} Medium
                  </span>
                ) : null}
                {progress.difficulties.hard > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-rose-700 dark:text-rose-300">
                    <span className="size-1.5 rounded-full bg-rose-500" />
                    {progress.difficulties.hard} Hard
                  </span>
                ) : null}
              </div>
            </div>

            {/* Progress & Next Unsolved CTA Card */}
            <div className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm lg:col-span-4 dark:border-neutral-800 dark:bg-neutral-950/90">
              <div className="flex min-w-0 items-baseline justify-between gap-2">
                <span className="min-w-0 font-clash-display text-lg font-semibold text-neutral-950 dark:text-white">
                  {hasSession ? "Series Progress" : "Start This Series"}
                </span>
                <span className="shrink-0 font-geist-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  {hasSession
                    ? `${progress.solved}/${progress.total} solved`
                    : `${progress.total} ${progress.total === 1 ? "problem" : "problems"}`}
                </span>
              </div>

              {hasSession ? (
                <>
                  <Progress
                    value={progress.percentage}
                    className="mt-3 h-2.5 bg-emerald-100 *:bg-emerald-600 dark:bg-emerald-950 dark:*:bg-emerald-500"
                  />
                  <div className="mt-2.5 flex items-center justify-between font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                    <span>
                      {progress.attempted > 0 && !isCompleted
                        ? `${progress.attempted} attempted`
                        : "Completion"}
                    </span>
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {progress.percentage}%
                    </span>
                  </div>
                </>
              ) : null}

              {nextProblem ? (
                <div
                  className={cn(
                    "min-w-0",
                    hasSession
                      ? "mt-5 border-t border-neutral-200/80 pt-4 dark:border-neutral-800/80"
                      : "mt-4",
                  )}
                >
                  <div className="font-geist-mono text-[11px] font-medium tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                    {isInProgress ? "Up Next" : "First Problem"}
                  </div>
                  <div className="mt-1 flex min-w-0 items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      #{nextProblem.id} {nextProblem.title}
                    </div>
                    <DifficultyBadge difficulty={nextProblem.difficulty} />
                  </div>
                  <Link
                    href={buildProblemHref(nextProblem.slug, {
                      series: series.slug,
                    })}
                    prefetch={true}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
                  >
                    <Play className="size-4 fill-current" />
                    {isInProgress ? "Continue next unsolved" : "Start series"}
                  </Link>

                  <div className="mt-3.5 flex min-w-0 items-center gap-2.5 rounded-xl border border-neutral-200/80 bg-neutral-50/70 px-3 py-2 text-xs dark:border-neutral-800 dark:bg-neutral-900/50">
                    <SeriesBadgeEmblem
                      icon={badgeDef.icon}
                      accent={badgeDef.accent}
                      status={badgeStatus}
                      tier={badgeDef.tier}
                      size="xs"
                    />
                    <div className="min-w-0 flex-1 break-words">
                      <span className="font-medium text-neutral-800 dark:text-neutral-200">
                        {badgeDef.title}
                      </span>
                      <span className="ml-1.5 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                        {hasSession && progress.solved > 0
                          ? `${progress.total - progress.solved} left to unlock`
                          : "Solve all to unlock"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : isCompleted ? (
                <div className="mt-5 space-y-3 border-t border-neutral-200/80 pt-4 dark:border-neutral-800/80">
                  <div
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3.5",
                      badgeStyles.card,
                    )}
                  >
                    <SeriesBadgeEmblem
                      icon={badgeDef.icon}
                      accent={badgeDef.accent}
                      status="earned"
                      tier={badgeDef.tier}
                      size="md"
                      showCheck
                    />
                    <div className="min-w-0 flex-1">
                      <div
                        className={cn(
                          "font-geist-mono text-[11px] font-semibold tracking-wide uppercase",
                          badgeStyles.text,
                        )}
                      >
                        Badge Earned
                      </div>
                      <div className="mt-0.5 font-clash-display text-sm font-semibold text-neutral-950 dark:text-white">
                        {badgeDef.title}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                        {badgeDef.description}
                      </p>
                      {profileHref ? (
                        <Link
                          href={`${profileHref}#series-badges-heading`}
                          prefetch={true}
                          className={cn(
                            "mt-2 inline-flex items-center gap-1 text-xs font-semibold underline-offset-4 hover:underline",
                            badgeStyles.text,
                          )}
                        >
                          View on profile
                          <ArrowRight className="size-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </div>
                  {firstProblem ? (
                    <Link
                      href={buildProblemHref(firstProblem.slug, {
                        series: series.slug,
                      })}
                      prefetch={true}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      Practice from start
                      <ArrowRight className="size-4" />
                    </Link>
                  ) : null}
                </div>
              ) : null}

              {!hasSession ? (
                <p className="mt-3.5 border-t border-neutral-100 pt-3 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                  <Link
                    href={`/login?callback=/series/${series.slug}`}
                    prefetch={true}
                    className="font-medium text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                  >
                    Sign in
                  </Link>{" "}
                  to track solved problems and resume where you left off.
                </p>
              ) : isAnonymous ? (
                <p className="mt-3.5 border-t border-neutral-100 pt-3 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                  Guest session active.{" "}
                  <Link
                    href={`/login?callback=/series/${series.slug}`}
                    prefetch={true}
                    className="font-medium text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                  >
                    Sign in
                  </Link>{" "}
                  to save progress permanently.
                </p>
              ) : null}
            </div>
          </div>

          {/* Quick-jump section nav for multi-section series */}
          {series.sections.length > 2 ? (
            <nav
              aria-label="Series sections"
              className="mt-8 flex flex-wrap gap-2"
            >
              {series.sections.map((section, index) => {
                const sectionProgress = computeSectionProgress(
                  section.problems,
                  submissionStats?.problems ?? null,
                )
                return (
                  <a
                    key={section.title}
                    href={`#section-${index + 1}`}
                    className="group inline-flex items-center gap-2 rounded-xl border border-neutral-200/80 bg-white/80 px-3 py-1.5 text-xs transition-colors hover:border-emerald-500/60 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-emerald-500/50"
                  >
                    <span className="font-geist-mono text-[11px] text-neutral-400 dark:text-neutral-500">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="font-medium text-neutral-900 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
                      {section.title}
                    </span>
                    <span className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                      {hasSession
                        ? `${sectionProgress.solved}/${sectionProgress.total}`
                        : sectionProgress.total}
                    </span>
                  </a>
                )
              })}
            </nav>
          ) : null}
        </div>
      </section>

      {/* Sections & Problems List */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-12">
        <div className="flex flex-col gap-8">
          {series.sections.map((section, index) => {
            const sectionProgress = computeSectionProgress(
              section.problems,
              submissionStats?.problems ?? null,
            )
            const sectionProblems = section.problems
              .map((problemSlug) => problemMap.get(problemSlug))
              .filter(
                (problem): problem is SeriesProblemMeta =>
                  problem !== undefined,
              )

            return (
              <section
                key={section.title}
                id={`section-${index + 1}`}
                className="scroll-mt-6 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-950/70"
              >
                {/* Section Header */}
                <div className="border-b border-neutral-200/80 p-5 sm:p-6 dark:border-neutral-800/80">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-geist-mono text-xs font-semibold text-neutral-400 dark:text-neutral-500">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <h2 className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                          {section.title}
                        </h2>
                        {hasSession &&
                        sectionProgress.total > 0 &&
                        sectionProgress.solved === sectionProgress.total ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="size-3" />
                            Done
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                        {stripInlineMarkdown(section.description)}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col sm:w-44 sm:items-end">
                      <div className="flex w-full items-center justify-between gap-3 font-geist-mono text-xs">
                        <span className="text-neutral-500 dark:text-neutral-400">
                          {hasSession
                            ? `${sectionProgress.solved}/${sectionProgress.total} solved`
                            : `${sectionProgress.total} ${sectionProgress.total === 1 ? "problem" : "problems"}`}
                        </span>
                        {hasSession ? (
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                            {sectionProgress.percentage}%
                          </span>
                        ) : null}
                      </div>
                      {hasSession ? (
                        <Progress
                          value={sectionProgress.percentage}
                          className="mt-2 h-2 w-full bg-neutral-100 *:bg-emerald-600 dark:bg-neutral-900 dark:*:bg-emerald-500"
                        />
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Problems List */}
                <div className="p-5 sm:p-6">
                  <div className="divide-y divide-neutral-200/70 overflow-hidden rounded-xl border border-neutral-200/80 dark:divide-neutral-800/80 dark:border-neutral-800">
                    {sectionProblems.map((problem) => (
                      <ProblemRow
                        key={problem.slug}
                        problem={problem}
                        seriesSlug={series.slug}
                        status={submissionStats?.problems[problem.slug]}
                        firstTry={Boolean(
                          submissionStats?.firstTryProblems[problem.slug],
                        )}
                      />
                    ))}
                  </div>
                </div>
              </section>
            )
          })}
        </div>

        {/* Bottom return link */}
        <div className="mt-10 flex items-center justify-between border-t border-neutral-200/80 pt-6 dark:border-neutral-800/80">
          <Link
            href="/series"
            prefetch={true}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 transition-colors hover:text-emerald-600 dark:text-neutral-400 dark:hover:text-emerald-400"
          >
            <ArrowLeft className="size-4" />
            Back to all series
          </Link>
          <Link
            href="/browse"
            prefetch={true}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 transition-colors hover:text-emerald-600 dark:text-neutral-400 dark:hover:text-emerald-400"
          >
            Browse all problems
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </main>
    </div>
  )
}

function DifficultyBadge({ difficulty }: { difficulty: Difficulty }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
        {
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":
            difficulty === "easy",
          "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300":
            difficulty === "medium",
          "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300":
            difficulty === "hard",
        },
      )}
    >
      {difficulty}
    </span>
  )
}

function ProblemRow({
  problem,
  seriesSlug,
  status,
  firstTry = false,
}: {
  problem: SeriesProblemMeta
  seriesSlug: string
  status?: ProblemSolveStatus
  firstTry?: boolean
}) {
  const isSolved = status === "solved"
  const isAttempted = status === "attempted"

  return (
    <Link
      href={buildProblemHref(problem.slug, { series: seriesSlug })}
      prefetch={true}
      className="group flex flex-col justify-between gap-3 bg-white px-4 py-3.5 transition-colors hover:bg-neutral-50 sm:flex-row sm:items-center dark:bg-neutral-950/40 dark:hover:bg-neutral-900/70"
    >
      <div className="flex min-w-0 items-start gap-3 sm:items-center">
        <div
          className="mt-0.5 shrink-0 sm:mt-0"
          aria-label={status ?? "Not started"}
        >
          {isSolved ? (
            <CheckCircle2 className="size-5 text-emerald-500" />
          ) : isAttempted ? (
            <Circle className="size-5 text-amber-500" />
          ) : (
            <Circle className="size-5 text-neutral-300 dark:text-neutral-700" />
          )}
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-geist-mono text-xs text-neutral-400 dark:text-neutral-500">
              #{problem.id}
            </span>
            <span className="font-medium text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
              {problem.title}
            </span>
            {isSolved && firstTry ? <FirstTryBadge size="xs" /> : null}
          </div>
          <p className="mt-0.5 line-clamp-1 text-xs text-neutral-500 dark:text-neutral-400">
            {stripInlineMarkdown(problem.description)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 pl-8 sm:pl-0">
        <DifficultyBadge difficulty={problem.difficulty} />
        <ArrowRight className="hidden size-4 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-500 sm:block" />
      </div>
    </Link>
  )
}
