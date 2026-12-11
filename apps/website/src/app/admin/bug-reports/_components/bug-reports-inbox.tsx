"use client"

import { Film, Terminal as TerminalIcon } from "lucide-react"
import moment from "moment"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  BUG_REPORT_CATEGORY_LABELS,
  BUG_REPORT_STATUS_LABELS,
  BUG_REPORT_STATUSES,
  type BugReportStatus,
} from "@/lib/bug-reports"
import {
  getBugReportDetail,
  listBugReports,
  updateBugReportStatus,
  type AdminBugReportDetail,
  type AdminBugReportListItem,
  type AdminBugReportListResponse,
} from "@/lib/server/actions/admin-bug-reports"
import { cn } from "@/lib/utils"

const ReplayPlayer = dynamic(
  () => import("./replay-player").then((mod) => mod.ReplayPlayer),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-64 items-center justify-center rounded-md border border-neutral-200 bg-neutral-950 text-xs text-neutral-400 dark:border-neutral-800">
        Loading replay player...
      </div>
    ),
  },
)

type StatusFilter = "all" | BugReportStatus

function statusBadgeClass(status: BugReportStatus): string {
  switch (status) {
    case "open":
      return "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
    case "triaged":
      return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
    case "resolved":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
  }
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B"
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KiB`
}

function formatReporter(report: AdminBugReportListItem): string {
  if (!report.userId) return "Signed-out visitor"
  if (report.reporterIsAnonymous) {
    return report.reporterUsername
      ? `${report.reporterUsername} (guest)`
      : "Anonymous guest"
  }
  return report.reporterUsername || report.reporterEmail || report.userId
}

export function BugReportsInbox({
  initialData,
  initialFilter = "open",
}: {
  initialData: AdminBugReportListResponse
  initialFilter?: StatusFilter
}) {
  const [filter, setFilter] = useState<StatusFilter>(initialFilter)
  const [reports, setReports] = useState<AdminBugReportListItem[]>(
    initialData.reports,
  )
  const [counts, setCounts] = useState(initialData.counts)
  const [loadingList, setLoadingList] = useState(false)

  const [selectedId, setSelectedId] = useState<number | null>(
    initialData.reports[0]?.id ?? null,
  )
  const [detail, setDetail] = useState<AdminBugReportDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [showReplay, setShowReplay] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)

  const loadDetail = useCallback(async (id: number) => {
    setLoadingDetail(true)
    setShowReplay(false)
    try {
      const next = await getBugReportDetail(id)
      setDetail(next)
    } catch {
      toast.error("Failed to load bug report details")
      setDetail(null)
    } finally {
      setLoadingDetail(false)
    }
  }, [])

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null)
      return
    }
    void loadDetail(selectedId)
  }, [selectedId, loadDetail])

  async function handleFilterChange(nextFilter: StatusFilter) {
    setFilter(nextFilter)
    setLoadingList(true)
    try {
      const data = await listBugReports({ status: nextFilter })
      setReports(data.reports)
      setCounts(data.counts)
      if (
        data.reports.length > 0 &&
        !data.reports.some((r) => r.id === selectedId)
      ) {
        setSelectedId(data.reports[0]!.id)
      } else if (data.reports.length === 0) {
        setSelectedId(null)
      }
    } catch {
      toast.error("Failed to filter bug reports")
    } finally {
      setLoadingList(false)
    }
  }

  async function handleStatusUpdate(nextStatus: BugReportStatus) {
    if (!detail || updatingStatus || detail.status === nextStatus) return
    setUpdatingStatus(true)
    try {
      const resp = await updateBugReportStatus({
        id: detail.id,
        status: nextStatus,
      })
      if (!resp.ok) {
        toast.error(resp.error)
        return
      }

      toast.success(`Report #${detail.id} marked as ${nextStatus}`)
      setDetail((prev) =>
        prev
          ? { ...prev, status: resp.status, updatedAt: resp.updatedAt }
          : null,
      )
      const refreshed = await listBugReports({ status: filter })
      setReports(refreshed.reports)
      setCounts(refreshed.counts)
    } catch {
      toast.error("Failed to update status")
    } finally {
      setUpdatingStatus(false)
    }
  }

  const filterTabs: Array<{ id: StatusFilter; label: string; count: number }> =
    [
      { id: "open", label: "Open", count: counts.open },
      { id: "triaged", label: "Triaged", count: counts.triaged },
      { id: "resolved", label: "Resolved", count: counts.resolved },
      { id: "all", label: "All", count: counts.all },
    ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {filterTabs.map((tab) => (
          <Button
            key={tab.id}
            type="button"
            size="sm"
            variant={filter === tab.id ? "default" : "outline"}
            onClick={() => void handleFilterChange(tab.id)}
            className="gap-2"
          >
            <span>{tab.label}</span>
            <span className="rounded-full bg-black/10 px-1.5 py-0.5 font-geist-mono text-[11px] dark:bg-white/15">
              {tab.count}
            </span>
          </Button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Reports list */}
        <Card className="lg:col-span-5">
          <CardHeader className="border-b py-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Reports ({reports.length})
              </h2>
              {loadingList ? (
                <ImSpinner3 className="size-4 animate-spin text-neutral-500" />
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {reports.length === 0 ? (
              <div className="p-6 text-center text-sm text-neutral-500">
                No bug reports in this status.
              </div>
            ) : (
              <div className="max-h-[70vh] divide-y overflow-y-auto">
                {reports.map((report) => {
                  const isSelected = report.id === selectedId
                  return (
                    <button
                      key={report.id}
                      type="button"
                      onClick={() => setSelectedId(report.id)}
                      className={cn(
                        "flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-900",
                        isSelected &&
                          "bg-neutral-100/90 dark:bg-neutral-800/70",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-geist-mono text-xs font-semibold text-neutral-500">
                            #{report.id}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-[11px] font-medium"
                          >
                            {BUG_REPORT_CATEGORY_LABELS[report.category]}
                          </Badge>
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase",
                              statusBadgeClass(report.status),
                            )}
                          >
                            {report.status}
                          </span>
                        </div>
                        <span className="text-[11px] text-neutral-500">
                          {moment(report.createdAt).fromNow()}
                        </span>
                      </div>

                      <p className="line-clamp-2 text-xs text-neutral-800 dark:text-neutral-200">
                        {report.description}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 font-geist-mono text-[11px] text-neutral-500">
                        {report.problemSlug ? (
                          <span className="truncate">
                            problem:{report.problemSlug}
                          </span>
                        ) : null}
                        {report.hasReplay ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <Film className="size-3" />
                            {formatBytes(report.replayBytes)}
                          </span>
                        ) : null}
                        <span>{report.breadcrumbCount} crumbs</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right column: Selected report inspector */}
        <Card className="lg:col-span-7">
          {loadingDetail ? (
            <div className="flex h-64 items-center justify-center gap-2 text-sm text-neutral-500">
              <ImSpinner3 className="size-4 animate-spin" />
              <span>Loading bug report...</span>
            </div>
          ) : !detail ? (
            <div className="flex h-64 items-center justify-center text-sm text-neutral-500">
              Select a bug report to inspect metadata, breadcrumbs, and session
              replay.
            </div>
          ) : (
            <>
              <CardHeader className="space-y-3 border-b">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold">
                        Bug Report #{detail.id}
                      </h2>
                      <Badge variant="outline">
                        {BUG_REPORT_CATEGORY_LABELS[detail.category]}
                      </Badge>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-xs font-semibold uppercase",
                          statusBadgeClass(detail.status),
                        )}
                      >
                        {BUG_REPORT_STATUS_LABELS[detail.status]}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500">
                      Reported by{" "}
                      <span className="font-medium text-neutral-700 dark:text-neutral-300">
                        {formatReporter(detail)}
                      </span>{" "}
                      · {moment(detail.createdAt).format("YYYY-MM-DD HH:mm:ss")}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {BUG_REPORT_STATUSES.map((statusOption) => (
                      <Button
                        key={statusOption}
                        type="button"
                        size="sm"
                        variant={
                          detail.status === statusOption ? "default" : "outline"
                        }
                        disabled={updatingStatus}
                        onClick={() => void handleStatusUpdate(statusOption)}
                        className="h-7 px-2.5 text-xs capitalize"
                      >
                        {statusOption}
                      </Button>
                    ))}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-5 pt-4">
                {/* Description */}
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                    Description
                  </h3>
                  <div className="rounded-md border bg-neutral-50 p-3 text-sm whitespace-pre-wrap dark:bg-neutral-900">
                    {detail.description}
                  </div>
                </div>

                {/* Context & Metadata */}
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                    Context &amp; Metadata
                  </h3>
                  <div className="grid gap-2 rounded-md border p-3 font-geist-mono text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-neutral-500">Page URL: </span>
                      <span className="break-all">{detail.pageUrl}</span>
                    </div>
                    <div>
                      <span className="text-neutral-500">Problem: </span>
                      {detail.problemSlug ? (
                        <Link
                          href={`/problems/${detail.problemSlug}`}
                          className="text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                        >
                          {detail.problemSlug}
                        </Link>
                      ) : (
                        <span>—</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <TerminalIcon className="size-3 text-neutral-500" />
                      <span className="text-neutral-500">Session ID: </span>
                      <span>
                        {detail.terminalSessionId
                          ? `#${detail.terminalSessionId}`
                          : "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-neutral-500">Replay: </span>
                      <span>
                        {detail.hasReplay
                          ? formatBytes(detail.replayBytes)
                          : "Not attached"}
                      </span>
                    </div>
                  </div>
                  {detail.metadata ? (
                    <pre className="max-h-40 overflow-auto rounded-md border bg-neutral-950 p-3 font-geist-mono text-[11px] text-neutral-200">
                      {JSON.stringify(detail.metadata, null, 2)}
                    </pre>
                  ) : null}
                </div>

                {/* Visual Replay */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                      Session Replay (rrweb)
                    </h3>
                    {detail.replayEvents ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setShowReplay((v) => !v)}
                        className="h-7 gap-1.5 text-xs"
                      >
                        <Film className="size-3.5" />
                        <span>
                          {showReplay ? "Hide Replay" : "Load & Play Replay"}
                        </span>
                      </Button>
                    ) : null}
                  </div>
                  {!detail.replayEvents ? (
                    <p className="text-xs text-neutral-500">
                      No visual replay attached to this report.
                    </p>
                  ) : showReplay ? (
                    <ReplayPlayer replayEventsJson={detail.replayEvents} />
                  ) : (
                    <p className="text-xs text-neutral-500">
                      {formatBytes(detail.replayBytes)} captured. Click
                      &ldquo;Load &amp; Play Replay&rdquo; to inspect the last
                      30–60s before submission.
                    </p>
                  )}
                </div>

                {/* Breadcrumbs */}
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                    Diagnostic Breadcrumbs ({detail.breadcrumbs.length})
                  </h3>
                  {detail.breadcrumbs.length === 0 ? (
                    <p className="text-xs text-neutral-500">
                      No breadcrumbs attached.
                    </p>
                  ) : (
                    <div className="max-h-64 divide-y overflow-y-auto rounded-md border font-geist-mono text-xs">
                      {detail.breadcrumbs.map((crumb, idx) => (
                        <div
                          key={`${crumb.timestamp}-${idx}`}
                          className="space-y-1 px-3 py-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] text-neutral-500">
                              {moment(crumb.timestamp).format("HH:mm:ss.SSS")}
                            </span>
                            <Badge
                              variant="outline"
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {crumb.category}
                            </Badge>
                            <span className="break-all text-neutral-900 dark:text-neutral-100">
                              {crumb.message}
                            </span>
                          </div>
                          {crumb.data ? (
                            <div className="pl-2 text-[11px] text-neutral-500">
                              {JSON.stringify(crumb.data)}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  )
}
