"use client"

import { useRouter } from "next/navigation"
import { useCallback, useState } from "react"

import { useIsDesktop } from "@/components/media"
import type { getUserSubmissions } from "@/lib/server/queries"

import { LaptopView } from "./laptop-view"
import { MobileView } from "./mobile-view"

export function WorkspaceView({
  problemId,
  problemSlug,
  problemContent,
  testcaseIds,
  submissions,
  isAuthenticated,
  isAnonymous,
}: {
  problemId: number
  problemSlug: string
  problemContent: React.ReactNode
  testcaseIds: number[]
  submissions: Awaited<ReturnType<typeof getUserSubmissions>>
  isAuthenticated: boolean
  isAnonymous: boolean
}) {
  const isDesktop = useIsDesktop()
  const router = useRouter()
  const [guestStartedLocally, setGuestStartedLocally] = useState(false)

  const effectiveIsAuthenticated = isAuthenticated || guestStartedLocally
  const effectiveIsAnonymous = isAuthenticated
    ? isAnonymous
    : guestStartedLocally

  const handleAnonymousSessionStarted = useCallback(() => {
    setGuestStartedLocally(true)
    router.refresh()
  }, [router])

  if (isDesktop === null) {
    return <div className="h-full w-full" />
  }

  if (isDesktop) {
    return (
      <LaptopView
        problemId={problemId}
        problemSlug={problemSlug}
        problemContent={problemContent}
        testcaseIds={testcaseIds}
        submissions={submissions}
        isAuthenticated={effectiveIsAuthenticated}
        isAnonymous={effectiveIsAnonymous}
        onAnonymousSessionStarted={handleAnonymousSessionStarted}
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
      isAuthenticated={effectiveIsAuthenticated}
      isAnonymous={effectiveIsAnonymous}
      onAnonymousSessionStarted={handleAnonymousSessionStarted}
    />
  )
}
