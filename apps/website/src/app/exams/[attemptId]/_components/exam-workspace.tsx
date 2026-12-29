"use client"

import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Flag,
  LoaderCircle,
  Send,
} from "lucide-react"
import type { MDXRemoteSerializeResult } from "next-mdx-remote"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type { LiveVerifyResult } from "@easyshell/problems/schema"

import { ResultNotice } from "@/app/problems/[problemSlug]/_components/submissions/result-notice"
import { TestcaseTerminal } from "@/app/problems/[problemSlug]/_components/testcases/terminal"
import { MarkdownClient } from "@/components/markdown/dynamic"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { loadWithRetry } from "@/lib/client/load-with-retry"
import { refreshPage } from "@/lib/client/refresh-page"
import { recoverResult, type ResultProblem } from "@/lib/client/result-problem"
import { computeQuestionPoints, formatCountdown } from "@/lib/exams"
import {
  finishExamAttempt,
  getExamProgress,
  toggleExamQuestionFlag,
  type EnrichedExamQuestion,
  type ExamQuestionProgress,
} from "@/lib/server/actions/exams"
import { cn, sleep } from "@/lib/utils"

import { ExamScriptSubmitBox } from "./script-submit-box"

const GRADING_CHECK_MS = 1_000
/** Finds answers sent just before a reload, and an exam finished in another tab. */
const IDLE_CHECK_MS = 15_000

export interface ExamWorkspaceQuestion extends EnrichedExamQuestion {
  serializedBody: MDXRemoteSerializeResult
}

export function ExamWorkspace({
  attemptId,
  examTitle,
  passingScore,
  expiresAtIso,
  serverNowIso,
  initialQuestions,
  userId,
  isAnonymous,
}: {
  attemptId: number
  examTitle: string
  passingScore: number
  expiresAtIso: string
  serverNowIso: string
  initialQuestions: Array<ExamWorkspaceQuestion>
  userId: string
  isAnonymous: boolean
}) {
  const [questions, setQuestions] =
    useState<Array<ExamWorkspaceQuestion>>(initialQuestions)
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [togglingFlag, setTogglingFlag] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [finishing, setFinishing] = useState(false)

  // Server-authoritative countdown anchored at mount time
  const initialRemainingSeconds = useMemo(() => {
    const expiresMs = new Date(expiresAtIso).getTime()
    const serverNowMs = new Date(serverNowIso).getTime()
    return Math.max(0, Math.floor((expiresMs - serverNowMs) / 1000))
  }, [expiresAtIso, serverNowIso])

  const [remainingSeconds, setRemainingSeconds] = useState(
    initialRemainingSeconds,
  )
  const mountTimestampRef = useRef<number>(0)
  const autoSubmittedRef = useRef(false)

  const handleFinishExam = useCallback(
    async (isAutoExpire = false) => {
      if (finishing) return
      setFinishing(true)
      try {
        const resp = await finishExamAttempt({ attemptId })
        if (resp.status === "error") {
          toast.error("Could not finalize exam", { description: resp.message })
          setFinishing(false)
          return
        }
        setConfirmOpen(false)
        const done = isAutoExpire ? "Time is up" : "Exam submitted"
        if (resp.grading) {
          toast.info(`${done}. Your last answers are still being graded.`)
        } else {
          toast.success(`${done} and graded!`)
        }
        if (!(await refreshPage())) window.location.reload()
      } catch {
        toast.error("Could not finalize exam", {
          description: "Please try submitting again.",
        })
        setFinishing(false)
      }
    },
    [attemptId, finishing],
  )

  useEffect(() => {
    mountTimestampRef.current = Date.now()
    const tick = () => {
      const elapsedSec = Math.floor(
        (Date.now() - mountTimestampRef.current) / 1000,
      )
      const next = Math.max(0, initialRemainingSeconds - elapsedSec)
      setRemainingSeconds(next)
      if (next <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true
        void handleFinishExam(true)
      }
    }

    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [handleFinishExam, initialRemainingSeconds])

  const selectedQuestion = questions[selectedIdx] ?? questions[0]

  const answeredCount = questions.filter((q) => q.submissionId !== null).length
  const gradingCount = questions.filter((q) => q.progress.grading).length
  const isGrading = gradingCount > 0
  const flaggedCount = questions.filter((q) => q.flagged).length
  const unansweredCount = questions.length - answeredCount

  const [problem, setProblem] = useState<ResultProblem | null>(null)
  // Changes with each new answer, so that a check started before it is ignored.
  const [newestSubmissionId, setNewestSubmissionId] = useState<number>()
  const unannouncedRef = useRef(new Set<number>())

  const applyProgress = useCallback((progress: ExamQuestionProgress[]) => {
    const byId = new Map(progress.map((p) => [p.questionId, p]))
    setQuestions((prev) =>
      prev.map((q) => {
        const p = byId.get(q.id)
        if (!p) return q
        const { submissionId, earnedPoints, passed } = p
        return { ...q, submissionId, earnedPoints, passed, progress: p }
      }),
    )
  }, [])

  const announceResults = useCallback(
    (progress: ExamQuestionProgress[]) => {
      for (const { questionId, latestAnswer } of progress) {
        if (
          latestAnswer?.state !== "graded" ||
          !unannouncedRef.current.delete(latestAnswer.submissionId)
        ) {
          continue
        }
        const { passed, earnedPoints, passedCount, totalCount } = latestAnswer
        const question = initialQuestions.find((q) => q.id === questionId)
        if (!question) continue
        const task = `Task ${question.position}`
        if (passed) {
          toast.success(`${task} passed! +${earnedPoints} pts`)
        } else {
          toast.warning(
            `${task}: passed ${passedCount}/${totalCount} testcases (0 / ${question.weight} pts)`,
          )
        }
      }
    },
    [initialQuestions],
  )

  useEffect(() => {
    if (finishing) return
    let cancelled = false
    void (async () => {
      while (!cancelled) {
        await sleep(isGrading ? GRADING_CHECK_MS : IDLE_CHECK_MS)
        if (cancelled) return
        try {
          const resp = await loadWithRetry(
            () => getExamProgress({ attemptId }),
            () => cancelled,
          )
          if (cancelled) return
          if (resp.status === "error") throw new Error(resp.message)
          if (!resp.running) {
            await refreshPage(() => cancelled)
            continue
          }
          applyProgress(resp.questions)
          announceResults(resp.questions)
        } catch (error) {
          if (cancelled) return
          // Nothing is missing on the page, so don't bother the learner.
          if (!isGrading) continue
          const newProblem = await recoverResult(error, `exam-${attemptId}`)
          if (!cancelled) setProblem(newProblem)
          return
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [
    announceResults,
    applyProgress,
    attemptId,
    finishing,
    isGrading,
    newestSubmissionId,
  ])

  const handleSubmitted = useCallback(
    (questionId: number, submissionId: number) => {
      unannouncedRef.current.add(submissionId)
      setNewestSubmissionId(submissionId)
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === questionId
            ? {
                ...q,
                submissionId: q.submissionId ?? submissionId,
                progress: { ...q.progress, grading: true, notGraded: false },
              }
            : q,
        ),
      )
    },
    [],
  )

  const handleToggleFlag = useCallback(async () => {
    if (!selectedQuestion || togglingFlag || finishing) return
    setTogglingFlag(true)
    const targetId = selectedQuestion.id
    try {
      const resp = await toggleExamQuestionFlag({
        attemptId,
        questionId: targetId,
      })
      if (resp.status === "error") {
        toast.error("Could not update flag", { description: resp.message })
        return
      }
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === targetId ? { ...q, flagged: resp.flagged } : q,
        ),
      )
    } catch {
      toast.error("Could not update flag")
    } finally {
      setTogglingFlag(false)
    }
  }, [attemptId, finishing, selectedQuestion, togglingFlag])

  const handleLiveEvaluated = useCallback(
    async ({
      submissionId,
      result,
    }: {
      submissionId: number
      result: LiveVerifyResult
    }) => {
      if (!selectedQuestion) return
      const { position, maxPoints } = selectedQuestion
      const { earnedPoints } = computeQuestionPoints({
        weight: maxPoints,
        verificationResult: result,
      })
      if (result.passed) {
        toast.success(
          `Task #${position} passed! (${earnedPoints}/${maxPoints} pts)`,
        )
      } else {
        toast.warning(
          `Task #${position}: ${earnedPoints}/${maxPoints} pts recorded`,
        )
      }

      setNewestSubmissionId(submissionId)
      // The server has recorded it already. If this fails, the next check shows it.
      const resp = await getExamProgress({ attemptId }).catch(() => null)
      if (resp?.status === "success") applyProgress(resp.questions)
    },
    [applyProgress, attemptId, selectedQuestion],
  )

  if (!selectedQuestion) {
    return null
  }

  const timerSeverity =
    remainingSeconds < 300
      ? "critical"
      : remainingSeconds < 900
        ? "warning"
        : "normal"

  const activeTestcaseId = selectedQuestion.publicTestcaseIds[0] ?? 1

  return (
    <div className="flex h-[calc(100dvh-3.5rem-1px)] min-h-0 w-full flex-col overflow-hidden bg-background">
      {/* Top Exam Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-neutral-200 bg-white px-4 py-2.5 dark:border-neutral-800 dark:bg-neutral-950">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-clash-display text-base font-semibold text-neutral-950 sm:text-lg dark:text-white">
                {examTitle}
              </span>
              <span className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-emerald-700 sm:inline-flex dark:text-emerald-300">
                Pass: {passingScore}%
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {/* Progress Counter */}
          <div
            data-testid="exam-progress-counter"
            className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
          >
            <CheckCircle2 className="size-3.5 text-emerald-500" />
            <span>
              <strong>{answeredCount}</strong> / {questions.length} answered
            </span>
            {flaggedCount > 0 ? (
              <>
                <span className="text-neutral-300 dark:text-neutral-700">
                  |
                </span>
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  <Flag className="size-3 fill-current" />
                  {flaggedCount}
                </span>
              </>
            ) : null}
          </div>

          {/* Live Server-Authoritative Countdown */}
          <div
            data-testid="exam-countdown-timer"
            aria-live="polite"
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-geist-mono text-sm font-bold tabular-nums",
              timerSeverity === "critical"
                ? "animate-pulse border-rose-500/60 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                : timerSeverity === "warning"
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "border-neutral-200 bg-neutral-100 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100",
            )}
          >
            <Clock className="size-4 shrink-0" />
            <span>{formatCountdown(remainingSeconds)}</span>
          </div>

          {/* Finish & Grade Exam Button */}
          <Button
            type="button"
            data-testid="finish-exam-btn"
            size="sm"
            disabled={finishing}
            onClick={() => setConfirmOpen(true)}
            className="gap-1.5 bg-emerald-700 font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
          >
            {finishing ? (
              <>
                <ImSpinner3 className="size-3.5 animate-spin" />
                <span>Grading...</span>
              </>
            ) : (
              <>
                <Send className="size-3.5" />
                <span>Finish &amp; Grade Exam</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {problem ? (
        <div className="shrink-0 px-3 pt-3">
          <ResultNotice problem={problem} inExam />
        </div>
      ) : null}

      {/* Mobile / Tablet Question Switcher Strip */}
      <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-neutral-200 bg-neutral-50/80 px-3 py-2 lg:hidden dark:border-neutral-800 dark:bg-neutral-900/60">
        {questions.map((q, idx) => {
          const isSelected = idx === selectedIdx
          const isAttempted = q.submissionId !== null
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={cn(
                "relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-geist-mono text-xs font-semibold transition-colors",
                isSelected
                  ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300",
              )}
            >
              <span>{q.position}</span>
              {q.passed ? (
                <CheckCircle2 className="size-3.5 text-emerald-500" />
              ) : q.progress.grading ? (
                <LoaderCircle
                  aria-label="Being graded"
                  className="size-3.5 animate-spin text-amber-500"
                />
              ) : isAttempted ? (
                <Circle className="size-3 fill-amber-500 text-amber-500" />
              ) : null}
              {q.flagged ? (
                <Flag className="size-3 fill-amber-500 text-amber-500" />
              ) : null}
            </button>
          )
        })}
      </div>

      {/* Main Workspace Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Question Switcher Sidebar (Desktop) */}
        <aside
          aria-label="Exam task switcher"
          className="hidden w-60 shrink-0 flex-col border-r border-neutral-200 bg-neutral-50/60 lg:flex dark:border-neutral-800 dark:bg-neutral-950/60"
        >
          <div className="border-b border-neutral-200/80 px-3.5 py-2.5 font-geist-mono text-[11px] font-semibold tracking-wider text-neutral-500 uppercase dark:border-neutral-800 dark:text-neutral-400">
            Tasks ({questions.length})
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {questions.map((q, idx) => {
              const isSelected = idx === selectedIdx
              const isAttempted = q.submissionId !== null

              return (
                <button
                  key={q.id}
                  type="button"
                  data-testid={`exam-question-nav-${q.position}`}
                  onClick={() => setSelectedIdx(idx)}
                  className={cn(
                    "flex w-full cursor-pointer flex-col gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors",
                    isSelected
                      ? "border-emerald-500/60 bg-emerald-500/10 dark:border-emerald-500/50 dark:bg-emerald-500/15"
                      : "border-transparent hover:border-neutral-200 hover:bg-white dark:hover:border-neutral-800 dark:hover:bg-neutral-900",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {q.passed ? (
                        <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                      ) : q.progress.grading ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="size-4 shrink-0 animate-spin text-amber-500"
                        />
                      ) : isAttempted ? (
                        <Circle className="size-4 shrink-0 fill-amber-500/30 text-amber-500" />
                      ) : (
                        <Circle className="size-4 shrink-0 text-neutral-300 dark:text-neutral-700" />
                      )}
                      <span
                        className={cn(
                          "font-geist-mono text-xs font-semibold",
                          isSelected
                            ? "text-emerald-800 dark:text-emerald-200"
                            : "text-neutral-900 dark:text-neutral-100",
                        )}
                      >
                        Task {q.position}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {q.flagged ? (
                        <Flag
                          aria-label="Flagged for review"
                          className="size-3.5 fill-amber-500 text-amber-500"
                        />
                      ) : null}
                      <span className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                        {q.weight} pts
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pl-6">
                    <span className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                      {q.domainTitle}
                    </span>
                    {isAttempted || q.progress.grading ? (
                      <span
                        className={cn(
                          "shrink-0 font-geist-mono text-[10px] font-semibold",
                          q.passed
                            ? "text-emerald-600 dark:text-emerald-400"
                            : q.earnedPoints > 0
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-neutral-500",
                        )}
                      >
                        {q.progress.grading && !q.passed
                          ? "Grading"
                          : `${q.earnedPoints}/${q.maxPoints}`}
                      </span>
                    ) : null}
                  </div>
                </button>
              )
            })}
          </div>
        </aside>

        {/* Main Split Pane: Problem Statement + Terminal / Grading */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:grid lg:grid-cols-12 lg:overflow-hidden">
          {/* Left: Problem Statement */}
          <div className="flex shrink-0 flex-col border-b border-neutral-200 lg:col-span-5 lg:min-h-0 lg:shrink lg:overflow-hidden lg:border-r lg:border-b-0 dark:border-neutral-800">
            {/* Problem Header */}
            <div className="shrink-0 border-b border-neutral-200/80 bg-white px-4 py-3 dark:border-neutral-800/80 dark:bg-neutral-950/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-neutral-900 px-2 py-0.5 font-geist-mono text-[11px] font-semibold text-white dark:bg-neutral-100 dark:text-neutral-950">
                    Task {selectedQuestion.position} / {questions.length}
                  </span>
                  <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    {selectedQuestion.domainTitle}
                  </span>
                  <span className="rounded-md border border-neutral-200 bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] font-semibold text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                    {selectedQuestion.weight} pts
                  </span>
                </div>

                <Button
                  type="button"
                  data-testid="flag-question-btn"
                  size="sm"
                  variant="outline"
                  disabled={togglingFlag || finishing}
                  onClick={() => void handleToggleFlag()}
                  className={cn(
                    "h-7 gap-1.5 px-2.5 text-xs",
                    selectedQuestion.flagged
                      ? "border-amber-500/60 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                      : "",
                  )}
                >
                  <Flag
                    className={cn(
                      "size-3.5",
                      selectedQuestion.flagged ? "fill-current" : "",
                    )}
                  />
                  <span>
                    {selectedQuestion.flagged ? "Flagged" : "Flag for Review"}
                  </span>
                </Button>
              </div>

              <h1 className="mt-2 font-clash-display text-xl font-semibold text-neutral-950 dark:text-white">
                {selectedQuestion.title}
              </h1>

              <RecordedScore question={selectedQuestion} />
            </div>

            {/* Scrollable Statement Body */}
            <div className="px-4 py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              <MarkdownClient source={selectedQuestion.serializedBody} />
            </div>

            {/* Prev / Next Task Controls */}
            <div className="flex shrink-0 items-center justify-between border-t border-neutral-200/80 bg-neutral-50/70 px-4 py-2.5 dark:border-neutral-800/80 dark:bg-neutral-950/60">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={selectedIdx <= 0}
                onClick={() => setSelectedIdx((i) => Math.max(0, i - 1))}
                className="gap-1 text-xs"
              >
                <ChevronLeft className="size-4" />
                Previous
              </Button>
              <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                {selectedQuestion.position} of {questions.length}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={selectedIdx >= questions.length - 1}
                onClick={() =>
                  setSelectedIdx((i) => Math.min(questions.length - 1, i + 1))
                }
                className="gap-1 text-xs"
              >
                Next
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>

          {/* Right: Live Terminal + Grading Controls */}
          <div className="flex h-[75dvh] min-h-[540px] shrink-0 flex-col gap-3 overflow-hidden p-3 lg:col-span-7 lg:h-auto lg:min-h-0 lg:flex-1">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <TestcaseTerminal
                key={`${selectedQuestion.id}:${selectedQuestion.problemId}:${activeTestcaseId}`}
                problemId={selectedQuestion.problemId}
                problemSlug={selectedQuestion.problemSlug}
                testcase={activeTestcaseId}
                runtime={selectedQuestion.runtime}
                terminalMode={selectedQuestion.terminalMode}
                gradingMode={selectedQuestion.gradingMode}
                isAuthenticated={true}
                isAnonymous={isAnonymous}
                onEvaluated={handleLiveEvaluated}
                examQuestionId={selectedQuestion.id}
                hideSubmissionLink={true}
              />
            </div>

            {selectedQuestion.gradingMode === "script" ? (
              <ExamScriptSubmitBox
                key={selectedQuestion.id}
                attemptId={attemptId}
                questionId={selectedQuestion.id}
                problemId={selectedQuestion.problemId}
                latestAnswer={selectedQuestion.progress.latestAnswer}
                weight={selectedQuestion.weight}
                userId={userId}
                isAnonymous={isAnonymous}
                disabled={finishing}
                onSubmitted={handleSubmitted}
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* Finish & Grade Confirm Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-amber-500" />
              Finish &amp; Grade Mock Exam?
            </DialogTitle>
            <DialogDescription>
              Once submitted, your exam timer stops and your final weighted
              score report will be generated. You cannot edit answers after
              finishing.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-center dark:border-neutral-800 dark:bg-neutral-900">
            <div>
              <div className="font-clash-display text-xl font-semibold text-emerald-600 dark:text-emerald-400">
                {answeredCount}
              </div>
              <div className="font-geist-mono text-[11px] text-neutral-500">
                Answered
              </div>
            </div>
            <div>
              <div className="font-clash-display text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                {unansweredCount}
              </div>
              <div className="font-geist-mono text-[11px] text-neutral-500">
                Unanswered
              </div>
            </div>
            <div>
              <div className="font-clash-display text-xl font-semibold text-amber-600 dark:text-amber-400">
                {flaggedCount}
              </div>
              <div className="font-geist-mono text-[11px] text-neutral-500">
                Flagged
              </div>
            </div>
          </div>

          {unansweredCount > 0 ? (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              You still have {unansweredCount}{" "}
              {unansweredCount === 1 ? "task" : "tasks"} without an evaluated
              submission and {formatCountdown(remainingSeconds)} remaining.
            </p>
          ) : null}

          {isGrading ? (
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              {gradingCount === 1
                ? "1 answer is still being graded. It counts"
                : `${gradingCount} answers are still being graded. They count`}{" "}
              even if you finish now.
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={finishing}
              onClick={() => setConfirmOpen(false)}
            >
              Keep Working
            </Button>
            <Button
              type="button"
              data-testid="confirm-finish-exam-btn"
              disabled={finishing}
              onClick={() => void handleFinishExam(false)}
              className="gap-2 bg-emerald-700 font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
            >
              {finishing ? (
                <>
                  <ImSpinner3 className="size-4 animate-spin" />
                  <span>Grading Exam...</span>
                </>
              ) : (
                <span>Submit &amp; Grade Now</span>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function RecordedScore({ question }: { question: ExamWorkspaceQuestion }) {
  const { grading, notGraded, scriptFailure } = question.progress
  if (question.submissionId === null && !grading) return null
  const waiting = grading && !question.passed
  const ungraded = !waiting && (notGraded || scriptFailure)

  return (
    <div
      className={cn(
        "mt-2 flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs",
        question.passed
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          : ungraded
            ? "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300"
            : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
      )}
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        {waiting ? (
          <LoaderCircle className="size-3.5 shrink-0 animate-spin" />
        ) : ungraded ? (
          <AlertTriangle className="size-3.5 shrink-0" />
        ) : (
          <CheckCircle2 className="size-3.5 shrink-0" />
        )}
        {question.passed
          ? "Evaluated & Passed"
          : waiting
            ? "Being graded. It counts even if you move on."
            : ungraded
              ? "Not graded yet. We'll try again automatically."
              : "Evaluated (Best Recorded Score)"}
      </span>
      <span className="shrink-0 font-geist-mono font-semibold">
        {question.earnedPoints} / {question.maxPoints} pts
      </span>
    </div>
  )
}
