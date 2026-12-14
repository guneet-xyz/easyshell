import { and, eq, gte, lt, sql } from "drizzle-orm"

import type { Database } from "./index"
import {
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  userDailyActivity,
} from "./schema"

const UTC_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export type DailyActivityDbExecutor = Pick<Database, "select" | "insert">

/**
 * Formats a Date as a UTC `YYYY-MM-DD` string.
 */
export function getUtcDateString(date: Date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

/**
 * Parses a strict UTC `YYYY-MM-DD` date string into its half-open UTC day
 * interval `[start, end)` (`[YYYY-MM-DDT00:00:00.000Z, nextDayT00:00:00.000Z)`).
 */
export function getUtcDateWindow(activityDate: string): {
  start: Date
  end: Date
} {
  const match = UTC_DATE_RE.exec(activityDate)
  if (!match) {
    throw new Error(`Invalid UTC activity date: ${activityDate}`)
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const start = new Date(Date.UTC(year, month - 1, day))

  if (
    start.getUTCFullYear() !== year ||
    start.getUTCMonth() !== month - 1 ||
    start.getUTCDate() !== day
  ) {
    throw new Error(`Invalid UTC activity date: ${activityDate}`)
  }

  const end = new Date(Date.UTC(year, month - 1, day + 1))
  return { start, end }
}

/**
 * Correlated semi-/anti-join predicate matching `submissions` rows that have
 * at least one graded testcase, zero failed testcases, and zero unfinished
 * queue items. Uses the PKs of `submission_testcase` and
 * `submission_testcase_queue`.
 */
export function buildPassedSubmissionPredicate() {
  return and(
    sql`exists (select 1 from ${submissionTestcases} where ${submissionTestcases.submissionId} = ${submissions.id})`,
    sql`not exists (select 1 from ${submissionTestcases} where ${submissionTestcases.submissionId} = ${submissions.id} and ${submissionTestcases.passed} = false)`,
    sql`not exists (select 1 from ${submissionTestcaseQueue} where ${submissionTestcaseQueue.submissionId} = ${submissions.id} and ${submissionTestcaseQueue.status} <> 'finished')`,
  )
}

/**
 * Counts distinct solved `problem_id`s for a user strictly within the single
 * UTC date window `[start, end)`, utilizing
 * `submissions_user_submitted_at_id_idx` (`(user_id, submitted_at DESC, id DESC)`).
 */
export async function countPassedProblemsForUtcDate(
  exec: DailyActivityDbExecutor,
  userId: string,
  activityDate: string,
): Promise<number> {
  const { start, end } = getUtcDateWindow(activityDate)

  const row = (
    await exec
      .select({
        solvesCount:
          sql<number>`count(distinct ${submissions.problemId})::int`.as(
            "solves_count",
          ),
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          gte(submissions.submittedAt, start),
          lt(submissions.submittedAt, end),
          buildPassedSubmissionPredicate(),
        ),
      )
  )[0]

  return Number(row?.solvesCount ?? 0)
}

/**
 * Records a solved problem on a given UTC `YYYY-MM-DD` date in
 * `easyshell_user_daily_activity` (idempotent upsert keeping the higher count),
 * scoping the solve-count recalculation strictly to that single UTC date.
 */
export async function recordUserDailySolve(
  exec: DailyActivityDbExecutor,
  userId: string,
  activityDate: string = getUtcDateString(),
): Promise<void> {
  const dayCount = await countPassedProblemsForUtcDate(
    exec,
    userId,
    activityDate,
  )
  const solvesCount = Math.max(1, dayCount)
  const now = new Date()

  await exec
    .insert(userDailyActivity)
    .values({
      userId,
      activityDate,
      solvesCount,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userDailyActivity.userId, userDailyActivity.activityDate],
      set: {
        solvesCount: sql`GREATEST(${userDailyActivity.solvesCount}, ${solvesCount})`,
        updatedAt: now,
      },
    })
}

/**
 * Checks whether all queued testcases for `submissionId` are `finished` and
 * `passed === true`, and if so records the daily solve for the submission's
 * UTC `submittedAt` date.
 *
 * Returns `true` when daily activity was recorded, `false` when the submission
 * is incomplete or has any failed testcase.
 */
export async function recordSubmissionDailySolveIfPassed(
  exec: DailyActivityDbExecutor,
  submissionId: number,
  userId: string,
  submittedAt: Date,
): Promise<boolean> {
  const testcases = await exec
    .select({
      status: submissionTestcaseQueue.status,
      passed: submissionTestcases.passed,
    })
    .from(submissionTestcaseQueue)
    .leftJoin(
      submissionTestcases,
      and(
        eq(
          submissionTestcaseQueue.submissionId,
          submissionTestcases.submissionId,
        ),
        eq(submissionTestcaseQueue.testcaseId, submissionTestcases.testcaseId),
      ),
    )
    .where(eq(submissionTestcaseQueue.submissionId, submissionId))

  const allPassed =
    testcases.length > 0 &&
    testcases.every(
      (testcase) => testcase.status === "finished" && testcase.passed === true,
    )

  if (!allPassed) {
    return false
  }

  await recordUserDailySolve(exec, userId, getUtcDateString(submittedAt))
  return true
}
