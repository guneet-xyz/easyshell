"use client"

import { Suspense } from "react"

import type { GradingMode, TerminalMode } from "@easyshell/problems/schema"

import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import type { getUserSubmissions } from "@/lib/server/queries"

import { CollapsibleProblemPanel } from "./collapsible-resizeable-panel"
import { GuestSessionBanner } from "./guest-session-banner"
import { Submissions } from "./submissions"
import { ProblemPageTabs } from "./tabs"
import { TestcaseTabs } from "./testcases/tabs"

export function LaptopView({
  problemId,
  problemSlug,
  problemContent,
  testcaseIds,
  submissions,
  terminalMode = "pty",
  gradingMode = "script",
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
    <ResizablePanelGroup
      direction="horizontal"
      className="h-[calc(100vh-57px)]"
    >
      <CollapsibleProblemPanel>{problemContent}</CollapsibleProblemPanel>
      <ResizablePanel className="flex h-full min-h-0 w-full flex-col p-2">
        {isAnonymous ? <GuestSessionBanner /> : null}
        <Suspense fallback={<div className="h-full w-full" />}>
          <ProblemPageTabs
            tabs={[
              {
                title: "Testcases",
                value: "testcases",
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
            defaultValue="testcases"
          />
        </Suspense>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
