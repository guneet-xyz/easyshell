import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleDot,
  Compass,
} from "lucide-react"
import Link from "next/link"

import type {
  ProblemRelations as ProblemRelationsData,
  RecommendedProblem,
} from "@/lib/problem-relations"
import type { Difficulty, ProblemSolveStatus } from "@/lib/series"
import { cn } from "@/lib/utils"

function difficultyPillClass(difficulty: Difficulty): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300"
    case "medium":
      return "border-amber-600/30 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-300"
    case "hard":
      return "border-rose-600/30 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/60 dark:text-rose-300 gruvbox:text-rose-200"
  }
}

function RelationStatusIcon({ status }: { status?: ProblemSolveStatus }) {
  if (status === "solved") {
    return (
      <span className="inline-flex shrink-0 items-center" title="Solved">
        <CheckCircle2
          className="size-4 text-emerald-700 dark:text-emerald-400"
          aria-hidden="true"
        />
        <span className="sr-only">Solved</span>
      </span>
    )
  }

  if (status === "attempted") {
    return (
      <span className="inline-flex shrink-0 items-center" title="Attempted">
        <CircleDot
          className="size-4 text-amber-700 dark:text-amber-400"
          aria-hidden="true"
        />
        <span className="sr-only">Attempted</span>
      </span>
    )
  }

  return (
    <span className="inline-flex shrink-0 items-center" title="Unsolved">
      <Circle
        className="size-4 text-neutral-500 dark:text-neutral-500"
        aria-hidden="true"
      />
      <span className="sr-only">Unsolved</span>
    </span>
  )
}

function RelationList({
  headingId,
  title,
  icon,
  items,
  isSolved,
}: {
  headingId: string
  title: string
  icon: React.ReactNode
  items: ReadonlyArray<RecommendedProblem>
  isSolved: boolean
}) {
  if (items.length === 0) return null

  const solvedCount = items.filter((item) => item.status === "solved").length

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id={headingId}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-900 dark:text-neutral-100"
        >
          {icon}
          <span>{title}</span>
        </h3>
        {solvedCount > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-emerald-800 tabular-nums dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300">
            <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
            <span>
              {solvedCount}/{items.length} solved
            </span>
          </span>
        ) : null}
      </div>

      <ul className="divide-y divide-neutral-300 overflow-hidden rounded-md border border-neutral-300 bg-neutral-50 dark:divide-neutral-700 dark:border-neutral-700 dark:bg-neutral-950/60">
        {items.map((item) => {
          const displayReason =
            !isSolved && item.reason.startsWith("Shared:")
              ? "Similar topic"
              : item.reason

          return (
            <li key={item.slug}>
              <Link
                href={item.href}
                prefetch={true}
                className="group flex items-center gap-2.5 px-3 py-2.5 transition-colors hover:bg-neutral-100/90 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none focus-visible:ring-inset dark:hover:bg-neutral-800/70 dark:focus-visible:ring-emerald-400/70"
              >
                <RelationStatusIcon status={item.status} />

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="shrink-0 font-geist-mono text-xs text-neutral-600 tabular-nums dark:text-neutral-400 gruvbox:text-neutral-300">
                      #{item.id}
                    </span>
                    <span className="truncate text-sm font-medium text-neutral-900 transition-colors group-hover:text-emerald-700 dark:text-neutral-100 dark:group-hover:text-emerald-300">
                      {item.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-neutral-600 dark:text-neutral-300">
                    {displayReason}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
                      difficultyPillClass(item.difficulty),
                    )}
                  >
                    {item.difficulty}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-neutral-500 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-800 dark:text-neutral-400 dark:group-hover:text-neutral-100"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function ProblemRelations({
  relations,
  isSolved = false,
}: {
  relations: ProblemRelationsData | null
  isSolved?: boolean
}) {
  if (
    !relations ||
    (relations.prerequisites.length === 0 && relations.related.length === 0)
  ) {
    return null
  }

  return (
    <section
      aria-labelledby="problem-relations-heading"
      className="mx-4 mt-8 mb-6 border-t dark:text-neutral-200"
    >
      <h2
        id="problem-relations-heading"
        className="mt-6 mb-4 text-xl font-bold text-neutral-950 dark:text-neutral-100"
      >
        Prerequisites &amp; Related Problems
      </h2>

      <div className="space-y-5">
        <RelationList
          headingId="problem-prerequisites-heading"
          title="Recommended Prerequisites"
          icon={
            <BookOpen
              className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
          }
          items={relations.prerequisites}
          isSolved={isSolved}
        />
        <RelationList
          headingId="problem-related-heading"
          title="Related Problems"
          icon={
            <Compass
              className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
          }
          items={relations.related}
          isSolved={isSolved}
        />
      </div>
    </section>
  )
}
