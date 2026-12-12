"use client"

import * as TooltipPrimitive from "@radix-ui/react-tooltip"
import { CalendarDays, Flame, Trophy } from "lucide-react"

import {
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import type {
  ActivityHeatmapData,
  ActivityHeatmapDay,
  ActivityHeatmapLevel,
} from "@/lib/profile-stats"
import type { StreakSummary } from "@/lib/server/daily-challenge"
import { cn } from "@/lib/utils"

const LEVEL_CLASSES: Readonly<Record<ActivityHeatmapLevel, string>> = {
  0: "border-neutral-200/80 bg-neutral-100 dark:border-neutral-800/80 dark:bg-neutral-900",
  1: "border-emerald-300/80 bg-emerald-200 dark:border-emerald-800/80 dark:bg-emerald-950",
  2: "border-emerald-500/50 bg-emerald-400 dark:border-emerald-700/80 dark:bg-emerald-800",
  3: "border-emerald-600/60 bg-emerald-500 dark:border-emerald-500/80 dark:bg-emerald-600",
  4: "border-emerald-800/60 bg-emerald-700 dark:border-emerald-300/70 dark:bg-emerald-400",
}

const DAY_LABELS: ReadonlyArray<{ rowIndex: number; label: string }> = [
  { rowIndex: 1, label: "Mon" },
  { rowIndex: 3, label: "Wed" },
  { rowIndex: 5, label: "Fri" },
]

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const

function formatUtcDisplayDate(dateStr: string): string {
  const [yearStr, monthStr, dayStr] = dateStr.split("-")
  const monthIdx = Number(monthStr) - 1
  const day = Number(dayStr)
  const monthName = MONTH_NAMES[monthIdx] ?? monthStr
  return `${monthName} ${day}, ${yearStr}`
}

function formatDayTooltip(day: ActivityHeatmapDay): string {
  const formattedDate = formatUtcDisplayDate(day.date)
  if (day.count === 0) {
    return `No activity on ${formattedDate}`
  }
  const parts: Array<string> = []
  if (day.submissions > 0) {
    parts.push(
      `${day.submissions} ${day.submissions === 1 ? "submission" : "submissions"}`,
    )
  }
  if (day.solves > 0) {
    parts.push(`${day.solves} ${day.solves === 1 ? "solve" : "solves"}`)
  }
  const summary =
    parts.length > 0
      ? parts.join(" · ")
      : `${day.count} ${day.count === 1 ? "activity" : "activities"}`
  return `${summary} on ${formattedDate}`
}

export function ActivityHeatmapCard({
  heatmap,
  streak,
  isOwnProfile,
}: {
  heatmap: ActivityHeatmapData
  streak: StreakSummary
  isOwnProfile: boolean
}) {
  const monthLabelByWeek = new Map<number, string>()
  for (const item of heatmap.monthLabels) {
    monthLabelByWeek.set(item.weekIndex, item.label)
  }

  return (
    <section
      aria-labelledby="activity-heatmap-heading"
      className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
    >
      {/* Header + Streak Badges */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2
            id="activity-heatmap-heading"
            className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white"
          >
            Activity &amp; Streaks
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            {heatmap.totalActivity > 0 ? (
              <>
                <span className="font-geist-mono font-semibold text-neutral-800 dark:text-neutral-200">
                  {heatmap.totalActivity}
                </span>{" "}
                {heatmap.totalActivity === 1 ? "activity" : "activities"} across{" "}
                <span className="font-geist-mono font-semibold text-neutral-800 dark:text-neutral-200">
                  {heatmap.activeDays}
                </span>{" "}
                active {heatmap.activeDays === 1 ? "day" : "days"} in the past
                year
              </>
            ) : isOwnProfile ? (
              "Solve a problem to start building your daily activity streak."
            ) : (
              "No activity recorded in the past year."
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-geist-mono text-xs font-medium",
              streak.currentStreak > 0
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400",
            )}
          >
            <Flame className="size-3.5" aria-hidden="true" />
            {streak.currentStreak}d current
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-1 font-geist-mono text-xs font-medium text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
            <Trophy className="size-3.5 text-amber-500" aria-hidden="true" />
            {streak.longestStreak}d best
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-1 font-geist-mono text-xs font-medium text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
            <CalendarDays
              className="size-3.5 text-neutral-400"
              aria-hidden="true"
            />
            {streak.totalActiveDays} active{" "}
            {streak.totalActiveDays === 1 ? "day" : "days"}
          </span>
        </div>
      </div>

      {/* Heatmap Grid (shares a single TooltipProvider across all cells) */}
      <TooltipProvider delayDuration={100}>
        <div className="mt-5 overflow-x-auto pb-1">
          <div className="inline-flex min-w-max flex-col gap-1.5">
            {/* Month labels row */}
            <div className="flex items-center gap-[3px] pl-8">
              {heatmap.weeks.map((_, weekIdx) => (
                <div
                  key={`month-${weekIdx}`}
                  className="relative h-4 w-[13px] shrink-0"
                >
                  {monthLabelByWeek.has(weekIdx) ? (
                    <span className="absolute top-0 left-0 font-geist-mono text-[10px] whitespace-nowrap text-neutral-500 dark:text-neutral-400">
                      {monthLabelByWeek.get(weekIdx)}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>

            {/* Day labels + weeks matrix */}
            <div className="flex items-start gap-2">
              <div className="flex w-6 shrink-0 flex-col gap-[3px]">
                {Array.from({ length: 7 }, (_, rowIdx) => {
                  const label = DAY_LABELS.find(
                    (d) => d.rowIndex === rowIdx,
                  )?.label
                  return (
                    <div
                      key={`dow-${rowIdx}`}
                      className="flex h-[13px] items-center font-geist-mono text-[10px] leading-none text-neutral-400 dark:text-neutral-500"
                    >
                      {label ?? ""}
                    </div>
                  )
                })}
              </div>

              <div
                className="flex gap-[3px]"
                role="grid"
                aria-label="Daily submission activity calendar"
              >
                {heatmap.weeks.map((week, weekIdx) => (
                  <div
                    key={`week-${weekIdx}`}
                    className="flex flex-col gap-[3px]"
                    role="row"
                  >
                    {week.map((day, dow) => {
                      if (!day) {
                        return (
                          <div
                            key={`empty-${weekIdx}-${dow}`}
                            className="size-[13px] shrink-0"
                            aria-hidden="true"
                          />
                        )
                      }

                      const tooltipText = formatDayTooltip(day)

                      return (
                        <TooltipPrimitive.Root key={day.date}>
                          <TooltipTrigger asChild>
                            <div
                              role="gridcell"
                              aria-label={tooltipText}
                              className={cn(
                                "size-[13px] shrink-0 rounded-[3px] border transition-transform hover:scale-110",
                                LEVEL_CLASSES[day.level],
                              )}
                            />
                          </TooltipTrigger>
                          <TooltipContent>{tooltipText}</TooltipContent>
                        </TooltipPrimitive.Root>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </TooltipProvider>

      {/* Footer legend */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
        <span>Dates shown in UTC</span>
        <div className="flex items-center gap-1.5">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span
              key={level}
              aria-hidden="true"
              className={cn(
                "inline-block size-3 rounded-[3px] border",
                LEVEL_CLASSES[level],
              )}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </section>
  )
}
