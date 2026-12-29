import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  Timer,
  XCircle,
} from "lucide-react"
import moment from "moment"
import Link from "next/link"

import type { ProfileExamSummary } from "@/lib/profile-stats"

export function ExamSummaryCard({
  examSummary,
}: {
  examSummary: ProfileExamSummary
}) {
  if (examSummary.totalAttempts === 0) return null

  return (
    <section
      aria-labelledby="mock-exams-profile-heading"
      className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            id="mock-exams-profile-heading"
            className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white"
          >
            Mock Exam History
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
            <Lock className="size-3" aria-hidden="true" />
            Only visible to you
          </span>
        </div>

        <Link
          href="/exams"
          prefetch={true}
          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
        >
          View all exams
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Quick KPI chips */}
      <div className="mt-4 flex flex-wrap gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          <Timer className="size-3.5 text-emerald-500" aria-hidden="true" />
          Best score:{" "}
          <strong className="font-semibold text-neutral-950 dark:text-white">
            {examSummary.bestPercentage !== null
              ? `${examSummary.bestPercentage}%`
              : "—"}
          </strong>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          Passed:{" "}
          <strong className="font-semibold text-neutral-950 dark:text-white">
            {examSummary.passedAttempts}/{examSummary.completedAttempts}
          </strong>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          Total attempts:{" "}
          <strong className="font-semibold text-neutral-950 dark:text-white">
            {examSummary.totalAttempts}
          </strong>
        </span>
      </div>

      {/* Recent attempts */}
      <div className="mt-4 divide-y divide-neutral-200/70 overflow-hidden rounded-xl border border-neutral-200/80 dark:divide-neutral-800/80 dark:border-neutral-800">
        {examSummary.recentAttempts.map((attempt) => {
          const isInProgress = attempt.status === "in_progress"
          return (
            <Link
              key={attempt.id}
              href={`/exams/${attempt.id}`}
              prefetch={true}
              className="group flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 transition-colors hover:bg-neutral-50 dark:bg-neutral-950/40 dark:hover:bg-neutral-900/70"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
                  {attempt.title}
                </div>
                <div className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {moment(attempt.startedAtIso).fromNow()}
                </div>
              </div>

              <div className="flex items-center gap-3">
                {isInProgress ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-amber-700 dark:text-amber-300">
                    <Clock className="size-3" aria-hidden="true" />
                    In Progress
                  </span>
                ) : attempt.grading ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-amber-700 dark:text-amber-300">
                    <Clock className="size-3" aria-hidden="true" />
                    Being graded
                  </span>
                ) : attempt.maxScore === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300">
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                    Not graded
                  </span>
                ) : attempt.passed ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    {attempt.percentage}% · Passed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-rose-700 dark:text-rose-300">
                    <XCircle className="size-3.5" aria-hidden="true" />
                    {attempt.percentage}% · Fail
                  </span>
                )}
                <ArrowRight
                  className="size-4 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-500"
                  aria-hidden="true"
                />
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
