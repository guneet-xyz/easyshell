"use client"

import { useCallback, useState } from "react"

import type {
  GradingMode,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { useIsDesktop } from "@/components/media"
import { refreshPage } from "@/lib/client/refresh-page"
import type { ProblemSolveStatus } from "@/lib/series"
import type { getUserSubmissions } from "@/lib/server/queries"

import { LaptopView } from "./laptop-view"
import { MobileView } from "./mobile-view"
import { PracticeTimer } from "./practice-timer"

export function WorkspaceView({
  problemId,
  problemSlug,
  problemContent,
  testcaseIds,
  submissions,
  runtime = "alpine-shell",
  terminalMode = "pty",
  gradingMode = "script",
  isAuthenticated,
  isAnonymous,
  initialProblemStatus = null,
  userId = null,
}: {
  problemId: number
  problemSlug: string
  problemContent: React.ReactNode
  testcaseIds: number[]
  submissions: Awaited<ReturnType<typeof getUserSubmissions>>
  runtime?: ProblemRuntime
  terminalMode?: TerminalMode
  gradingMode?: GradingMode
  isAuthenticated: boolean
  isAnonymous: boolean
  initialProblemStatus?: ProblemSolveStatus | null
  userId?: string | null
}) {
  const isDesktop = useIsDesktop()
  const [guestStartedLocally, setGuestStartedLocally] = useState(false)

  const effectiveIsAuthenticated = isAuthenticated || guestStartedLocally
  const effectiveIsAnonymous = isAuthenticated
    ? isAnonymous
    : guestStartedLocally

  const handleAnonymousSessionStarted = useCallback(() => {
    setGuestStartedLocally(true)
    void refreshPage()
  }, [])

  if (isDesktop === null) {
    return (
      <div className="h-[calc(100dvh-3.5rem-1px)] w-full overflow-hidden" />
    )
  }

  const practiceTimer = (
    <PracticeTimer
      problemSlug={problemSlug}
      initialProblemStatus={initialProblemStatus}
      userId={userId}
    />
  )

  if (isDesktop) {
    return (
      <LaptopView
        problemId={problemId}
        problemSlug={problemSlug}
        problemContent={problemContent}
        testcaseIds={testcaseIds}
        submissions={submissions}
        runtime={runtime}
        terminalMode={terminalMode}
        gradingMode={gradingMode}
        userId={userId}
        isAuthenticated={effectiveIsAuthenticated}
        isAnonymous={effectiveIsAnonymous}
        onAnonymousSessionStarted={handleAnonymousSessionStarted}
        headerAction={practiceTimer}
      />
    )
  }

  return (
    <MobileView
      problemId={problemId}
      problemSlug={problemSlug}
      problemContent={problemContent}
      testcaseIds={testcaseIds}
      submissions={submissions}
      runtime={runtime}
      terminalMode={terminalMode}
      gradingMode={gradingMode}
      userId={userId}
      isAuthenticated={effectiveIsAuthenticated}
      isAnonymous={effectiveIsAnonymous}
      onAnonymousSessionStarted={handleAnonymousSessionStarted}
      headerAction={practiceTimer}
    />
  )
}
