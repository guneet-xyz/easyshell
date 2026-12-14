import { and, desc, eq, gt, sql } from "drizzle-orm"

import {
  buildPassedSubmissionPredicate,
  recordUserDailySolve as recordUserDailySolveInDb,
} from "@easyshell/db/daily-activity"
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

/** Maximum number of distinct active UTC days materialized during a one-time backfill. */
export const DAILY_ACTIVITY_BACKFILL_MAX_DAYS = 3650

export interface GetUserStreakOptions {
  /**
   * When `true` (default), if `easyshell_user_daily_activity` has 0 rows for
   * the user, performs a cheap `LIMIT 1` passed-submission check and runs a
   * one-time bounded backfill so legacy pre-migration solves are preserved.
   *
   * Callers that already know whether the user has solved any problems (such
   * as `getUserBrowseProgress`) can pass `false` for a strictly read-only
   * lookup and call `backfillUserDailyActivity()` only when needed.
   */
  backfillIfEmpty?: boolean
}

/**
 * Records a solved problem on a given UTC `YYYY-MM-DD` date in
 * `easyshell_user_daily_activity` (idempotent upsert keeping the higher count),
 * scoping the solve-count query strictly to that single UTC date window.
 */
export async function recordUserDailySolve(
  userId: string,
  activityDate: string = getUtcDateString(),
): Promise<void> {
  await recordUserDailySolveInDb(db, userId, activityDate)
}

/**
 * Checks whether the user has at least one fully-passed submission using a
 * bounded `LIMIT 1` lookup on `submissions_user_submitted_at_id_idx`.
 */
async function userHasAnyPassedSubmission(userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(eq(submissions.userId, userId), buildPassedSubmissionPredicate()),
    )
    .limit(1)

  return rows.length > 0
}

/**
 * Performs a bounded one-time historical backfill of `easyshell_user_daily_activity`
 * from passed submissions aggregated by UTC date in SQL (at most one row per
 * active UTC day, capped at `DAILY_ACTIVITY_BACKFILL_MAX_DAYS`), and returns
 * the resulting `StreakSummary`.
 */
export async function backfillUserDailyActivity(
  userId: string,
  todayStr: string = getUtcDateString(),
): Promise<StreakSummary> {
  const activityDateExpr = sql<string>`to_char(${submissions.submittedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`

  const rows = await db
    .select({
      activityDate: activityDateExpr.as("activity_date"),
      solvesCount:
        sql<number>`count(distinct ${submissions.problemId})::int`.as(
          "solves_count",
        ),
    })
    .from(submissions)
    .where(
      and(eq(submissions.userId, userId), buildPassedSubmissionPredicate()),
    )
    .groupBy(activityDateExpr)
    .orderBy(desc(activityDateExpr))
    .limit(DAILY_ACTIVITY_BACKFILL_MAX_DAYS)

  const now = new Date()
  const rowsToUpsert = rows
    .map((row) => ({
      userId,
      activityDate: row.activityDate,
      solvesCount: Number(row.solvesCount) || 0,
      updatedAt: now,
    }))
    .filter((row) => row.solvesCount > 0)

  if (rowsToUpsert.length > 0) {
    try {
      await db
        .insert(userDailyActivity)
        .values(rowsToUpsert)
        .onConflictDoUpdate({
          target: [userDailyActivity.userId, userDailyActivity.activityDate],
          set: {
            solvesCount: sql`GREATEST(${userDailyActivity.solvesCount}, excluded.solves_count)`,
            updatedAt: now,
          },
        })
    } catch {
      // Best-effort sync; streak calculation still succeeds from aggregated dates.
    }
  }

  return calculateStreak(
    rowsToUpsert.map((row) => row.activityDate),
    todayStr,
  )
}

/**
 * Computes a user's streak summary directly from `easyshell_user_daily_activity`.
 *
 * Steady-state reads are 100% pure reads (zero writes, zero submission scans).
 * When `user_daily_activity` is completely empty for a user and
 * `backfillIfEmpty` is enabled (default), performs a cheap `LIMIT 1` check and
 * runs a one-time bounded historical backfill if the user has pre-existing
 * passed submissions.
 */
export async function getUserStreak(
  userId: string,
  todayStr: string = getUtcDateString(),
  options: GetUserStreakOptions = {},
): Promise<StreakSummary> {
  const activityRows = await db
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
    )

  if (activityRows.length > 0) {
    return calculateStreak(
      activityRows.map((row) => row.activityDate),
      todayStr,
    )
  }

  if (options.backfillIfEmpty === false) {
    return calculateStreak([], todayStr)
  }

  const hasPassed = await userHasAnyPassedSubmission(userId)
  if (!hasPassed) {
    return calculateStreak([], todayStr)
  }

  return backfillUserDailyActivity(userId, todayStr)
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
