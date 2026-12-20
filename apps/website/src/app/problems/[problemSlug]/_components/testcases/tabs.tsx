"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect } from "react"

import type {
  GradingMode,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { buildWorkspaceHref } from "@/lib/problem-navigation"
import { cn } from "@/lib/utils"

import { TestcaseTerminal } from "./terminal"

export function TestcaseTabs({
  problemId,
  problemSlug,
  testcases,
  runtime = "alpine-shell",
  terminalMode = "pty",
  gradingMode = "script",
  isAuthenticated,
  isAnonymous,
  onAnonymousSessionStarted,
}: {
  problemId: number
  problemSlug: string
  testcases: number[]
  runtime?: ProblemRuntime
  terminalMode?: TerminalMode
  gradingMode?: GradingMode
  isAuthenticated: boolean
  isAnonymous: boolean
  onAnonymousSessionStarted?: () => void
}) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()

  const defaultTestcase = testcases[0] ?? 1
  const rawTestcase = searchParams.get("testcase")
  const parsedTestcase = rawTestcase ? Number.parseInt(rawTestcase, 10) : NaN
  const testcase =
    Number.isInteger(parsedTestcase) && testcases.includes(parsedTestcase)
      ? parsedTestcase
      : defaultTestcase

  const searchParamsString = searchParams.toString()

  useEffect(() => {
    if (testcases.length <= 1) return
    const currentParams = new URLSearchParams(searchParamsString)
    for (const tc of testcases) {
      router.prefetch(
        buildWorkspaceHref(pathname, currentParams, {
          tab: "testcases",
          testcase: tc,
        }),
      )
    }
  }, [testcases, pathname, router, searchParamsString])

  function setTestcase(tc: number) {
    router.push(
      buildWorkspaceHref(pathname, searchParams, {
        tab: "testcases",
        testcase: tc,
      }),
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {testcases.length > 1 ? (
        <div
          role="tablist"
          aria-label="Test cases"
          className="flex shrink-0 flex-wrap items-center gap-1.5 px-1 pt-1 pb-2"
        >
          {testcases.map((tc) => {
            const active = tc === testcase
            return (
              <button
                key={tc}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTestcase(tc)}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center rounded-full border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                  active
                    ? "border-primary/30 bg-primary text-primary-foreground shadow-2xs"
                    : "border-border bg-card/60 text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                Test Case {tc}
              </button>
            )
          })}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-1 pt-1 pb-1">
        <Suspense fallback={<div>Loading</div>}>
          <TestcaseTerminal
            problemId={problemId}
            problemSlug={problemSlug}
            testcase={testcase}
            runtime={runtime}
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
