import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flag,
  Layers,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react"
import Link from "next/link"

import { Footer } from "@/components/footer"
import { Progress } from "@/components/ui/progress"
import { formatElapsedDuration, type ExamScoreSummary } from "@/lib/exams"
import type {
  EnrichedExamQuestion,
  ExamAttemptRecord,
} from "@/lib/server/actions/exams"
import { getTrackBySlug } from "@/lib/tracks"
import { cn } from "@/lib/utils"

import { StartExamButton } from "../../_components/start-exam-button"
import { RefreshWhileGrading } from "./refresh-while-grading"

export function ExamScoreReport({
  attempt,
  questions,
  score,
  gradingMinutesLeft,
  isAuthenticated,
}: {
  attempt: ExamAttemptRecord
  questions: Array<EnrichedExamQuestion>
  score: ExamScoreSummary
  /** Null once the score is final. */
  gradingMinutesLeft: number | null
  isAuthenticated: boolean
}) {
  const endTimeMs = (attempt.submittedAt ?? attempt.expiresAt).getTime()
  const elapsedSeconds = Math.max(
    0,
    Math.min(
      attempt.durationSeconds,
      Math.floor((endTimeMs - attempt.startedAt.getTime()) / 1000),
    ),
  )

  const passedTasks = questions.filter((q) => q.passed).length
  const grading = gradingMinutesLeft !== null
  const gradingTasks = questions.filter((q) => q.progress.grading).length
  const leftOutTasks = questions.filter((q) => q.progress.leftOut).length
  const totalTasks = questions.length - leftOutTasks
  const notScored = !grading && score.maxScore === 0
  const hasResult = !grading && !notScored
  const track = getTrackBySlug(attempt.trackSlug)
  const trackCode = track?.code ?? attempt.trackSlug.toUpperCase()
  const domainScores =
    attempt.domainScores && attempt.domainScores.length > 0
      ? attempt.domainScores
      : score.domainScores

  return (
    <div className="flex min-h-full w-full flex-col">
      {/* PASS / FAIL Banner */}
      <section
        className={cn(
          "relative overflow-hidden border-b",
          !hasResult
            ? "border-amber-500/30 bg-amber-500/[0.06] dark:bg-amber-500/[0.08]"
            : score.passed
              ? "border-emerald-500/30 bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08]"
              : "border-rose-500/30 bg-rose-500/[0.06] dark:bg-rose-500/[0.08]",
        )}
      >
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-12">
          <Link
            href="/exams"
            prefetch={true}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 transition-colors hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
          >
            <ArrowLeft className="size-3.5" />
            All Mock Exams
          </Link>

          <div className="mt-5 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  data-testid="exam-result-badge"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-geist-mono text-xs font-bold tracking-wider uppercase",
                    !hasResult
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : score.passed
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300",
                  )}
                >
                  {grading ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : notScored ? (
                    <AlertTriangle className="size-4" />
                  ) : score.passed ? (
                    <ShieldCheck className="size-4" />
                  ) : (
                    <ShieldAlert className="size-4" />
                  )}
                  {grading
                    ? "BEING GRADED"
                    : notScored
                      ? "NOT GRADED"
                      : score.passed
                        ? "PASS"
                        : "FAIL"}
                </span>

                <span className="font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
                  Attempt #{attempt.id} · Passing threshold{" "}
                  {attempt.passingScore}%
                </span>

                {attempt.status === "expired" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    <Clock className="size-3" />
                    Time Expired{grading || notScored ? "" : " · Auto-Graded"}
                  </span>
                ) : null}
              </div>

              <h1 className="mt-3 font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl dark:text-white">
                {attempt.title} — Score Report
              </h1>
              <p
                role="status"
                className="mt-2 max-w-2xl text-sm text-neutral-600 sm:text-base dark:text-neutral-300"
              >
                {grading
                  ? `${gradingTasks === 1 ? "1 answer is" : `${gradingTasks} answers are`} still being graded. Your score will appear here within ${gradingMinutesLeft} ${gradingMinutesLeft === 1 ? "minute" : "minutes"}. You can leave this page and come back.`
                  : notScored
                    ? "We couldn't grade your answers because of a problem on our side, so this exam has no score. It counts as neither a pass nor a fail. Sorry about that."
                    : score.passed
                      ? `Great work! You scored ${score.percentage}%, clearing the ${attempt.passingScore}% ${trackCode} passing threshold.`
                      : `You scored ${score.percentage}% (${attempt.passingScore}% required to pass). Review the domain breakdown and missed tasks below to target your study.`}
              </p>
              {hasResult && leftOutTasks > 0 ? (
                <p
                  data-testid="exam-left-out-note"
                  className="mt-2 flex max-w-2xl items-start gap-2 text-sm text-orange-800 dark:text-orange-300"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>
                    {leftOutTasks === 1
                      ? "1 task couldn't be graded because of a problem on our side, so it's"
                      : `${leftOutTasks} tasks couldn't be graded because of a problem on our side, so they're`}{" "}
                    left out of your score. That neither adds nor costs you
                    points.
                  </span>
                </p>
              ) : null}
              {grading ? (
                <div className="mt-3 max-w-2xl">
                  <RefreshWhileGrading attemptId={attempt.id} />
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <StartExamButton
                examSlug={attempt.examSlug}
                isAuthenticated={isAuthenticated}
                label="Retake Exam"
              />
              <Link
                href={`/tracks/${attempt.trackSlug}`}
                prefetch={true}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                Review Syllabus
                <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>

          {/* Summary Stat Cards */}
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-neutral-200/90 bg-white/90 p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/80">
              <div className="font-geist-mono text-xs text-neutral-500 uppercase dark:text-neutral-400">
                Total Score
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span
                  data-testid="exam-total-score"
                  className={cn(
                    "font-clash-display text-3xl font-semibold",
                    !hasResult
                      ? "text-neutral-400 dark:text-neutral-500"
                      : score.passed
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400",
                  )}
                >
                  {hasResult ? `${score.totalScore} / ${score.maxScore}` : "—"}
                </span>
                <span className="font-geist-mono text-sm font-semibold text-neutral-500 dark:text-neutral-400">
                  {hasResult
                    ? `(${score.percentage}%)`
                    : grading
                      ? "being graded"
                      : "not graded"}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200/90 bg-white/90 p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/80">
              <div className="font-geist-mono text-xs text-neutral-500 uppercase dark:text-neutral-400">
                Passing Threshold
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-clash-display text-3xl font-semibold text-neutral-950 dark:text-white">
                  {attempt.passingScore}%
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {!hasResult
                    ? "to pass"
                    : score.percentage >= attempt.passingScore
                      ? `+${score.percentage - attempt.passingScore}% margin`
                      : `${attempt.passingScore - score.percentage}% needed`}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200/90 bg-white/90 p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/80">
              <div className="font-geist-mono text-xs text-neutral-500 uppercase dark:text-neutral-400">
                Time Taken
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-clash-display text-3xl font-semibold text-neutral-950 dark:text-white">
                  {formatElapsedDuration(elapsedSeconds)}
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  of {Math.round(attempt.durationSeconds / 60)}m
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200/90 bg-white/90 p-4 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/80">
              <div className="font-geist-mono text-xs text-neutral-500 uppercase dark:text-neutral-400">
                Tasks Passed
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-clash-display text-3xl font-semibold text-neutral-950 dark:text-white">
                  {notScored ? "—" : `${passedTasks} / ${totalTasks}`}
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {grading
                    ? "so far"
                    : notScored
                      ? "none graded"
                      : "fully verified"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-12">
        {/* 5-Domain Weighted Score Breakdown */}
        {hasResult ? (
          <section
            aria-labelledby="domain-breakdown-heading"
            className="mb-12 border-b border-neutral-200/80 pb-10 dark:border-neutral-800/80"
          >
            <div className="flex items-center gap-2">
              <Award className="size-5 text-emerald-500" />
              <h2
                id="domain-breakdown-heading"
                className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white"
              >
                Weighted Domain Breakdown
              </h2>
            </div>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              Performance across each official certification domain weighted to{" "}
              {score.maxScore} total points.
            </p>

            <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {domainScores.map((domain) => {
                const barColor =
                  domain.percentage >= attempt.passingScore
                    ? "*:bg-emerald-500"
                    : domain.percentage >= 40
                      ? "*:bg-amber-500"
                      : "*:bg-rose-500"

                return (
                  <div
                    key={domain.domainSlug}
                    className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-950/70"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white">
                        {domain.domainTitle}
                      </h3>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2 py-0.5 font-geist-mono text-xs font-semibold",
                          domain.maxPoints === 0
                            ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300"
                            : domain.percentage >= attempt.passingScore
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : domain.percentage >= 40
                                ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                        )}
                      >
                        {domain.maxPoints > 0
                          ? `${domain.percentage}%`
                          : "Not graded"}
                      </span>
                    </div>

                    <Progress
                      value={domain.percentage}
                      className={cn(
                        "mt-3 h-2.5 bg-neutral-100 dark:bg-neutral-900",
                        barColor,
                      )}
                    />

                    <div className="mt-3 flex items-center justify-between font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
                      {domain.maxPoints > 0 ? (
                        <>
                          <span>
                            {domain.earnedPoints} / {domain.maxPoints} pts
                          </span>
                          <span>
                            {domain.questionsPassed} / {domain.questionsTotal}{" "}
                            {domain.questionsTotal === 1 ? "task" : "tasks"}{" "}
                            passed
                          </span>
                        </>
                      ) : (
                        <span>No tasks graded</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ) : null}

        {/* Question-by-Question Review */}
        <section aria-labelledby="question-review-heading">
          <div className="flex items-center gap-2">
            <Layers className="size-5 text-emerald-500" />
            <h2
              id="question-review-heading"
              className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white"
            >
              Question-by-Question Review
            </h2>
          </div>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            Jump directly into any lab to practice again or read the
            step-by-step editorial.
          </p>

          <div className="mt-5 overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-950/70">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/80 font-geist-mono text-xs text-neutral-500 uppercase dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-400">
                  <th className="px-4 py-3 font-medium">#</th>
                  <th className="px-4 py-3 font-medium">Task</th>
                  <th className="px-4 py-3 font-medium">Domain</th>
                  <th className="px-4 py-3 font-medium">Result</th>
                  <th className="px-4 py-3 font-medium">Points</th>
                  <th className="px-4 py-3 text-right font-medium">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200/70 dark:divide-neutral-800/80">
                {questions.map((q) => {
                  const hasPartial = !q.passed && q.earnedPoints > 0
                  const { grading, leftOut, notGraded, scriptFailure } =
                    q.progress
                  const unanswered = q.submissionId === null && !grading

                  return (
                    <tr
                      key={q.id}
                      className="transition-colors hover:bg-neutral-50/80 dark:hover:bg-neutral-900/50"
                    >
                      <td className="px-4 py-3.5 font-geist-mono text-xs font-semibold text-neutral-500">
                        <div className="flex items-center gap-1.5">
                          <span>{q.position}</span>
                          {q.flagged ? (
                            <Flag
                              aria-label="Flagged for review"
                              className="size-3.5 fill-amber-500 text-amber-500"
                            />
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/problems/${q.problemSlug}`}
                          prefetch={true}
                          className="font-medium text-neutral-950 transition-colors hover:text-emerald-600 dark:text-neutral-100 dark:hover:text-emerald-400"
                        >
                          {q.title}
                        </Link>
                        <div className="mt-0.5 font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                          #{q.problemId} ·{" "}
                          {q.gradingMode === "live_verify"
                            ? "Live Verify"
                            : "Script"}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-neutral-600 dark:text-neutral-400">
                        {q.domainTitle}
                      </td>
                      <td className="px-4 py-3.5">
                        {q.passed ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="size-3.5" />
                            Passed
                          </span>
                        ) : grading ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold whitespace-nowrap text-amber-700 dark:text-amber-300">
                            <LoaderCircle className="size-3.5 animate-spin" />
                            Being graded
                          </span>
                        ) : hasPartial ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-amber-700 dark:text-amber-300">
                            Partial Credit
                          </span>
                        ) : unanswered ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
                            Unanswered
                          </span>
                        ) : leftOut || notGraded || scriptFailure ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-geist-mono text-xs font-semibold whitespace-nowrap text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300">
                            <AlertTriangle className="size-3.5" />
                            Not graded
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-rose-700 dark:text-rose-300">
                            <XCircle className="size-3.5" />
                            Failed
                          </span>
                        )}
                        {leftOut || scriptFailure ? (
                          <div className="mt-1 max-w-52 text-xs text-neutral-600 dark:text-neutral-400">
                            {leftOut
                              ? "A problem on our side. Left out of your score."
                              : "We couldn't grade it because the run of your script kept failing, so it gets no points."}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 font-geist-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                        {leftOut || (grading && !q.passed)
                          ? "—"
                          : `${q.earnedPoints} / ${q.maxPoints}`}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <Link
                            href={`/problems/${q.problemSlug}`}
                            prefetch={true}
                            className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 transition-colors hover:border-emerald-500/50 hover:text-emerald-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:text-emerald-400"
                          >
                            <span>Practice</span>
                            <ExternalLink className="size-3" />
                          </Link>
                          {q.hasEditorial ? (
                            <Link
                              href={`/problems/${q.problemSlug}?tab=editorial&reveal=1`}
                              prefetch={true}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
                            >
                              <BookOpen className="size-3" />
                              <span>Editorial</span>
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <Footer className="mt-auto" />
    </div>
  )
}
