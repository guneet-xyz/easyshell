"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect } from "react"

import type { GradingMode, TerminalMode } from "@easyshell/problems/schema"

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { TestcaseTerminal } from "./terminal"

export function TestcaseTabs({
  problemId,
  problemSlug,
  testcases,
  terminalMode = "pty",
  gradingMode = "script",
  isAuthenticated,
  isAnonymous,
  onAnonymousSessionStarted,
}: {
  problemId: number
  problemSlug: string
  testcases: number[]
  terminalMode?: TerminalMode
  gradingMode?: GradingMode
  isAuthenticated: boolean
  isAnonymous: boolean
  onAnonymousSessionStarted?: () => void
}) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()

  const _testcase = searchParams.get("testcase")
  const testcase = _testcase ? parseInt(_testcase) : 1

  useEffect(() => {
    for (const tc of testcases) {
      router.prefetch(`${pathname}?tab=testcases&testcase=${tc}`)
    }
  }, [testcases, pathname, router])

  function setTestcase(tc: string) {
    router.push(`${pathname}?tab=testcases&testcase=${tc}`)
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <Tabs
        value={testcase.toString()}
        onValueChange={setTestcase}
        className="shrink-0"
      >
        <TabsList className="w-full">
          {testcases.map((tc) => (
            <TabsTrigger key={tc} value={tc.toString()} className="grow">
              Test Case {tc}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex min-h-0 flex-1 flex-col p-2">
        <Suspense fallback={<div>Loading</div>}>
          <TestcaseTerminal
            problemId={problemId}
            problemSlug={problemSlug}
            testcase={testcase}
            terminalMode={terminalMode}
            gradingMode={gradingMode}
            isAuthenticated={isAuthenticated}
            isAnonymous={isAnonymous}
            onAnonymousSessionStarted={onAnonymousSessionStarted}
          />
        </Suspense>
      </div>
    </div>
  )
}
