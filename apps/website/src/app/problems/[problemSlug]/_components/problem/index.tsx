import { auth } from "@/lib/server/auth"
import { getDailyChallengeForDate } from "@/lib/server/daily-activity"
import { getProblemStatus } from "@/lib/server/problems"

import { ProblemAbout } from "./about"
import { ProblemBody } from "./body"
import { ProblemEditorial } from "./editorial"
import { ProblemHeading } from "./heading"
import { ProblemHints } from "./hints"
import { ProblemRelatedWiki } from "./wiki"

export async function Problem({ slug }: { slug: string }) {
  const [session, daily] = await Promise.all([
    auth(),
    getDailyChallengeForDate(),
  ])
  const userId = session?.user?.id
  const status = userId ? await getProblemStatus(slug, userId) : undefined
  const isSolved = status === "solved"
  const isDailyChallenge = daily.problem.slug === slug

  return (
    <div className="h-[calc(100vh-80px)] py-2 dark:bg-neutral-900">
      <ProblemHeading slug={slug} />
      <div className="h-[calc(100vh-220px)] overflow-y-scroll">
        <ProblemBody slug={slug} />
        <ProblemHints
          slug={slug}
          isSolved={isSolved}
          isDailyChallenge={isDailyChallenge}
        />
        <ProblemEditorial slug={slug} isSolved={isSolved} />
        <ProblemAbout slug={slug} />
        <ProblemRelatedWiki slug={slug} isSolved={isSolved} />
      </div>
    </div>
  )
}
