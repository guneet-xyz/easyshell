"use client"

import { Bug, ChevronDown, ChevronRight } from "lucide-react"
import { useCallback, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import {
  BUG_REPORT_CATEGORIES,
  BUG_REPORT_CATEGORY_LABELS,
  MAX_BUG_DESCRIPTION_LENGTH,
  MIN_BUG_DESCRIPTION_LENGTH,
  type BugReportCategory,
  type DiagnosticBreadcrumb,
} from "@/lib/bug-reports"
import {
  collectClientMetadata,
  getDiagnosticBreadcrumbs,
  getDiagnosticContext,
  getReplaySnapshotMeta,
} from "@/lib/client/diagnostics"
import { cn } from "@/lib/utils"

interface DiagnosticsPreviewState {
  pageUrl: string
  problemSlug: string | null
  terminalSessionId: number | null
  breadcrumbs: DiagnosticBreadcrumb[]
  replaySnapshot: string | null
  replayEventCount: number
  replayByteSize: number
}

function formatKiB(bytes: number): string {
  if (bytes <= 0) return "0 KiB"
  return `${(bytes / 1024).toFixed(1)} KiB`
}

function inferProblemSlugFromPath(pathname: string): string | null {
  const match = /^\/problems\/([^/?#]+)/.exec(pathname)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

export function ReportBugDialog({
  defaultCategory = "other",
  problemSlug,
  terminalSessionId,
  variant = "navbar",
  className,
}: {
  defaultCategory?: BugReportCategory
  problemSlug?: string | null
  terminalSessionId?: number | null
  variant?: "navbar" | "toolbar" | "footer" | "drawer"
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<BugReportCategory>(defaultCategory)
  const [description, setDescription] = useState("")
  const [attachDiagnostics, setAttachDiagnostics] = useState(true)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [preview, setPreview] = useState<DiagnosticsPreviewState | null>(null)

  const captureDiagnosticsPreview = useCallback(() => {
    const ctx = getDiagnosticContext()
    const currentUrl =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/"
    const resolvedProblemSlug =
      problemSlug ??
      ctx.problemSlug ??
      (typeof window !== "undefined"
        ? inferProblemSlugFromPath(window.location.pathname)
        : null)
    const resolvedSessionId = terminalSessionId ?? ctx.terminalSessionId ?? null
    const breadcrumbs = getDiagnosticBreadcrumbs()
    const replay = getReplaySnapshotMeta()

    setPreview({
      pageUrl: currentUrl,
      problemSlug: resolvedProblemSlug,
      terminalSessionId: resolvedSessionId,
      breadcrumbs,
      replaySnapshot: replay.snapshot,
      replayEventCount: replay.eventCount,
      replayByteSize: replay.byteSize,
    })
  }, [problemSlug, terminalSessionId])

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (nextOpen) {
      setCategory(defaultCategory)
      setPreviewOpen(false)
      captureDiagnosticsPreview()
    }
  }

  const trimmedDescription = description.trim()
  const canSubmit =
    !submitting &&
    trimmedDescription.length >= MIN_BUG_DESCRIPTION_LENGTH &&
    trimmedDescription.length <= MAX_BUG_DESCRIPTION_LENGTH

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canSubmit) return

    setSubmitting(true)
    try {
      const currentPreview = preview
      const pageUrl =
        currentPreview?.pageUrl ??
        (typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/")
      const metadata = collectClientMetadata()

      const resp = await fetch("/api/bug-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          description: trimmedDescription,
          pageUrl: pageUrl.slice(0, 512),
          problemSlug: currentPreview?.problemSlug ?? problemSlug ?? null,
          terminalSessionId:
            currentPreview?.terminalSessionId ?? terminalSessionId ?? null,
          metadata,
          breadcrumbs: attachDiagnostics
            ? (currentPreview?.breadcrumbs ?? [])
            : [],
          replayEvents: attachDiagnostics
            ? (currentPreview?.replaySnapshot ?? null)
            : null,
        }),
      })

      const body = (await resp.json().catch(() => ({}))) as {
        id?: number
        error?: string
      }

      if (!resp.ok) {
        toast.error("Could not submit bug report", {
          description:
            body.error ?? `Request failed with status ${resp.status}.`,
        })
        return
      }

      toast.success(
        body.id ? `Bug report #${body.id} submitted` : "Bug report submitted",
        {
          description: "Thanks for helping improve easyshell.",
        },
      )
      setDescription("")
      setOpen(false)
    } catch {
      toast.error("Could not submit bug report", {
        description: "Network error — please try again.",
      })
    } finally {
      setSubmitting(false)
    }
  }

  const triggerNode = (() => {
    if (variant === "toolbar") {
      return (
        <Button
          type="button"
          data-testid="terminal-report-bug-btn"
          size="sm"
          variant="secondary"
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
        className={cn(
          "h-8 gap-1.5 px-2.5 text-xs font-medium text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white",
          className,
        )}
      >
        <Bug className="size-3.5" />
        <span className="hidden lg:inline">Report a Bug</span>
      </Button>
    )
  })()

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{triggerNode}</DialogTrigger>
      <DialogContent className="rr-block sm:max-w-lg">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bug className="size-4 text-emerald-500" />
              Report a Bug
            </DialogTitle>
            <DialogDescription>
              Found a broken lab, terminal disconnect, or grading issue? Share
              what happened so we can reproduce and fix it quickly.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <label
              htmlFor="bug-report-category"
              className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
            >
              Category
            </label>
            <select
              id="bug-report-category"
              data-testid="bug-report-category"
              value={category}
              disabled={submitting}
              onChange={(e) => setCategory(e.target.value as BugReportCategory)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50"
            >
              {BUG_REPORT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {BUG_REPORT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="bug-report-description"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
              >
                What happened?
              </label>
              <span className="font-geist-mono text-[11px] text-neutral-500">
                {trimmedDescription.length}/{MAX_BUG_DESCRIPTION_LENGTH}
              </span>
            </div>
            <Textarea
              id="bug-report-description"
              data-testid="bug-report-description"
              value={description}
              disabled={submitting}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what you expected vs. what actually happened..."
              rows={4}
              maxLength={MAX_BUG_DESCRIPTION_LENGTH}
              required
            />
            {trimmedDescription.length > 0 &&
            trimmedDescription.length < MIN_BUG_DESCRIPTION_LENGTH ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Please enter at least {MIN_BUG_DESCRIPTION_LENGTH} characters.
              </p>
            ) : null}
          </div>

          <div className="rounded-md border border-neutral-200 bg-neutral-50/80 p-3 dark:border-neutral-800 dark:bg-neutral-900/60">
            <label className="flex cursor-pointer items-start gap-2.5">
              <Checkbox
                id="bug-report-attach-diagnostics"
                data-testid="bug-report-attach-diagnostics"
                checked={attachDiagnostics}
                disabled={submitting}
                onCheckedChange={(checked) =>
                  setAttachDiagnostics(checked === true)
                }
                className="mt-0.5"
              />
              <span className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                <span className="font-medium">
                  Attach last 60s visual replay &amp; diagnostic breadcrumbs
                  (inputs are masked)
                </span>
                <span className="mt-0.5 block text-[11px] text-neutral-500 dark:text-neutral-400">
                  Replay stays in browser memory only and is never uploaded
                  unless you submit this form.
                </span>
              </span>
            </label>

            <div className="mt-2.5 border-t border-neutral-200/80 pt-2 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setPreviewOpen((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100"
              >
                {previewOpen ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                <span>Preview diagnostic details</span>
              </button>

              {previewOpen && preview ? (
                <div className="mt-2 space-y-1.5 rounded border border-neutral-200 bg-background p-2.5 font-geist-mono text-[11px] text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
                  <div className="flex justify-between gap-2">
                    <span className="text-neutral-500">URL</span>
                    <span className="truncate text-neutral-900 dark:text-neutral-200">
                      {preview.pageUrl}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-neutral-500">Problem</span>
                    <span className="truncate text-neutral-900 dark:text-neutral-200">
                      {preview.problemSlug ?? "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-neutral-500">Terminal Session</span>
                    <span className="text-neutral-900 dark:text-neutral-200">
                      {preview.terminalSessionId
                        ? `#${preview.terminalSessionId}`
                        : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-neutral-500">Breadcrumbs</span>
                    <span className="text-neutral-900 dark:text-neutral-200">
                      {attachDiagnostics
                        ? `${preview.breadcrumbs.length} captured`
                        : "Excluded"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-neutral-500">Visual Replay</span>
                    <span className="text-neutral-900 dark:text-neutral-200">
                      {!attachDiagnostics
                        ? "Excluded"
                        : preview.replaySnapshot
                          ? `${formatKiB(preview.replayByteSize)} (${preview.replayEventCount} events)`
                          : "No frames captured yet"}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              data-testid="bug-report-submit-btn"
              disabled={!canSubmit}
              className="gap-1.5"
            >
              {submitting ? (
                <>
                  <ImSpinner3 className="size-3.5 animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <span>Submit Bug Report</span>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
