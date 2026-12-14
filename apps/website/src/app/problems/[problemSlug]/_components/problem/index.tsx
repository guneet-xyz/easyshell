import type { ProblemNavContext } from "@/lib/problem-navigation"
import { auth } from "@/lib/server/auth"
import { getDailyChallengeForDate } from "@/lib/server/daily-activity"
import { getProblemStatus } from "@/lib/server/problems"

import { ProblemAbout } from "./about"
import { ProblemBody } from "./body"
import { ProblemEditorial } from "./editorial"
import { ProblemHeading } from "./heading"
import { ProblemHints } from "./hints"
import { ProblemNavBar } from "./nav-bar"
import { ProblemRelatedWiki } from "./wiki"

export async function Problem({
  slug,
  navigation = null,
}: {
  slug: string
  navigation?: ProblemNavContext | null
}) {
  const [session, daily] = await Promise.all([
    auth(),
    getDailyChallengeForDate(),
  ])
  const userId = session?.user?.id
  const status = userId ? await getProblemStatus(slug, userId) : undefined
  const isSolved = status === "solved"
  const isDailyChallenge = daily.problem.slug === slug

  return (
    <div className="flex h-full min-h-0 flex-col py-2 dark:bg-neutral-900">
      <ProblemNavBar navigation={navigation} />
      <div className="shrink-0">
        <ProblemHeading slug={slug} />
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
      </div>
    </div>
  )
}
