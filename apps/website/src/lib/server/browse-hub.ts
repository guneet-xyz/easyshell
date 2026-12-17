import { eq, sql } from "drizzle-orm"

import { submissions, submissionTestcases } from "@easyshell/db/schema"

import { db } from "@/db"
import type { ProblemSolveStatus } from "@/lib/series"
import { getUserBookmarks } from "@/lib/server/bookmarks"
import {
  backfillUserDailyActivity,
  getUserStreak,
} from "@/lib/server/daily-activity"
import {
  getUtcDateString,
  type StreakSummary,
} from "@/lib/server/daily-challenge"
import { getUserFirstTryProblemIds } from "@/lib/server/queries"

export interface UserBrowseProgress {
  statusesByProblemId: Record<number, ProblemSolveStatus>
  firstTryProblemIds: Array<number>
  lastActivityByProblemId: Record<number, number>
  bookmarkedProblemIds: Array<number>
  streak: StreakSummary
}

function normalizeTimestampMs(raw: Date | string | number | null): number {
  if (raw === null || raw === undefined) return 0
  if (raw instanceof Date) {
    const ms = raw.getTime()
    return Number.isFinite(ms) && ms > 0 ? ms : 0
  }
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : 0
  }
  const parsed = new Date(raw).getTime()
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

/**
 * Fetches all per-problem submission statuses, most recent graded submission
 * timestamps, bookmarks, and current streak for a user in one batched parallel
 * round-trip (zero N+1 queries).
 */
export async function getUserBrowseProgress(
  userId: string,
  todayStr: string = getUtcDateString(),
): Promise<UserBrowseProgress> {
  if (!userId) {
    throw new Error("userId is required to load browse progress")
  }

  const userSubmissions = db.$with("browse_user_submissions").as(
    db
      .select({
        submissionId: submissions.id,
        problemId: submissions.problemId,
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .where(eq(submissions.userId, userId)),
  )

  const gradedSubmissions = db.$with("browse_graded_submissions").as(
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

  const problemSummaryQuery = db
    .with(gradedSubmissions)
    .select({
      problemId: gradedSubmissions.problemId,
      passed:
        sql<boolean>`cast(bool_or(${gradedSubmissions.passed}) as boolean)`.as(
          "passed",
        ),
      lastSubmittedAt: sql<
        Date | string
      >`max(${gradedSubmissions.submittedAt})`.as("last_submitted_at"),
    })
    .from(gradedSubmissions)
    .groupBy(gradedSubmissions.problemId)

  const [summaryRows, firstTryIdSet, bookmarkedProblemIds, initialStreak] =
    await Promise.all([
      problemSummaryQuery,
      getUserFirstTryProblemIds(userId),
      getUserBookmarks(userId),
      getUserStreak(userId, todayStr, { backfillIfEmpty: false }),
    ])

  const hasSolvedProblem = summaryRows.some((row) => row.passed)
  const streak =
    initialStreak.totalActiveDays === 0 && hasSolvedProblem
      ? await backfillUserDailyActivity(userId, todayStr)
      : initialStreak

  const statusesByProblemId: Record<number, ProblemSolveStatus> = {}
  const lastActivityByProblemId: Record<number, number> = {}
  const firstTryProblemIds: Array<number> = []

  for (const row of summaryRows) {
    statusesByProblemId[row.problemId] = row.passed ? "solved" : "attempted"
    if (row.passed && firstTryIdSet.has(row.problemId)) {
      firstTryProblemIds.push(row.problemId)
    }
    const ms = normalizeTimestampMs(row.lastSubmittedAt)
    if (ms > 0) {
      lastActivityByProblemId[row.problemId] = ms
    }
  }

  return {
    statusesByProblemId,
    firstTryProblemIds,
    lastActivityByProblemId,
    bookmarkedProblemIds,
    streak,
  }
}
