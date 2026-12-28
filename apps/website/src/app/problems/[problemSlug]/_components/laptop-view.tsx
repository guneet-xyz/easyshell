"use client"

import { Suspense } from "react"

import type {
  GradingMode,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import type { getUserSubmissions } from "@/lib/server/queries"

import { CollapsibleProblemPanel } from "./collapsible-resizeable-panel"
import { GuestSessionBanner } from "./guest-session-banner"
import { Submissions } from "./submissions"
import { ProblemPageTabs } from "./tabs"
import { TestcaseTabs } from "./testcases/tabs"
import { getTerminalTabLabel } from "./testcases/terminal"

export function LaptopView({
  problemId,
  problemSlug,
  problemContent,
  testcaseIds,
  submissions,
  runtime = "alpine-shell",
  terminalMode = "pty",
  gradingMode = "script",
  userId = null,
  isAuthenticated,
  isAnonymous,
  onAnonymousSessionStarted,
  headerAction,
}: {
  problemId: number
  problemSlug: string
  problemContent: React.ReactNode
  testcaseIds: number[]
  submissions: Awaited<ReturnType<typeof getUserSubmissions>>
  runtime?: ProblemRuntime
  terminalMode?: TerminalMode
  gradingMode?: GradingMode
  userId?: string | null
  isAuthenticated: boolean
  isAnonymous: boolean
  onAnonymousSessionStarted: () => void
  headerAction?: React.ReactNode
}) {
  return (
    <div className="flex h-[calc(100dvh-3.5rem-1px)] min-h-0 w-full flex-col overflow-hidden">
      <ResizablePanelGroup direction="horizontal" className="min-h-0 flex-1">
        <CollapsibleProblemPanel>{problemContent}</CollapsibleProblemPanel>
        <ResizablePanel className="flex h-full min-h-0 w-full flex-col overflow-hidden p-2">
          {isAnonymous ? <GuestSessionBanner /> : null}
          <Suspense fallback={<div className="h-full w-full" />}>
            <ProblemPageTabs
              tabs={[
                {
                  title: getTerminalTabLabel(gradingMode),
                  value: "testcases",
                  scrollable: false,
                  content: (
                    <Suspense fallback={<div>Loading</div>}>
                      <TestcaseTabs
                        problemId={problemId}
                        problemSlug={problemSlug}
                        testcases={testcaseIds}
                        runtime={runtime}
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
                        userId={userId}
                        isAuthenticated={isAuthenticated}
                        isAnonymous={isAnonymous}
                        onAnonymousSessionStarted={onAnonymousSessionStarted}
                      />
                    </Suspense>
                  ),
                },
              ]}
              defaultValue="testcases"
              headerAction={headerAction}
            />
          </Suspense>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}
