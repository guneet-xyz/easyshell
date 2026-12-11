"use client"

import { Bug } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  getDiagnosticContext,
  getOrCreateCorrelationId,
  getRecentDiagnosticErrors,
  inferProblemSlugFromPath,
  parseSubmissionIdFromSearch,
} from "@/lib/client/diagnostics"
import { trackEvent } from "@/lib/client/telemetry"
import { buildGitHubBugReportUrl } from "@/lib/github-bug-report"
import { cn } from "@/lib/utils"

export function ReportBugButton({
  problemSlug,
  terminalSessionId,
  lastSubmissionId,
  variant = "navbar",
  className,
}: {
  problemSlug?: string | null
  terminalSessionId?: number | null
  lastSubmissionId?: number | null
  variant?: "navbar" | "footer" | "terminal" | "drawer"
  className?: string
}) {
  function handleClick() {
    if (typeof window === "undefined") return

    const correlationId = getOrCreateCorrelationId()
    const ctx = getDiagnosticContext()
    const pathname = window.location.pathname || "/"
    const search = window.location.search || ""
    const pageUrl = `${pathname}${search}`

    const resolvedProblemSlug =
      problemSlug ?? ctx.problemSlug ?? inferProblemSlugFromPath(pathname)
    const resolvedSessionId = terminalSessionId ?? ctx.terminalSessionId ?? null
    const resolvedSubmissionId =
      lastSubmissionId ??
      parseSubmissionIdFromSearch(search) ??
      ctx.lastSubmissionId ??
      null

    const recentErrors = getRecentDiagnosticErrors()
    const lastError = recentErrors[recentErrors.length - 1]?.message ?? null

    trackEvent("bug_report.open", {
      route: pathname,
      problemSlug: resolvedProblemSlug,
      properties: {
        correlationId,
        ...(resolvedSessionId !== null
          ? { terminalSessionId: resolvedSessionId }
          : {}),
        ...(resolvedSubmissionId !== null
          ? { lastSubmissionId: resolvedSubmissionId }
          : {}),
        recentErrorCount: recentErrors.length,
        ...(lastError ? { lastError } : {}),
      },
    })

    const url = buildGitHubBugReportUrl({
      correlationId,
      pageUrl,
      problemSlug: resolvedProblemSlug,
      terminalSessionId: resolvedSessionId,
      lastSubmissionId: resolvedSubmissionId,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      userAgent:
        typeof navigator !== "undefined" ? navigator.userAgent : undefined,
    })

    window.open(url, "_blank", "noopener,noreferrer")
  }

  if (variant === "terminal") {
    return (
      <Button
        type="button"
        data-testid="terminal-report-bug-btn"
        size="sm"
        variant="secondary"
        onClick={handleClick}
        className={cn(
          "h-7 gap-1.5 border border-neutral-700 bg-neutral-900 px-2.5 text-xs text-neutral-300 hover:bg-neutral-800 hover:text-white",
          className,
        )}
      >
        <Bug className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Report a Bug</span>
      </Button>
    )
  }

  if (variant === "footer") {
    return (
      <button
        type="button"
        data-testid="footer-report-bug-btn"
        onClick={handleClick}
        className={cn(
          "inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-neutral-900 dark:hover:text-neutral-100",
          className,
        )}
      >
        <Bug className="size-3.5" />
        <span>Report a Bug</span>
      </button>
    )
  }

  if (variant === "drawer") {
    return (
      <Button
        type="button"
        variant="outline"
        onClick={handleClick}
        className={cn("w-full gap-2", className)}
      >
        <Bug className="size-4" />
        <span>Report a Bug</span>
      </Button>
    )
  }

  return (
    <Button
      type="button"
      data-testid="navbar-report-bug-btn"
      variant="ghost"
      size="sm"
      onClick={handleClick}
      className={cn(
        "h-8 gap-1.5 px-2.5 text-xs font-medium text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white",
        className,
      )}
    >
      <Bug className="size-3.5" />
      <span className="hidden lg:inline">Report a Bug</span>
    </Button>
  )
}
