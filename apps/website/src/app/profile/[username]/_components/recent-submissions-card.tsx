"use client"

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Terminal,
  XCircle,
} from "lucide-react"
import moment from "moment"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import type { RecentSubmissionItem } from "@/lib/profile-stats"
import { getProfileSubmissions } from "@/lib/server/actions/get-profile-submissions"
import type { SubmissionFilterStatus } from "@/lib/server/profile"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 20

const FILTER_OPTIONS: ReadonlyArray<{
  value: SubmissionFilterStatus
  label: string
}> = [
  { value: "all", label: "All" },
  { value: "passed", label: "Passed" },
  { value: "failed", label: "Failed" },
]

export function RecentSubmissionsCard({
  username,
  initialItems,
  initialHasMore,
  totalSubmissions,
  isOwnProfile,
}: {
  username: string
  initialItems: Array<RecentSubmissionItem>
  initialHasMore: boolean
  totalSubmissions: number
  isOwnProfile: boolean
}) {
  const [trackedProps, setTrackedProps] = useState({
    username,
    initialItems,
    initialHasMore,
  })
  const [filter, setFilter] = useState<SubmissionFilterStatus>("all")
  const [items, setItems] = useState<Array<RecentSubmissionItem>>(initialItems)
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadingFilter, setLoadingFilter] = useState(false)
  const requestIdRef = useRef(0)

  // Reset pagination/filter state when server props change (React-recommended pattern).
  if (
    trackedProps.username !== username ||
    trackedProps.initialItems !== initialItems ||
    trackedProps.initialHasMore !== initialHasMore
  ) {
    setTrackedProps({ username, initialItems, initialHasMore })
    setFilter("all")
    setItems(initialItems)
    setHasMore(initialHasMore)
    setLoadingMore(false)
    setLoadingFilter(false)
  }

  // Invalidate any in-flight pagination/filter requests when server props change.
  useEffect(() => {
    requestIdRef.current++
  }, [username, initialItems, initialHasMore])

  async function handleFilterChange(nextFilter: SubmissionFilterStatus) {
    if (nextFilter === filter) return

    const requestId = ++requestIdRef.current
    setFilter(nextFilter)
    setLoadingMore(false)

    if (nextFilter === "all") {
      setLoadingFilter(false)
      setItems(initialItems)
      setHasMore(initialHasMore)
      return
    }

    setLoadingFilter(true)
    try {
      const resp = await getProfileSubmissions({
        username,
        offset: 0,
        limit: PAGE_SIZE,
        status: nextFilter,
      })
      if (requestIdRef.current !== requestId) return

      if (resp.success) {
        setItems(resp.items)
        setHasMore(resp.hasMore)
      } else {
        toast.error(resp.message ?? "Failed to filter submissions.")
      }
    } catch {
      if (requestIdRef.current !== requestId) return
      toast.error("Failed to filter submissions.")
    } finally {
      if (requestIdRef.current === requestId) {
        setLoadingFilter(false)
      }
    }
  }

  async function handleShowMore() {
    if (loadingMore || loadingFilter || !hasMore) return

    const requestId = ++requestIdRef.current
    setLoadingMore(true)
    try {
      const resp = await getProfileSubmissions({
        username,
        offset: items.length,
        limit: PAGE_SIZE,
        status: filter,
      })
      if (requestIdRef.current !== requestId) return

      if (resp.success) {
        setItems((prev) => {
          const seen = new Set(prev.map((item) => item.submissionId))
          const appended = resp.items.filter(
            (item) => !seen.has(item.submissionId),
          )
          return [...prev, ...appended]
        })
        setHasMore(resp.hasMore)
      } else {
        toast.error(resp.message ?? "Failed to load more submissions.")
      }
    } catch {
      if (requestIdRef.current !== requestId) return
      toast.error("Failed to load more submissions.")
    } finally {
      if (requestIdRef.current === requestId) {
        setLoadingMore(false)
      }
    }
  }

  return (
    <section
      aria-labelledby="recent-submissions-heading"
      className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
    >
      {/* Header + Filter Controls */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-baseline gap-2.5">
          <h2
            id="recent-submissions-heading"
            className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white"
          >
            Recent Submissions
          </h2>
          {totalSubmissions > 0 ? (
            <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
              {totalSubmissions} total
            </span>
          ) : null}
        </div>

        {totalSubmissions > 0 ? (
          <div
            className="inline-flex w-fit items-center rounded-lg border border-neutral-200 bg-neutral-50 p-0.5 dark:border-neutral-800 dark:bg-neutral-900"
            role="group"
            aria-label="Filter submissions by status"
          >
            {FILTER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                disabled={loadingFilter}
                onClick={() => handleFilterChange(option.value)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  filter === option.value
                    ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                    : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* List or Empty State */}
      {totalSubmissions === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 px-6 py-10 text-center dark:border-neutral-800 dark:bg-neutral-900/40">
          <Terminal
            className="mx-auto size-8 text-neutral-400 dark:text-neutral-500"
            aria-hidden="true"
          />
          <h3 className="mt-3 font-clash-display text-base font-semibold text-neutral-900 dark:text-neutral-100">
            No submissions yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-neutral-500 dark:text-neutral-400">
            {isOwnProfile
              ? "Solve your first shell challenge in an interactive Linux sandbox to see your submission history, streak, and track progress here."
              : `@${username} hasn't submitted any solutions yet.`}
          </p>
          {isOwnProfile ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <Button asChild size="sm">
                <Link href="/problems" prefetch={true}>
                  Browse Problems
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/daily" prefetch={true}>
                  Today&apos;s Challenge
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : loadingFilter ? (
        <div className="mt-5 flex items-center justify-center gap-2 py-10 text-sm text-neutral-500 dark:text-neutral-400">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading submissions...
        </div>
      ) : items.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 px-6 py-8 text-center dark:border-neutral-800 dark:bg-neutral-900/40">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            No {filter} submissions found.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => handleFilterChange("all")}
          >
            Show all submissions
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-4 divide-y divide-neutral-200/70 overflow-hidden rounded-xl border border-neutral-200/80 dark:divide-neutral-800/80 dark:border-neutral-800">
            {items.map((item) => (
              <Link
                key={item.submissionId}
                href={`/problems/${item.problemSlug}`}
                prefetch={true}
                className="group flex flex-col justify-between gap-2.5 bg-white px-4 py-3 transition-colors hover:bg-neutral-50 sm:flex-row sm:items-center dark:bg-neutral-950/40 dark:hover:bg-neutral-900/70"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {/* Status pill */}
                  {item.passed ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="size-3.5" aria-hidden="true" />
                      Passed
                    </span>
                  ) : item.notGraded ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-geist-mono text-[11px] font-semibold text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300">
                      <AlertTriangle className="size-3.5" aria-hidden="true" />
                      Not graded
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 font-geist-mono text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                      <XCircle className="size-3.5" aria-hidden="true" />
                      Failed
                    </span>
                  )}

                  {/* Problem title + id */}
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="shrink-0 font-geist-mono text-xs text-neutral-400 dark:text-neutral-500">
                        #{item.problemId}
                      </span>
                      <span className="truncate text-sm font-medium text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
                        {item.problemTitle}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2.5 pl-1 sm:justify-end sm:pl-0">
                  <span
                    className={cn(
                      "rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
                      {
                        "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":
                          item.difficulty === "easy",
                        "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300":
                          item.difficulty === "medium",
                        "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300":
                          item.difficulty === "hard",
                      },
                    )}
                  >
                    {item.difficulty}
                  </span>

                  <time
                    dateTime={item.submittedAtIso}
                    title={moment(item.submittedAtIso).format(
                      "MMM D, YYYY [at] h:mm A",
                    )}
                    className="font-geist-mono text-xs whitespace-nowrap text-neutral-500 dark:text-neutral-400"
                  >
                    {moment(item.submittedAtIso).fromNow()}
                  </time>

                  <ArrowRight
                    className="hidden size-4 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-500 sm:block"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            ))}
          </div>

          {hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loadingMore}
                onClick={handleShowMore}
                className="gap-2"
              >
                {loadingMore ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                    Loading...
                  </>
                ) : (
                  "Show more"
                )}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}
