import {
  ArrowRight,
  Award,
  BookOpen,
  Box,
  ChevronRight,
  Layers,
  ShieldCheck,
  Terminal,
} from "lucide-react"
import Link from "next/link"

import { Footer } from "@/components/footer"
import { GITHUB_REPO_URL, stripInlineMarkdown } from "@/lib/seo"
import { getProblems } from "@/lib/server/problems"
import { getAllSeries } from "@/lib/server/series"
import { computeTrackProgress, getTrackBySlug } from "@/lib/tracks"

import { TerminalPreview } from "./_components/landing/terminal-preview"

const FEATURES = [
  {
    icon: Terminal,
    title: "Live Browser Sandbox Terminals",
    description:
      "Launch an interactive Linux shell directly in your browser. Experiment with real GNU/Linux utilities with zero local VM or Docker setup.",
  },
  {
    icon: ShieldCheck,
    title: "Real Container Grading",
    description:
      "Your solution is verified inside isolated containers across public and hidden testcases — checking stdout, stderr, exit codes, and filesystem diffs.",
  },
  {
    icon: Layers,
    title: "Structured Skill Tracks",
    description:
      "Build muscle memory step by step: from redirection, quoting, and find to log forensics, jq data wrangling, and HTTP debugging with curl.",
  },
  {
    icon: BookOpen,
    title: "Progressive Hints & Editorials",
    description:
      "Unblock yourself without giving away the answer too soon, then compare your one-liners against detailed Wiki walkthroughs.",
  },
] as const

export default async function HomePage() {
  const [series, problems] = await Promise.all([getAllSeries(), getProblems()])
  const problemCount = problems.length
  const trackCount = series.length
  const lfcsTrack = getTrackBySlug("lfcs")
  const lfcsProgress = lfcsTrack
    ? computeTrackProgress(lfcsTrack, problems, [])
    : null

  return (
    <div className="flex min-h-full w-full flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.08),transparent_50%)]"
        />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:py-24">
          <div className="flex flex-col items-start lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <span className="size-2 rounded-full bg-emerald-500" />
              Interactive Linux, Shell &amp; DevOps Sandboxes
            </div>

            <h1 className="mt-6 font-clash-display text-4xl font-semibold tracking-tight text-neutral-950 sm:text-5xl lg:text-6xl dark:text-white">
              Master the Linux terminal by{" "}
              <span className="text-emerald-600 dark:text-emerald-400">
                solving real tasks
              </span>
              .
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-300">
              Practice Bash, Unix pipelines, log forensics, file operations, and
              API debugging inside instant browser sandbox terminals —
              automatically graded against real Linux containers.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/browse"
                prefetch={true}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
              >
                Start Practicing
                <ArrowRight className="size-4" />
              </Link>
              <Link
                href="/tracks"
                prefetch={true}
                className="inline-flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                Explore Tracks
                <ChevronRight className="size-4" />
              </Link>
            </div>

            <dl className="mt-10 grid w-full max-w-md grid-cols-3 gap-4 border-t border-neutral-200 pt-6 dark:border-neutral-800">
              <div>
                <dt className="text-xs text-neutral-500 dark:text-neutral-400">
                  Challenges
                </dt>
                <dd className="mt-1 font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                  {problemCount > 0 ? `${problemCount}+` : "89+"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-500 dark:text-neutral-400">
                  Curated Tracks
                </dt>
                <dd className="mt-1 font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                  {trackCount > 0 ? trackCount : 9}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-500 dark:text-neutral-400">
                  Grading Engine
                </dt>
                <dd className="mt-1 font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                  Containers
                </dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-6">
            <TerminalPreview />
          </div>
        </div>
      </section>

      {/* Feature highlights */}
      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="max-w-2xl">
          <div className="font-geist-mono text-xs font-medium tracking-wider text-emerald-600 uppercase dark:text-emerald-400">
            Why easyshell
          </div>
          <h2 className="mt-2 font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl dark:text-white">
            Built for hands-on command-line fluency
          </h2>
          <p className="mt-3 text-neutral-600 dark:text-neutral-400">
            Reading man pages only gets you so far. Every challenge drops you
            into a real Linux environment where pipes, permissions, files, and
            live daemons behave like production.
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
                <div className="flex size-10 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Icon className="size-5" />
                </div>
                <h3 className="mt-4 font-clash-display text-lg font-semibold text-neutral-950 dark:text-white">
                  {feature.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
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
          {lfcsTrack ? (
            <div className="mb-12 overflow-hidden rounded-2xl border border-emerald-500/30 bg-white p-6 shadow-sm sm:p-8 dark:border-emerald-500/25 dark:bg-neutral-900/70">
              <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
                <div className="max-w-2xl">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <Award className="size-3.5" />
                    {lfcsTrack.shortTitle}
                  </div>
                  <h2 className="mt-3 font-clash-display text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl dark:text-white">
                    {lfcsTrack.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                    Prepare across all 5 official LFCS exam domains with
                    weighted readiness tracking, quick command references, and
                    live container verification.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {lfcsTrack.domains.map((domain) => (
                      <span
                        key={domain.slug}
                        className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 font-geist-mono text-[11px] text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300"
                      >
                        <span>{domain.name}</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {domain.weight}%
                        </span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col lg:items-end">
                  <div className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                    {lfcsTrack.exam.duration} · {lfcsTrack.exam.passingScore}%
                    to pass · {lfcsProgress?.total ?? 0} live labs
                  </div>
                  <Link
                    href="/tracks/lfcs"
                    prefetch={true}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
                  >
                    Start LFCS Track
                    <ArrowRight className="size-4" />
                  </Link>
                </div>
              </div>
            </div>
          ) : null}

          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <div className="font-geist-mono text-xs font-medium tracking-wider text-emerald-600 uppercase dark:text-emerald-400">
                Curriculum
              </div>
              <h2 className="mt-2 font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl dark:text-white">
                {trackCount > 0
                  ? `${trackCount} structured tracks`
                  : "Structured tracks"}{" "}
                from basics to incident response
              </h2>
              <p className="mt-3 text-neutral-600 dark:text-neutral-400">
                Start with Shell Basics or jump directly into Text Surgery, Data
                Wrangling, Log Detective, and Talking to Servers.
              </p>
            </div>
            <Link
              href="/browse"
              prefetch={true}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              View full catalog
              <ArrowRight className="size-4" />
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
                  className="group flex flex-col justify-between rounded-xl border border-neutral-200 bg-white p-6 transition-all hover:border-emerald-500/60 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900/70 dark:hover:border-emerald-500/50"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-geist-mono text-xs font-medium text-neutral-400 dark:text-neutral-500">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 font-geist-mono text-xs text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                        <Box className="size-3 text-emerald-500" />
                        {uniqueProblems}{" "}
                        {uniqueProblems === 1 ? "problem" : "problems"}
                      </span>
                    </div>

                    <h3 className="mt-3 font-clash-display text-xl font-semibold text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-white dark:group-hover:text-emerald-400">
                      {track.name}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                      {stripInlineMarkdown(track.description)}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-neutral-100 pt-4 dark:border-neutral-800">
                    <div className="flex flex-wrap gap-1.5">
                      {track.sections.slice(0, 2).map((section) => (
                        <span
                          key={section.title}
                          className="rounded bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                        >
                          {section.title}
                        </span>
                      ))}
                      {track.sections.length > 2 ? (
                        <span className="rounded bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                          +{track.sections.length - 2} more
                        </span>
                      ) : null}
                    </div>
                    <ArrowRight className="size-4 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-500" />
                  </div>
                </Link>
              )
            })}
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-neutral-200 bg-neutral-950 px-6 py-10 text-white sm:px-10 md:flex-row md:items-center dark:border-neutral-800">
          <div className="max-w-xl">
            <h2 className="font-clash-display text-2xl font-semibold sm:text-3xl">
              Ready to get faster in the terminal?
            </h2>
            <p className="mt-2 text-sm text-neutral-300 sm:text-base">
              Pick a track, launch a live Linux container in your browser, and
              start shipping clean shell pipelines today.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/browse"
              prefetch={true}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-neutral-950 transition-colors hover:bg-emerald-400"
            >
              Start Practicing
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-neutral-700 px-5 py-3 text-sm font-semibold text-neutral-200 transition-colors hover:border-neutral-500 hover:text-white"
            >
              View on GitHub
            </Link>
          </div>
        </div>
      </section>

      <Footer className="mt-auto" />
    </div>
  )
}
