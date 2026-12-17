import { ArrowRight, CheckCircle2, Circle } from "lucide-react"
import Link from "next/link"

import type {
  GradingMode,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { FirstTryBadge } from "@/components/first-try-badge"
import { RuntimeBadge } from "@/components/runtime-badge"
import { buildProblemHref } from "@/lib/problem-navigation"
import { stripInlineMarkdown } from "@/lib/seo"
import { cn } from "@/lib/utils"

export interface LabMeta {
  id: number
  slug: string
  title: string
  description: string
  difficulty: "easy" | "medium" | "hard"
  runtime: ProblemRuntime
  terminal_mode: TerminalMode
  grading_mode: GradingMode
}

export function LabRow({
  lab,
  trackSlug,
  status,
  firstTry = false,
}: {
  lab: LabMeta
  trackSlug: string
  status?: "solved" | "attempted"
  firstTry?: boolean
}) {
  const isSolved = status === "solved"
  const isAttempted = status === "attempted"

  return (
    <Link
      href={buildProblemHref(lab.slug, { track: trackSlug })}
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
              #{lab.id}
            </span>
            <span className="font-medium text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
              {lab.title}
            </span>
            {isSolved && firstTry ? <FirstTryBadge size="xs" /> : null}
          </div>
          <p className="mt-0.5 line-clamp-1 text-xs text-neutral-500 dark:text-neutral-400">
            {stripInlineMarkdown(lab.description)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-8 sm:pl-0">
        {/* Runtime / Mode Badges */}
        <RuntimeBadge runtime={lab.runtime} size="sm" />

        {lab.grading_mode === "live_verify" ? (
          <span className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-violet-700 dark:text-violet-300">
            Live Verify
          </span>
        ) : null}

        {lab.terminal_mode === "pty" ? (
          <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-sky-700 dark:text-sky-300">
            PTY
          </span>
        ) : (
          <span className="rounded-md border border-neutral-200 bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
            Shell
          </span>
        )}

        {/* Difficulty Badge */}
        <span
          className={cn(
            "rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
            {
              "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":
                lab.difficulty === "easy",
              "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300":
                lab.difficulty === "medium",
              "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300":
                lab.difficulty === "hard",
            },
          )}
        >
          {lab.difficulty}
        </span>

        <ArrowRight className="ml-1 hidden size-4 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-500 sm:block" />
      </div>
    </Link>
  )
}
