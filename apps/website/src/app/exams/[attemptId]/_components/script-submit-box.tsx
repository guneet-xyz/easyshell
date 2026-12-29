"use client"

import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  Send,
  XCircle,
} from "lucide-react"
import { useEffect, useRef, useState, type Ref } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { forgetAnswerDraft, useAnswerDraft } from "@/lib/client/answer-draft"
import type { GradedExamAnswer } from "@/lib/exams"
import { newSubmission } from "@/lib/server/actions/new-submission"
import { cn } from "@/lib/utils"

/** After this, another answer can be sent while the last one is being graded. */
const MAX_WAIT_MS = 90_000

export function ExamScriptSubmitBox({
  attemptId,
  questionId,
  problemId,
  weight,
  userId,
  isAnonymous,
  latestAnswer,
  disabled = false,
  onSubmitted,
}: {
  attemptId: number
  questionId: number
  problemId: number
  weight: number
  userId: string
  isAnonymous: boolean
  latestAnswer: GradedExamAnswer | null
  disabled?: boolean
  onSubmitted: (questionId: number, submissionId: number) => void
}) {
  const {
    key: draftKey,
    text: input,
    setText: setInput,
    isLocked,
  } = useAnswerDraft(`exam-${attemptId}:${questionId}`, userId, isAnonymous)
  const [submitting, setSubmitting] = useState(false)
  const [waitingForId, setWaitingForId] = useState<number | null>(null)
  const resultArrived =
    latestAnswer?.submissionId === waitingForId &&
    latestAnswer?.state !== "grading"
  const waiting = waitingForId !== null && !resultArrived
  // Until the page has asked for it, the latest answer is still the last one.
  const shownAnswer =
    waitingForId !== null && latestAnswer?.submissionId !== waitingForId
      ? null
      : latestAnswer
  const mountedRef = useRef(true)
  const submitRef = useRef<HTMLButtonElement>(null)
  const outcomeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setWaitingForId(null), MAX_WAIT_MS)
    return () => clearTimeout(timer)
  }, [waiting, waitingForId])

  // There is no pop-up for this, as it would cover the submit button. Keep the
  // message in view, unless the learner has scrolled away from the button.
  const submittedHere = waitingForId !== null && resultArrived
  const outcome = latestAnswer?.state
  useEffect(() => {
    if (!submittedHere) return
    if (outcome === "graded") {
      forgetAnswerDraft(draftKey)
      return
    }
    // An answer that couldn't be graded may have to be submitted again.
    if (!submitRef.current) return
    const { top, bottom } = submitRef.current.getBoundingClientRect()
    if (bottom > 0 && top < window.innerHeight) {
      outcomeRef.current?.scrollIntoView({ block: "nearest" })
    }
  }, [draftKey, outcome, submittedHere])

  async function handleSubmit() {
    if (disabled || submitting || waiting) return
    if (input.trim() === "") {
      toast.error("Enter a shell command to submit")
      return
    }

    setSubmitting(true)
    try {
      const created = await newSubmission({
        problemId,
        input,
        examQuestionId: questionId,
      })
      if (created && !("error" in created)) {
        onSubmitted(questionId, created.submissionId)
        if (mountedRef.current) setWaitingForId(created.submissionId)
        return
      }
      if (!mountedRef.current) return

      if (!created) {
        toast.error("Failed to submit command", {
          description:
            "Check your input or wait for pending submissions to finish.",
        })
        return
      }
      toast.error(
        created.error === "rate_limited"
          ? "Rate limit reached"
          : created.error === "exam_ended"
            ? "Exam has ended"
            : "Submission not supported",
        {
          description: created.message,
        },
      )
    } catch {
      if (mountedRef.current) {
        toast.error("Failed to submit command", {
          description: "Something went wrong. Please try again.",
        })
      }
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }

  const busy = disabled || isLocked || submitting || waiting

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
          {submitting ? (
            <>
              <ImSpinner3 className="size-3.5 animate-spin" />
              <span>Submitting...</span>
            </>
          ) : waiting ? (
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

      {shownAnswer && !submitting ? (
        <AnswerOutcome
          ref={outcomeRef}
          answer={shownAnswer}
          maxPoints={weight}
        />
      ) : null}
    </div>
  )
}

function AnswerOutcome({
  ref,
  answer,
  maxPoints,
}: {
  ref: Ref<HTMLDivElement>
  answer: GradedExamAnswer
  maxPoints: number
}) {
  const { state, passed, passedCount, notGradedCount, totalCount } = answer
  const notGraded = state === "not_graded"
  const Icon =
    state === "grading"
      ? LoaderCircle
      : passed
        ? CheckCircle2
        : notGraded
          ? AlertTriangle
          : XCircle

  return (
    <div
      ref={ref}
      role={notGraded ? "alert" : undefined}
      data-testid="exam-answer-outcome"
      className={cn(
        "flex scroll-mb-4 items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs",
        state === "grading"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
          : passed
            ? "border-emerald-300/80 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/30 dark:text-emerald-300"
            : notGraded
              ? "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300"
              : "border-rose-300/80 bg-rose-50/70 text-rose-800 dark:border-rose-900/80 dark:bg-rose-950/30 dark:text-rose-300",
      )}
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        <Icon
          className={cn(
            "size-3.5 shrink-0",
            state === "grading" && "animate-spin",
          )}
        />
        <span>
          {state === "grading"
            ? "Submitted and being graded. It counts even if you move on."
            : passed
              ? `All ${totalCount} testcases passed`
              : `${notGraded ? "Not graded · " : ""}${passedCount} / ${totalCount} testcases passed${!notGraded && notGradedCount > 0 ? ` · ${notGradedCount} not graded` : ""}`}
          {notGraded && !answer.scriptFailure ? (
            <>
              <br />
              This doesn&apos;t mean your answer is wrong. We&apos;ll try again
              automatically, or you can submit it again.
            </>
          ) : notGraded ? (
            <>
              <br />
              We couldn&apos;t grade it because the run of your script kept
              failing. We&apos;ll try again automatically, or you can submit it
              again. It gets no points unless a run works.
            </>
          ) : null}
        </span>
      </span>
      {state !== "grading" ? (
        <span className="shrink-0 font-geist-mono font-semibold">
          {answer.earnedPoints} / {maxPoints} pts
        </span>
      ) : null}
    </div>
  )
}
