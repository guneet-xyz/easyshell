import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Layers,
  Sparkles,
  Terminal,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { Footer } from "@/components/footer"
import { Progress } from "@/components/ui/progress"
import { buildTracksCatalogMetadata } from "@/lib/seo"
import { auth } from "@/lib/server/auth"
import { getProblems } from "@/lib/server/problems"
import { getUserSubmissionStats } from "@/lib/server/queries"
import { computeTrackProgress, getAllTracks } from "@/lib/tracks"

export function generateMetadata(): Metadata {
  return buildTracksCatalogMetadata()
}

const DOMAIN_BAR_COLORS = [
  "bg-emerald-500",
  "bg-teal-500",
  "bg-cyan-500",
  "bg-sky-500",
  "bg-indigo-500",
] as const

const PLANNED_TRACKS = [
  {
    code: "CKAD",
    title: "Certified Kubernetes Application Developer",
    summary:
      "Pod design, multi-container patterns, ConfigMaps/Secrets, probes, networking, and Helm troubleshooting.",
  },
  {
    code: "SRE",
    title: "Linux SRE & Incident Response",
    summary:
      "Production service recovery, log forensics, performance bottlenecks, backup verification, and on-call drills.",
  },
] as const

export default async function TracksPage() {
  const session = await auth()
  const userId = session?.user.id

  const [availableProblems, submissionStats] = await Promise.all([
    getProblems(),
    userId ? getUserSubmissionStats(userId) : Promise.resolve(null),
  ])

  const solvedSlugs = submissionStats
    ? Object.entries(submissionStats.problems)
        .filter(([, status]) => status === "solved")
        .map(([slug]) => slug)
    : []

  const tracks = getAllTracks()
  const activeTrackCodes = new Set(tracks.map((t) => t.code.toUpperCase()))
  const plannedTracks = PLANNED_TRACKS.filter(
    (planned) => !activeTrackCodes.has(planned.code.toUpperCase()),
  )

  return (
    <div className="flex min-h-full w-full flex-col">
      {/* Header */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.06),transparent_50%)]"
        />
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <Award className="size-3.5" />
            Certification Tracks
          </div>
          <h1 className="mt-4 max-w-3xl font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-5xl dark:text-white">
            Exam-weighted Linux &amp; DevOps training in live browser sandboxes.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-300">
            Follow official certification blueprints domain by domain. Every
            track pairs concise command references with hands-on labs verified
            against real Linux containers and VMs.
          </p>
        </div>
      </section>

      {/* Track Catalog */}
      <section className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 lg:py-14">
        <div className="flex flex-col gap-8">
          {tracks.map((track) => {
            const progress = computeTrackProgress(
              track,
              availableProblems,
              solvedSlugs,
            )

            return (
              <article
                key={track.slug}
                className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm transition-colors hover:border-emerald-500/50 dark:border-neutral-800 dark:bg-neutral-950/70 dark:hover:border-emerald-500/40"
              >
                <div className="p-6 sm:p-8">
                  <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
                    <div className="max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          {track.code}
                        </span>
                        <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                          {track.provider}
                        </span>
                        <span className="text-neutral-300 dark:text-neutral-700">
                          ·
                        </span>
                        <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                          {progress.total}{" "}
                          {progress.total === 1 ? "lab" : "labs"} live
                        </span>
                      </div>

                      <h2 className="mt-3 font-clash-display text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl dark:text-white">
                        <Link
                          href={`/tracks/${track.slug}`}
                          prefetch={true}
                          className="transition-colors hover:text-emerald-600 dark:hover:text-emerald-400"
                        >
                          {track.title}
                        </Link>
                      </h2>

                      <p className="mt-2.5 text-sm leading-relaxed text-neutral-600 sm:text-base dark:text-neutral-300">
                        {track.description}
                      </p>

                      {/* Exam facts */}
                      <div className="mt-5 flex flex-wrap gap-2.5">
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                          <Clock className="size-3.5 text-emerald-500" />
                          {track.exam.duration}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                          <Terminal className="size-3.5 text-emerald-500" />
                          {track.exam.format}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                          <CheckCircle2 className="size-3.5 text-emerald-500" />
                          {track.exam.passingScoreLabel}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                          <Layers className="size-3.5 text-emerald-500" />
                          {track.exam.domainCountLabel}
                        </span>
                      </div>
                    </div>

                    {/* Right CTA + Progress */}
                    <div className="flex shrink-0 flex-col gap-3 sm:min-w-64 lg:w-72">
                      {submissionStats ? (
                        <div className="rounded-xl border border-neutral-200 bg-neutral-50/80 p-4 dark:border-neutral-800 dark:bg-neutral-900/70">
                          <div className="flex items-center justify-between text-xs font-medium text-neutral-600 dark:text-neutral-400">
                            <span>Your Progress</span>
                            <span className="font-geist-mono text-neutral-900 dark:text-white">
                              {progress.solved}/{progress.total} labs
                            </span>
                          </div>
                          <Progress
                            value={progress.overallPercentage}
                            className="mt-2 h-2 bg-emerald-100 *:bg-emerald-600 dark:bg-emerald-950 dark:*:bg-emerald-500"
                          />
                          <div className="mt-2 flex items-center justify-between font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                            <span>Weighted readiness</span>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              {progress.weightedReadiness}%
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-neutral-200 bg-neutral-50/80 p-4 dark:border-neutral-800 dark:bg-neutral-900/70">
                          <div className="font-geist-mono text-xs font-medium text-neutral-600 dark:text-neutral-300">
                            {progress.total} hands-on labs ready
                          </div>
                          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                            <Link
                              href="/login?callback=/tracks"
                              prefetch={true}
                              className="font-medium text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                            >
                              Sign in
                            </Link>{" "}
                            to track solved labs and weighted exam readiness.
                          </p>
                        </div>
                      )}

                      <Link
                        href={`/tracks/${track.slug}`}
                        prefetch={true}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
                      >
                        {submissionStats && progress.solved > 0
                          ? `Continue ${track.code} Track`
                          : `Explore ${track.code} Syllabus`}
                        <ArrowRight className="size-4" />
                      </Link>
                    </div>
                  </div>

                  {/* 5 Domains Overview */}
                  <div className="mt-8 border-t border-neutral-200/80 pt-6 dark:border-neutral-800/80">
                    <div className="flex items-center justify-between">
                      <span className="font-geist-mono text-xs font-medium tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                        Official Exam Domain Weights
                      </span>
                      <span className="font-geist-mono text-xs text-neutral-400 dark:text-neutral-500">
                        100% total
                      </span>
                    </div>

                    {/* Stacked weight bar */}
                    <div
                      aria-hidden="true"
                      className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900"
                    >
                      {track.domains.map((domain, idx) => (
                        <div
                          key={domain.slug}
                          style={{ width: `${domain.weight}%` }}
                          className={
                            DOMAIN_BAR_COLORS[idx % DOMAIN_BAR_COLORS.length]
                          }
                        />
                      ))}
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      {track.domains.map((domain, idx) => {
                        const domainProgress = progress.domains[idx]
                        return (
                          <Link
                            key={domain.slug}
                            href={`/tracks/${track.slug}#domain-${domain.slug}`}
                            prefetch={true}
                            className="group rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-3.5 transition-colors hover:border-emerald-500/50 hover:bg-white dark:border-neutral-800/80 dark:bg-neutral-900/50 dark:hover:border-emerald-500/40 dark:hover:bg-neutral-900"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-geist-mono text-xs font-semibold text-neutral-900 dark:text-white">
                                <span
                                  className={`size-2 rounded-full ${DOMAIN_BAR_COLORS[idx % DOMAIN_BAR_COLORS.length]}`}
                                />
                                {domain.weight}%
                              </span>
                              <span className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                                {submissionStats
                                  ? `${domainProgress?.solved ?? 0}/${domainProgress?.total ?? 0}`
                                  : `${domainProgress?.total ?? 0} ${domainProgress?.total === 1 ? "lab" : "labs"}`}
                              </span>
                            </div>
                            <div className="mt-1.5 text-sm font-medium text-neutral-900 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
                              {domain.name}
                            </div>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </article>
            )
          })}

          {/* Quiet upcoming tracks preview card */}
          {plannedTracks.length > 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 bg-neutral-50/60 p-6 sm:p-7 dark:border-neutral-800 dark:bg-neutral-950/40">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <div className="inline-flex items-center gap-1.5 font-geist-mono text-xs font-medium tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                    <Sparkles className="size-3.5" />
                    More Tracks Planned
                  </div>
                  <h2 className="mt-1.5 font-clash-display text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                    More certifications on the roadmap
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <Link
                    href="/series"
                    prefetch={true}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
                  >
                    Explore practice series
                    <ArrowRight className="size-4" />
                  </Link>
                  <Link
                    href="/browse"
                    prefetch={true}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
                  >
                    Browse all challenges
                    <ArrowRight className="size-4" />
                  </Link>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {plannedTracks.map((planned) => (
                  <div
                    key={planned.code}
                    className="rounded-xl border border-neutral-200/80 bg-white/70 p-4 dark:border-neutral-800/80 dark:bg-neutral-900/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-geist-mono text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                        {planned.code}
                      </span>
                      <span className="rounded-full border border-neutral-200 bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
                        Planned
                      </span>
                    </div>
                    <div className="mt-1.5 font-clash-display text-base font-medium text-neutral-900 dark:text-neutral-100">
                      {planned.title}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                      {planned.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <Footer className="mt-auto" />
    </div>
  )
}
