// DEPRECATED
// TODO: Remove this file
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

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
  /** `not_graded`: not every testcase could be graded, and none was wrong. */
  status: "running" | "passed" | "failed" | "not_graded"
  passedCount: number
  notGradedCount: number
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
      wrongCount:
        sql<number>`count(*) filter (where ${submissionTestcaseQueue.status} = 'finished' and ${submissionTestcases.passed} is not true)::int`.as(
          "wrong_count",
        ),
      notGradedCount:
        sql<number>`count(*) filter (where ${submissionTestcaseQueue.status} = 'failed')::int`.as(
          "not_graded_count",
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
    const notGradedCount = Number(row.notGradedCount)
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
          : notGradedCount > 0 && Number(row.wrongCount) === 0
            ? ("not_graded" as const)
            : ("failed" as const),
      passedCount,
      notGradedCount,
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

export type UserProviders = {
  github: boolean
  discord: boolean
  google: boolean
  accountIds: Partial<Record<"github" | "discord" | "google", string>>
}

export async function getUserProviders(userId: string): Promise<UserProviders> {
  const results = await db
    .select({
      id: accounts.id,
      provider: accounts.providerId,
    })
    .from(accounts)
    .where(eq(accounts.userId, userId))

  const accountIds: UserProviders["accountIds"] = {}
  for (const result of results) {
    if (
      (result.provider === "github" ||
        result.provider === "discord" ||
        result.provider === "google") &&
      accountIds[result.provider] === undefined
    ) {
      accountIds[result.provider] = result.id
    }
  }

  return {
    github: accountIds.github !== undefined,
    discord: accountIds.discord !== undefined,
    google: accountIds.google !== undefined,
    accountIds,
  }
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

export interface FirstTrySubmissionRecord {
  problemId: number
  submissionId: number
  submittedAt: Date
  queuedTestcases: ReadonlyArray<{
    testcaseId: number
    status: "pending" | "running" | "finished" | "failed" | "cancelled"
  }>
  gradedTestcases: ReadonlyArray<{
    testcaseId: number
    passed: boolean
  }>
}

/**
 * Pure reference evaluator matching `buildUserFirstTryProblemsQuery`:
 * selects each problem's earliest submission (by `submittedAt ASC, submissionId ASC`)
 * that has at least one graded testcase row, and marks the problem as First Try iff
 * that submission has >= 1 queued testcase and every queued testcase is `finished`
 * with a corresponding graded `passed === true` row.
 */
export function evaluateFirstTryProblemIds(
  records: ReadonlyArray<FirstTrySubmissionRecord>,
): Set<number> {
  const earliestByProblem = new Map<number, FirstTrySubmissionRecord>()

  for (const record of records) {
    if (record.gradedTestcases.length === 0) continue
    const existing = earliestByProblem.get(record.problemId)
    if (!existing) {
      earliestByProblem.set(record.problemId, record)
      continue
    }
    const timeDiff =
      record.submittedAt.getTime() - existing.submittedAt.getTime()
    if (
      timeDiff < 0 ||
      (timeDiff === 0 && record.submissionId < existing.submissionId)
    ) {
      earliestByProblem.set(record.problemId, record)
    }
  }

  const result = new Set<number>()
  for (const [problemId, earliest] of earliestByProblem.entries()) {
    if (earliest.queuedTestcases.length === 0) continue
    const gradedByTestcaseId = new Map<number, boolean>()
    for (const tc of earliest.gradedTestcases) {
      gradedByTestcaseId.set(tc.testcaseId, tc.passed)
    }
    const allFinishedAndPassed = earliest.queuedTestcases.every(
      (q) =>
        q.status === "finished" &&
        gradedByTestcaseId.get(q.testcaseId) === true,
    )
    if (allFinishedAndPassed) {
      result.add(problemId)
    }
  }

  return result
}

export function buildUserFirstTryProblemsQuery(
  userId: string,
  uniqueProblemIds?: ReadonlyArray<number>,
  database: typeof db = db,
) {
  const hasFilter = Boolean(uniqueProblemIds && uniqueProblemIds.length > 0)
  const whereClause = hasFilter
    ? and(
        eq(submissions.userId, userId),
        inArray(submissions.problemId, [...uniqueProblemIds!]),
        sql`exists (select 1 from ${submissionTestcases} where ${submissionTestcases.submissionId} = ${submissions.id})`,
      )
    : and(
        eq(submissions.userId, userId),
        sql`exists (select 1 from ${submissionTestcases} where ${submissionTestcases.submissionId} = ${submissions.id})`,
      )

  const earliestGraded = database.$with("user_earliest_graded_submissions").as(
    database
      .selectDistinctOn([submissions.problemId], {
        problemId: submissions.problemId,
        submissionId: submissions.id,
      })
      .from(submissions)
      .where(whereClause)
      .orderBy(
        submissions.problemId,
        asc(submissions.submittedAt),
        asc(submissions.id),
      ),
  )

  return database
    .with(earliestGraded)
    .select({
      problemId: earliestGraded.problemId,
      submissionId: earliestGraded.submissionId,
      firstTry:
        sql<boolean>`(count(${submissionTestcaseQueue.testcaseId}) > 0 and coalesce(bool_and(${submissionTestcaseQueue.status} = 'finished' and coalesce(${submissionTestcases.passed}, false) = true), false))`.as(
          "first_try",
        ),
    })
    .from(earliestGraded)
    .leftJoin(
      submissionTestcaseQueue,
      eq(submissionTestcaseQueue.submissionId, earliestGraded.submissionId),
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
    .groupBy(earliestGraded.problemId, earliestGraded.submissionId)
}

/**
 * Returns the set of problem IDs that `userId` solved on their first graded
 * submission (earliest submission with at least one graded testcase where every
 * queued testcase finished and passed). Unifies both `script` and `live_verify`
 * submissions without requiring any schema migration.
 */
export async function getUserFirstTryProblemIds(
  userId: string,
  problemIds?: ReadonlyArray<number>,
): Promise<Set<number>> {
  if (!userId) return new Set<number>()

  let uniqueProblemIds: Array<number> | undefined
  if (problemIds !== undefined) {
    uniqueProblemIds = Array.from(
      new Set(problemIds.filter((id) => Number.isInteger(id))),
    )
    if (uniqueProblemIds.length === 0) return new Set<number>()
  }

  const rows = await buildUserFirstTryProblemsQuery(userId, uniqueProblemIds)
  const firstTryIds = new Set<number>()
  for (const row of rows) {
    if (Boolean(row.firstTry)) {
      firstTryIds.add(row.problemId)
    }
  }
  return firstTryIds
}

/**
 * Checks whether a specific submission represents a first-try solve for `userId`.
 */
export async function isFirstTrySubmission(
  userId: string,
  submissionId: number,
): Promise<boolean> {
  if (!userId || !Number.isInteger(submissionId) || submissionId <= 0) {
    return false
  }

  const submissionRows = await db
    .select({ problemId: submissions.problemId })
    .from(submissions)
    .where(
      and(eq(submissions.id, submissionId), eq(submissions.userId, userId)),
    )
    .limit(1)

  const problemId = submissionRows[0]?.problemId
  if (problemId === undefined) return false

  const rows = await buildUserFirstTryProblemsQuery(userId, [problemId])
  return rows.some(
    (row) => Boolean(row.firstTry) && row.submissionId === submissionId,
  )
}

export async function getUserSubmissionStats(userId: string): Promise<{
  problems: Record<string, "solved" | "attempted">
  firstTryProblems: Record<string, boolean>
}> {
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

  const [result, firstTryProblemIds] = await Promise.all([
    db.with(user_problem_passed).select().from(user_problem_passed),
    getUserFirstTryProblemIds(userId),
  ])

  const result_map: Record<string, "solved" | "attempted"> = {}
  const first_try_map: Record<string, boolean> = {}
  for (const { problemId, passed } of result) {
    const slug = await getProblemSlugFromId(problemId)
    result_map[slug] = passed ? "solved" : "attempted"
    if (passed && firstTryProblemIds.has(problemId)) {
      first_try_map[slug] = true
    }
  }

  return {
    problems: result_map,
    firstTryProblems: first_try_map,
  }
}
