import { and, eq, gt, sql } from "drizzle-orm"

import {
  submissions,
  submissionTestcases,
  terminalSessions,
  userDailyActivity,
  userHintReveals,
} from "@easyshell/db/schema"

import { db } from "@/db"
import {
  calculateStreak,
  getUtcDateString,
  selectDailyChallenge,
  type StreakSummary,
} from "@/lib/server/daily-challenge"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"

/**
 * Fetches all 1-based hint indices revealed by a user for a given problem.
 */
export async function getUserRevealedHintsForProblem(
  userId: string,
  problemId: number,
): Promise<number[]> {
  const rows = await db
    .select({ hintIndex: userHintReveals.hintIndex })
    .from(userHintReveals)
    .where(
      and(
        eq(userHintReveals.userId, userId),
        eq(userHintReveals.problemId, problemId),
      ),
    )

  return rows.map((r) => r.hintIndex).sort((a, b) => a - b)
}

/**
 * Computes per-UTC-date distinct solved problem counts for a user from
 * `submissions` + `submission_testcase`.
 */
async function getPassedSolveCountsByUtcDate(
  userId: string,
): Promise<Map<string, number>> {
  const userSubmissions = db.$with("user_submissions").as(
    db
      .select({
        submissionId: submissions.id,
        problemId: submissions.problemId,
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .where(eq(submissions.userId, userId)),
  )

  const passedSubmissions = db.$with("passed_submissions").as(
    db
      .with(userSubmissions)
      .select({
        submissionId: userSubmissions.submissionId,
        problemId: userSubmissions.problemId,
        submittedAt: userSubmissions.submittedAt,
        passed:
          sql<boolean>`cast(bool_and(${submissionTestcases.passed}) as boolean)`.as(
            "passed",
          ),
      })
      .from(userSubmissions)
      .innerJoin(
        submissionTestcases,
        eq(userSubmissions.submissionId, submissionTestcases.submissionId),
      )
      .groupBy(
        userSubmissions.submissionId,
        userSubmissions.problemId,
        userSubmissions.submittedAt,
      ),
  )

  const rows = await db
    .with(passedSubmissions)
    .select({
      problemId: passedSubmissions.problemId,
      submittedAt: passedSubmissions.submittedAt,
    })
    .from(passedSubmissions)
    .where(eq(passedSubmissions.passed, true))

  const problemsByDate = new Map<string, Set<number>>()
  for (const row of rows) {
    const dateStr = getUtcDateString(row.submittedAt)
    let set = problemsByDate.get(dateStr)
    if (!set) {
      set = new Set<number>()
      problemsByDate.set(dateStr, set)
    }
    set.add(row.problemId)
  }

  const counts = new Map<string, number>()
  for (const [dateStr, problemSet] of problemsByDate) {
    counts.set(dateStr, problemSet.size)
  }
  return counts
}

/**
 * Records a solved problem on a given UTC `YYYY-MM-DD` date in
 * `easyshell_user_daily_activity` (idempotent upsert keeping the higher count).
 */
export async function recordUserDailySolve(
  userId: string,
  activityDate: string = getUtcDateString(),
): Promise<void> {
  const countsByDate = await getPassedSolveCountsByUtcDate(userId)
  const solvesCount = Math.max(1, countsByDate.get(activityDate) ?? 1)

  await db
    .insert(userDailyActivity)
    .values({
      userId,
      activityDate,
      solvesCount,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [userDailyActivity.userId, userDailyActivity.activityDate],
      set: {
        solvesCount: sql`GREATEST(${userDailyActivity.solvesCount}, ${solvesCount})`,
        updatedAt: new Date(),
      },
    })
}

/**
 * Computes a user's streak summary by combining `easyshell_user_daily_activity`
 * with passed submissions, and lazily backfills any missing daily activity rows
 * so historical solves and background-completed submissions are always reflected.
 */
export async function getUserStreak(
  userId: string,
  todayStr: string = getUtcDateString(),
): Promise<StreakSummary> {
  const [activityRows, submissionCountsByDate] = await Promise.all([
    db
      .select({
        activityDate: userDailyActivity.activityDate,
        solvesCount: userDailyActivity.solvesCount,
      })
      .from(userDailyActivity)
      .where(
        and(
          eq(userDailyActivity.userId, userId),
          gt(userDailyActivity.solvesCount, 0),
        ),
      ),
    getPassedSolveCountsByUtcDate(userId),
  ])

  const existingByDate = new Map<string, number>()
  for (const row of activityRows) {
    existingByDate.set(row.activityDate, row.solvesCount)
  }

  // Backfill any dates present in passed submissions that are missing or stale
  // in `easyshell_user_daily_activity`.
  const rowsToUpsert: Array<{
    userId: string
    activityDate: string
    solvesCount: number
  }> = []
  for (const [activityDate, solvesCount] of submissionCountsByDate) {
    const existing = existingByDate.get(activityDate) ?? 0
    if (solvesCount > existing) {
      rowsToUpsert.push({ userId, activityDate, solvesCount })
    }
  }

  if (rowsToUpsert.length > 0) {
    try {
      await db
        .insert(userDailyActivity)
        .values(rowsToUpsert)
        .onConflictDoUpdate({
          target: [userDailyActivity.userId, userDailyActivity.activityDate],
          set: {
            solvesCount: sql`GREATEST(${userDailyActivity.solvesCount}, excluded.solves_count)`,
            updatedAt: new Date(),
          },
        })
    } catch {
      // Best-effort sync; streak calculation still succeeds from merged dates.
    }
  }

  const allActiveDates = new Set<string>([
    ...existingByDate.keys(),
    ...submissionCountsByDate.keys(),
  ])

  return calculateStreak(Array.from(allActiveDates), todayStr)
}

/**
 * Returns the Daily Challenge problem for a given UTC date (default: today).
 */
export async function getDailyChallengeForDate(
  dateStr: string = getUtcDateString(),
) {
  const slugs = await getProblems()
  const problems = await Promise.all(
    slugs.map((slug) => getPublicProblemInfo(slug)),
  )
  const problem = selectDailyChallenge(problems, dateStr)
  return {
    date: dateStr,
    problem,
  }
}

/**
 * Returns whether the user has solved a problem, how many hints they revealed
 * on it, and an optional elapsed solve duration (seconds) when measurable.
 */
export async function getUserProblemDailySummary(
  userId: string,
  problemId: number,
): Promise<{
  solved: boolean
  hintsUsed: number
  elapsedSeconds: number | null
}> {
  const [revealedHints, problemSubmissions, firstSession] = await Promise.all([
    getUserRevealedHintsForProblem(userId, problemId),
    db
      .select({
        submissionId: submissions.id,
        submittedAt: submissions.submittedAt,
        passed:
          sql<boolean>`cast(bool_and(${submissionTestcases.passed}) as boolean)`.as(
            "passed",
          ),
      })
      .from(submissions)
      .innerJoin(
        submissionTestcases,
        eq(submissions.id, submissionTestcases.submissionId),
      )
      .where(
        and(
          eq(submissions.userId, userId),
          eq(submissions.problemId, problemId),
        ),
      )
      .groupBy(submissions.id, submissions.submittedAt),
    db
      .select({ createdAt: terminalSessions.createdAt })
      .from(terminalSessions)
      .where(
        and(
          eq(terminalSessions.userId, userId),
          eq(terminalSessions.problemId, problemId),
        ),
      ),
  ])

  const passedSubs = problemSubmissions
    .filter((s) => s.passed)
    .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime())

  const solved = passedSubs.length > 0

  let elapsedSeconds: number | null = null
  if (solved) {
    const firstPassAt = passedSubs[0]!.submittedAt.getTime()
    const earliestStartCandidates: number[] = []

    for (const s of problemSubmissions) {
      earliestStartCandidates.push(s.submittedAt.getTime())
    }
    for (const sess of firstSession) {
      if (sess.createdAt.getTime() <= firstPassAt) {
        earliestStartCandidates.push(sess.createdAt.getTime())
      }
    }

    if (earliestStartCandidates.length > 0) {
      const startAt = Math.min(...earliestStartCandidates)
      const diffSec = Math.round((firstPassAt - startAt) / 1000)
      // Only report meaningful in-session durations (> 0s and < 24h)
      if (diffSec > 0 && diffSec < 86_400) {
        elapsedSeconds = diffSec
      }
    }
  }

  return {
    solved,
    hintsUsed: revealedHints.length,
    elapsedSeconds,
  }
}
