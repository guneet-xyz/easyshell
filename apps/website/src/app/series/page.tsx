import { ArrowRight, CheckCircle2, Layers } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { Footer } from "@/components/footer"
import { Progress } from "@/components/ui/progress"
import { buildSeriesCatalogMetadata } from "@/lib/seo"
import {
  buildSeriesDirectory,
  getUniqueSeriesProblems,
  summarizeSeriesDirectory,
  type Difficulty,
} from "@/lib/series"
import { auth } from "@/lib/server/auth"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getUserSubmissionStats } from "@/lib/server/queries"
import { getAllSeries } from "@/lib/server/series"
import { getTracksForSeries } from "@/lib/tracks"

import { SeriesDirectory } from "./_components/series-directory"

export function generateMetadata(): Metadata {
  return buildSeriesCatalogMetadata()
}

export default async function SeriesPage() {
  const session = await auth()
  const userId = session?.user.id
  const isAnonymous = Boolean(session?.user.isAnonymous)

  const [allSeries, availableProblems, submissionStats] = await Promise.all([
    getAllSeries(),
    getProblems(),
    userId ? getUserSubmissionStats(userId) : Promise.resolve(null),
  ])

  const availableSet = new Set(availableProblems)
  const uniqueSlugs = Array.from(
    new Set(allSeries.flatMap((series) => getUniqueSeriesProblems(series))),
  ).filter((slug) => availableSet.has(slug))

  const difficultyEntries = await Promise.all(
    uniqueSlugs.map(async (slug): Promise<[string, Difficulty]> => {
      const info = await getPublicProblemInfo(slug)
      return [slug, info.difficulty]
    }),
  )
  const difficultyBySlug = new Map<string, Difficulty>(difficultyEntries)

  const items = buildSeriesDirectory(
    allSeries,
    submissionStats?.problems ?? null,
    difficultyBySlug,
  )
  const summary = summarizeSeriesDirectory(
    items,
    submissionStats?.problems ?? null,
  )
  const tracksBySeriesSlug: Record<
    string,
    Array<{ slug: string; code: string; shortTitle: string }>
  > = {}
  for (const series of allSeries) {
    const matchingTracks = getTracksForSeries(series.slug)
    if (matchingTracks.length > 0) {
      tracksBySeriesSlug[series.slug] = matchingTracks.map((track) => ({
        slug: track.slug,
        code: track.code,
        shortTitle: track.shortTitle,
      }))
    }
  }
  const hasSession = submissionStats !== null

  return (
    <div className="flex min-h-full w-full flex-col">
      {/* Header / Hero */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.06),transparent_50%)]"
        />
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
            <div className="min-w-0 lg:col-span-8">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <Layers className="size-3.5" />
                Practice Series
              </div>
              <h1 className="mt-4 max-w-3xl font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-5xl dark:text-white">
                Structured series to master the command line.
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-300">
                Follow structured problem sets from shell fundamentals to text
                surgery, log forensics, systemd Linux VMs, and Kubernetes labs —
                verified in live containers, VMs, and k3s clusters.
              </p>
            </div>

            {/* Right summary / progress card */}
            <div className="min-w-0 lg:col-span-4">
              {hasSession ? (
                <div className="rounded-2xl border border-neutral-200 bg-white/90 p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/80">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-clash-display text-base font-semibold text-neutral-950 dark:text-white">
                      Your Series Progress
                    </span>
                    <span className="font-geist-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {summary.overallPercentage}%
                    </span>
                  </div>
                  <Progress
                    value={summary.overallPercentage}
                    className="mt-2.5 h-2 bg-emerald-100 *:bg-emerald-600 dark:bg-emerald-950 dark:*:bg-emerald-500"
                  />
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
                    <span>
                      {summary.solvedUniqueProblems}/
                      {summary.totalUniqueProblems} problems solved
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="size-3.5" />
                      {summary.completedSeries}/{summary.totalSeries} done
                    </span>
                  </div>
                  {isAnonymous ? (
                    <p className="mt-3 border-t border-neutral-100 pt-2.5 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                      Guest session active.{" "}
                      <Link
                        href="/login?callback=/series"
                        prefetch={true}
                        className="font-medium text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                      >
                        Sign in
                      </Link>{" "}
                      to keep your progress permanently.
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-2xl border border-neutral-200 bg-white/90 p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/80">
                  <div className="font-geist-mono text-xs font-semibold text-neutral-900 dark:text-white">
                    {summary.totalSeries} curated series ·{" "}
                    {summary.totalUniqueProblems} hands-on problems
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                    <Link
                      href="/login?callback=/series"
                      prefetch={true}
                      className="font-medium text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                    >
                      Sign in
                    </Link>{" "}
                    to track solved problems, completion bars, and pick up right
                    where you left off.
                  </p>
                  <div className="mt-3 flex items-center gap-3 border-t border-neutral-100 pt-3 text-xs dark:border-neutral-800">
                    <Link
                      href="/tracks"
                      prefetch={true}
                      className="inline-flex items-center gap-1 font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
                    >
                      Looking for LFCS &amp; CKAD exam prep?
                      <ArrowRight className="size-3.5" />
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Directory */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-12">
        <SeriesDirectory
          items={items}
          hasSession={hasSession}
          tracksBySeriesSlug={tracksBySeriesSlug}
        />
      </main>

      <Footer className="mt-auto" />
    </div>
  )
}
