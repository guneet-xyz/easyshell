import {
  ArrowRight,
  Award,
  BookOpen,
  Layers,
  Play,
  Terminal,
} from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import type { StarterHubModel } from "@/lib/browse-hub"

export function StarterHub({
  starter,
  loggedIn,
  isAnonymous,
}: {
  starter: StarterHubModel
  loggedIn: boolean
  isAnonymous: boolean
}) {
  return (
    <section
      aria-labelledby="browse-starter-hub-heading"
      className="relative isolate overflow-hidden rounded-2xl border border-neutral-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/75"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.10),transparent_55%)]"
      />

      {/* Welcome Header & Primary CTA */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <Terminal className="size-3.5" aria-hidden="true" />
            Get Started
          </div>
          <h2
            id="browse-starter-hub-heading"
            className="font-clash-display text-xl font-semibold text-neutral-950 sm:text-2xl dark:text-white"
          >
            Start practicing real Linux commands in seconds
          </h2>
          <p className="max-w-2xl text-sm text-neutral-600 dark:text-neutral-400">
            Hands-on labs in live containers with instant grading across{" "}
            {starter.totalProblemsCount} problems and {starter.totalSeriesCount}{" "}
            curated series — no setup required.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {starter.firstProblem ? (
            <Button asChild size="sm" className="gap-1.5">
              <Link
                href={`/problems/${starter.firstProblem.slug}`}
                prefetch={true}
              >
                <Play className="size-3.5" aria-hidden="true" />
                <span>Try your first problem</span>
              </Link>
            </Button>
          ) : null}
          {!loggedIn ? (
            <Button asChild size="sm" variant="outline">
              <Link href="/login?callback=/browse" prefetch={true}>
                Sign in to track progress
              </Link>
            </Button>
          ) : isAnonymous ? (
            <Button asChild size="sm" variant="outline">
              <Link href="/login?callback=/browse" prefetch={true}>
                Sign in to save progress
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Three Clear First-Step Learning Paths */}
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        {starter.beginnerSeries ? (
          <Link
            href={starter.beginnerSeries.href}
            prefetch={true}
            className="group flex flex-col justify-between gap-3 rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-4 transition-all hover:border-emerald-500/50 hover:bg-white hover:shadow-xs dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-emerald-500/40 dark:hover:bg-neutral-900/70"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-geist-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <BookOpen className="size-3" aria-hidden="true" />
                  Beginner Path
                </span>
                <span className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                  {starter.beginnerSeries.total} problems
                </span>
              </div>
              <div className="font-clash-display text-base font-semibold text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-white dark:group-hover:text-emerald-400">
                {starter.beginnerSeries.name}
              </div>
              <p className="line-clamp-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                {starter.beginnerSeries.cleanDescription}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Start beginner series
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ) : null}

        {starter.lfcsTrack ? (
          <Link
            href={starter.lfcsTrack.href}
            prefetch={true}
            className="group flex flex-col justify-between gap-3 rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-4 transition-all hover:border-emerald-500/50 hover:bg-white hover:shadow-xs dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-emerald-500/40 dark:hover:bg-neutral-900/70"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-geist-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                  <Award className="size-3" aria-hidden="true" />
                  Certification
                </span>
                <span className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                  {starter.lfcsTrack.domainCount} domains &middot;{" "}
                  {starter.lfcsTrack.total} labs
                </span>
              </div>
              <div className="font-clash-display text-base font-semibold text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-white dark:group-hover:text-emerald-400">
                {starter.lfcsTrack.shortTitle}
              </div>
              <p className="line-clamp-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Hands-on Ubuntu sysadmin labs mapped to the official Linux
                Foundation exam domains and weights.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Explore LFCS track
              <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ) : null}

        <Link
          href="/series"
          prefetch={true}
          className="group flex flex-col justify-between gap-3 rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-4 transition-all hover:border-emerald-500/50 hover:bg-white hover:shadow-xs dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-emerald-500/40 dark:hover:bg-neutral-900/70"
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-neutral-300 bg-neutral-200/60 px-2 py-0.5 font-geist-mono text-[10px] font-semibold text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                <Layers className="size-3" aria-hidden="true" />
                Curated Series
              </span>
              <span className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                {starter.totalSeriesCount} series
              </span>
            </div>
            <div className="font-clash-display text-base font-semibold text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-white dark:group-hover:text-emerald-400">
              Browse All Practice Series
            </div>
            <p className="line-clamp-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Follow topic-focused collections covering file management, text
              surgery, JSON wrangling, logs, and HTTP.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            Browse all series
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
      </div>
    </section>
  )
}
