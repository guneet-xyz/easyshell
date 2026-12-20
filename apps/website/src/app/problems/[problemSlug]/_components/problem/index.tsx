import { Suspense } from "react"

import type {
  ProblemNavContext,
  ProblemNavDrawerData,
} from "@/lib/problem-navigation"
import type { ProblemRelations as ProblemRelationsData } from "@/lib/problem-relations"
import type { ProblemSolveStatus } from "@/lib/series"
import { auth } from "@/lib/server/auth"
import { getDailyChallengeForDate } from "@/lib/server/daily-activity"
import { getProblemInfo } from "@/lib/server/problems"
import { getUserProblemStatuses } from "@/lib/server/queries"
import { getWikiMetadata } from "@/lib/server/wiki"

import { ProblemAbout } from "./about"
import { ProblemBody } from "./body"
import { ProblemHeading } from "./heading"
import { ProblemHints } from "./hints"
import { ProblemNavBar } from "./nav-bar"
import { ProblemRelations } from "./relations"
import { ProblemRelatedWiki } from "./wiki"
import { ProblemWorkspaceTabs } from "./workspace-tabs"

export async function Problem({
  slug,
  navigation = null,
  drawer = null,
  relations = null,
  problemStatus,
  isAuthenticated,
  userId: userIdProp,
}: {
  slug: string
  navigation?: ProblemNavContext | null
  drawer?: ProblemNavDrawerData | null
  relations?: ProblemRelationsData | null
  problemStatus?: ProblemSolveStatus | null
  isAuthenticated?: boolean
  userId?: string | null
}) {
  const [session, daily, problemInfo, editorialMeta] = await Promise.all([
    auth(),
    getDailyChallengeForDate(),
    getProblemInfo(slug),
    getWikiMetadata(slug),
  ])
  const effectiveUserId =
    userIdProp !== undefined ? userIdProp : (session?.user?.id ?? null)
  const effectiveIsAuthenticated =
    isAuthenticated !== undefined ? isAuthenticated : Boolean(effectiveUserId)
  let status: ProblemSolveStatus | undefined
  if (problemStatus !== undefined) {
    status = problemStatus ?? undefined
  } else if (effectiveUserId) {
    status = (await getUserProblemStatuses(effectiveUserId, [problemInfo.id]))[
      problemInfo.id
    ]
  }
  const isSolved = status === "solved"
  const isDailyChallenge = daily.problem.slug === slug
  const hasEditorial = editorialMeta?.type === "editorial"

  const descriptionContent = (
    <div
      data-testid="problem-description-scroll"
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <ProblemHeading
        slug={slug}
        problemStatus={status ?? null}
        userId={effectiveUserId}
      />
      <ProblemBody slug={slug} />
      <ProblemHints
        slug={slug}
        isSolved={isSolved}
        isDailyChallenge={isDailyChallenge}
      />
      <ProblemAbout slug={slug} isSolved={isSolved} />
      <ProblemRelatedWiki
        slug={slug}
        isSolved={isSolved}
        runtime={problemInfo.runtime}
        tags={problemInfo.tags}
      />
      <ProblemRelations relations={relations} isSolved={isSolved} />
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col py-2 dark:bg-neutral-900">
      <ProblemNavBar
        navigation={navigation}
        drawer={drawer}
        isAuthenticated={effectiveIsAuthenticated}
        userId={effectiveUserId}
      />
      <Suspense
        fallback={
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {descriptionContent}
          </div>
        }
      >
        <ProblemWorkspaceTabs
          slug={slug}
          title={problemInfo.title}
          hasEditorial={hasEditorial}
          initialProblemStatus={status ?? null}
          userId={effectiveUserId}
          nextProblem={navigation?.next ?? null}
          descriptionContent={descriptionContent}
        />
      </Suspense>
    </div>
  )
}
