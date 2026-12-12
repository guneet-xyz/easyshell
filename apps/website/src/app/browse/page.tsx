import { ArrowRight } from "lucide-react"
import Link from "next/link"

import { auth } from "@/lib/server/auth"
import { getUserBookmarks } from "@/lib/server/bookmarks"
import {
  getDailyChallengeForDate,
  getUserStreak,
} from "@/lib/server/daily-activity"
import { getUtcDateString } from "@/lib/server/daily-challenge"
import {
  getAllTags,
  getProblems,
  getPublicProblemInfo,
} from "@/lib/server/problems"
import { getUserSubmissionStats } from "@/lib/server/queries"
import { getAllSeries } from "@/lib/server/series"

import { RecentActivity } from "./_components/activity"
import { DailyChallengeCard } from "./_components/daily-challenge-card"
import { ProblemList } from "./_components/problems"
import { SeriesCarousel } from "./_components/series"

export const metadata = {
  title: "easyshell - browse",
}

export default async function Page() {
  const session = await auth()
  const user = session?.user
  const submission_stats = user ? await getUserSubmissionStats(user.id) : null

  const problems = (
    await Promise.all(
      (await getProblems()).map(async (problem) => {
        const info = await getPublicProblemInfo(problem)
        return {
          ...info,
          status: submission_stats
            ? submission_stats.problems[info.slug]
            : undefined,
        }
      }),
    )
  ).sort((a, b) => a.id - b.id)
  const tags = await getAllTags()
  const allSeries = await getAllSeries()

  const today = getUtcDateString()
  const [daily, streak] = await Promise.all([
    getDailyChallengeForDate(today),
    user ? getUserStreak(user.id, today) : Promise.resolve(null),
  ])

  const user_bookmarks = user ? await getUserBookmarks(user.id) : []
  const user_attempted = submission_stats
    ? Object.keys(submission_stats.problems).filter(
        (slug) => submission_stats.problems[slug] === "attempted",
      )
    : []

  const dailySolved =
    submission_stats?.problems[daily.problem.slug] === "solved"

  return (
    <div className="flex flex-col">
      <DailyChallengeCard
        date={daily.date}
        problem={daily.problem}
        solved={dailySolved}
        streak={streak}
      />
      <div className="flex flex-col-reverse gap-4 md:flex-row">
        <div className="flex grow flex-col overflow-hidden">
          <div className="flex items-baseline justify-between gap-4">
            <div className="font-clash-display text-2xl font-semibold">
              Series
            </div>
            <Link
              href="/series"
              prefetch={true}
              className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              View all series
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
          <div className="mb-4 font-clash-display text-sm text-neutral-500 md:text-base">
            Curated list of problems to master specific topics.
          </div>
          <SeriesCarousel
            submission_stats={submission_stats}
            allSeries={allSeries}
          />
        </div>
        <RecentActivity
          bookmarks={user_bookmarks}
          loggedIn={!!user}
          attempted={user_attempted}
        />
      </div>
      <ProblemList problems={problems} tags={tags} />
    </div>
  )
}
