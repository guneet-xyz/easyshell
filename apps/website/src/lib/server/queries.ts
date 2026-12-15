// DEPRECATED
// TODO: Remove this file
import { and, desc, eq, inArray, sql } from "drizzle-orm"

import {
  accounts,
  bookmarks,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
} from "@easyshell/db/schema"

import { db } from "@/db"
import { getProblemSlugFromId } from "@/lib/server/problems"

export const SUBMISSION_INPUT_PREVIEW_LENGTH = 200
export const DEFAULT_USER_SUBMISSIONS_LIMIT = 50
export const MAX_USER_SUBMISSIONS_LIMIT = 100

export type UserSubmissionSummary = {
  id: number
  input: string
  submittedAt: Date
  status: "running" | "passed" | "failed"
  passedCount: number
  totalCount: number
  score: number | null
  maxScore: number | null
  attemptNumber: number
}

export type UserSubmissionsPage = {
  submissions: UserSubmissionSummary[]
  totalCount: number
  hasMore: boolean
}

export async function getUserSubmissions({
  problemId,
  userId,
  limit = DEFAULT_USER_SUBMISSIONS_LIMIT,
  offset = 0,
}: {
  problemId: number
  userId: string
  limit?: number
  offset?: number
}): Promise<UserSubmissionsPage> {
  const safeLimit = Number.isFinite(limit)
    ? Math.min(Math.max(1, Math.trunc(limit)), MAX_USER_SUBMISSIONS_LIMIT)
    : DEFAULT_USER_SUBMISSIONS_LIMIT
  const safeOffset = Number.isFinite(offset)
    ? Math.max(0, Math.trunc(offset))
    : 0

  const recentSubmissions = db.$with("recent_submissions").as(
    db
      .select({
        id: submissions.id,
        input:
          sql<string>`left(${submissions.input}, ${SUBMISSION_INPUT_PREVIEW_LENGTH})`.as(
            "input_preview",
          ),
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.problemId, problemId),
          eq(submissions.userId, userId),
        ),
      )
      .orderBy(desc(submissions.submittedAt), desc(submissions.id))
      .limit(safeLimit)
      .offset(safeOffset),
  )

  const rows = await db
    .with(recentSubmissions)
    .select({
      id: recentSubmissions.id,
      input: recentSubmissions.input,
      submittedAt: recentSubmissions.submittedAt,
      isRunning:
        sql<boolean>`coalesce(bool_or(${submissionTestcaseQueue.status} in ('pending', 'running')), false)`.as(
          "is_running",
        ),
      totalCount:
        sql<number>`count(${submissionTestcaseQueue.testcaseId})::int`.as(
          "total_count",
        ),
      passedCount:
        sql<number>`count(*) filter (where ${submissionTestcaseQueue.status} = 'finished' and ${submissionTestcases.passed} = true)::int`.as(
          "passed_count",
        ),
      score: sql<
        number | null
      >`sum(case when jsonb_typeof(${submissionTestcases.verificationResult}->'score') = 'number' then (${submissionTestcases.verificationResult}->>'score')::double precision end)`.as(
        "score",
      ),
      maxScore: sql<
        number | null
      >`sum(case when jsonb_typeof(${submissionTestcases.verificationResult}->'max_score') = 'number' then (${submissionTestcases.verificationResult}->>'max_score')::double precision end)`.as(
        "max_score",
      ),
      totalSubmissions:
        sql<number>`(select count(*)::int from ${submissions} where ${submissions.problemId} = ${problemId} and ${submissions.userId} = ${userId})`.as(
          "total_submissions",
        ),
    })
    .from(recentSubmissions)
    .leftJoin(
      submissionTestcaseQueue,
      eq(submissionTestcaseQueue.submissionId, recentSubmissions.id),
    )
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
    .groupBy(
      recentSubmissions.id,
      recentSubmissions.input,
      recentSubmissions.submittedAt,
    )
    .orderBy(desc(recentSubmissions.submittedAt), desc(recentSubmissions.id))

  const totalSubmissions =
    rows.length > 0 ? Number(rows[0]!.totalSubmissions) : 0

  const mapped: UserSubmissionSummary[] = rows.map((row, idx) => {
    const running = Boolean(row.isRunning)
    const totalCount = Number(row.totalCount)
    const passedCount = Number(row.passedCount)
    const passed = !running && totalCount > 0 && passedCount === totalCount
    const score =
      row.score !== null && row.score !== undefined ? Number(row.score) : null
    const maxScore =
      row.maxScore !== null && row.maxScore !== undefined
        ? Number(row.maxScore)
        : null

    return {
      id: row.id,
      input: row.input,
      submittedAt: row.submittedAt,
      status: running
        ? ("running" as const)
        : passed
          ? ("passed" as const)
          : ("failed" as const),
      passedCount,
      totalCount,
      score,
      maxScore,
      attemptNumber: Math.max(1, totalSubmissions - safeOffset - idx),
    }
  })

  return {
    submissions: mapped,
    totalCount: totalSubmissions,
    hasMore: safeOffset + mapped.length < totalSubmissions,
  }
}

export async function isProblemBookmarked({
  problemId,
  userId,
}: {
  problemId: number
  userId: string
}) {
  const result = await db
    .select()
    .from(bookmarks)
    .where(
      and(eq(bookmarks.problemId, problemId), eq(bookmarks.userId, userId)),
    )
    .limit(1)
  return result.length > 0
}

export async function getUserProviders(userId: string) {
  const results = await db
    .select({
      provider: accounts.providerId,
    })
    .from(accounts)
    .where(eq(accounts.userId, userId))

  const providers = {
    github: results.some((result) => result.provider === "github"),
    discord: results.some((result) => result.provider === "discord"),
    google: results.some((result) => result.provider === "google"),
  }

  return providers
}

export function buildUserProblemStatusesQuery(
  userId: string,
  uniqueProblemIds: ReadonlyArray<number>,
  database: typeof db = db,
) {
  return database
    .select({
      problemId: submissions.problemId,
      submissionId: submissions.id,
      totalTestcases:
        sql<number>`count(${submissionTestcases.testcaseId})::int`.as(
          "total_testcases",
        ),
      allPassed:
        sql<boolean>`coalesce(bool_and(${submissionTestcases.passed}), false)`.as(
          "all_passed",
        ),
    })
    .from(submissions)
    .leftJoin(
      submissionTestcases,
      eq(submissions.id, submissionTestcases.submissionId),
    )
    .where(
      and(
        eq(submissions.userId, userId),
        inArray(submissions.problemId, [...uniqueProblemIds]),
      ),
    )
    .groupBy(submissions.problemId, submissions.id)
}

/**
 * Bounded per-problem solve status lookup for a specific set of problem IDs.
 * Hits the `(user_id, problem_id, submitted_at)` composite index instead of
 * scanning full submission history across the entire catalog.
 */
export async function getUserProblemStatuses(
  userId: string,
  problemIds: ReadonlyArray<number>,
): Promise<Record<number, "solved" | "attempted">> {
  if (!userId) return {}

  const uniqueProblemIds = Array.from(
    new Set(problemIds.filter((id) => Number.isInteger(id))),
  )
  if (uniqueProblemIds.length === 0) return {}

  const rows = await buildUserProblemStatusesQuery(userId, uniqueProblemIds)

  const statuses: Record<number, "solved" | "attempted"> = {}
  for (const row of rows) {
    const solved = Number(row.totalTestcases) > 0 && Boolean(row.allPassed)
    if (solved) {
      statuses[row.problemId] = "solved"
    } else if (statuses[row.problemId] !== "solved") {
      statuses[row.problemId] = "attempted"
    }
  }

  return statuses
}

/**
 * Single indexed SQL query returning at most one `(problem_id, passed)` row per
 * attempted/solved problem for a user via `GROUP BY problem_id`.
 *
 * Uses `submissions_user_problem_submitted_at_idx` (`WHERE user_id = $1`) and
 * aggregates per-submission pass status inside PostgreSQL so Node.js never loads
 * full submission history (even for users with thousands of submissions).
 */
export function buildAllUserProblemStatusesQuery(
  userId: string,
  database: typeof db = db,
) {
  const perSubmission = database.$with("user_submission_results").as(
    database
      .select({
        problemId: submissions.problemId,
        solved:
          sql<boolean>`(count(${submissionTestcases.testcaseId}) > 0 and coalesce(bool_and(${submissionTestcases.passed}), false))`.as(
            "solved",
          ),
      })
      .from(submissions)
      .leftJoin(
        submissionTestcases,
        eq(submissions.id, submissionTestcases.submissionId),
      )
      .where(eq(submissions.userId, userId))
      .groupBy(submissions.problemId, submissions.id),
  )

  return database
    .with(perSubmission)
    .select({
      problemId: perSubmission.problemId,
      passed:
        sql<boolean>`coalesce(bool_or(${perSubmission.solved}), false)`.as(
          "passed",
        ),
    })
    .from(perSubmission)
    .groupBy(perSubmission.problemId)
}

export async function getAllUserProblemStatuses(
  userId: string,
): Promise<Record<number, "solved" | "attempted">> {
  if (!userId) return {}

  const rows = await buildAllUserProblemStatusesQuery(userId)

  const statuses: Record<number, "solved" | "attempted"> = {}
  for (const row of rows) {
    statuses[row.problemId] = row.passed ? "solved" : "attempted"
  }

  return statuses
}

export async function getUserSubmissionStats(
  userId: string,
): Promise<{ problems: Record<string, "solved" | "attempted"> }> {
  const user_submissions = db.$with("user_submissions").as(
    db
      .select({
        submissionId: submissions.id,
      })
      .from(submissions)
      .where(eq(submissions.userId, userId)),
  )

  const user_submission_testcases = db.$with("user_submission_testcases").as(
    db
      .with(user_submissions)
      .select({
        submissionId: user_submissions.submissionId,
        testcaseId: submissionTestcases.testcaseId,
        passed: submissionTestcases.passed,
      })
      .from(user_submissions)
      .innerJoin(
        submissionTestcases,
        eq(user_submissions.submissionId, submissionTestcases.submissionId),
      ),
  )

  const user_submission_passed = db.$with("user_submission_passed").as(
    db
      .with(user_submission_testcases)
      .select({
        submissionId: user_submission_testcases.submissionId,
        passed:
          sql<boolean>`cast(bool_and(${user_submission_testcases.passed}) as boolean)`.as(
            "passed",
          ),
      })
      .from(user_submission_testcases)
      .groupBy(user_submission_testcases.submissionId),
  )

  const user_problem_passed = db.$with("user_problem_passed").as(
    db
      .with(user_submission_passed)
      .select({
        problemId: submissions.problemId,
        passed:
          sql<boolean>`cast(bool_or(${user_submission_passed.passed}) as boolean)`.as(
            "passed",
          ),
      })
      .from(submissions)
      .innerJoin(
        user_submission_passed,
        eq(submissions.id, user_submission_passed.submissionId),
      )
      .groupBy(submissions.problemId),
  )

  const result = await db
    .with(user_problem_passed)
    .select()
    .from(user_problem_passed)

  const result_map: Record<string, "solved" | "attempted"> = {}
  for (const { problemId, passed } of result) {
    const slug = await getProblemSlugFromId(problemId)
    result_map[slug] = passed ? "solved" : "attempted"
  }

  return {
    problems: result_map,
  }
}
