import { Suspense } from "react"

import { getTagCounts, type BrowseProblemItem } from "@/lib/browse-filters"
import {
  buildBrowseHubModel,
  type BrowseProblemSummary,
} from "@/lib/browse-hub"
import { getUniqueSeriesProblems, type ProblemSolveStatus } from "@/lib/series"
import { auth } from "@/lib/server/auth"
import { getUserBrowseProgress } from "@/lib/server/browse-hub"
import {
  getUtcDateString,
  selectDailyChallenge,
} from "@/lib/server/daily-challenge"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getAllSeries } from "@/lib/server/series"
import { getAllTracks, getTrackBySlug } from "@/lib/tracks"

import { DailyChallengeCard } from "./_components/daily-challenge-card"
import { ProblemList, ProblemListSkeleton } from "./_components/problems"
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

  const allTracks = getAllTracks()

  const rawProblems = (
    await Promise.all(problemSlugs.map((slug) => getPublicProblemInfo(slug)))
  ).sort((a, b) => a.id - b.id)

  const availableSlugSet = new Set(rawProblems.map((p) => p.slug))

  const seriesSlugsByProblem = new Map<string, Array<string>>()
  const seriesNamesByProblem = new Map<string, Array<string>>()
  const seriesOptions = allSeries
    .map((series) => {
      const uniqueSlugs = getUniqueSeriesProblems(series).filter((slug) =>
        availableSlugSet.has(slug),
      )
      for (const slug of uniqueSlugs) {
        const slugs = seriesSlugsByProblem.get(slug) ?? []
        slugs.push(series.slug)
        seriesSlugsByProblem.set(slug, slugs)

        const names = seriesNamesByProblem.get(slug) ?? []
        names.push(series.name)
        seriesNamesByProblem.set(slug, names)
      }
      return {
        slug: series.slug,
        name: series.name,
        count: uniqueSlugs.length,
      }
    })
    .filter((option) => option.count > 0)

  const trackSlugsByProblem = new Map<string, Array<string>>()
  const trackOptions = allTracks
    .map((track) => {
      const uniqueSlugs = Array.from(
        new Set(track.domains.flatMap((d) => d.problemSlugs)),
      ).filter((slug) => availableSlugSet.has(slug))

      for (const slug of uniqueSlugs) {
        const tracksForSlug = trackSlugsByProblem.get(slug) ?? []
        tracksForSlug.push(track.slug)
        trackSlugsByProblem.set(slug, tracksForSlug)
      }

      return {
        slug: track.slug,
        code: track.code,
        name: track.shortTitle,
        count: uniqueSlugs.length,
      }
    })
    .filter((option) => option.count > 0)

  const bookmarkedIdSet = new Set(userProgress?.bookmarkedProblemIds ?? [])
  const firstTryIdSet = new Set(userProgress?.firstTryProblemIds ?? [])
  const problemStatuses: Record<string, ProblemSolveStatus> = {}
  const lastActivityBySlug = new Map<string, number>()
  const problemById = new Map<number, BrowseProblemSummary>()

  const problems: Array<BrowseProblemItem> = rawProblems.map((info) => {
    const status = userProgress?.statusesByProblemId[info.id]
    if (status) {
      problemStatuses[info.slug] = status
    }
    const lastMs = userProgress?.lastActivityByProblemId[info.id]
    if (lastMs) {
      lastActivityBySlug.set(info.slug, lastMs)
    }
    const item: BrowseProblemItem = {
      ...info,
      status,
      firstTry: status === "solved" && firstTryIdSet.has(info.id),
      bookmarked: bookmarkedIdSet.has(info.id),
      seriesSlugs: seriesSlugsByProblem.get(info.slug) ?? [],
      seriesNames: seriesNamesByProblem.get(info.slug) ?? [],
      trackSlugs: trackSlugsByProblem.get(info.slug) ?? [],
    }
    problemById.set(info.id, item)
    return item
  })

  const tags = getTagCounts(problems).map(({ tag }) => tag)
  const dailyProblem = selectDailyChallenge(rawProblems, today)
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
      <Suspense fallback={<ProblemListSkeleton />}>
        <ProblemList
          problems={problems}
          tags={tags}
          seriesOptions={seriesOptions}
          trackOptions={trackOptions}
          hasSession={Boolean(user)}
        />
      </Suspense>

      <div className="mt-10 flex flex-col gap-6 border-t border-neutral-200/80 pt-8 dark:border-neutral-800/80">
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
      </div>
    </div>
  )
}
