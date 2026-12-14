import Link from "next/link"
import {
  PiArrowRight,
  PiBookOpenDuotone,
  PiCalendarCheckDuotone,
  PiCheckCircleDuotone,
  PiFlameDuotone,
  PiLightbulbDuotone,
  PiTrophyDuotone,
} from "react-icons/pi"

import { EditorialConfirmTrigger } from "@/components/editorial-confirm-dialog"
import { Footer } from "@/components/footer"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { formatHintsUsedBadge } from "@/lib/client/spoiler-confirm"
import { auth } from "@/lib/server/auth"
import {
  getDailyChallengeForDate,
  getUserProblemDailySummary,
  getUserStreak,
} from "@/lib/server/daily-activity"
import {
  formatDailyShareText,
  formatElapsedTime,
  getUtcDateString,
  shiftUtcDate,
} from "@/lib/server/daily-challenge"
import { cn } from "@/lib/utils"

import { ShareResultCard } from "./_components/share-result-card"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "easyshell - Daily Challenge",
  description:
    "Solve today's rotating shell challenge, build your daily streak, and share your result.",
}

export default async function DailyPage() {
  const today = getUtcDateString()
  const [session, todayChallenge, recentChallenges] = await Promise.all([
    auth(),
    getDailyChallengeForDate(today),
    Promise.all(
      [1, 2, 3, 4, 5].map((daysAgo) =>
        getDailyChallengeForDate(shiftUtcDate(today, -daysAgo)),
      ),
    ),
  ])

  const user = session?.user
  const [streak, summary] = user
    ? await Promise.all([
        getUserStreak(user.id, today),
        getUserProblemDailySummary(user.id, todayChallenge.problem.id),
      ])
    : [null, null]

  const { problem } = todayChallenge
  const solved = summary?.solved ?? false
  const hintsUsed = summary?.hintsUsed ?? 0
  const elapsedSeconds = summary?.elapsedSeconds ?? null

  const shareText = formatDailyShareText({
    date: today,
    problemId: problem.id,
    problemTitle: problem.title,
    solved,
    streak: streak?.currentStreak ?? 0,
    hintsUsed,
    elapsedSeconds,
  })

  return (
    <div className="flex min-h-full flex-col items-center gap-8">
      <div
        className="w-full bg-gray-50 p-10 dark:bg-emerald-950"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4' viewBox='0 0 4 4'%3E%3Cpath fill='%239C92AC' fill-opacity='0.4' d='M1 3h1v1H1V3zm2-2h1v1H3V1z'%3E%3C/path%3E%3C/svg%3E")`,
        }}
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-100/80 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-800 dark:border-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-200">
            <PiCalendarCheckDuotone className="size-4" />
            <span>UTC {today}</span>
          </div>
          <h1 className="font-clash-display text-3xl font-bold lg:text-6xl dark:text-emerald-100">
            Daily Challenge
          </h1>
          <p className="max-w-xl font-clash-display text-sm text-neutral-600 md:text-base dark:text-emerald-200/80">
            One curated shell problem every day. Keep your streak alive and
            share your solve.
          </p>
        </div>
      </div>

      <div className="mb-auto flex w-[90%] max-w-4xl flex-col gap-6">
        <div className="grid gap-6 md:grid-cols-3">
          <Card className="flex flex-col justify-between gap-5 p-6 md:col-span-2">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-geist-mono text-sm font-semibold text-neutral-500">
                    #{problem.id}
                  </span>
                  <Badge
                    className={cn("capitalize", {
                      "bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/60 dark:text-emerald-300":
                        problem.difficulty === "easy",
                      "bg-orange-100 text-orange-700 hover:bg-orange-100 dark:bg-orange-900/60 dark:text-orange-300":
                        problem.difficulty === "medium",
                      "bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-900/60 dark:text-rose-300":
                        problem.difficulty === "hard",
                    })}
                  >
                    {problem.difficulty}
                  </Badge>
                </div>
                {user ? (
                  <div
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      solved
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"
                        : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
                    )}
                  >
                    <PiCheckCircleDuotone className="size-4" />
                    <span>{solved ? "Solved" : "Not solved yet"}</span>
                  </div>
                ) : null}
              </div>

              <div>
                <h2 className="font-clash-display text-2xl font-bold md:text-3xl">
                  {problem.title}
                </h2>
                <p className="mt-1 text-sm text-neutral-600 md:text-base dark:text-neutral-400">
                  {problem.description}
                </p>
              </div>

              {user ? (
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  <span className="inline-flex items-center gap-1">
                    <PiLightbulbDuotone className="size-4 text-amber-500" />
                    {formatHintsUsedBadge(hintsUsed)}
                  </span>
                  {solved && elapsedSeconds !== null ? (
                    <span>Solve time: {formatElapsedTime(elapsedSeconds)}</span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button asChild className="gap-2">
                <Link href={`/problems/${problem.slug}`} prefetch={true}>
                  <span>
                    {solved ? "Review Challenge" : "Solve Today's Challenge"}
                  </span>
                  <PiArrowRight className="size-4" />
                </Link>
              </Button>
              <EditorialConfirmTrigger
                slug={problem.slug}
                title={problem.title}
                isSolved={solved}
                className={cn(buttonVariants({ variant: "outline" }), "gap-2")}
              >
                <PiBookOpenDuotone className="size-4" aria-hidden="true" />
                <span>Editorial</span>
              </EditorialConfirmTrigger>
            </div>
          </Card>

          <Card className="flex flex-col justify-between gap-4 p-6">
            <div className="flex items-center gap-2 font-clash-display text-lg font-semibold">
              <PiFlameDuotone className="size-5 text-orange-500" />
              <span>Your Streak</span>
            </div>

            {user && streak ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-baseline gap-2">
                  <span className="font-clash-display text-5xl font-bold text-orange-500">
                    {streak.currentStreak}
                  </span>
                  <span className="text-sm text-neutral-500">
                    {streak.currentStreak === 1 ? "day" : "days"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t pt-3 text-xs">
                  <div className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-1 text-neutral-500">
                      <PiTrophyDuotone className="size-3.5 text-amber-500" />
                      Longest
                    </span>
                    <span className="font-semibold">
                      {streak.longestStreak}{" "}
                      {streak.longestStreak === 1 ? "day" : "days"}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-neutral-500">Active Days</span>
                    <span className="font-semibold">
                      {streak.totalActiveDays}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-neutral-500">
                  {streak.solvedToday
                    ? "You already kept your streak alive today!"
                    : streak.currentStreak > 0
                      ? "Solve a problem today to keep your streak going."
                      : "Solve today's challenge to start a new streak."}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-neutral-500">
                  Sign in to track your daily streak, hint-free solves, and
                  shareable results.
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link href="/login">Sign in to track streak</Link>
                </Button>
              </div>
            )}
          </Card>
        </div>

        <ShareResultCard
          shareText={shareText}
          solved={solved}
          problemSlug={problem.slug}
        />

        <div className="flex flex-col gap-3">
          <h3 className="font-clash-display text-xl font-semibold">
            Recent Daily Challenges
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {recentChallenges.map((item) => (
              <Link
                key={item.date}
                href={`/problems/${item.problem.slug}`}
                prefetch={true}
                className="flex flex-col justify-between gap-2 rounded-lg border p-3 transition-colors hover:bg-neutral-100/70 dark:hover:bg-neutral-900"
              >
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <span className="font-geist-mono">{item.date}</span>
                  <span className="font-geist-mono">#{item.problem.id}</span>
                </div>
                <div className="line-clamp-2 text-sm font-semibold">
                  {item.problem.title}
                </div>
                <div
                  className={cn("text-xs font-medium capitalize", {
                    "text-emerald-600 dark:text-emerald-400":
                      item.problem.difficulty === "easy",
                    "text-orange-600 dark:text-orange-400":
                      item.problem.difficulty === "medium",
                    "text-rose-600 dark:text-rose-400":
                      item.problem.difficulty === "hard",
                  })}
                >
                  {item.problem.difficulty}
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      <Footer className="mt-8" />
    </div>
  )
}
