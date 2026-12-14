"use client"

import { Suspense } from "react"

import type { GradingMode, TerminalMode } from "@easyshell/problems/schema"

import type { getUserSubmissions } from "@/lib/server/queries"

import { GuestSessionBanner } from "./guest-session-banner"
import { Submissions } from "./submissions"
import { ProblemPageTabs } from "./tabs"
import { TestcaseTabs } from "./testcases/tabs"

export function MobileView({
  problemId,
  problemSlug,
  problemContent,
  testcaseIds,
  submissions,
  terminalMode = "pty",
  gradingMode = "live_verify",
  isAuthenticated,
  isAnonymous,
  onAnonymousSessionStarted,
}: {
  problemId: number
  problemSlug: string
  problemContent: React.ReactNode
  testcaseIds: number[]
  submissions: Awaited<ReturnType<typeof getUserSubmissions>>
  terminalMode?: TerminalMode
  gradingMode?: GradingMode
  isAuthenticated: boolean
  isAnonymous: boolean
  onAnonymousSessionStarted: () => void
}) {
  return (
    <div className="flex h-[calc(100dvh-3.5rem-1px)] min-h-0 flex-col overflow-hidden p-2">
      {isAnonymous ? <GuestSessionBanner /> : null}
      <Suspense fallback={<div className="h-full w-full" />}>
        <ProblemPageTabs
          tabs={[
            {
              title: "Problem",
              value: "problem",
              scrollable: false,
              content: problemContent,
            },
            {
              title: "Testcases",
              value: "testcases",
              scrollable: false,
              content: (
                <Suspense fallback={<div>Loading</div>}>
                  <TestcaseTabs
                    problemId={problemId}
                    problemSlug={problemSlug}
                    testcases={testcaseIds}
                    terminalMode={terminalMode}
                    gradingMode={gradingMode}
                    isAuthenticated={isAuthenticated}
                    isAnonymous={isAnonymous}
                    onAnonymousSessionStarted={onAnonymousSessionStarted}
                  />
                </Suspense>
              ),
            },
            {
              title: "Submissions",
              value: "submissions",
              scrollable: true,
              content: (
                <Suspense fallback={<div>Loading</div>}>
                  <Submissions
                    problemId={problemId}
                    problemSlug={problemSlug}
                    pastSubmissions={submissions}
                    gradingMode={gradingMode}
                    isAuthenticated={isAuthenticated}
                    onAnonymousSessionStarted={onAnonymousSessionStarted}
                  />
                </Suspense>
              ),
            },
          ]}
          defaultValue="problem"
        />
      </Suspense>
    </div>
  )
}
