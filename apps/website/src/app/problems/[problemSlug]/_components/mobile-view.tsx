"use client"

import { Suspense } from "react"

import type { getUserSubmissions } from "@/lib/server/queries"

import { LoginToProceed } from "./login-to-proceed"
import { Submissions } from "./submissions"
import { ProblemPageTabs } from "./tabs"
import { TestcaseTabs } from "./testcases/tabs"

export function MobileView({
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
    <div className="h-full p-2">
      <Suspense fallback={<div className="h-full w-full" />}>
        <ProblemPageTabs
          tabs={[
            {
              title: "Problem",
              value: "problem",
              content: problemContent,
            },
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
          defaultValue="problem"
        />
      </Suspense>
    </div>
  )
}
