import Link from "next/link"

import { Progress } from "@/components/ui/progress"
import type { DifficultyBreakdown } from "@/lib/profile-stats"

const RING_RADIUS = 44
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export function DifficultyBreakdownCard({
  difficulty,
  totalSubmissions,
  passRate,
  isOwnProfile,
}: {
  difficulty: DifficultyBreakdown
  totalSubmissions: number
  passRate: number
  isOwnProfile: boolean
}) {
  const total = difficulty.totalProblems
  const easyArc = total > 0 ? (difficulty.easy / total) * RING_CIRCUMFERENCE : 0
  const mediumArc =
    total > 0 ? (difficulty.medium / total) * RING_CIRCUMFERENCE : 0
  const hardArc = total > 0 ? (difficulty.hard / total) * RING_CIRCUMFERENCE : 0

  const rows = [
    {
      label: "Easy",
      solved: difficulty.easy,
      total: difficulty.totalEasy,
      textClass: "text-emerald-700 dark:text-emerald-400",
      barClass:
        "bg-emerald-100 *:bg-emerald-500 dark:bg-emerald-950/70 dark:*:bg-emerald-500",
    },
    {
      label: "Medium",
      solved: difficulty.medium,
      total: difficulty.totalMedium,
      textClass: "text-amber-700 dark:text-amber-400",
      barClass:
        "bg-amber-100 *:bg-amber-500 dark:bg-amber-950/70 dark:*:bg-amber-500",
    },
    {
      label: "Hard",
      solved: difficulty.hard,
      total: difficulty.totalHard,
      textClass: "text-rose-700 dark:text-rose-400",
      barClass:
        "bg-rose-100 *:bg-rose-500 dark:bg-rose-950/70 dark:*:bg-rose-500",
    },
  ] as const

  return (
    <section
      aria-labelledby="difficulty-breakdown-heading"
      className="flex h-full flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
    >
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <h2
            id="difficulty-breakdown-heading"
            className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white"
          >
            Solved Breakdown
          </h2>
          <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
            {difficulty.completionPercentage}% complete
          </span>
        </div>

        <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row">
          {/* Multi-segment SVG progress ring */}
          <div className="relative flex size-32 shrink-0 items-center justify-center">
            <svg
              viewBox="0 0 112 112"
              className="size-full -rotate-90"
              role="img"
              aria-label={`${difficulty.totalSolved} of ${difficulty.totalProblems} problems solved`}
            >
              <circle
                cx="56"
                cy="56"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="9"
                className="stroke-neutral-100 dark:stroke-neutral-800"
              />
              {easyArc > 0 ? (
                <circle
                  cx="56"
                  cy="56"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="9"
                  strokeDasharray={`${easyArc} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={0}
                  strokeLinecap="butt"
                  className="stroke-emerald-500"
                />
              ) : null}
              {mediumArc > 0 ? (
                <circle
                  cx="56"
                  cy="56"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="9"
                  strokeDasharray={`${mediumArc} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={-easyArc}
                  strokeLinecap="butt"
                  className="stroke-amber-500"
                />
              ) : null}
              {hardArc > 0 ? (
                <circle
                  cx="56"
                  cy="56"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="9"
                  strokeDasharray={`${hardArc} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={-(easyArc + mediumArc)}
                  strokeLinecap="butt"
                  className="stroke-rose-500"
                />
              ) : null}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-clash-display text-2xl leading-none font-semibold text-neutral-950 dark:text-white">
                {difficulty.totalSolved}
              </span>
              <span className="mt-1 font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                / {difficulty.totalProblems}
              </span>
            </div>
          </div>

          {/* Per-difficulty bars */}
          <div className="flex w-full flex-1 flex-col gap-3.5">
            {rows.map((row) => {
              const pct =
                row.total > 0 ? Math.round((row.solved / row.total) * 100) : 0
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-semibold ${row.textClass}`}>
                      {row.label}
                    </span>
                    <span className="font-geist-mono text-neutral-600 dark:text-neutral-300">
                      <span className="font-semibold text-neutral-950 dark:text-white">
                        {row.solved}
                      </span>
                      <span className="text-neutral-400">/{row.total}</span>
                    </span>
                  </div>
                  <Progress
                    value={pct}
                    className={`h-2 w-full ${row.barClass}`}
                  />
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Footer summary */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200/80 pt-4 text-xs text-neutral-500 dark:border-neutral-800/80 dark:text-neutral-400">
        {totalSubmissions > 0 ? (
          <>
            <span>
              <strong className="font-geist-mono font-semibold text-neutral-900 dark:text-neutral-100">
                {totalSubmissions}
              </strong>{" "}
              {totalSubmissions === 1 ? "submission" : "submissions"}
            </span>
            <span>
              Pass rate:{" "}
              <strong className="font-geist-mono font-semibold text-neutral-900 dark:text-neutral-100">
                {passRate}%
              </strong>
            </span>
          </>
        ) : (
          <div className="flex w-full items-center justify-between gap-2">
            <span>No problems solved yet.</span>
            {isOwnProfile ? (
              <Link
                href="/problems"
                prefetch={true}
                className="font-medium text-emerald-600 hover:underline dark:text-emerald-400"
              >
                Start practicing &rarr;
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </section>
  )
}
