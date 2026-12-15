"use client"

import { CheckCircle2, ExternalLink, XCircle } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"

import type { LiveVerifyResult } from "@easyshell/problems/schema"

import { buildWorkspaceHref } from "@/lib/problem-navigation"
import { cn } from "@/lib/utils"

export function LiveVerifyResults({
  result,
  submissionId,
  problemSlug,
  className,
}: {
  result: LiveVerifyResult
  submissionId?: number
  problemSlug?: string
  className?: string
}) {
  const searchParams = useSearchParams()
  const safeMax = result.max_score > 0 ? result.max_score : 1
  const pct = Math.max(
    0,
    Math.min(100, Math.round((result.score / safeMax) * 100)),
  )

  return (
    <div
      data-testid="live-verify-results"
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-4 shadow-xs dark:bg-neutral-900",
        result.passed
          ? "border-emerald-300/80 bg-emerald-50/40 dark:border-emerald-800/80 dark:bg-emerald-950/20"
          : "border-red-300/80 bg-red-50/30 dark:border-red-900/70 dark:bg-red-950/20",
        className,
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {result.passed ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <XCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
          )}
          <span
            className={cn(
              "text-sm font-semibold",
              result.passed
                ? "text-emerald-700 dark:text-emerald-300"
                : "text-red-700 dark:text-red-300",
            )}
          >
            {result.passed ? "Environment Passed" : "Checks Incomplete"}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-geist-mono font-semibold text-foreground">
            {result.score} / {result.max_score} ({pct}%)
          </span>
          {submissionId && problemSlug ? (
            <Link
              href={buildWorkspaceHref(
                `/problems/${problemSlug}`,
                searchParams,
                {
                  tab: "submissions",
                  submission: submissionId,
                },
              )}
              className="inline-flex items-center gap-1 text-neutral-600 underline underline-offset-2 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-neutral-100"
            >
              <span>Submission #{submissionId}</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
          ) : null}
        </div>
      </div>

      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 w-full shrink-0 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      >
        <div
          className={cn(
            "h-full rounded-full transition-all duration-300",
            result.passed
              ? "bg-emerald-500"
              : pct > 0
                ? "bg-amber-500"
                : "bg-red-500",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>

      {result.checks.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {result.checks.map((check, idx) => (
            <li
              key={`${check.name}-${idx}`}
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm",
                check.passed
                  ? "border-emerald-200/80 bg-white/80 dark:border-emerald-900/60 dark:bg-neutral-950/60"
                  : "border-red-200/80 bg-white/80 dark:border-red-900/60 dark:bg-neutral-950/60",
              )}
            >
              <span
                aria-label={check.passed ? "passed" : "failed"}
                className={cn(
                  "mt-0.5 shrink-0 font-bold",
                  check.passed
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-red-700 dark:text-red-300",
                )}
              >
                {check.passed ? "✓" : "✗"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-neutral-900 dark:text-neutral-100">
                    {check.name}
                  </span>
                  {check.weight !== undefined ? (
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-geist-mono text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      {check.weight} pt{check.weight === 1 ? "" : "s"}
                    </span>
                  ) : null}
                </div>
                {check.message ? (
                  <p className="mt-1 font-geist-mono text-xs whitespace-pre-wrap text-neutral-600 dark:text-neutral-400">
                    {check.message}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
