import { ArrowRight, Award, BookOpen, CheckCircle2 } from "lucide-react"
import Link from "next/link"

import { Progress } from "@/components/ui/progress"
import type { SeriesProgressItem } from "@/lib/profile-stats"
import type { ProfileTrackSummary } from "@/lib/server/profile"

export function TracksSeriesProgressCard({
  tracks,
  series,
  isOwnProfile,
}: {
  tracks: ReadonlyArray<ProfileTrackSummary>
  series: Array<SeriesProgressItem>
  isOwnProfile: boolean
}) {
  const completedSeries = series.filter((s) => s.status === "completed")
  const inProgressSeries = series.filter((s) => s.status === "in_progress")
  const startedSeries = [...completedSeries, ...inProgressSeries]
  const displayedSeries = startedSeries.slice(0, 6)

  return (
    <section
      aria-labelledby="tracks-series-heading"
      className="flex h-full flex-col justify-between gap-5 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="tracks-series-heading"
          className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white"
        >
          Tracks &amp; Series Progress
        </h2>
        <div className="flex items-center gap-3 text-xs font-medium">
          <Link
            href="/tracks"
            prefetch={true}
            className="text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            Tracks
          </Link>
          <span className="text-neutral-300 dark:text-neutral-700">
            &middot;
          </span>
          <Link
            href="/series"
            prefetch={true}
            className="text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            Series
          </Link>
        </div>
      </div>

      {/* Certification Tracks Progress */}
      {tracks.length > 0 ? (
        <div className="flex flex-col gap-3">
          {tracks.map((track) => (
            <div
              key={track.slug}
              className="rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/50"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/tracks/${track.slug}`}
                  prefetch={true}
                  className="group inline-flex items-center gap-2"
                >
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <Award className="size-3.5" aria-hidden="true" />
                    {track.code}
                  </span>
                  <span className="text-sm font-semibold text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-white dark:group-hover:text-emerald-400">
                    {track.shortTitle}
                  </span>
                </Link>

                <div className="flex items-center gap-2 font-geist-mono text-xs">
                  <span className="text-neutral-600 dark:text-neutral-300">
                    <strong className="font-semibold text-neutral-950 dark:text-white">
                      {track.progress.solved}
                    </strong>
                    /{track.progress.total} labs
                  </span>
                  <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                    {track.progress.weightedReadiness}% ready
                  </span>
                </div>
              </div>

              <Progress
                value={track.progress.overallPercentage}
                className="mt-3 h-2 bg-neutral-200/80 *:bg-emerald-600 dark:bg-neutral-800 dark:*:bg-emerald-500"
              />

              {/* Official Track Domains */}
              <div className="mt-3.5 grid gap-x-4 gap-y-2 sm:grid-cols-2">
                {track.progress.domains.map((domain) => (
                  <div key={domain.domainSlug} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium text-neutral-700 dark:text-neutral-300">
                        {track.domainNames[domain.domainSlug] ??
                          domain.domainSlug}
                      </span>
                      <span className="shrink-0 font-geist-mono text-neutral-500 dark:text-neutral-400">
                        {domain.solved}/{domain.total}
                      </span>
                    </div>
                    <Progress
                      value={domain.percentage}
                      className="h-1.5 bg-neutral-200/80 *:bg-emerald-500 dark:bg-neutral-800 dark:*:bg-emerald-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* Practice Series Summary */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>Practice Series</span>
          </div>
          <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
            {completedSeries.length} completed &middot;{" "}
            {inProgressSeries.length} in progress
          </span>
        </div>

        {displayedSeries.length > 0 ? (
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {displayedSeries.map((item) => {
              const isCompleted = item.status === "completed"
              return (
                <Link
                  key={item.slug}
                  href={`/series/${item.slug}`}
                  prefetch={true}
                  className="group flex flex-col justify-between gap-2 rounded-xl border border-neutral-200/80 bg-white px-3.5 py-2.5 transition-colors hover:border-emerald-500/50 dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-emerald-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-neutral-900 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
                      {item.name}
                    </span>
                    {isCompleted ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-geist-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="size-3" aria-hidden="true" />
                        Done
                      </span>
                    ) : (
                      <span className="shrink-0 font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                        {item.solved}/{item.total}
                      </span>
                    )}
                  </div>
                  <Progress
                    value={item.percentage}
                    className="h-1.5 bg-neutral-100 *:bg-emerald-500 dark:bg-neutral-800 dark:*:bg-emerald-500"
                  />
                </Link>
              )
            })}
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-neutral-200 bg-neutral-50/60 px-4 py-3 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900/30 dark:text-neutral-400">
            <span>
              No practice series started yet ({series.length} available).
            </span>
            {isOwnProfile ? (
              <Link
                href="/series"
                prefetch={true}
                className="inline-flex items-center gap-1 font-medium text-emerald-600 hover:underline dark:text-emerald-400"
              >
                Explore series
                <ArrowRight className="size-3" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </section>
  )
}
