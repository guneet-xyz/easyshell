"use client"

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  RotateCcw,
  XCircle,
} from "lucide-react"
import moment from "moment"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type { GradingMode } from "@easyshell/problems/schema"

import { Back } from "@/components/back"
import { FirstTryBadge } from "@/components/first-try-badge"
import { Button } from "@/components/ui/button"
import {
  celebrateSubmissionIfEligible,
  isSubmissionAllPassed,
  isSubmissionInProgress,
} from "@/lib/client/celebration"
import {
  recordDiagnosticError,
  setDiagnosticContext,
} from "@/lib/client/diagnostics"
import { loadWithRetry } from "@/lib/client/load-with-retry"
import {
  clearSubmissionRefreshed,
  hasSubmissionRefreshed,
  isNewlyCreatedSubmission,
  markSubmissionRefreshed,
  notifyProblemStatusChange,
} from "@/lib/client/problem-status-sync"
import { recoverResult, type ResultProblem } from "@/lib/client/result-problem"
import {
  canRetrySubmission,
  getInlineVerificationResult,
  getTestcaseOutcome,
  isLiveVerifySubmission,
} from "@/lib/client/submission-display"
import { buildWorkspaceHref } from "@/lib/problem-navigation"
import { getSubmissionInfo } from "@/lib/server/actions/get-submission-info"
import { getTestcaseInfo } from "@/lib/server/actions/get-testcase-info"
import { retryAllFailedTestcases } from "@/lib/server/actions/retry-all-failed-testcases"
import { retryFailedTestcase } from "@/lib/server/actions/retry-failed-testcase"
import { cn, sleep } from "@/lib/utils"

import { FsDiff } from "./fs-diff"
import { LiveVerifyResults } from "./live-verify-results"
import { ResultNotice } from "./result-notice"

export function Submission({
  problemSlug,
  submissionId,
  gradingMode = "script",
}: {
  problemSlug: string
  submissionId: number
  gradingMode?: GradingMode
}) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()

  const _testcase = searchParams.get("testcase")
  const selectedTestcaseId = _testcase ? parseInt(_testcase) : null

  function setSelectedTestcaseId(tc: number | null) {
    router.replace(
      buildWorkspaceHref(pathname, searchParams, {
        tab: "submissions",
        submission: submissionId,
        testcase: tc,
      }),
    )
  }

  const [info, setInfo] = useState<Awaited<
    ReturnType<typeof getSubmissionInfo>
  > | null>(null)
  const [problem, setProblem] = useState<ResultProblem | null>(null)
  const [pollingRun, setPollingRun] = useState(0)
  const [copiedInput, setCopiedInput] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  function refetchSubmissionInfo() {
    clearSubmissionRefreshed(submissionId)
    setInfo(null)
    setPollingRun((run) => run + 1)
  }

  async function handleCopyInput(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedInput(true)
      toast.success("Copied to clipboard")
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null
        setCopiedInput(false)
      }, 1500)
    } catch {
      toast.error("Could not copy to clipboard")
    }
  }

  async function handleRetryTestcase(testcaseId: number) {
    try {
      const result = await retryFailedTestcase({ submissionId, testcaseId })
      if (!result) {
        toast.error("Could not retry testcase", {
          description:
            "Queue limit reached or session expired. Wait for pending testcases to finish and try again.",
        })
        return
      }
      toast.success("Testcase requeued for re-run")
      refetchSubmissionInfo()
    } catch (error) {
      if (error instanceof Error) {
        toast.error("Failed to retry testcase", {
          description: error.message,
        })
        return
      }
      toast.error("Failed to retry testcase")
    }
  }

  async function handleRetryAllFailedTestcases() {
    try {
      const result = await retryAllFailedTestcases({ submissionId })
      if (!result) {
        toast.error("Could not retry ungraded testcases", {
          description:
            "Requeuing all ungraded testcases would exceed your pending queue limit. Wait for pending testcases to finish and try again.",
        })
        return
      }
      if (result.requeued_count === 0) {
        toast.info("No ungraded testcases to retry")
        refetchSubmissionInfo()
        return
      }
      toast.success("Ungraded testcases requeued for re-run")
      refetchSubmissionInfo()
    } catch (error) {
      if (error instanceof Error) {
        toast.error("Failed to retry testcases", {
          description: error.message,
        })
        return
      }
      toast.error("Failed to retry testcases")
    }
  }

  useEffect(() => {
    setDiagnosticContext({ lastSubmissionId: submissionId })
  }, [submissionId])

  useEffect(() => {
    let cancelled = false
    let sawInProgress = isNewlyCreatedSubmission(submissionId)
    let cleanupCelebration: (() => void) | null = null
    let outdated = false
    setProblem(null)

    void (async () => {
      while (!cancelled) {
        let newInfo: Awaited<ReturnType<typeof getSubmissionInfo>>
        try {
          newInfo = await loadWithRetry(
            () => getSubmissionInfo({ submissionId }),
            () => cancelled,
            () => {
              outdated = true
            },
          )
        } catch (error) {
          if (cancelled) return
          const newProblem = await recoverResult(error, submissionId)
          if (cancelled || !newProblem) return
          recordDiagnosticError(
            "evaluation",
            `Submission result not loaded: ${newProblem}`,
          )
          setProblem(newProblem)
          return
        }
        if (cancelled) return
        setInfo(newInfo)

        const fetchAgain = isSubmissionInProgress(newInfo.testcases)
        if (fetchAgain) {
          sawInProgress = true
        } else {
          const allPassed = isSubmissionAllPassed(newInfo.testcases)
          cleanupCelebration = celebrateSubmissionIfEligible({
            submissionId,
            sawInProgress,
            testcases: newInfo.testcases,
          })

          if (sawInProgress) {
            if (allPassed) {
              notifyProblemStatusChange(problemSlug, "solved", {
                firstTry: newInfo.submission.attempt === 1,
              })
            } else if (newInfo.testcases.length > 0) {
              notifyProblemStatusChange(problemSlug, "attempted")
            }

            // During an update, a refresh would load the whole page too early.
            if (!outdated && !hasSubmissionRefreshed(submissionId)) {
              markSubmissionRefreshed(submissionId)
              router.refresh()
            }
          }
          break
        }
        await sleep(1000)
      }
    })()

    return () => {
      cancelled = true
      cleanupCelebration?.()
    }
  }, [problemSlug, router, submissionId, pollingRun])

  if (selectedTestcaseId)
    return (
      <div className="flex h-full flex-col gap-3">
        <Back
          href={buildWorkspaceHref(pathname, searchParams, {
            tab: "submissions",
            submission: submissionId,
          })}
        />
        {problem ? <ResultNotice problem={problem} /> : null}
        <Testcase
          key={`${submissionId}-${selectedTestcaseId}`}
          submissionId={submissionId}
          testcaseId={selectedTestcaseId}
          allowRetry={canRetrySubmission(gradingMode)}
        />
      </div>
    )

  if (!info && problem)
    return (
      <div className="flex flex-col gap-3.5">
        <Back
          href={buildWorkspaceHref(pathname, searchParams, {
            tab: "submissions",
          })}
        />
        <ResultNotice problem={problem} />
      </div>
    )

  if (!info) return <SubmissionSkeleton />

  const totalCount = info.testcases.length
  const passedCount = info.testcases.filter(
    (testcase) => testcase.status === "finished" && testcase.passed === true,
  ).length
  const inProgressCount = info.testcases.filter(
    (testcase) =>
      testcase.status === "pending" || testcase.status === "running",
  ).length
  const outcomes = info.testcases.map(getTestcaseOutcome)
  const wrongCount = outcomes.filter((outcome) => outcome === "wrong").length
  const notGradedCount = outcomes.filter(
    (outcome) => outcome === "not_graded",
  ).length

  const isRunning = inProgressCount > 0
  const allPassed = !isRunning && totalCount > 0 && passedCount === totalCount
  const testcaseUnit = totalCount === 1 ? "testcase" : "testcases"

  const inlineVerificationResult = getInlineVerificationResult(info.testcases)
  const isLiveVerify = isLiveVerifySubmission({
    input: info.submission.input,
    testcases: info.testcases,
  })
  const allowRetry = canRetrySubmission(gradingMode)
  const showTestcasesGrid =
    !isLiveVerify || !inlineVerificationResult || info.testcases.length > 1

  const liveCheckSummary = inlineVerificationResult
    ? inlineVerificationResult.checks.length > 0
      ? `${inlineVerificationResult.checks.filter((check) => check.passed).length}/${inlineVerificationResult.checks.length} ${inlineVerificationResult.checks.length === 1 ? "check" : "checks"}`
      : `${inlineVerificationResult.score}/${inlineVerificationResult.max_score} pts`
    : null

  const verdictSummary =
    liveCheckSummary ?? `${passedCount}/${totalCount} ${testcaseUnit}`

  const verdictMeta = isRunning
    ? {
        title: isLiveVerify
          ? "Running · Verifying environment"
          : `Running · ${passedCount}/${totalCount} ${testcaseUnit} passed`,
        containerClass:
          "border-amber-200/80 bg-amber-50/50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-300",
        icon: <ImSpinner3 className="size-4 shrink-0 animate-spin" />,
      }
    : allPassed
      ? {
          title: `Passed · ${verdictSummary}`,
          containerClass:
            "border-emerald-200/80 bg-emerald-50/50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/25 dark:text-emerald-300",
          icon: <CheckCircle2 className="size-4 shrink-0" />,
        }
      : notGradedCount > 0 && wrongCount === 0
        ? {
            title: `Not graded · ${verdictSummary} passed`,
            containerClass:
              "border-orange-200/80 bg-orange-50/50 text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/25 dark:text-orange-300",
            icon: <AlertTriangle className="size-4 shrink-0" />,
          }
        : {
            title:
              notGradedCount > 0
                ? `Failed · ${verdictSummary} passed · ${notGradedCount} not graded`
                : `Failed · ${verdictSummary}`,
            containerClass:
              "border-red-200/80 bg-red-50/50 text-red-800 dark:border-red-900/70 dark:bg-red-950/25 dark:text-red-300",
            icon: <XCircle className="size-4 shrink-0" />,
          }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Back
          href={buildWorkspaceHref(pathname, searchParams, {
            tab: "submissions",
          })}
        />
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">
            Attempt #{info.submission.attempt}
          </span>
          <span>·</span>
          <span>{moment(info.submission.submittedAt).fromNow()}</span>
        </div>
      </div>

      {problem ? (
        <ResultNotice problem={problem} />
      ) : (
        <div
          data-testid="submission-verdict-bar"
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-semibold",
            verdictMeta.containerClass,
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            {verdictMeta.icon}
            <span>{verdictMeta.title}</span>
            {allPassed && info.submission.attempt === 1 ? (
              <FirstTryBadge size="sm" label="First Try!" />
            ) : null}
          </div>
          <span className="font-geist-mono text-xs">#{info.submission.id}</span>
        </div>
      )}

      {notGradedCount > 0 && !problem ? (
        <NotGradedNotice
          subject={`${notGradedCount} ${notGradedCount === 1 ? "testcase" : "testcases"}`}
          wrongCount={wrongCount}
          nextStep={
            !allowRetry
              ? "Submit your answer again."
              : notGradedCount === 1
                ? "Select Retry to run the ungraded testcase again."
                : "Select Retry to run the ungraded testcases again."
          }
        />
      ) : null}

      {!isLiveVerify ? (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Submitted Command
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Copy submitted command"
              onClick={() => void handleCopyInput(info.submission.input)}
              className="h-7 gap-1.5 px-2.5 text-xs"
            >
              {copiedInput ? (
                <>
                  <Check className="size-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="size-3.5" />
                  <span>Copy</span>
                </>
              )}
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-border bg-muted/60 px-3.5 py-2.5 text-left font-geist-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-foreground sm:text-sm">
            <code>{info.submission.input}</code>
          </pre>
        </div>
      ) : null}

      {isLiveVerify && inlineVerificationResult ? (
        <LiveVerifyResults result={inlineVerificationResult} />
      ) : null}

      {showTestcasesGrid && !problem ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">Testcases</h3>
            {allowRetry && notGradedCount > 0 ? (
              <Button
                data-testid="retry-all-failed-btn"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 border-orange-300 px-2.5 text-xs text-orange-700 hover:bg-orange-50 dark:border-orange-700 dark:text-orange-300 dark:hover:bg-orange-950/30"
                onClick={() => void handleRetryAllFailedTestcases()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry ungraded testcases
              </Button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {info.testcases.map((testcase) => {
              const outcome = getTestcaseOutcome(testcase)
              const isTcPassed = outcome === "passed"
              const isTcWrong = outcome === "wrong"
              const isTcNotGraded = outcome === "not_graded"
              const isTcRunning =
                testcase.status === "pending" || testcase.status === "running"

              const statusLabel =
                testcase.status === "pending"
                  ? "Pending"
                  : testcase.status === "running"
                    ? "Running"
                    : testcase.status === "failed"
                      ? "Not graded"
                      : testcase.status === "cancelled"
                        ? "Cancelled"
                        : testcase.passed
                          ? "Passed"
                          : "Wrong answer"

              const statusId = `testcase-${testcase.id}-status`

              return (
                <div
                  key={testcase.id}
                  className={cn(
                    "group relative flex flex-col justify-between gap-2 rounded-lg border p-3 transition-colors",
                    isTcPassed
                      ? "border-emerald-200/90 bg-emerald-50/40 hover:bg-emerald-50/80 dark:border-emerald-800/70 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/35"
                      : isTcWrong
                        ? "border-red-200/90 bg-red-50/40 hover:bg-red-50/80 dark:border-red-900/70 dark:bg-red-950/20 dark:hover:bg-red-950/35"
                        : isTcNotGraded
                          ? "border-orange-200/90 bg-orange-50/40 hover:bg-orange-50/80 dark:border-orange-800/70 dark:bg-orange-950/20 dark:hover:bg-orange-950/35"
                          : "border-border bg-background/70 hover:bg-accent/50",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    {/* Covers the whole card. Retry sits on top of it. */}
                    <button
                      type="button"
                      aria-describedby={statusId}
                      className="cursor-pointer text-sm font-semibold text-foreground after:absolute after:inset-0 after:rounded-lg focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring"
                      onClick={() => setSelectedTestcaseId(testcase.id)}
                    >
                      Testcase #{testcase.id}
                    </button>
                    <ChevronRight className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span
                      id={statusId}
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs font-medium",
                        isTcPassed
                          ? "text-emerald-700 dark:text-emerald-300"
                          : isTcWrong
                            ? "text-red-700 dark:text-red-300"
                            : isTcNotGraded
                              ? "text-orange-700 dark:text-orange-300"
                              : "text-muted-foreground",
                      )}
                    >
                      {isTcPassed ? (
                        <CheckCircle2 className="size-3.5" />
                      ) : isTcWrong ? (
                        <XCircle className="size-3.5" />
                      ) : isTcNotGraded ? (
                        <AlertTriangle className="size-3.5" />
                      ) : isTcRunning ? (
                        <ImSpinner3 className="size-3.5 animate-spin" />
                      ) : null}
                      <span>{statusLabel}</span>
                    </span>

                    {allowRetry && isTcNotGraded ? (
                      <Button
                        data-testid={`retry-testcase-btn-${testcase.id}`}
                        variant="outline"
                        size="sm"
                        aria-label={`Retry testcase #${testcase.id}`}
                        className="relative z-10 h-6 gap-1 border-orange-300 px-2 text-xs text-orange-700 hover:bg-orange-50 dark:border-orange-700 dark:text-orange-300 dark:hover:bg-orange-950/30"
                        onClick={() => void handleRetryTestcase(testcase.id)}
                      >
                        <RotateCcw className="h-3 w-3" />
                        Retry
                      </Button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function NotGradedNotice({
  subject,
  wrongCount,
  nextStep,
}: {
  subject: string
  /** Testcases that were graded, as a wrong answer. */
  wrongCount: number
  nextStep: string
}) {
  return (
    <div
      role="alert"
      data-testid="not-graded-notice"
      className="rounded-xl border border-orange-200/80 bg-orange-50/50 px-4 py-3 text-sm text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/25 dark:text-orange-300"
    >
      Something went wrong and {subject} couldn&apos;t be graded.{" "}
      {wrongCount > 0
        ? `Your answer is wrong for ${wrongCount} other ${wrongCount === 1 ? "testcase" : "testcases"}.`
        : "This doesn't mean your answer is wrong."}{" "}
      {nextStep}
    </div>
  )
}

function Testcase({
  submissionId,
  testcaseId,
  allowRetry,
}: {
  submissionId: number
  testcaseId: number
  allowRetry: boolean
}) {
  const [info, setInfo] = useState<Awaited<
    ReturnType<typeof getTestcaseInfo>
  > | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const data = await getTestcaseInfo({ submissionId, testcaseId })
      if (!cancelled) {
        setInfo(data)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [testcaseId, submissionId])

  if (!info) return <TestcaseSkeleton />

  if ("notGraded" in info) {
    return (
      <div className="flex h-full flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card/50 px-4 py-3">
          <h1 className="text-base font-semibold text-foreground">
            Testcase #{testcaseId}
          </h1>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300">
            <AlertTriangle className="size-3.5" />
            <span>Not graded</span>
          </span>
        </div>
        <NotGradedNotice
          subject="this testcase"
          wrongCount={info.wrongCount ?? 0}
          nextStep={
            allowRetry
              ? "Go back and select Retry to run this testcase again."
              : "Submit your answer again."
          }
        />
      </div>
    )
  }

  const isArchived = "archived" in info && info.archived === true
  const showExitCode =
    !info.passed || info.expected_exit_code !== undefined || info.exitCode !== 0
  const exitCodeMismatch =
    info.expected_exit_code !== undefined
      ? info.exitCode !== info.expected_exit_code
      : info.exitCode !== 0

  return (
    <div className="flex h-full flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card/50 px-4 py-3">
        <div className="flex items-center gap-2">
          <h1 className="text-base font-semibold text-foreground">
            Testcase #{testcaseId}
          </h1>
          {isArchived ? (
            <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:text-neutral-300">
              Archived
            </span>
          ) : null}
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
            info.passed
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-800/80 dark:bg-red-950/50 dark:text-red-300",
          )}
        >
          {info.passed ? (
            <CheckCircle2 className="size-3.5" />
          ) : (
            <XCircle className="size-3.5" />
          )}
          <span>{info.passed ? "Passed" : "Wrong answer"}</span>
        </span>
      </div>

      {isArchived ? (
        <div
          data-testid="archived-testcase-notice"
          className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-xs text-neutral-700 dark:text-neutral-300"
        >
          This testcase is from an earlier version of the problem. Only your
          recorded result is shown.
        </div>
      ) : null}

      {"verificationResult" in info && info.verificationResult ? (
        <LiveVerifyResults result={info.verificationResult} />
      ) : null}

      {showExitCode ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
          <div className="text-sm font-semibold text-foreground">Exit Code</div>
          <div className="flex flex-wrap items-center gap-4 font-geist-mono text-xs sm:text-sm">
            {info.expected_exit_code !== undefined ? (
              <div className="flex items-center gap-2">
                <span className="font-sans text-xs font-medium text-muted-foreground">
                  Expected:
                </span>
                <span className="rounded-md border border-border bg-muted px-2 py-0.5">
                  {info.expected_exit_code}
                </span>
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <span className="font-sans text-xs font-medium text-muted-foreground">
                Actual:
              </span>
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5",
                  exitCodeMismatch
                    ? "border-red-200 bg-red-100 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
                    : "border-border bg-muted",
                )}
              >
                {info.exitCode}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {info.expected_stderr === undefined && info.stderr.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-xl border border-red-300/80 bg-card/50 p-4 shadow-xs dark:border-red-900/70">
          <div className="text-sm font-semibold text-red-700 dark:text-red-300">
            Stderr
          </div>
          <pre className="overflow-x-auto rounded-lg bg-red-50 p-3 font-geist-mono text-xs whitespace-pre text-red-700 sm:text-sm dark:bg-red-950/40 dark:text-red-300">
            {info.stderr}
          </pre>
        </div>
      ) : null}

      {isArchived &&
      info.expected_stdout === undefined &&
      info.stdout.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
          <div className="text-sm font-semibold text-foreground">Stdout</div>
          <pre className="overflow-x-auto rounded-lg border border-border bg-muted/60 p-3 font-geist-mono text-xs whitespace-pre text-foreground sm:text-sm">
            {info.stdout}
          </pre>
        </div>
      ) : null}

      {info.expected_stdout !== undefined ? (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
          <div className="text-sm font-semibold text-foreground">Stdout</div>
          <Diff expected={info.expected_stdout} actual={info.stdout} />
        </div>
      ) : null}

      {info.expected_stderr !== undefined ? (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
          <div className="text-sm font-semibold text-foreground">Stderr</div>
          <Diff expected={info.expected_stderr} actual={info.stderr} />
        </div>
      ) : null}

      {info.expected_fs !== undefined ? (
        <FsDiff expected={info.expected_fs} actual={info.fs ?? {}} />
      ) : null}

      {isArchived &&
      info.expected_fs === undefined &&
      info.fs &&
      Object.keys(info.fs).length > 0 ? (
        <ArchivedFs fs={info.fs} />
      ) : null}
    </div>
  )
}

function ArchivedFs({ fs }: { fs: Record<string, string> }) {
  const paths = Object.keys(fs).sort()
  return (
    <div
      data-testid="archived-fs-card"
      className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/50 p-4 shadow-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-foreground">File System</div>
        <span className="font-geist-mono text-xs text-muted-foreground">
          {paths.length} {paths.length === 1 ? "file" : "files"}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {paths.map((filePath) => {
          const content = fs[filePath] ?? ""
          return (
            <div
              key={filePath}
              className="overflow-hidden rounded-lg border border-border bg-background/70"
            >
              <div className="border-b border-border bg-muted/60 px-3 py-1.5 font-geist-mono text-xs font-medium text-foreground">
                {filePath}
              </div>
              {content.length > 0 ? (
                <pre className="overflow-x-auto p-3 font-geist-mono text-xs whitespace-pre text-foreground sm:text-sm">
                  {content}
                </pre>
              ) : (
                <div className="px-3 py-2 text-xs text-muted-foreground italic">
                  (empty file)
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Diff({ expected, actual }: { expected: string; actual: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <div className="min-w-0">
        <div className="text-xs font-medium text-muted-foreground">
          Expected
        </div>
        <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border bg-muted/60 p-2.5 font-geist-mono text-xs whitespace-pre sm:text-sm">
          {expected}
        </pre>
      </div>
      <div className="min-w-0">
        <div className="text-xs font-medium text-muted-foreground">Actual</div>
        <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border bg-muted/60 p-2.5 font-geist-mono text-xs whitespace-pre sm:text-sm">
          {actual}
        </pre>
      </div>
    </div>
  )
}

function SubmissionSkeleton() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <Back
          href={buildWorkspaceHref(pathname, searchParams, {
            tab: "submissions",
          })}
        />
        <div className="h-4 w-28 animate-pulse rounded bg-muted" />
      </div>
      <div className="h-11 animate-pulse rounded-xl border border-border bg-muted/50" />
      <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
        <div className="text-sm font-semibold text-foreground">
          Submitted Command
        </div>
        <div className="h-10 animate-pulse rounded-lg bg-muted" />
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card/50 p-4 shadow-xs">
        <div className="text-sm font-semibold text-foreground">Testcases</div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="h-16 animate-pulse rounded-lg bg-muted" />
          <div className="h-16 animate-pulse rounded-lg bg-muted" />
        </div>
      </div>
    </div>
  )
}

function TestcaseSkeleton() {
  return (
    <div className="flex h-full flex-col gap-3.5">
      <div className="flex items-center justify-between rounded-xl border border-border bg-card/50 px-4 py-3">
        <h1 className="text-base font-semibold">Loading Testcase...</h1>
        <div className="h-5 w-16 animate-pulse rounded-full bg-muted" />
      </div>
    </div>
  )
}
