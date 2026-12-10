"use client"

import { Suspense } from "react"

import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import type { getUserSubmissions } from "@/lib/server/queries"

import { CollapsibleProblemPanel } from "./collapsible-resizeable-panel"
import { LoginToProceed } from "./login-to-proceed"
import { Submissions } from "./submissions"
import { ProblemPageTabs } from "./tabs"
import { TestcaseTabs } from "./testcases/tabs"

export function LaptopView({
  problemId,
  problemSlug,
  problemContent,
  testcaseIds,
  submissions,
  isAuthenticated,
}: {
  problemId: number
  problemSlug: string
  problemContent: React.ReactNode
  testcaseIds: number[]
  submissions: Awaited<ReturnType<typeof getUserSubmissions>> | null
  isAuthenticated: boolean
}) {
  return (
    <ResizablePanelGroup direction="horizontal" className="h-full">
      <CollapsibleProblemPanel>{problemContent}</CollapsibleProblemPanel>
      <ResizablePanel className="flex h-full w-full flex-col p-2">
        <Suspense fallback={<div className="h-full w-full" />}>
          <ProblemPageTabs
            tabs={[
              {
                title: "Testcases",
                value: "testcases",
                content: isAuthenticated ? (
                  <Suspense fallback={<div>Loading</div>}>
                    <TestcaseTabs
                      problemId={problemId}
                      problemSlug={problemSlug}
                      testcases={testcaseIds}
                    />
                  </Suspense>
                ) : (
                  <LoginToProceed />
                ),
              },
              {
                title: "Submissions",
                value: "submissions",
                content: submissions ? (
                  <Suspense fallback={<div>Loading</div>}>
                    <Submissions
                      problemId={problemId}
                      problemSlug={problemSlug}
                      pastSubmissions={submissions}
                    />
                  </Suspense>
                ) : (
                  <LoginToProceed />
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
