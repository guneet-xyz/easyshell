"use client"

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
}: {
  problemId: number
  problemSlug: string
  problemContent: React.ReactNode
  testcaseIds: number[]
  submissions: Awaited<ReturnType<typeof getUserSubmissions>> | null
  isAuthenticated: boolean
}) {
  const isDesktop = useIsDesktop()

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
        isAuthenticated={isAuthenticated}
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
      isAuthenticated={isAuthenticated}
    />
  )
}
