"use client"

import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Terminal as TerminalIcon,
  XCircle,
} from "lucide-react"
import moment from "moment"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type { GradingMode } from "@easyshell/problems/schema"

import { FirstTryBadge } from "@/components/first-try-badge"
import { Button } from "@/components/ui/button"
import { loadWithRetry } from "@/lib/client/load-with-retry"
import {
  applyLoadMoreFailure,
  applyLoadMoreSuccess,
  beginLoadMore,
  createInitialPaginationState,
  getPaginationKey,
  mergeDisplayedSubmissions,
  reconcilePaginationState,
  type PastSubmissionsPaginationState,
} from "@/lib/client/past-submissions-pagination"
import { loadPageData } from "@/lib/client/refresh-page"
import { recoverResult, type ResultProblem } from "@/lib/client/result-problem"
import { formatSubmissionCommandPreview } from "@/lib/client/submission-display"
import { buildWorkspaceHref } from "@/lib/problem-navigation"
import { getMoreUserSubmissions } from "@/lib/server/actions/get-user-submissions"
import type { getUserSubmissions } from "@/lib/server/queries"
import { cn, sleep } from "@/lib/utils"

import { ResultNotice } from "./result-notice"

export function PastSubmissions({
  problemId,
  problemSlug,
  pastSubmissions,
  gradingMode = "script",
}: {
  problemId: number
  problemSlug: string
  pastSubmissions: Awaited<ReturnType<typeof getUserSubmissions>>
  gradingMode?: GradingMode
}) {
  const searchParams = useSearchParams()
  const activeKey = getPaginationKey(problemId, pastSubmissions.totalCount)
  const mountedRef = useRef(true)
  const activeKeyRef = useRef(activeKey)
  const generationRef = useRef(0)

  const [paginationState, setPaginationState] =
    useState<PastSubmissionsPaginationState>(() =>
      createInitialPaginationState(activeKey, 0),
    )

  const effectivePagination = reconcilePaginationState(
    paginationState,
    activeKey,
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    activeKeyRef.current = activeKey
    generationRef.current += 1
    const nextGeneration = generationRef.current
    setPaginationState(createInitialPaginationState(activeKey, nextGeneration))
    return () => {
      generationRef.current += 1
    }
  }, [activeKey])

  const [problem, setProblem] = useState<ResultProblem | null>(null)
  const runningSubmissionId = pastSubmissions.submissions.find(
    (submission) => submission.status === "running",
  )?.id

  useEffect(() => {
    setProblem(null)
    if (runningSubmissionId === undefined) return
    let cancelled = false

    void (async () => {
      try {
        await sleep(1000)
        while (!cancelled) {
          await loadWithRetry(loadPageData, () => cancelled)
          await sleep(1000)
        }
      } catch (error) {
        if (cancelled) return
        const newProblem = await recoverResult(error, runningSubmissionId)
        if (!cancelled) setProblem(newProblem)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [runningSubmissionId])

  const allSubmissions = useMemo(
    () =>
      mergeDisplayedSubmissions(
        pastSubmissions.submissions,
        effectivePagination.extraSubmissions,
      ),
    [pastSubmissions.submissions, effectivePagination.extraSubmissions],
  )

  const totalAttempts = Math.max(
    pastSubmissions.totalCount,
    allSubmissions.length,
  )
  const hasMore =
    !effectivePagination.exhausted &&
    (effectivePagination.extraSubmissions.length === 0
      ? pastSubmissions.hasMore
      : allSubmissions.length < totalAttempts)

  async function handleLoadMore() {
    if (effectivePagination.isLoadingMore) return
    const requestGeneration = generationRef.current
    const requestKey = activeKey
    const requestOffset = allSubmissions.length

    setPaginationState((prev) => {
      const started = beginLoadMore(prev, requestKey)
      return started ? started.state : prev
    })

    try {
      const nextPage = await getMoreUserSubmissions({
        problemId,
        offset: requestOffset,
      })
      if (!mountedRef.current || generationRef.current !== requestGeneration) {
        return
      }
      setPaginationState((prev) =>
        applyLoadMoreSuccess(
          prev,
          activeKeyRef.current,
          requestGeneration,
          nextPage,
        ),
      )
    } catch {
      if (!mountedRef.current || generationRef.current !== requestGeneration) {
        return
      }
      setPaginationState(
        (prev) =>
          applyLoadMoreFailure(prev, activeKeyRef.current, requestGeneration)
            .state,
      )
      toast.error("Failed to load older submissions")
    }
  }

  if (allSubmissions.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/30 px-6 py-10 text-center">
        <div className="flex size-10 items-center justify-center rounded-full border border-border bg-muted/60 text-muted-foreground">
          {gradingMode === "live_verify" ? (
            <TerminalIcon className="size-5" />
          ) : (
            <ClipboardList className="size-5" />
          )}
        </div>
        <p className="mt-3 text-sm font-semibold text-foreground">
          No submissions yet
        </p>
        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
          {gradingMode === "live_verify"
            ? "Complete the task in the live terminal and click Submit & Evaluate to run live checks and record your first submission."
            : "Run a shell command in the prompt above to grade it against the testcases."}
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2.5">
      {problem ? <ResultNotice problem={problem} /> : null}
      <div className="flex items-center justify-between px-0.5">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Past Submissions
        </h3>
        <span className="font-geist-mono text-xs text-muted-foreground">
          {totalAttempts > allSubmissions.length
            ? `Showing ${allSubmissions.length} of ${totalAttempts} attempts`
            : `${totalAttempts} ${totalAttempts === 1 ? "attempt" : "attempts"}`}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {allSubmissions.map((submission) => {
          const preview = formatSubmissionCommandPreview(submission.input)
          const hasScoreSummary =
            submission.score !== null && submission.maxScore !== null
          const hasTestcaseSummary = submission.totalCount > 0

          const statusMeta =
            submission.status === "passed"
              ? {
                  label: "Passed",
                  pillClass:
                    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300",
                  icon: <CheckCircle2 className="size-3" />,
                }
              : submission.status === "failed"
                ? {
                    label: "Failed",
                    pillClass:
                      "border-red-200 bg-red-50 text-red-700 dark:border-red-800/80 dark:bg-red-950/50 dark:text-red-300",
                    icon: <XCircle className="size-3" />,
                  }
                : submission.status === "not_graded"
                  ? {
                      label: "Not graded",
                      pillClass:
                        "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300",
                      icon: <AlertTriangle className="size-3" />,
                    }
                  : {
                      label: "Running",
                      pillClass:
                        "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-300",
                      icon: <ImSpinner3 className="size-3 animate-spin" />,
                    }

          return (
            <Link
              prefetch={true}
              key={submission.id}
              href={buildWorkspaceHref(
                `/problems/${problemSlug}`,
                searchParams,
                {
                  tab: "submissions",
                  submission: submission.id,
                },
              )}
              className="group flex flex-col gap-1.5 rounded-lg border border-border bg-card/50 px-3.5 py-2.5 transition-colors hover:border-foreground/20 hover:bg-accent/40"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    Attempt #{submission.attemptNumber}
                  </span>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      statusMeta.pillClass,
                    )}
                  >
                    {statusMeta.icon}
                    <span>{statusMeta.label}</span>
                  </span>
                  {submission.attemptNumber === 1 &&
                  submission.status === "passed" ? (
                    <FirstTryBadge size="xs" label="First Try!" />
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <span>{moment(submission.submittedAt).fromNow()}</span>
                  <ChevronRight className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                </div>
              </div>

              {preview || hasScoreSummary || hasTestcaseSummary ? (
                <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  {preview ? (
                    <code className="min-w-0 truncate font-geist-mono text-[11px] text-muted-foreground">
                      {preview}
                    </code>
                  ) : hasScoreSummary ? (
                    <span className="font-geist-mono text-[11px] text-muted-foreground">
                      Score: {submission.score} / {submission.maxScore} pts
                    </span>
                  ) : (
                    <span />
                  )}

                  {hasScoreSummary && preview ? (
                    <span className="shrink-0 font-geist-mono text-[11px] text-muted-foreground">
                      {submission.score}/{submission.maxScore} pts
                    </span>
                  ) : !hasScoreSummary && hasTestcaseSummary ? (
                    <span className="shrink-0 font-geist-mono text-[11px] text-muted-foreground">
                      {submission.passedCount}/{submission.totalCount} passed
                      {submission.status !== "running" &&
                      submission.notGradedCount > 0
                        ? ` · ${submission.notGradedCount} not graded`
                        : null}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </Link>
          )
        })}
      </div>

      {hasMore ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={effectivePagination.isLoadingMore}
          onClick={() => void handleLoadMore()}
          className="mt-1 w-full gap-1.5 text-xs"
        >
          {effectivePagination.isLoadingMore ? (
            <>
              <ImSpinner3 className="size-3 animate-spin" />
              <span>Loading older submissions…</span>
            </>
          ) : (
            <span>Load older submissions</span>
          )}
        </Button>
      ) : null}
    </div>
  )
}
