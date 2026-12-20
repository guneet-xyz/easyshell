import {
  ArrowRight,
  Award,
  BookOpen,
  Box,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Flame,
  Layers,
  ShieldCheck,
  Terminal,
  Timer,
} from "lucide-react"
import Link from "next/link"

import { Footer } from "@/components/footer"
import {
  buildHomepageDailyHighlight,
  buildHomepageExamHighlights,
  DEFAULT_PROBLEM_COUNT_FALLBACK,
  DEFAULT_SERIES_COUNT_FALLBACK,
  resolveHeroCtaConfig,
  resolveTerminalPreviewScenarios,
} from "@/lib/homepage"
import { GITHUB_REPO_URL, stripInlineMarkdown } from "@/lib/seo"
import { getUtcDateString } from "@/lib/server/daily-challenge"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getAllSeries } from "@/lib/server/series"
import {
  computeTrackProgress,
  getAllTracks,
  getTrackBySlug,
} from "@/lib/tracks"
import { cn } from "@/lib/utils"

import { TerminalPreview } from "./_components/landing/terminal-preview"
import { TrackedCtaLink } from "./_components/landing/tracked-cta-link"

export const dynamic = "force-dynamic"

const FEATURES = [
  {
    icon: Terminal,
    title: "Browser Terminals",
    description:
      "Open a full PTY shell in seconds. Run Bash, systemd, networking tools, or kubectl without installing Docker or VMs locally.",
  },
  {
    icon: ShieldCheck,
    title: "State-Based Grading",
    description:
      "Script problems check stdout, stderr, and exit codes. Sysadmin and Kubernetes labs inspect running services, configs, and cluster objects.",
  },
  {
    icon: Layers,
    title: "LFCS & CKAD Prep",
    description:
      "Practice labs grouped by official exam domain weights, plus timed mock exams that score each domain separately.",
  },
  {
    icon: BookOpen,
    title: "Hints & Walkthroughs",
    description:
      "Reveal hints one at a time when you get stuck, then read the full step-by-step editorial after you solve or unlock it.",
  },
] as const

export default async function HomePage() {
  const today = getUtcDateString()
  const [series, problemSlugs] = await Promise.all([
    getAllSeries(),
    getProblems(),
  ])
  const problemSummaries = await Promise.all(
    problemSlugs.map((slug) => getPublicProblemInfo(slug)),
  )

  const problemCount = problemSummaries.length
  const seriesCount = series.length
  const allTracks = getAllTracks()
  const trackShowcaseItems = allTracks.map((track) => ({
    track,
    progress: computeTrackProgress(track, problemSlugs, []),
  }))
  const lfcsTrack = getTrackBySlug("lfcs")
  const lfcsProgress = lfcsTrack
    ? computeTrackProgress(lfcsTrack, problemSlugs, [])
    : null
  const totalTrackLabs = trackShowcaseItems.reduce(
    (sum, item) => sum + item.progress.total,
    0,
  )
  const singleTrack = allTracks.length === 1 ? allTracks[0]! : null

  const heroCta = resolveHeroCtaConfig(problemSummaries, lfcsProgress?.total)
  const dailyHighlight = buildHomepageDailyHighlight(problemSummaries, today)
  const examHighlights = buildHomepageExamHighlights()
  const previewScenarios = resolveTerminalPreviewScenarios(problemSlugs)

  return (
    <div className="flex min-h-full w-full flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.08),transparent_50%)]"
        />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:py-20">
          <div className="flex min-w-0 flex-col items-start lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-700/25 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400"
              />
              Containers, Linux VMs &amp; Kubernetes · No Sign-Up
            </div>

            <h1 className="mt-5 font-clash-display text-4xl font-semibold tracking-tight text-neutral-950 sm:text-5xl lg:text-6xl dark:text-white">
              Practice Linux, systemd, and{" "}
              <span className="text-emerald-700 dark:text-emerald-400">
                Kubernetes
              </span>{" "}
              in a browser terminal.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-300">
              Solve hands-on shell, Linux admin, and kubectl problems graded
              against real files, services, and cluster state. Open any lab and
              start typing — no account needed unless you want to save progress.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <TrackedCtaLink
                cta="hero_live_sandbox"
                problemSlug={heroCta.starterSlug}
                href={heroCta.starterHref}
                prefetch={true}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 sm:px-5 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
              >
                <Terminal aria-hidden="true" className="size-4 shrink-0" />
                Open a Live Terminal
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </TrackedCtaLink>
              <TrackedCtaLink
                cta="hero_browse"
                href={heroCta.browseHref}
                prefetch={true}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                {heroCta.browseLabel}
                <ChevronRight aria-hidden="true" className="size-4" />
              </TrackedCtaLink>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-neutral-600 dark:text-neutral-300">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2
                  aria-hidden="true"
                  className="size-3.5 text-emerald-700 dark:text-emerald-400"
                />
                No local setup · Free guest sandbox
              </span>
              <span
                aria-hidden="true"
                className="hidden text-neutral-400 sm:inline"
              >
                ·
              </span>
              <TrackedCtaLink
                cta="hero_lfcs"
                href={allTracks.length > 1 ? "/tracks" : heroCta.lfcsHref}
                prefetch={true}
                className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 underline-offset-4 transition-colors hover:text-emerald-800 hover:underline dark:text-emerald-300 dark:hover:text-emerald-200"
              >
                <Award aria-hidden="true" className="size-3.5" />
                {allTracks.length > 1
                  ? `LFCS & CKAD Tracks (${totalTrackLabs} labs)`
                  : heroCta.lfcsLabel}
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </TrackedCtaLink>
            </div>

            <dl className="mt-8 grid w-full max-w-lg grid-cols-2 gap-4 border-t border-neutral-200 pt-6 sm:grid-cols-3 dark:border-neutral-800">
              <div className="min-w-0">
                <dt className="text-xs text-neutral-600 dark:text-neutral-300">
                  Problems
                </dt>
                <dd className="mt-1 font-clash-display text-xl font-semibold text-neutral-950 sm:text-2xl dark:text-white">
                  {problemCount > 0
                    ? problemCount
                    : DEFAULT_PROBLEM_COUNT_FALLBACK}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-neutral-600 dark:text-neutral-300">
                  Series
                </dt>
                <dd className="mt-1 font-clash-display text-xl font-semibold text-neutral-950 sm:text-2xl dark:text-white">
                  {seriesCount > 0
                    ? seriesCount
                    : DEFAULT_SERIES_COUNT_FALLBACK}
                </dd>
              </div>
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <dt className="text-xs text-neutral-600 dark:text-neutral-300">
                  Environments
                </dt>
                <dd className="mt-1 font-clash-display text-lg leading-tight font-semibold text-neutral-950 sm:text-xl dark:text-white">
                  VMs &amp; Containers
                </dd>
              </div>
            </dl>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <TerminalPreview scenarios={previewScenarios} />
          </div>
        </div>
      </section>

      {/* High-retention spotlight: Daily Challenge & Timed Mock Exams */}
      <section
        aria-label="Daily Challenge and Timed Mock Exams"
        className="w-full border-b border-neutral-200/80 bg-neutral-50/70 py-10 lg:py-12 dark:border-neutral-800/80 dark:bg-neutral-950/45"
      >
        <div className="mx-auto grid max-w-6xl gap-5 px-4 sm:px-6 lg:grid-cols-2">
          {/* Today's Daily Challenge */}
          <article className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs transition-colors hover:border-emerald-600/40 dark:border-neutral-800 dark:bg-neutral-900/75 dark:hover:border-emerald-500/40">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/25 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200">
                    <CalendarCheck aria-hidden="true" className="size-3.5" />
                    Daily Challenge
                  </span>
                  <span className="font-geist-mono text-xs text-neutral-600 dark:text-neutral-300">
                    UTC {dailyHighlight?.date ?? today}
                  </span>
                </div>
                {dailyHighlight ? (
                  <span
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 font-geist-mono text-[11px] font-semibold capitalize",
                      dailyHighlight.difficulty === "easy" &&
                        "border-emerald-700/20 bg-emerald-100 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-950/70 dark:text-emerald-200",
                      dailyHighlight.difficulty === "medium" &&
                        "border-amber-700/20 bg-amber-100 text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/70 dark:text-amber-200",
                      dailyHighlight.difficulty === "hard" &&
                        "border-rose-700/20 bg-rose-100 text-rose-900 dark:border-rose-400/30 dark:bg-rose-950/70 dark:text-rose-200",
                    )}
                  >
                    {dailyHighlight.difficulty}
                  </span>
                ) : null}
              </div>

              <h2 className="mt-4 font-clash-display text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl dark:text-white">
                {dailyHighlight ? (
                  <>
                    <span className="mr-2 font-geist-mono text-base font-medium text-neutral-600 dark:text-neutral-300">
                      #{dailyHighlight.id}
                    </span>
                    {dailyHighlight.title}
                  </>
                ) : (
                  "One shell problem every day"
                )}
              </h2>

              <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                {dailyHighlight
                  ? dailyHighlight.description
                  : "A new UTC-rotated Linux or Kubernetes problem each day."}
              </p>

              <div className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950/70 dark:text-neutral-200">
                <Flame
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300"
                />
                Track your daily streak and share results when you pass.
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-neutral-200/80 pt-4 dark:border-neutral-800">
              <TrackedCtaLink
                cta="daily_solve"
                problemSlug={dailyHighlight?.slug ?? null}
                href={dailyHighlight?.problemHref ?? "/daily"}
                prefetch={true}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
              >
                Solve Today&apos;s Challenge
                <ArrowRight aria-hidden="true" className="size-4" />
              </TrackedCtaLink>
              <TrackedCtaLink
                cta="daily_hub"
                href="/daily"
                prefetch={true}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                Daily Hub
              </TrackedCtaLink>
            </div>
          </article>

          {/* Free Timed Mock Exams */}
          <article className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs transition-colors hover:border-emerald-600/40 dark:border-neutral-800 dark:bg-neutral-900/75 dark:hover:border-emerald-500/40">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/25 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200">
                  <Timer aria-hidden="true" className="size-3.5" />
                  Timed Mock Exams
                </span>
                <span className="rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 font-geist-mono text-[11px] font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                  Free · No Sign-Up
                </span>
              </div>

              <h2 className="mt-4 font-clash-display text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl dark:text-white">
                {singleTrack
                  ? `Timed ${singleTrack.code} mock exams`
                  : "Timed LFCS & CKAD mock exams"}
              </h2>

              <ul className="mt-3 space-y-2">
                {examHighlights.map((exam) => (
                  <li
                    key={exam.slug}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200/90 bg-neutral-50 px-3 py-2 text-xs dark:border-neutral-800 dark:bg-neutral-950/70"
                  >
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {exam.title}
                    </span>
                    <span className="font-geist-mono text-neutral-700 dark:text-neutral-200">
                      {exam.summaryLine}
                    </span>
                  </li>
                ))}
              </ul>

              <p className="mt-3 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                Live containers, Linux VMs, and k3s clusters on a real countdown
                with a score breakdown by exam domain.
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-neutral-200/80 pt-4 dark:border-neutral-800">
              <TrackedCtaLink
                cta="exam_start"
                href="/exams"
                prefetch={true}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
              >
                Start a Mock Exam
                <ArrowRight aria-hidden="true" className="size-4" />
              </TrackedCtaLink>
              <TrackedCtaLink
                cta="lfcs_track_start"
                href={singleTrack ? `/tracks/${singleTrack.slug}` : "/tracks"}
                prefetch={true}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                {singleTrack ? `${singleTrack.code} Track` : "View Tracks"}
              </TrackedCtaLink>
            </div>
          </article>
        </div>
      </section>

      {/* Feature highlights */}
      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="max-w-2xl">
          <div className="font-geist-mono text-xs font-medium tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
            What you get
          </div>
          <h2 className="mt-2 font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl dark:text-white">
            Real shells, real grading
          </h2>
          <p className="mt-3 text-neutral-600 dark:text-neutral-300">
            Every problem runs inside a real container, Linux VM, or single-node
            k3s cluster. Your work is checked against actual system state, not
            multiple-choice questions.
          </p>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature) => {
            const Icon = feature.icon
            return (
              <div
                key={feature.title}
                className="flex flex-col rounded-xl border border-neutral-200 bg-neutral-50/70 p-6 dark:border-neutral-800 dark:bg-neutral-950/60"
              >
                <div className="flex size-10 items-center justify-center rounded-lg border border-emerald-700/20 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/25 dark:text-emerald-400">
                  <Icon aria-hidden="true" className="size-5" />
                </div>
                <h3 className="mt-4 font-clash-display text-lg font-semibold text-neutral-950 dark:text-white">
                  {feature.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {feature.description}
                </p>
              </div>
            )
          })}
        </div>
      </section>

      {/* Structured tracks showcase */}
      <section
        id="tracks"
        className="w-full border-y border-neutral-200/80 bg-neutral-50/60 py-16 lg:py-20 dark:border-neutral-800/80 dark:bg-neutral-950/40"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          {trackShowcaseItems.length > 0 ? (
            <div className="mb-12 flex flex-col gap-5">
              {trackShowcaseItems.map(({ track, progress }) => (
                <div
                  key={track.slug}
                  className="overflow-hidden rounded-2xl border border-emerald-600/30 bg-white p-6 shadow-sm sm:p-8 dark:border-emerald-500/25 dark:bg-neutral-900/70"
                >
                  <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
                    <div className="max-w-2xl">
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/25 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-semibold text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-200">
                        <Award aria-hidden="true" className="size-3.5" />
                        {track.shortTitle}
                      </div>
                      <h2 className="mt-3 font-clash-display text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl dark:text-white">
                        {track.title}
                      </h2>
                      <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                        {track.description}
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {track.domains.map((domain) => (
                          <span
                            key={domain.slug}
                            className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 font-geist-mono text-[11px] text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-200"
                          >
                            <span>{domain.name}</span>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {domain.weight}%
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col lg:items-end">
                      <div className="font-geist-mono text-xs text-neutral-600 dark:text-neutral-300">
                        {track.exam.duration} · {track.exam.passingScore}% to
                        pass · {progress.total} labs
                      </div>
                      <TrackedCtaLink
                        cta="lfcs_track_start"
                        href={`/tracks/${track.slug}`}
                        prefetch={true}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
                      >
                        Start {track.code} Track
                        <ArrowRight aria-hidden="true" className="size-4" />
                      </TrackedCtaLink>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <div className="font-geist-mono text-xs font-medium tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                Practice Series
              </div>
              <h2 className="mt-2 font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl dark:text-white">
                {seriesCount > 0
                  ? `${seriesCount} topic series`
                  : "Topic series"}
              </h2>
              <p className="mt-3 text-neutral-600 dark:text-neutral-300">
                Work through focused problem sets covering shell basics, text
                processing, logs, HTTP, systemd VMs, and Kubernetes.
              </p>
            </div>
            <Link
              href="/browse"
              prefetch={true}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200"
            >
              Browse all problems
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {series.map((track, index) => {
              const uniqueProblems = new Set(
                track.sections.flatMap((section) => section.problems),
              ).size
              return (
                <Link
                  key={track.slug}
                  href={`/series/${track.slug}`}
                  prefetch={true}
                  className="group flex flex-col justify-between rounded-xl border border-neutral-200 bg-white p-6 transition-all hover:border-emerald-600/60 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900/70 dark:hover:border-emerald-500/50"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-geist-mono text-xs font-medium text-neutral-600 dark:text-neutral-300">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                        <Box
                          aria-hidden="true"
                          className="size-3 text-emerald-700 dark:text-emerald-400"
                        />
                        {uniqueProblems}{" "}
                        {uniqueProblems === 1 ? "problem" : "problems"}
                      </span>
                    </div>

                    <h3 className="mt-3 font-clash-display text-xl font-semibold text-neutral-950 transition-colors group-hover:text-emerald-700 dark:text-white dark:group-hover:text-emerald-400">
                      {track.name}
                    </h3>
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                      {stripInlineMarkdown(track.description)}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-neutral-100 pt-4 dark:border-neutral-800">
                    <div className="flex flex-wrap gap-1.5">
                      {track.sections.slice(0, 2).map((section) => (
                        <span
                          key={section.title}
                          className="rounded bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                        >
                          {section.title}
                        </span>
                      ))}
                      {track.sections.length > 2 ? (
                        <span className="rounded bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                          +{track.sections.length - 2} more
                        </span>
                      ) : null}
                    </div>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-neutral-600 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-700 dark:text-neutral-300 dark:group-hover:text-emerald-400"
                    />
                  </div>
                </Link>
              )
            })}
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-neutral-800 bg-neutral-950 px-6 py-10 text-white sm:px-10 md:flex-row md:items-center gruvbox:border-neutral-700">
          <div className="max-w-xl">
            <h2 className="font-clash-display text-2xl font-semibold sm:text-3xl">
              Start with a problem
            </h2>
            <p className="mt-2 text-sm text-neutral-200 sm:text-base">
              Open a live container, Linux VM, or Kubernetes cluster in one
              click, or browse all{" "}
              {problemCount > 0 ? problemCount : DEFAULT_PROBLEM_COUNT_FALLBACK}{" "}
              shell, LFCS, and CKAD labs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <TrackedCtaLink
              cta="bottom_live_sandbox"
              problemSlug={heroCta.starterSlug}
              href={heroCta.starterHref}
              prefetch={true}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-neutral-950 transition-colors hover:bg-emerald-400"
            >
              Open a Live Terminal
              <ArrowRight aria-hidden="true" className="size-4" />
            </TrackedCtaLink>
            <TrackedCtaLink
              cta="bottom_browse"
              href={heroCta.browseHref}
              prefetch={true}
              className="inline-flex items-center gap-2 rounded-lg border border-neutral-700 px-5 py-3 text-sm font-semibold text-neutral-100 transition-colors hover:border-neutral-500 hover:text-white"
            >
              {heroCta.browseLabel}
            </TrackedCtaLink>
            <Link
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-neutral-700 px-5 py-3 text-sm font-semibold text-neutral-100 transition-colors hover:border-neutral-500 hover:text-white"
            >
              GitHub
            </Link>
          </div>
        </div>
      </section>

      <Footer className="mt-auto" />
    </div>
  )
}
