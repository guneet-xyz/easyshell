import {
  ArrowRight,
  Award,
  Bookmark,
  CheckCircle2,
  Layers,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react"
import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { UpNextReasonKind, UpNextRecommendation } from "@/lib/browse-hub"
import { cn } from "@/lib/utils"

function reasonStyle(kind: UpNextReasonKind): {
  badgeClass: string
  Icon: typeof Play
} {
  switch (kind) {
    case "attempted":
      return {
        badgeClass:
          "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
        Icon: RotateCcw,
      }
    case "bookmarked":
      return {
        badgeClass:
          "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300",
        Icon: Bookmark,
      }
    case "active_track":
      return {
        badgeClass:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
        Icon: Award,
      }
    case "active_series":
      return {
        badgeClass:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
        Icon: Layers,
      }
    case "starter":
      return {
        badgeClass:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
        Icon: Play,
      }
    case "recommended":
    default:
      return {
        badgeClass:
          "border-violet-500/30 bg-violet-500/10 text-violet-800 dark:text-violet-300",
        Icon: Sparkles,
      }
  }
}

function difficultyBadgeClass(difficulty: "easy" | "medium" | "hard"): string {
  switch (difficulty) {
    case "easy":
      return "bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/60 dark:text-emerald-300"
    case "medium":
      return "bg-orange-100 text-orange-700 hover:bg-orange-100 dark:bg-orange-900/60 dark:text-orange-300"
    case "hard":
      return "bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-900/60 dark:text-rose-300"
  }
}

export function UpNextStrip({
  recommendations,
  mode,
  allSolved,
  totalProblems,
}: {
  recommendations: ReadonlyArray<UpNextRecommendation>
  mode: "returning" | "starter"
  allSolved: boolean
  totalProblems: number
}) {
  if (allSolved) {
    return (
      <section
        aria-labelledby="browse-up-next-heading"
        className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/30"
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2
                id="browse-up-next-heading"
                className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white"
              >
                You&apos;ve solved all {totalProblems} problems!
              </h2>
              <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-300">
                Keep your streak alive with the Daily Challenge or review any
                series and LFCS exam simulations.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/daily" prefetch={true}>
                Daily Challenge
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/tracks/lfcs" prefetch={true}>
                LFCS Track
              </Link>
            </Button>
          </div>
        </div>
      </section>
    )
  }

  if (recommendations.length === 0) return null

  return (
    <section aria-labelledby="browse-up-next-heading" className="mt-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2
            id="browse-up-next-heading"
            className="font-clash-display text-xl font-semibold text-neutral-950 dark:text-white"
          >
            {mode === "returning" ? "Up Next" : "Recommended Starter Labs"}
          </h2>
          <p className="text-xs text-neutral-500 sm:text-sm dark:text-neutral-400">
            {mode === "returning"
              ? "Tailored next steps from your attempts, bookmarks, and active tracks."
              : "Pick any beginner-friendly lab below to launch an instant container."}
          </p>
        </div>
        <Link
          href="/series"
          prefetch={true}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
        >
          Browse all series
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div
        className={cn(
          "grid gap-3 sm:grid-cols-2",
          recommendations.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4",
        )}
      >
        {recommendations.map((rec) => {
          const { badgeClass, Icon } = reasonStyle(rec.reasonKind)
          return (
            <Link
              key={rec.problem.slug}
              href={rec.href}
              prefetch={true}
              className="group flex h-full min-w-0 flex-col justify-between gap-3 rounded-xl border border-neutral-200/80 bg-white p-4 shadow-xs transition-all hover:border-emerald-500/50 hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-950/75 dark:hover:border-emerald-500/40"
            >
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "inline-flex max-w-[75%] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      badgeClass,
                    )}
                  >
                    <Icon className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{rec.reasonLabel}</span>
                  </span>
                  <Badge
                    className={cn(
                      "shrink-0 px-2 py-0 text-[10px] capitalize",
                      difficultyBadgeClass(rec.problem.difficulty),
                    )}
                  >
                    {rec.problem.difficulty}
                  </Badge>
                </div>

                <div className="font-clash-display text-base leading-snug font-semibold text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-white dark:group-hover:text-emerald-400">
                  <span className="mr-1.5 font-geist-mono text-xs font-normal text-neutral-400 dark:text-neutral-500">
                    #{rec.problem.id}
                  </span>
                  {rec.problem.title}
                </div>

                <p className="line-clamp-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {rec.problem.description}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-2.5 text-xs dark:border-neutral-800/80">
                <span className="truncate text-neutral-500 dark:text-neutral-400">
                  {rec.contextLabel ?? ""}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                  {rec.ctaLabel}
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
