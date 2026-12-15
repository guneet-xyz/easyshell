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

import { ProblemAbout } from "./about"
import { ProblemBody } from "./body"
import { ProblemEditorial } from "./editorial"
import { ProblemHeading } from "./heading"
import { ProblemHints } from "./hints"
import { ProblemNavBar } from "./nav-bar"
import { ProblemRelations } from "./relations"
import { ProblemRelatedWiki } from "./wiki"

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
  const [session, daily] = await Promise.all([
    auth(),
    getDailyChallengeForDate(),
  ])
  const effectiveUserId =
    userIdProp !== undefined ? userIdProp : (session?.user?.id ?? null)
  const effectiveIsAuthenticated =
    isAuthenticated !== undefined ? isAuthenticated : Boolean(effectiveUserId)
  let status: ProblemSolveStatus | undefined
  if (problemStatus !== undefined) {
    status = problemStatus ?? undefined
  } else if (effectiveUserId) {
    const { id } = await getProblemInfo(slug)
    status = (await getUserProblemStatuses(effectiveUserId, [id]))[id]
  }
  const isSolved = status === "solved"
  const isDailyChallenge = daily.problem.slug === slug

  return (
    <div className="flex h-full min-h-0 flex-col py-2 dark:bg-neutral-900">
      <ProblemNavBar
        navigation={navigation}
        drawer={drawer}
        isAuthenticated={effectiveIsAuthenticated}
        userId={effectiveUserId}
      />
      <div className="shrink-0">
        <ProblemHeading
          slug={slug}
          problemStatus={status ?? null}
          userId={effectiveUserId}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ProblemBody slug={slug} />
        <ProblemHints
          slug={slug}
          isSolved={isSolved}
          isDailyChallenge={isDailyChallenge}
        />
        <ProblemEditorial slug={slug} isSolved={isSolved} />
        <ProblemAbout slug={slug} isSolved={isSolved} />
        <ProblemRelatedWiki slug={slug} isSolved={isSolved} />
        <ProblemRelations relations={relations} isSolved={isSolved} />
      </div>
    </div>
  )
}
