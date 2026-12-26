"use client"

import { Bug, ExternalLink } from "lucide-react"
import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  getDiagnosticContext,
  getOrCreateCorrelationId,
  getRecentDiagnosticErrors,
  inferProblemSlugFromPath,
  parseSubmissionIdFromSearch,
} from "@/lib/client/diagnostics"
import { trackEvent } from "@/lib/client/telemetry"
import {
  BUG_REPORT_CATEGORIES,
  buildGitHubBugReportUrl,
  summarizeBrowser,
  type BugReportCategory,
} from "@/lib/github-bug-report"
import { cn } from "@/lib/utils"

interface CapturedContext {
  correlationId: string
  pathname: string
  pageUrl: string
  problemSlug: string | null
  terminalSessionId: number | null
  lastSubmissionId: number | null
  viewport: { width: number; height: number }
  userAgent: string
  browserLabel: string | null
}

function inferDefaultCategory(
  variant: "navbar" | "footer" | "terminal" | "drawer",
  pathname: string,
): BugReportCategory {
  if (variant === "terminal") return "terminal"
  if (pathname.startsWith("/exams")) return "exam"
  return "terminal"
}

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
  const [open, setOpen] = useState(false)
  const [context, setContext] = useState<CapturedContext | null>(null)
  const [category, setCategory] = useState<BugReportCategory>("terminal")
  const [summary, setSummary] = useState("")
  const [description, setDescription] = useState("")
  const [expectedBehavior, setExpectedBehavior] = useState("")
  const [validationError, setValidationError] = useState<string | null>(null)

  function handleOpen() {
    if (typeof window === "undefined") return

    const correlationId = getOrCreateCorrelationId()
    const ctx = getDiagnosticContext()
    const pathname = window.location.pathname || "/"
    const search = window.location.search || ""
    const pageUrl = `${pathname}${search}`
    const userAgent =
      typeof navigator !== "undefined" ? navigator.userAgent : ""

    const resolvedProblemSlug =
      problemSlug ?? ctx.problemSlug ?? inferProblemSlugFromPath(pathname)
    const resolvedSessionId = terminalSessionId ?? ctx.terminalSessionId ?? null
    const resolvedSubmissionId =
      lastSubmissionId ??
      parseSubmissionIdFromSearch(search) ??
      ctx.lastSubmissionId ??
      null

    setContext({
      correlationId,
      pathname,
      pageUrl,
      problemSlug: resolvedProblemSlug,
      terminalSessionId: resolvedSessionId,
      lastSubmissionId: resolvedSubmissionId,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
      },
      userAgent,
      browserLabel: summarizeBrowser(userAgent),
    })
    setCategory(inferDefaultCategory(variant, pathname))
    setValidationError(null)
    setOpen(true)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (typeof window === "undefined" || !context) return

    const trimmedDescription = description.trim()
    if (trimmedDescription.length < 5) {
      setValidationError(
        "Please briefly describe what happened before creating the issue.",
      )
      return
    }

    const recentErrors = getRecentDiagnosticErrors()
    const lastError = recentErrors[recentErrors.length - 1]?.message ?? null

    trackEvent("bug_report.open", {
      route: context.pathname,
      problemSlug: context.problemSlug,
      properties: {
        correlationId: context.correlationId,
        category,
        ...(context.terminalSessionId !== null
          ? { terminalSessionId: context.terminalSessionId }
          : {}),
        ...(context.lastSubmissionId !== null
          ? { lastSubmissionId: context.lastSubmissionId }
          : {}),
        recentErrorCount: recentErrors.length,
        ...(lastError ? { lastError } : {}),
      },
    })

    const url = buildGitHubBugReportUrl({
      correlationId: context.correlationId,
      pageUrl: context.pageUrl,
      category,
      title: summary.trim() || null,
      description: trimmedDescription,
      expectedBehavior: expectedBehavior.trim() || null,
      problemSlug: context.problemSlug,
      terminalSessionId: context.terminalSessionId,
      lastSubmissionId: context.lastSubmissionId,
      viewport: context.viewport,
      userAgent: context.userAgent,
    })

    window.open(url, "_blank", "noopener,noreferrer")

    setSummary("")
    setDescription("")
    setExpectedBehavior("")
    setValidationError(null)
    setOpen(false)
  }

  const trigger =
    variant === "terminal" ? (
      <Button
        type="button"
        data-testid="terminal-report-bug-btn"
        size="sm"
        variant="secondary"
        onClick={handleOpen}
        className={cn(
          "h-7 gap-1.5 border border-neutral-300 bg-white px-2.5 text-xs text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white",
          className,
        )}
      >
        <Bug className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Report a Bug</span>
      </Button>
    ) : variant === "footer" ? (
      <button
        type="button"
        data-testid="footer-report-bug-btn"
        onClick={handleOpen}
        className={cn(
          "inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-neutral-900 dark:hover:text-neutral-100",
          className,
        )}
      >
        <Bug className="size-3.5" />
        <span>Report a Bug</span>
      </button>
    ) : variant === "drawer" ? (
      <Button
        type="button"
        variant="outline"
        onClick={handleOpen}
        className={cn(
          "h-10 w-full gap-2 rounded-md border-neutral-200/80 dark:border-neutral-800",
          className,
        )}
      >
        <Bug className="size-4" aria-hidden="true" />
        <span>Report a Bug</span>
      </Button>
    ) : (
      <Button
        type="button"
        data-testid="navbar-report-bug-btn"
        variant="ghost"
        size="sm"
        aria-label="Report a Bug"
        title="Report a Bug"
        onClick={handleOpen}
        className={cn(
          "h-8 w-8 gap-1.5 rounded-md px-0 text-sm font-medium text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 xl:w-auto xl:px-2.5 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white",
          className,
        )}
      >
        <Bug className="size-4 shrink-0" aria-hidden="true" />
        <span className="hidden xl:inline">Report a Bug</span>
      </Button>
    )

  return (
    <>
      {trigger}
      {summary || description || expectedBehavior ? (
        <span hidden data-unsent-draft />
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bug className="size-4" />
              Report a Bug
            </DialogTitle>
            <DialogDescription>
              Fill in the details below and we&apos;ll pre-fill a GitHub Issue
              with your diagnostic ID so you can submit it in one click.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">
                What kind of bug is this?
              </label>
              <div
                className="grid grid-cols-2 gap-2"
                role="radiogroup"
                aria-label="Bug category"
              >
                {BUG_REPORT_CATEGORIES.map((option) => {
                  const selected = category === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setCategory(option.value)}
                      className={cn(
                        "cursor-pointer rounded-md border px-3 py-2 text-left transition-colors",
                        selected
                          ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                          : "border-border text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      <div className="text-xs font-medium text-current">
                        {option.label}
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                        {option.description}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bug-report-summary"
                className="text-sm font-medium"
              >
                Short summary{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </label>
              <Input
                id="bug-report-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                maxLength={110}
                placeholder={
                  context?.problemSlug
                    ? `e.g. Terminal freezes after reset on ${context.problemSlug}`
                    : "e.g. Terminal freezes after clicking Reset Sandbox"
                }
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bug-report-description"
                className="text-sm font-medium"
              >
                What happened?
              </label>
              <Textarea
                id="bug-report-description"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value)
                  if (validationError) setValidationError(null)
                }}
                rows={4}
                maxLength={1500}
                required
                placeholder="Describe what went wrong and the steps to reproduce..."
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="bug-report-expected"
                className="text-sm font-medium"
              >
                Expected behavior{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </label>
              <Textarea
                id="bug-report-expected"
                value={expectedBehavior}
                onChange={(e) => setExpectedBehavior(e.target.value)}
                rows={2}
                maxLength={800}
                placeholder="What did you expect to happen instead?"
              />
            </div>

            {context && (
              <div className="space-y-1 rounded-md border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                <div className="font-medium text-foreground">
                  Auto-attached context
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
                  <span>ID: {context.correlationId}</span>
                  {context.problemSlug && (
                    <span>Problem: {context.problemSlug}</span>
                  )}
                  {context.terminalSessionId !== null && (
                    <span>Session: #{context.terminalSessionId}</span>
                  )}
                  {context.lastSubmissionId !== null && (
                    <span>Submission: #{context.lastSubmissionId}</span>
                  )}
                  <span>
                    Viewport: {context.viewport.width}x{context.viewport.height}
                  </span>
                  {context.browserLabel && (
                    <span>Browser: {context.browserLabel}</span>
                  )}
                </div>
              </div>
            )}

            {validationError && (
              <p className="text-xs text-destructive">{validationError}</p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="gap-1.5">
                <span>Create GitHub Issue</span>
                <ExternalLink className="size-3.5" />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
