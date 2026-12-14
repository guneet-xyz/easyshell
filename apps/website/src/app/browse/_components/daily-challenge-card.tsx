import Link from "next/link"
import {
  PiArrowRight,
  PiCalendarCheckDuotone,
  PiCheckCircleDuotone,
  PiFlameDuotone,
} from "react-icons/pi"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type { StreakSummary } from "@/lib/server/daily-challenge"
import type { getPublicProblemInfo } from "@/lib/server/problems"
import { cn } from "@/lib/utils"

export function DailyChallengeCard({
  date,
  problem,
  solved,
  streak,
}: {
  date: string
  problem: Awaited<ReturnType<typeof getPublicProblemInfo>>
  solved: boolean
  streak: StreakSummary | null
}) {
  return (
    <Card className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border-emerald-200 bg-linear-to-r from-emerald-50/80 via-white to-white p-4 sm:flex-row sm:items-center dark:border-emerald-900/60 dark:from-emerald-950/40 dark:via-neutral-950 dark:to-neutral-950">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-clash-display font-semibold text-emerald-700 dark:text-emerald-300">
            <PiCalendarCheckDuotone className="size-4" />
            Daily Challenge
          </span>
          <span className="font-geist-mono text-neutral-500">{date}</span>
          <Badge
            className={cn("px-2 py-0 text-[11px] capitalize", {
              "bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/60 dark:text-emerald-300":
                problem.difficulty === "easy",
              "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-50 dark:border-transparent dark:bg-orange-900/60 dark:text-orange-300":
                problem.difficulty === "medium",
              "bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-900/60 dark:text-rose-300":
                problem.difficulty === "hard",
            })}
          >
            {problem.difficulty}
          </Badge>
          {solved ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
              <PiCheckCircleDuotone className="size-3.5" />
              Solved
            </span>
          ) : null}
          {streak !== null && streak.currentStreak > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-700 dark:bg-orange-950/70 dark:text-orange-300">
              <PiFlameDuotone className="size-3.5" />
              {streak.currentStreak}{" "}
              {streak.currentStreak === 1 ? "day" : "days"} streak
            </span>
          ) : null}
        </div>
        <div className="font-clash-display text-lg font-bold">
          <span className="mr-2 font-geist-mono text-sm text-neutral-500">
            #{problem.id}
          </span>
          {problem.title}
        </div>
        <p className="text-xs text-neutral-600 sm:text-sm dark:text-neutral-400">
          {problem.description}
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button asChild size="sm" className="gap-1.5">
          <Link href={`/problems/${problem.slug}`} prefetch={true}>
            <span>{solved ? "Review" : "Solve"}</span>
            <PiArrowRight className="size-3.5" />
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/daily" prefetch={true}>
            Daily &amp; Share
          </Link>
        </Button>
      </div>
    </Card>
  )
}
