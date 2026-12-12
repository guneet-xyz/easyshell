import { Bookmark, Clock } from "lucide-react"
import Link from "next/link"

import { ProblemBookmark } from "@/app/problems/[problemSlug]/_components/problem/bookmark"
import { AlternativeProblemStatus } from "@/components/problem-status"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import type { BrowseProblemSummary } from "@/lib/browse-hub"

export function SavedActivityDialog({
  bookmarkedProblems,
  attemptedProblems,
}: {
  bookmarkedProblems: ReadonlyArray<BrowseProblemSummary>
  attemptedProblems: ReadonlyArray<BrowseProblemSummary>
}) {
  const totalCount = bookmarkedProblems.length + attemptedProblems.length
  if (totalCount === 0) return null

  const triggerLabel =
    bookmarkedProblems.length > 0 && attemptedProblems.length > 0
      ? `Saved & Attempted (${totalCount})`
      : bookmarkedProblems.length > 0
        ? `Bookmarked (${bookmarkedProblems.length})`
        : `Attempted (${attemptedProblems.length})`

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:bg-neutral-800"
        >
          {bookmarkedProblems.length > 0 ? (
            <Bookmark className="size-3.5 text-sky-600 dark:text-sky-400" />
          ) : (
            <Clock className="size-3.5 text-amber-600 dark:text-amber-400" />
          )}
          <span>{triggerLabel}</span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Saved &amp; Attempted Problems</DialogTitle>
          <DialogDescription>
            Manage your bookmarked problems and jump back into unfinished
            attempts.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <div>
            <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Bookmarked ({bookmarkedProblems.length})
            </div>
            <div className="mb-2.5 text-xs text-neutral-500 dark:text-neutral-400">
              Problems you saved for quick access.
            </div>
            {bookmarkedProblems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-neutral-200 px-3 py-2.5 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                No bookmarked problems yet.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {bookmarkedProblems.map((problem) => (
                  <div
                    key={problem.id}
                    className="flex items-center overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800"
                  >
                    <div className="flex items-center justify-center border-r border-neutral-200 px-1.5 py-1 dark:border-neutral-800 dark:bg-neutral-900">
                      <ProblemBookmark
                        problemId={problem.id}
                        isBookmarked={true}
                        refreshOnToggle={true}
                        className="size-5 text-neutral-600 dark:text-neutral-400"
                      />
                    </div>
                    <Link
                      prefetch={true}
                      href={`/problems/${problem.slug}`}
                      className="flex min-w-0 grow items-center justify-between gap-2 px-2.5 py-1.5 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800/60"
                    >
                      <span className="truncate font-medium text-neutral-900 dark:text-neutral-100">
                        {problem.title}
                      </span>
                      <span className="shrink-0 font-geist-mono text-xs text-neutral-400 dark:text-neutral-500">
                        #{problem.id}
                      </span>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              In-Progress Attempts ({attemptedProblems.length})
            </div>
            <div className="mb-2.5 text-xs text-neutral-500 dark:text-neutral-400">
              Problems you have attempted but not solved yet.
            </div>
            {attemptedProblems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-neutral-200 px-3 py-2.5 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                No unfinished attempts right now.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {attemptedProblems.map((problem) => (
                  <div
                    key={problem.id}
                    className="flex items-center overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800"
                  >
                    <div className="flex items-center justify-center border-r border-neutral-200 px-1.5 py-1 dark:border-neutral-800 dark:bg-neutral-900">
                      <AlternativeProblemStatus
                        status="attempted"
                        className="size-5 dark:text-neutral-400"
                        showTooltip
                      />
                    </div>
                    <Link
                      prefetch={true}
                      href={`/problems/${problem.slug}`}
                      className="flex min-w-0 grow items-center justify-between gap-2 px-2.5 py-1.5 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-800/60"
                    >
                      <span className="truncate font-medium text-neutral-900 dark:text-neutral-100">
                        {problem.title}
                      </span>
                      <span className="shrink-0 font-geist-mono text-xs text-neutral-400 dark:text-neutral-500">
                        #{problem.id}
                      </span>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
