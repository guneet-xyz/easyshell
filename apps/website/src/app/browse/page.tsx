import { getTagCounts } from "@/lib/browse-filters"
import {
  buildBrowseHubModel,
  type BrowseProblemSummary,
} from "@/lib/browse-hub"
import type { ProblemSolveStatus } from "@/lib/series"
import { auth } from "@/lib/server/auth"
import { getUserBrowseProgress } from "@/lib/server/browse-hub"
import {
  getUtcDateString,
  selectDailyChallenge,
} from "@/lib/server/daily-challenge"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getAllSeries } from "@/lib/server/series"
import { getTrackBySlug } from "@/lib/tracks"

import { DailyChallengeCard } from "./_components/daily-challenge-card"
import { ProblemList } from "./_components/problems"
import { ProgressHub } from "./_components/progress-hub"
import { StarterHub } from "./_components/starter-hub"
import { UpNextStrip } from "./_components/up-next"

export const metadata = {
  title: "easyshell - browse",
}

export default async function Page() {
  const session = await auth()
  const user = session?.user
  const today = getUtcDateString()

  const [problemSlugs, allSeries, userProgress] = await Promise.all([
    getProblems(),
    getAllSeries(),
    user ? getUserBrowseProgress(user.id, today) : Promise.resolve(null),
  ])

  const rawProblems = (
    await Promise.all(problemSlugs.map((slug) => getPublicProblemInfo(slug)))
  ).sort((a, b) => a.id - b.id)

  const problemStatuses: Record<string, ProblemSolveStatus> = {}
  const lastActivityBySlug = new Map<string, number>()
  const problemById = new Map<number, BrowseProblemSummary>()

  const problems = rawProblems.map((info) => {
    const status = userProgress?.statusesByProblemId[info.id]
    if (status) {
      problemStatuses[info.slug] = status
    }
    const lastMs = userProgress?.lastActivityByProblemId[info.id]
    if (lastMs) {
      lastActivityBySlug.set(info.slug, lastMs)
    }
    const item = {
      ...info,
      status,
    }
    problemById.set(info.id, item)
    return item
  })

  const tags = getTagCounts(problems).map(({ tag }) => tag)
  const dailyProblem = selectDailyChallenge(problems, today)
  const dailySolved = problemStatuses[dailyProblem.slug] === "solved"

  const hub = buildBrowseHubModel({
    problems,
    allSeries,
    lfcsTrack: getTrackBySlug("lfcs") ?? null,
    problemStatuses: userProgress ? problemStatuses : null,
    lastActivityBySlug: userProgress ? lastActivityBySlug : null,
    bookmarkedProblemIds: userProgress?.bookmarkedProblemIds ?? [],
    streak: userProgress?.streak ?? null,
    dailyChallengeSlug: dailyProblem.slug,
  })

  const bookmarkedProblems: Array<BrowseProblemSummary> = []
  const seenBookmarkIds = new Set<number>()
  for (const id of userProgress?.bookmarkedProblemIds ?? []) {
    if (seenBookmarkIds.has(id)) continue
    const problem = problemById.get(id)
    if (!problem) continue
    seenBookmarkIds.add(id)
    bookmarkedProblems.push(problem)
  }

  const attemptedProblems = problems
    .filter((p) => p.status === "attempted")
    .sort((a, b) => {
      const aMs = lastActivityBySlug.get(a.slug) ?? 0
      const bMs = lastActivityBySlug.get(b.slug) ?? 0
      if (bMs !== aMs) return bMs - aMs
      return a.id - b.id
    })

  return (
    <div className="flex flex-col">
      <DailyChallengeCard
        date={today}
        problem={dailyProblem}
        solved={dailySolved}
        streak={userProgress?.streak ?? null}
      />

      {hub.mode === "returning" ? (
        <ProgressHub
          hub={hub}
          isAnonymous={Boolean(user?.isAnonymous)}
          username={user?.username}
          bookmarkedProblems={bookmarkedProblems}
          attemptedProblems={attemptedProblems}
        />
      ) : (
        <StarterHub
          starter={hub.starter}
          loggedIn={Boolean(user)}
          isAnonymous={Boolean(user?.isAnonymous)}
        />
      )}

      <UpNextStrip
        recommendations={hub.upNext}
        mode={hub.mode}
        allSolved={hub.allSolved}
        totalProblems={hub.difficulty.totalProblems}
      />

      <div className="mt-4">
        <ProblemList problems={problems} tags={tags} />
      </div>
    </div>
  )
}
