import {
  getUtcDateString,
  parseUtcDayNumber,
  shiftUtcDate,
} from "@/lib/server/daily-challenge"

const MS_PER_DAY = 86_400_000

const MONTH_SHORT_NAMES = [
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

export interface CatalogProblemSummary {
  slug: string
  difficulty: "easy" | "medium" | "hard"
}

export interface DifficultyBreakdown {
  easy: number
  medium: number
  hard: number
  totalEasy: number
  totalMedium: number
  totalHard: number
  totalSolved: number
  totalProblems: number
  completionPercentage: number
}

export function computeDifficultyBreakdown(
  allProblems: ReadonlyArray<CatalogProblemSummary>,
  solvedSlugs: Iterable<string>,
): DifficultyBreakdown {
  const solvedSet = new Set(solvedSlugs)

  let easy = 0
  let medium = 0
  let hard = 0
  let totalEasy = 0
  let totalMedium = 0
  let totalHard = 0

  const seenSlugs = new Set<string>()
  for (const problem of allProblems) {
    if (seenSlugs.has(problem.slug)) continue
    seenSlugs.add(problem.slug)

    const isSolved = solvedSet.has(problem.slug)
    if (problem.difficulty === "easy") {
      totalEasy++
      if (isSolved) easy++
    } else if (problem.difficulty === "medium") {
      totalMedium++
      if (isSolved) medium++
    } else if (problem.difficulty === "hard") {
      totalHard++
      if (isSolved) hard++
    }
  }

  const totalSolved = easy + medium + hard
  const totalProblems = totalEasy + totalMedium + totalHard
  const completionPercentage =
    totalProblems > 0 ? Math.round((totalSolved / totalProblems) * 100) : 0

  return {
    easy,
    medium,
    hard,
    totalEasy,
    totalMedium,
    totalHard,
    totalSolved,
    totalProblems,
    completionPercentage,
  }
}

export type ActivityHeatmapLevel = 0 | 1 | 2 | 3 | 4

export function getActivityLevel(count: number): ActivityHeatmapLevel {
  if (!Number.isFinite(count) || count <= 0) return 0
  if (count === 1) return 1
  if (count <= 3) return 2
  if (count <= 5) return 3
  return 4
}

export interface DailyActivityDetail {
  submissions: number
  solves: number
  total: number
}

export interface ActivityHeatmapDay {
  date: string
  count: number
  submissions: number
  solves: number
  level: ActivityHeatmapLevel
  dayOfWeek: number
}

export interface ActivityHeatmapMonthLabel {
  label: string
  weekIndex: number
}

export interface ActivityHeatmapData {
  weeks: Array<Array<ActivityHeatmapDay | null>>
  monthLabels: Array<ActivityHeatmapMonthLabel>
  totalActivity: number
  totalSolves: number
  activeDays: number
  startDate: string
  endDate: string
}

export interface DailySubmissionAggregateRow {
  activityDate: string
  submissionsCount: number
  solvesCount: number
}

/**
 * Merges daily activity rows (persisted solves) with SQL-aggregated per-UTC-date
 * submission and solve counts to produce per-UTC-date activity counts (for the
 * heatmap) and the complete list of active solve dates (for streak calculation).
 */
export function mergeAggregatedDailyActivityCounts(
  dailySolveRows: ReadonlyArray<{ activityDate: string; solvesCount: number }>,
  dailySubmissionRows: ReadonlyArray<DailySubmissionAggregateRow>,
): {
  byDate: Map<string, DailyActivityDetail>
  solveDates: Array<string>
} {
  const persistedSolves = new Map<string, number>()
  for (const row of dailySolveRows) {
    if (parseUtcDayNumber(row.activityDate) === null) continue
    if (row.solvesCount > 0) {
      const prev = persistedSolves.get(row.activityDate) ?? 0
      persistedSolves.set(row.activityDate, Math.max(prev, row.solvesCount))
    }
  }

  const submissionsByDate = new Map<string, number>()
  const solvesFromSubsByDate = new Map<string, number>()

  for (const row of dailySubmissionRows) {
    if (parseUtcDayNumber(row.activityDate) === null) continue
    const subs = Math.max(0, Math.floor(row.submissionsCount || 0))
    const solves = Math.max(0, Math.floor(row.solvesCount || 0))
    if (subs > 0) {
      submissionsByDate.set(
        row.activityDate,
        (submissionsByDate.get(row.activityDate) ?? 0) + subs,
      )
    }
    if (solves > 0) {
      solvesFromSubsByDate.set(
        row.activityDate,
        Math.max(solvesFromSubsByDate.get(row.activityDate) ?? 0, solves),
      )
    }
  }

  const allDates = new Set<string>([
    ...persistedSolves.keys(),
    ...submissionsByDate.keys(),
    ...solvesFromSubsByDate.keys(),
  ])

  const byDate = new Map<string, DailyActivityDetail>()
  const solveDates: Array<string> = []

  for (const dateStr of allDates) {
    const submissions = submissionsByDate.get(dateStr) ?? 0
    const solvesFromSubs = solvesFromSubsByDate.get(dateStr) ?? 0
    const solvesFromTable = persistedSolves.get(dateStr) ?? 0
    const solves = Math.max(solvesFromSubs, solvesFromTable)
    const total = Math.max(submissions, solves)

    if (total > 0) {
      byDate.set(dateStr, { submissions, solves, total })
    }
    if (solves > 0) {
      solveDates.push(dateStr)
    }
  }

  solveDates.sort()
  return { byDate, solveDates }
}

/**
 * Merges daily activity rows (persisted solves) with graded submission records
 * to produce per-UTC-date activity counts (for the heatmap) and the complete
 * list of active solve dates (for streak calculation).
 */
export function mergeDailyActivityCounts(
  dailySolveRows: ReadonlyArray<{ activityDate: string; solvesCount: number }>,
  submissionRows: ReadonlyArray<{
    problemId: number
    submittedAt: Date
    passed: boolean
  }>,
): {
  byDate: Map<string, DailyActivityDetail>
  solveDates: Array<string>
} {
  const persistedSolves = new Map<string, number>()
  for (const row of dailySolveRows) {
    if (parseUtcDayNumber(row.activityDate) === null) continue
    if (row.solvesCount > 0) {
      const prev = persistedSolves.get(row.activityDate) ?? 0
      persistedSolves.set(row.activityDate, Math.max(prev, row.solvesCount))
    }
  }

  const submissionsByDate = new Map<string, number>()
  const solvedProblemsByDate = new Map<string, Set<number>>()

  for (const row of submissionRows) {
    const dateStr = getUtcDateString(row.submittedAt)
    submissionsByDate.set(dateStr, (submissionsByDate.get(dateStr) ?? 0) + 1)

    if (row.passed) {
      let problemSet = solvedProblemsByDate.get(dateStr)
      if (!problemSet) {
        problemSet = new Set<number>()
        solvedProblemsByDate.set(dateStr, problemSet)
      }
      problemSet.add(row.problemId)
    }
  }

  const allDates = new Set<string>([
    ...persistedSolves.keys(),
    ...submissionsByDate.keys(),
  ])

  const byDate = new Map<string, DailyActivityDetail>()
  const solveDates: Array<string> = []

  for (const dateStr of allDates) {
    const submissions = submissionsByDate.get(dateStr) ?? 0
    const solvesFromSubs = solvedProblemsByDate.get(dateStr)?.size ?? 0
    const solvesFromTable = persistedSolves.get(dateStr) ?? 0
    const solves = Math.max(solvesFromSubs, solvesFromTable)
    const total = Math.max(submissions, solves)

    if (total > 0) {
      byDate.set(dateStr, { submissions, solves, total })
    }
    if (solves > 0) {
      solveDates.push(dateStr)
    }
  }

  solveDates.sort()
  return { byDate, solveDates }
}

/**
 * Builds a GitHub-style Sunday-to-Saturday activity heatmap calendar ending on
 * `todayStr` (default: current UTC date).
 */
export function buildActivityHeatmap(
  activityByDate:
    | ReadonlyMap<string, number | DailyActivityDetail>
    | Record<string, number | DailyActivityDetail>,
  options?: {
    weeks?: number
    todayStr?: string
  },
): ActivityHeatmapData {
  const numWeeks = Math.max(1, Math.min(53, Math.floor(options?.weeks ?? 52)))
  const todayStr = options?.todayStr ?? getUtcDateString()
  const todayDay = parseUtcDayNumber(todayStr)
  if (todayDay === null) {
    throw new Error(`Invalid UTC date string: ${todayStr}`)
  }

  const normalized = new Map<string, DailyActivityDetail>()
  const entries =
    activityByDate instanceof Map
      ? Array.from(activityByDate.entries())
      : Object.entries(activityByDate)

  for (const [dateStr, raw] of entries) {
    if (parseUtcDayNumber(dateStr) === null) continue
    if (typeof raw === "number") {
      if (Number.isFinite(raw) && raw > 0) {
        normalized.set(dateStr, {
          submissions: raw,
          solves: raw,
          total: raw,
        })
      }
    } else if (raw && typeof raw === "object") {
      const submissions = Math.max(0, Math.floor(raw.submissions || 0))
      const solves = Math.max(0, Math.floor(raw.solves || 0))
      const total = Math.max(0, Math.floor(raw.total || 0), submissions, solves)
      if (total > 0) {
        normalized.set(dateStr, { submissions, solves, total })
      }
    }
  }

  const todayDate = new Date(todayDay * MS_PER_DAY)
  const todayDow = todayDate.getUTCDay() // 0 = Sunday .. 6 = Saturday

  // Start on the Sunday `numWeeks - 1` full weeks before the current week's Sunday.
  const totalDaysFromStart = (numWeeks - 1) * 7 + todayDow
  const startDate = shiftUtcDate(todayStr, -totalDaysFromStart)

  const weeks: Array<Array<ActivityHeatmapDay | null>> = []
  const monthLabels: Array<ActivityHeatmapMonthLabel> = []
  let lastLabeledMonth = -1
  let lastLabelWeekIndex = -10
  let totalActivity = 0
  let totalSolves = 0
  let activeDays = 0

  for (let weekIdx = 0; weekIdx < numWeeks; weekIdx++) {
    const week: Array<ActivityHeatmapDay | null> = []

    for (let dow = 0; dow < 7; dow++) {
      const offset = weekIdx * 7 + dow
      if (offset > totalDaysFromStart) {
        week.push(null)
        continue
      }

      const dateStr = shiftUtcDate(startDate, offset)
      const detail = normalized.get(dateStr)
      const count = detail?.total ?? 0
      const submissions = detail?.submissions ?? 0
      const solves = detail?.solves ?? 0

      if (count > 0) {
        totalActivity += count
        totalSolves += solves
        activeDays++
      }

      const d = new Date(parseUtcDayNumber(dateStr)! * MS_PER_DAY)
      const month = d.getUTCMonth()
      const dayOfMonth = d.getUTCDate()

      // Place a month label when a new month starts in this column (or at week 0)
      // while avoiding visual label collisions between adjacent columns.
      if (
        (weekIdx === 0 && dow === 0) ||
        (dayOfMonth === 1 && month !== lastLabeledMonth)
      ) {
        if (weekIdx - lastLabelWeekIndex >= 3) {
          monthLabels.push({
            label: MONTH_SHORT_NAMES[month]!,
            weekIndex: weekIdx,
          })
          lastLabeledMonth = month
          lastLabelWeekIndex = weekIdx
        } else {
          lastLabeledMonth = month
        }
      }

      week.push({
        date: dateStr,
        count,
        submissions,
        solves,
        level: getActivityLevel(count),
        dayOfWeek: dow,
      })
    }

    weeks.push(week)
  }

  return {
    weeks,
    monthLabels,
    totalActivity,
    totalSolves,
    activeDays,
    startDate,
    endDate: todayStr,
  }
}

export interface SeriesCatalogSummary {
  slug: string
  name: string
  sections: ReadonlyArray<{
    problems: ReadonlyArray<string>
  }>
}

export interface SeriesProgressItem {
  slug: string
  name: string
  solved: number
  total: number
  percentage: number
  status: "completed" | "in_progress" | "not_started"
}

export function computeSeriesProgress(
  allSeries: ReadonlyArray<SeriesCatalogSummary>,
  availableSlugs: Iterable<string>,
  solvedSlugs: Iterable<string>,
): Array<SeriesProgressItem> {
  const availableSet = new Set(availableSlugs)
  const solvedSet = new Set(solvedSlugs)

  const items: Array<SeriesProgressItem & { catalogIndex: number }> =
    allSeries.map((series, catalogIndex) => {
      const uniqueSlugs = new Set<string>()
      for (const section of series.sections) {
        for (const slug of section.problems) {
          if (availableSet.has(slug)) {
            uniqueSlugs.add(slug)
          }
        }
      }

      const total = uniqueSlugs.size
      let solved = 0
      for (const slug of uniqueSlugs) {
        if (solvedSet.has(slug)) solved++
      }

      const percentage = total > 0 ? Math.round((solved / total) * 100) : 0
      const status: SeriesProgressItem["status"] =
        total > 0 && solved === total
          ? "completed"
          : solved > 0
            ? "in_progress"
            : "not_started"

      return {
        slug: series.slug,
        name: series.name,
        solved,
        total,
        percentage,
        status,
        catalogIndex,
      }
    })

  const statusOrder: Record<SeriesProgressItem["status"], number> = {
    completed: 0,
    in_progress: 1,
    not_started: 2,
  }

  items.sort((a, b) => {
    const statusDiff = statusOrder[a.status] - statusOrder[b.status]
    if (statusDiff !== 0) return statusDiff
    if (b.percentage !== a.percentage) return b.percentage - a.percentage
    if (b.solved !== a.solved) return b.solved - a.solved
    return a.catalogIndex - b.catalogIndex
  })

  return items.map((item) => ({
    slug: item.slug,
    name: item.name,
    solved: item.solved,
    total: item.total,
    percentage: item.percentage,
    status: item.status,
  }))
}

export interface RecentSubmissionItem {
  submissionId: number
  problemId: number
  problemSlug: string
  problemTitle: string
  difficulty: "easy" | "medium" | "hard"
  passed: boolean
  /** Not passed, but only because testcases couldn't be graded. */
  notGraded: boolean
  submittedAtIso: string
}

export interface ExamAttemptSummaryInput {
  id: number
  title: string
  status: "in_progress" | "completed" | "expired"
  totalScore: number
  maxScore: number
  passingScore: number
  /** The exam is over, but answers are still being graded. */
  grading?: boolean
  startedAt: Date
}

export interface ProfileExamAttemptItem {
  id: number
  title: string
  status: "in_progress" | "completed" | "expired"
  totalScore: number
  maxScore: number
  percentage: number
  passed: boolean
  grading: boolean
  startedAtIso: string
}

export interface ProfileExamSummary {
  totalAttempts: number
  completedAttempts: number
  passedAttempts: number
  bestPercentage: number | null
  recentAttempts: Array<ProfileExamAttemptItem>
}

export function summarizeExamAttempts(
  attempts: ReadonlyArray<ExamAttemptSummaryInput>,
  recentLimit = 3,
): ProfileExamSummary {
  const sorted = [...attempts].sort(
    (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
  )

  let completedAttempts = 0
  let passedAttempts = 0
  let bestPercentage: number | null = null

  const normalized: Array<ProfileExamAttemptItem> = sorted.map((attempt) => {
    const percentage =
      attempt.maxScore > 0
        ? Math.round((attempt.totalScore / attempt.maxScore) * 100)
        : 0
    const grading = attempt.grading ?? false
    const isFinalized =
      attempt.status !== "in_progress" && !grading && attempt.maxScore > 0
    const passed = isFinalized && percentage >= attempt.passingScore

    if (isFinalized) {
      completedAttempts++
      if (passed) passedAttempts++
      if (bestPercentage === null || percentage > bestPercentage) {
        bestPercentage = percentage
      }
    }

    return {
      id: attempt.id,
      title: attempt.title,
      status: attempt.status,
      totalScore: attempt.totalScore,
      maxScore: attempt.maxScore,
      percentage,
      passed,
      grading,
      startedAtIso: attempt.startedAt.toISOString(),
    }
  })

  return {
    totalAttempts: attempts.length,
    completedAttempts,
    passedAttempts,
    bestPercentage,
    recentAttempts: normalized.slice(0, Math.max(0, recentLimit)),
  }
}
