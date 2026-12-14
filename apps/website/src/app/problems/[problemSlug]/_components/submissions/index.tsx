"use client"

import { Terminal as TerminalIcon } from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { Suspense } from "react"

import type { GradingMode } from "@easyshell/problems/schema"

import { Button } from "@/components/ui/button"
import type { getUserSubmissions } from "@/lib/server/queries"

import { PastSubmissions } from "./past-submissions"
import { Submission } from "./submission"

export function Submissions({
  problemId,
  problemSlug,
  pastSubmissions,
}: {
  problemId: number
  problemSlug: string
  pastSubmissions: Awaited<ReturnType<typeof getUserSubmissions>>
  gradingMode?: GradingMode
  isAuthenticated?: boolean
  onAnonymousSessionStarted?: () => void
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const _submission = parseInt(searchParams.get("submission") ?? "")
  const submission = isNaN(_submission) ? null : _submission

  if (submission === null)
    return (
      <Suspense fallback={<div>Loading</div>}>
        <div className="flex min-h-full shrink-0 flex-col gap-4 px-1 pt-1 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                Live-Environment Verification
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                This lab is graded by inspecting your running terminal
                container. Make your changes in the Testcases tab and click{" "}
                <span className="font-medium text-foreground">
                  Evaluate Environment
                </span>
                .
              </p>
            </div>
            <Button asChild size="sm" variant="outline" className="gap-1.5">
              <Link href={`${pathname}?tab=testcases`}>
                <TerminalIcon className="h-3.5 w-3.5" />
                <span>Open Terminal</span>
              </Link>
            </Button>
          </div>
          <PastSubmissions
            problemId={problemId}
            problemSlug={problemSlug}
            pastSubmissions={pastSubmissions}
          />
        </div>
      </Suspense>
    )

  return (
    <Suspense fallback={<div>Loading</div>}>
      <div className="px-1 pt-1 pb-4">
        <Submission submissionId={submission} />
      </div>
    </Suspense>
  )
}
