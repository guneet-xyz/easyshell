import Link from "next/link"

import { ReportBugButton } from "@/components/report-bug-button"
import { GITHUB_REPO_URL } from "@/lib/seo"
import { cn } from "@/lib/utils"

export function Footer({ className }: { className?: string }) {
  return (
    <footer
      className={cn(
        "w-full border-t border-neutral-200 bg-neutral-50 px-4 py-4 text-center text-xs text-neutral-500 sm:text-sm dark:border-neutral-800 dark:bg-neutral-950/60 dark:text-neutral-400",
        className,
      )}
      id="footer"
    >
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 sm:flex-row">
        <div className="flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-300">
          <span>easy</span>
          <span className="-ml-1.5 text-emerald-700 dark:text-emerald-400">
            shell
          </span>
          <span className="text-neutral-400 dark:text-neutral-600">·</span>
          <span className="font-normal text-neutral-500 dark:text-neutral-400">
            Interactive Linux, Shell &amp; DevOps practice
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/browse"
            className="transition-colors hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            Browse
          </Link>
          <Link
            href="/series"
            className="transition-colors hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            Series
          </Link>
          <Link
            href="/tracks"
            className="transition-colors hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            Tracks
          </Link>
          <Link
            href="/exams"
            className="transition-colors hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            Exams
          </Link>
          <Link
            href="/wiki"
            className="transition-colors hover:text-neutral-900 dark:hover:text-neutral-100"
          >
            Wiki
          </Link>
          <Link
            href={GITHUB_REPO_URL}
            className="transition-colors hover:text-neutral-900 dark:hover:text-neutral-100"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub
          </Link>
          <ReportBugButton variant="footer" />
        </div>
      </div>
    </footer>
  )
}
