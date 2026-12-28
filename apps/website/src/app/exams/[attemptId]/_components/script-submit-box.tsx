"use client"

import { AlertTriangle, CheckCircle2, Send, XCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { forgetAnswerDraft, useAnswerDraft } from "@/lib/client/answer-draft"
import { getTestcaseOutcome } from "@/lib/client/submission-display"
import { recordExamQuestionSubmission } from "@/lib/server/actions/exams"
import { getSubmissionInfo } from "@/lib/server/actions/get-submission-info"
import { newSubmission } from "@/lib/server/actions/new-submission"
import { cn, sleep } from "@/lib/utils"

export interface RecordedQuestionUpdate {
  questionId: number
  submissionId: number
  earnedPoints: number
  maxPoints: number
  passed: boolean
  notGraded: boolean
  latestEarnedPoints: number
  latestPassed: boolean
}

export function ExamScriptSubmitBox({
  attemptId,
  questionId,
  problemId,
  weight,
  userId,
  isAnonymous,
  disabled = false,
  onRecorded,
}: {
  attemptId: number
  questionId: number
  problemId: number
  weight: number
  userId: string
  isAnonymous: boolean
  disabled?: boolean
  onRecorded: (update: RecordedQuestionUpdate) => void
}) {
  const {
    key: draftKey,
    text: input,
    setText: setInput,
    isLocked,
  } = useAnswerDraft(`exam-${attemptId}:${questionId}`, userId, isAnonymous)
  const [phase, setPhase] = useState<"idle" | "submitting" | "grading">("idle")
  const [lastOutcome, setLastOutcome] = useState<{
    passed: boolean
    notGraded: boolean
    notGradedCount: number
    passedCount: number
    totalCount: number
    earnedPoints: number
    maxPoints: number
  } | null>(null)
  const mountedRef = useRef(true)
  const submitRef = useRef<HTMLButtonElement>(null)
  const outcomeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // There is no pop-up for this, as it would cover the submit button. Keep the
  // message in view, unless the learner has scrolled away from the button.
  useEffect(() => {
    if (!lastOutcome?.notGraded || !submitRef.current) return
    const { top, bottom } = submitRef.current.getBoundingClientRect()
    if (bottom > 0 && top < window.innerHeight) {
      outcomeRef.current?.scrollIntoView({ block: "nearest" })
    }
  }, [lastOutcome])

  async function handleSubmit() {
    if (disabled || phase !== "idle") return
    if (input.trim() === "") {
      toast.error("Enter a shell command to submit")
      return
    }

    setPhase("submitting")
    setLastOutcome(null)

    try {
      const created = await newSubmission({ problemId, input })
      if (!mountedRef.current) return

      if (!created) {
        toast.error("Failed to submit command", {
          description:
            "Check your input or wait for pending submissions to finish.",
        })
        setPhase("idle")
        return
      }
      if ("error" in created) {
        toast.error(
          created.error === "rate_limited"
            ? "Rate limit reached"
            : "Submission not supported",
          {
            description: created.message,
          },
        )
        setPhase("idle")
        return
      }

      const submissionId = created.submissionId
      setPhase("grading")

      // Poll until all testcases settle (capped at ~90 seconds)
      let finalInfo: Awaited<ReturnType<typeof getSubmissionInfo>> | null = null
      for (let i = 0; i < 90; i++) {
        if (!mountedRef.current) return
        const info = await getSubmissionInfo({ submissionId })
        if (!mountedRef.current) return
        finalInfo = info
        const stillRunning = info.testcases.some(
          (tc) => tc.status === "pending" || tc.status === "running",
        )
        if (!stillRunning) break
        await sleep(1000)
      }

      if (!mountedRef.current) return

      const recorded = await recordExamQuestionSubmission({
        attemptId,
        questionId,
        submissionId,
      })

      if (!mountedRef.current) return

      if (recorded.status === "error") {
        toast.error("Could not record exam answer", {
          description: recorded.message,
        })
        setPhase("idle")
        return
      }

      if (recorded.status === "pending") {
        toast.info("Grading still in progress", {
          description: "Your submission is taking longer than usual.",
        })
        setPhase("idle")
        return
      }

      // An answer that couldn't be graded has to be submitted again.
      if (!recorded.latestNotGraded) forgetAnswerDraft(draftKey)
      const passedCount =
        finalInfo?.testcases.filter(
          (tc) => tc.status === "finished" && tc.passed === true,
        ).length ?? (recorded.latestPassed ? 1 : 0)
      const totalCount = finalInfo?.testcases.length ?? 1
      const notGradedCount =
        finalInfo?.testcases.filter(
          (tc) => getTestcaseOutcome(tc) === "not_graded",
        ).length ?? 0

      setLastOutcome({
        passed: recorded.latestPassed,
        notGraded: recorded.latestNotGraded,
        notGradedCount,
        passedCount,
        totalCount,
        earnedPoints: recorded.latestEarnedPoints,
        maxPoints: recorded.maxPoints,
      })

      onRecorded({
        questionId: recorded.questionId,
        submissionId: recorded.submissionId,
        earnedPoints: recorded.earnedPoints,
        maxPoints: recorded.maxPoints,
        passed: recorded.passed,
        notGraded: recorded.notGraded,
        latestEarnedPoints: recorded.latestEarnedPoints,
        latestPassed: recorded.latestPassed,
      })

      if (recorded.latestPassed) {
        toast.success(`Task passed! +${recorded.latestEarnedPoints} pts`)
      } else if (!recorded.latestNotGraded) {
        toast.warning(
          `Passed ${passedCount}/${totalCount} testcases (0 / ${weight} pts)`,
        )
      }
    } catch {
      if (mountedRef.current) {
        toast.error("Failed to grade command", {
          description: "Something went wrong. Please try again.",
        })
      }
    } finally {
      if (mountedRef.current) {
        setPhase("idle")
      }
    }
  }

  const busy = disabled || isLocked || phase !== "idle"

  return (
    <div className="flex shrink-0 flex-col gap-2 rounded-lg border border-neutral-200 bg-neutral-50/90 p-3 dark:border-neutral-800 dark:bg-neutral-900/80">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
          Submit Solution Command ({weight} pts)
        </span>
        <span className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
          Ctrl/⌘ + Enter to submit
        </span>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Textarea
          data-testid="exam-script-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={busy}
          placeholder="Enter the final shell command to grade across all testcases..."
          rows={2}
          className="min-h-14 flex-1 resize-none border-neutral-300 bg-white font-geist-mono text-xs dark:border-neutral-700 dark:bg-neutral-950"
          onKeyDown={(e) => {
            if (busy) return
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void handleSubmit()
            }
          }}
        />
        <Button
          ref={submitRef}
          type="button"
          data-testid="exam-script-submit-btn"
          disabled={busy}
          onClick={() => void handleSubmit()}
          className="h-auto shrink-0 gap-1.5 bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 sm:self-stretch dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
        >
          {phase === "submitting" ? (
            <>
              <ImSpinner3 className="size-3.5 animate-spin" />
              <span>Submitting...</span>
            </>
          ) : phase === "grading" ? (
            <>
              <ImSpinner3 className="size-3.5 animate-spin" />
              <span>Grading...</span>
            </>
          ) : (
            <>
              <Send className="size-3.5" />
              <span>Submit Answer</span>
            </>
          )}
        </Button>
      </div>

      {lastOutcome ? (
        <div
          ref={outcomeRef}
          role={lastOutcome.notGraded ? "alert" : undefined}
          className={cn(
            "flex scroll-mb-4 items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs",
            lastOutcome.passed
              ? "border-emerald-300/80 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/30 dark:text-emerald-300"
              : lastOutcome.notGraded
                ? "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300"
                : "border-rose-300/80 bg-rose-50/70 text-rose-800 dark:border-rose-900/80 dark:bg-rose-950/30 dark:text-rose-300",
          )}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            {lastOutcome.passed ? (
              <CheckCircle2 className="size-3.5 shrink-0" />
            ) : lastOutcome.notGraded ? (
              <AlertTriangle className="size-3.5 shrink-0" />
            ) : (
              <XCircle className="size-3.5 shrink-0" />
            )}
            <span>
              {lastOutcome.passed
                ? `All ${lastOutcome.totalCount} testcases passed`
                : `${lastOutcome.notGraded ? "Not graded · " : ""}${lastOutcome.passedCount} / ${lastOutcome.totalCount} testcases passed${!lastOutcome.notGraded && lastOutcome.notGradedCount > 0 ? ` · ${lastOutcome.notGradedCount} not graded` : ""}`}
              {lastOutcome.notGraded ? (
                <>
                  <br />
                  This doesn&apos;t mean your answer is wrong. Submit it again.
                </>
              ) : null}
            </span>
          </span>
          <span className="shrink-0 font-geist-mono font-semibold">
            {lastOutcome.earnedPoints} / {lastOutcome.maxPoints} pts
          </span>
        </div>
      ) : null}
    </div>
  )
}
