"use client"

import {
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Terminal as TerminalIcon,
  XCircle,
} from "lucide-react"
import moment from "moment"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type { GradingMode } from "@easyshell/problems/schema"

import { Button } from "@/components/ui/button"
import { getMoreUserSubmissions } from "@/lib/server/actions/get-user-submissions"
import type {
  getUserSubmissions,
  UserSubmissionSummary,
} from "@/lib/server/queries"
import { cn } from "@/lib/utils"

function formatCommandPreview(input: string): string {
  return input.replace(/\s+/g, " ").trim()
}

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
  const router = useRouter()
  const [extraSubmissions, setExtraSubmissions] = useState<
    UserSubmissionSummary[]
  >([])
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [exhausted, setExhausted] = useState(false)

  useEffect(() => {
    setExtraSubmissions([])
    setExhausted(false)
  }, [problemId])

  useEffect(() => {
    const hasRunningSubmission = pastSubmissions.submissions.some(
      (submission) => submission.status === "running",
    )
    if (!hasRunningSubmission) return

    const interval = setInterval(() => {
      router.refresh()
    }, 1000)

    return () => {
      clearInterval(interval)
    }
  }, [pastSubmissions.submissions, router])

  const allSubmissions = useMemo(() => {
    if (extraSubmissions.length === 0) return pastSubmissions.submissions
    const seen = new Set(pastSubmissions.submissions.map((s) => s.id))
    return [
      ...pastSubmissions.submissions,
      ...extraSubmissions.filter((s) => !seen.has(s.id)),
    ]
  }, [pastSubmissions.submissions, extraSubmissions])

  const totalAttempts = Math.max(
    pastSubmissions.totalCount,
    allSubmissions.length,
  )
  const hasMore =
    !exhausted &&
    (extraSubmissions.length === 0
      ? pastSubmissions.hasMore
      : allSubmissions.length < totalAttempts)

  async function handleLoadMore() {
    if (isLoadingMore) return
    setIsLoadingMore(true)
    try {
      const nextPage = await getMoreUserSubmissions({
        problemId,
        offset: allSubmissions.length,
      })
      if (nextPage.submissions.length === 0) {
        setExhausted(true)
        return
      }
      setExtraSubmissions((prev) => {
        const seen = new Set(prev.map((s) => s.id))
        return [...prev, ...nextPage.submissions.filter((s) => !seen.has(s.id))]
      })
      if (!nextPage.hasMore) {
        setExhausted(true)
      }
    } catch {
      toast.error("Failed to load older submissions")
    } finally {
      setIsLoadingMore(false)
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
            ? "Complete the task in the live terminal and click Evaluate Environment to record your first verification."
            : "Run a shell command in the prompt above to grade it against the testcases."}
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2.5">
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
          const preview =
            gradingMode === "script" && submission.input
              ? formatCommandPreview(submission.input)
              : null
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
              href={`/problems/${problemSlug}?tab=submissions&submission=${submission.id}`}
              className="group flex flex-col gap-1.5 rounded-lg border border-border bg-card/50 px-3.5 py-2.5 transition-colors hover:border-foreground/20 hover:bg-accent/40"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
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
          disabled={isLoadingMore}
          onClick={() => void handleLoadMore()}
          className="mt-1 w-full gap-1.5 text-xs"
        >
          {isLoadingMore ? (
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
