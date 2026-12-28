import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { drizzle } from "drizzle-orm/postgres-js"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as schema from "@easyshell/db/schema"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("@/lib/server/problems", () => ({
  getProblemSlugFromId: vi.fn().mockResolvedValue("sample-problem"),
}))

const cteSelectSpy = vi.fn()
const cteLimitSpy = vi.fn()
const cteOffsetSpy = vi.fn()
const outerSelectSpy = vi.fn()
const outerOrderBySpy = vi.fn()
const withSpy = vi.fn()
const dollarWithSpy = vi.fn()
const statusWhereSpy = vi.fn()
const statusGroupBySpy = vi.fn()
const allStatusesGroupBySpy = vi.fn()
const firstTryGroupBySpy = vi.fn()
const distinctOnWhereSpy = vi.fn()
const submissionLookupLimitSpy = vi.fn()
const userProvidersWhereSpy = vi.fn()

vi.mock("@/db", () => ({
  db: {
    $with: vi.fn((alias: string) => {
      dollarWithSpy(alias)
      return {
        as: vi.fn((qb: unknown) => ({
          _alias: alias,
          _qb: qb,
          id: { name: "id" },
          input: { name: "input_preview" },
          submittedAt: { name: "submitted_at" },
          problemId: { name: "problem_id" },
          submissionId: { name: "submission_id" },
          solved: { name: "solved" },
        })),
      }
    }),
    selectDistinctOn: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn((expr: unknown) => {
          distinctOnWhereSpy(expr)
          return {
            orderBy: vi.fn(() => ({})),
          }
        }),
      })),
    })),
    select: vi.fn((cols: Record<string, unknown>) => {
      cteSelectSpy(cols)
      return {
        from: vi.fn((table: unknown) => {
          if (table === schema.accounts) {
            return {
              where: userProvidersWhereSpy,
            }
          }
          return {
            where: vi.fn(() => ({
              limit: submissionLookupLimitSpy,
              orderBy: vi.fn(() => ({
                limit: vi.fn((n: number) => {
                  cteLimitSpy(n)
                  return {
                    offset: vi.fn((o: number) => {
                      cteOffsetSpy(o)
                      return { limit: n, offset: o }
                    }),
                  }
                }),
              })),
            })),
            leftJoin: vi.fn(() => ({
              where: vi.fn((expr: unknown) => {
                statusWhereSpy(expr)
                return {
                  groupBy: statusGroupBySpy,
                }
              }),
            })),
          }
        }),
      }
    }),
    with: vi.fn((...ctes: Array<{ _alias?: string }>) => {
      withSpy(ctes)
      const firstAlias = ctes[0]?._alias
      return {
        select: vi.fn((cols: Record<string, unknown>) => {
          outerSelectSpy(cols)
          return {
            from: vi.fn(() => ({
              groupBy: allStatusesGroupBySpy,
              leftJoin: vi.fn(() => ({
                leftJoin: vi.fn(() => ({
                  groupBy:
                    firstAlias === "user_earliest_graded_submissions"
                      ? firstTryGroupBySpy
                      : vi.fn(() => ({
                          orderBy: outerOrderBySpy,
                        })),
                })),
              })),
            })),
          }
        }),
      }
    }),
  },
}))

// ─── SUT import (dynamic, after mocks) ──────────────────────────────────────
const {
  DEFAULT_USER_SUBMISSIONS_LIMIT,
  MAX_USER_SUBMISSIONS_LIMIT,
  SUBMISSION_INPUT_PREVIEW_LENGTH,
  buildAllUserProblemStatusesQuery,
  buildUserFirstTryProblemsQuery,
  buildUserProblemStatusesQuery,
  evaluateFirstTryProblemIds,
  getAllUserProblemStatuses,
  getUserFirstTryProblemIds,
  getUserProblemStatuses,
  getUserProviders,
  getUserSubmissions,
  isFirstTrySubmission,
} = await import("@/lib/server/queries")

const pgDialect = new PgDialect()
const mockPgDb = drizzle.mock({ schema })

function renderSql(expr: unknown): { sql: string; params: unknown[] } {
  const unwrapped =
    typeof expr === "object" && expr !== null && "sql" in expr
      ? (expr as { sql: SQL }).sql
      : (expr as SQL)
  const query = pgDialect.sqlToQuery(unwrapped)
  return { sql: query.sql, params: query.params }
}

beforeEach(() => {
  vi.clearAllMocks()
  outerOrderBySpy.mockResolvedValue([])
  statusGroupBySpy.mockResolvedValue([])
  allStatusesGroupBySpy.mockResolvedValue([])
  firstTryGroupBySpy.mockResolvedValue([])
  submissionLookupLimitSpy.mockResolvedValue([])
  userProvidersWhereSpy.mockResolvedValue([])
})

describe("getUserSubmissions", () => {
  it("executes a single batched CTE query with server-side input truncation and SQL score aggregation", async () => {
    const t3 = new Date("2026-12-10T12:03:00Z")
    const t2 = new Date("2026-12-10T12:02:00Z")
    const t1 = new Date("2026-12-10T12:01:00Z")

    outerOrderBySpy.mockResolvedValueOnce([
      {
        id: 30,
        input: "echo running",
        submittedAt: t3,
        isRunning: true,
        totalCount: 3,
        passedCount: 1,
        wrongCount: 0,
        notGradedCount: 1,
        score: null,
        maxScore: null,
        totalSubmissions: 3,
      },
      {
        id: 20,
        input: "echo passed",
        submittedAt: t2,
        isRunning: false,
        totalCount: 2,
        passedCount: 2,
        wrongCount: 0,
        notGradedCount: 0,
        score: 100,
        maxScore: 100,
        totalSubmissions: 3,
      },
      {
        id: 10,
        input: "echo failed",
        submittedAt: t1,
        isRunning: false,
        totalCount: 2,
        passedCount: 1,
        wrongCount: 1,
        notGradedCount: 0,
        score: 0,
        maxScore: 100,
        totalSubmissions: 3,
      },
    ])

    const result = await getUserSubmissions({ problemId: 7, userId: "user-1" })

    // Exactly one batched CTE query — no N+1 per-submission queries
    expect(dollarWithSpy).toHaveBeenCalledTimes(1)
    expect(withSpy).toHaveBeenCalledTimes(1)
    expect(outerOrderBySpy).toHaveBeenCalledTimes(1)

    // Default pagination bounds applied
    expect(cteLimitSpy).toHaveBeenCalledWith(DEFAULT_USER_SUBMISSIONS_LIMIT)
    expect(cteOffsetSpy).toHaveBeenCalledWith(0)

    // CTE truncates submissions.input server-side to SUBMISSION_INPUT_PREVIEW_LENGTH
    const cteCols = cteSelectSpy.mock.calls[0]?.[0] as Record<string, unknown>
    const inputSql = renderSql(cteCols.input)
    expect(inputSql.sql).toContain("left(")
    expect(inputSql.params).toContain(SUBMISSION_INPUT_PREVIEW_LENGTH)

    // Outer query extracts only numeric score/max_score in SQL with jsonb_typeof guards
    // (never selects full JSONB blob and never throws 22P02 on non-numeric values)
    const outerCols = outerSelectSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(outerCols).not.toHaveProperty("verificationResult")
    const scoreSql = renderSql(outerCols.score).sql
    const maxScoreSql = renderSql(outerCols.maxScore).sql
    expect(scoreSql).toContain("jsonb_typeof(")
    expect(scoreSql).toContain("verification_result\"->'score') = 'number'")
    expect(scoreSql).toContain("verification_result\"->>'score'")
    expect(maxScoreSql).toContain("jsonb_typeof(")
    expect(maxScoreSql).toContain(
      "verification_result\"->'max_score') = 'number'",
    )
    expect(maxScoreSql).toContain("verification_result\"->>'max_score'")

    expect(result).toEqual({
      submissions: [
        {
          id: 30,
          input: "echo running",
          submittedAt: t3,
          status: "running",
          passedCount: 1,
          notGradedCount: 1,
          totalCount: 3,
          score: null,
          maxScore: null,
          attemptNumber: 3,
        },
        {
          id: 20,
          input: "echo passed",
          submittedAt: t2,
          status: "passed",
          passedCount: 2,
          notGradedCount: 0,
          totalCount: 2,
          score: 100,
          maxScore: 100,
          attemptNumber: 2,
        },
        {
          id: 10,
          input: "echo failed",
          submittedAt: t1,
          status: "failed",
          passedCount: 1,
          notGradedCount: 0,
          totalCount: 2,
          score: 0,
          maxScore: 100,
          attemptNumber: 1,
        },
      ],
      totalCount: 3,
      hasMore: false,
    })
  })

  it("returns empty page when user has no submissions", async () => {
    outerOrderBySpy.mockResolvedValueOnce([])

    const result = await getUserSubmissions({ problemId: 7, userId: "user-1" })

    expect(result).toEqual({
      submissions: [],
      totalCount: 0,
      hasMore: false,
    })
  })

  it("is only not graded if no testcase was wrong", async () => {
    const row = {
      input: "true",
      submittedAt: new Date("2026-12-10T12:00:00Z"),
      isRunning: false,
      totalCount: 3,
      score: null,
      maxScore: null,
      totalSubmissions: 2,
    }
    outerOrderBySpy.mockResolvedValueOnce([
      { ...row, id: 2, passedCount: 2, wrongCount: 0, notGradedCount: 1 },
      { ...row, id: 1, passedCount: 1, wrongCount: 1, notGradedCount: 1 },
    ])

    const { submissions } = await getUserSubmissions({
      problemId: 7,
      userId: "user-1",
    })
    expect(submissions).toMatchObject([
      { status: "not_graded", passedCount: 2, notGradedCount: 1 },
      { status: "failed", passedCount: 1, notGradedCount: 1 },
    ])
  })

  it("marks a submission with zero testcases as failed", async () => {
    const submittedAt = new Date("2026-12-10T12:00:00Z")
    outerOrderBySpy.mockResolvedValueOnce([
      {
        id: 1,
        input: "echo empty",
        submittedAt,
        isRunning: false,
        totalCount: 0,
        passedCount: 0,
        score: null,
        maxScore: null,
        totalSubmissions: 1,
      },
    ])

    const result = await getUserSubmissions({ problemId: 7, userId: "user-1" })

    expect(result.submissions[0]).toMatchObject({
      id: 1,
      status: "failed",
      passedCount: 0,
      totalCount: 0,
      attemptNumber: 1,
    })
  })

  it("computes attemptNumber and hasMore accurately across paginated offsets", async () => {
    const t = new Date("2026-12-10T12:00:00Z")
    outerOrderBySpy.mockResolvedValueOnce([
      {
        id: 8,
        input: "cmd 3",
        submittedAt: t,
        isRunning: false,
        totalCount: 1,
        passedCount: 1,
        score: null,
        maxScore: null,
        totalSubmissions: 5,
      },
      {
        id: 7,
        input: "cmd 2",
        submittedAt: t,
        isRunning: false,
        totalCount: 1,
        passedCount: 0,
        score: null,
        maxScore: null,
        totalSubmissions: 5,
      },
    ])

    const page = await getUserSubmissions({
      problemId: 7,
      userId: "user-1",
      limit: 2,
      offset: 2,
    })

    expect(cteLimitSpy).toHaveBeenCalledWith(2)
    expect(cteOffsetSpy).toHaveBeenCalledWith(2)
    expect(page.totalCount).toBe(5)
    expect(page.hasMore).toBe(true)
    expect(page.submissions.map((s) => s.attemptNumber)).toEqual([3, 2])
  })

  it("clamps limit and offset to safe server bounds", async () => {
    await getUserSubmissions({
      problemId: 7,
      userId: "user-1",
      limit: 9999,
      offset: -10,
    })
    expect(cteLimitSpy).toHaveBeenLastCalledWith(MAX_USER_SUBMISSIONS_LIMIT)
    expect(cteOffsetSpy).toHaveBeenLastCalledWith(0)

    await getUserSubmissions({
      problemId: 7,
      userId: "user-1",
      limit: 0,
      offset: Number.NaN,
    })
    expect(cteLimitSpy).toHaveBeenLastCalledWith(1)
    expect(cteOffsetSpy).toHaveBeenLastCalledWith(0)
  })

  it("propagates database errors on failure", async () => {
    outerOrderBySpy.mockRejectedValueOnce(new Error("connection reset"))

    await expect(
      getUserSubmissions({ problemId: 7, userId: "user-1" }),
    ).rejects.toThrow("connection reset")
  })
})

describe("getUserProblemStatuses", () => {
  it("compiles a bounded SQL query with inArray(problem_id, ...) pushdown (.toSQL())", () => {
    const compiled = buildUserProblemStatusesQuery(
      "user-42",
      [1, 15, 16],
      mockPgDb as never,
    ).toSQL()

    const sqlLower = compiled.sql.toLowerCase()
    expect(sqlLower).toContain('from "easyshell_submissions"')
    expect(sqlLower).toContain('left join "easyshell_submission_testcase"')
    expect(sqlLower).toContain(
      'where ("easyshell_submissions"."user_id" = $1 and "easyshell_submissions"."problem_id" in ($2, $3, $4))',
    )
    expect(sqlLower).toContain("count(")
    expect(sqlLower).toContain("coalesce(bool_and(")
    expect(sqlLower).toContain(
      'group by "easyshell_submissions"."problem_id", "easyshell_submissions"."id"',
    )
    expect(compiled.params).toEqual(["user-42", 1, 15, 16])
  })

  it("short-circuits without querying the database when userId or problemIds is empty", async () => {
    expect(await getUserProblemStatuses("user-1", [])).toEqual({})
    expect(await getUserProblemStatuses("", [1, 2])).toEqual({})
    expect(await getUserProblemStatuses("user-1", [Number.NaN, 1.5])).toEqual(
      {},
    )

    expect(cteSelectSpy).not.toHaveBeenCalled()
    expect(statusGroupBySpy).not.toHaveBeenCalled()
  })

  it("deduplicates problemIds and computes solved vs attempted accurately across partial fails, passes, and 0-testcase submissions", async () => {
    statusGroupBySpy.mockResolvedValueOnce([
      // Problem 1: multi-testcase partial fail -> attempted
      { problemId: 1, submissionId: 101, totalTestcases: 3, allPassed: false },
      // Problem 2: all testcases passed -> solved (even if an earlier submission failed)
      { problemId: 2, submissionId: 201, totalTestcases: 2, allPassed: true },
      { problemId: 2, submissionId: 200, totalTestcases: 2, allPassed: false },
      // Problem 3: earlier fail followed by later full pass -> solved
      { problemId: 3, submissionId: 300, totalTestcases: 2, allPassed: false },
      { problemId: 3, submissionId: 301, totalTestcases: 2, allPassed: true },
      // Problem 4: 0-testcase submission -> attempted (never solved)
      { problemId: 4, submissionId: 400, totalTestcases: 0, allPassed: false },
      // Problem 5: defensive 0-testcase with truthy allPassed -> still attempted
      { problemId: 5, submissionId: 500, totalTestcases: 0, allPassed: true },
    ])

    const statuses = await getUserProblemStatuses(
      "user-1",
      [1, 2, 2, 3, 4, 5, 1],
    )

    // Deduplicated IDs pushed into WHERE IN (...)
    const whereSql = renderSql(statusWhereSpy.mock.calls[0]?.[0])
    expect(whereSql.params).toEqual(["user-1", 1, 2, 3, 4, 5])

    expect(statuses).toEqual({
      1: "attempted",
      2: "solved",
      3: "solved",
      4: "attempted",
      5: "attempted",
    })
  })

  it("propagates database errors on failure", async () => {
    statusGroupBySpy.mockRejectedValueOnce(new Error("db timeout"))

    await expect(getUserProblemStatuses("user-1", [1, 2])).rejects.toThrow(
      "db timeout",
    )
  })
})

describe("getAllUserProblemStatuses", () => {
  it("compiles a single indexed CTE query grouped by problem_id returning at most 1 row per problem (.toSQL())", () => {
    const compiled = buildAllUserProblemStatusesQuery(
      "user-99",
      mockPgDb as never,
    ).toSQL()

    const sqlLower = compiled.sql.toLowerCase()
    expect(sqlLower).toContain('with "user_submission_results" as (')
    expect(sqlLower).toContain('from "easyshell_submissions"')
    expect(sqlLower).toContain('left join "easyshell_submission_testcase"')
    expect(sqlLower).toContain('where "easyshell_submissions"."user_id" = $1')
    expect(sqlLower).toContain("count(")
    expect(sqlLower).toContain("coalesce(bool_and(")
    expect(sqlLower).toContain(
      'group by "easyshell_submissions"."problem_id", "easyshell_submissions"."id"',
    )
    expect(sqlLower).toContain('coalesce(bool_or("solved"), false)')
    expect(sqlLower).toContain(
      'from "user_submission_results" group by "user_submission_results"."problem_id"',
    )
    // Never selects submission input or JSONB blobs
    expect(sqlLower).not.toContain('"input"')
    expect(sqlLower).not.toContain("verification_result")
    expect(compiled.params).toEqual(["user-99"])
  })

  it("short-circuits without querying the database when userId is empty", async () => {
    expect(await getAllUserProblemStatuses("")).toEqual({})
    expect(dollarWithSpy).not.toHaveBeenCalled()
    expect(allStatusesGroupBySpy).not.toHaveBeenCalled()
  })

  it("maps grouped SQL (problemId, passed) rows directly into solved / attempted statuses", async () => {
    allStatusesGroupBySpy.mockResolvedValueOnce([
      { problemId: 1, passed: true },
      { problemId: 2, passed: false },
      { problemId: 42, passed: true },
    ])

    const statuses = await getAllUserProblemStatuses("user-99")

    expect(dollarWithSpy).toHaveBeenCalledTimes(1)
    expect(withSpy).toHaveBeenCalledTimes(1)
    expect(allStatusesGroupBySpy).toHaveBeenCalledTimes(1)
    expect(statuses).toEqual({
      1: "solved",
      2: "attempted",
      42: "solved",
    })
  })

  it("propagates database errors on failure", async () => {
    allStatusesGroupBySpy.mockRejectedValueOnce(new Error("connection lost"))

    await expect(getAllUserProblemStatuses("user-99")).rejects.toThrow(
      "connection lost",
    )
  })
})

describe("getUserFirstTryProblemIds & buildUserFirstTryProblemsQuery", () => {
  it("compiles an indexed DISTINCT ON query filtering to earliest graded submission with all queued testcases finished & passed (.toSQL())", () => {
    const unbounded = buildUserFirstTryProblemsQuery(
      "user-77",
      undefined,
      mockPgDb as never,
    ).toSQL()

    const sqlLower = unbounded.sql.toLowerCase()
    expect(sqlLower).toContain('with "user_earliest_graded_submissions" as (')
    expect(sqlLower).toContain(
      'select distinct on ("easyshell_submissions"."problem_id")',
    )
    expect(sqlLower).toContain(
      'exists (select 1 from "easyshell_submission_testcase" where "easyshell_submission_testcase"."submission_id" = "easyshell_submissions"."id")',
    )
    expect(sqlLower).toContain(
      'order by "easyshell_submissions"."problem_id", "easyshell_submissions"."submitted_at" asc, "easyshell_submissions"."id" asc',
    )
    expect(sqlLower).toContain(
      'left join "easyshell_submission_testcase_queue"',
    )
    expect(sqlLower).toContain('left join "easyshell_submission_testcase"')
    expect(sqlLower).toContain(
      'count("easyshell_submission_testcase_queue"."testcase_id") > 0',
    )
    expect(sqlLower).toContain(
      '"easyshell_submission_testcase_queue"."status" = \'finished\'',
    )
    expect(sqlLower).toContain(
      'coalesce("easyshell_submission_testcase"."success", false) = true',
    )
    expect(sqlLower).toContain(
      'select "user_earliest_graded_submissions"."problem_id", "user_earliest_graded_submissions"."id",',
    )
    expect(unbounded.params).toEqual(["user-77"])

    const bounded = buildUserFirstTryProblemsQuery(
      "user-77",
      [5, 12],
      mockPgDb as never,
    ).toSQL()
    expect(bounded.sql.toLowerCase()).toContain(
      '"easyshell_submissions"."problem_id" in ($2, $3)',
    )
    expect(bounded.params).toEqual(["user-77", 5, 12])
  })

  it("short-circuits without querying when userId is empty or problemIds contains no valid integers", async () => {
    expect(await getUserFirstTryProblemIds("")).toEqual(new Set())
    expect(await getUserFirstTryProblemIds("user-1", [])).toEqual(new Set())
    expect(
      await getUserFirstTryProblemIds("user-1", [Number.NaN, 2.5]),
    ).toEqual(new Set())

    expect(dollarWithSpy).not.toHaveBeenCalled()
    expect(firstTryGroupBySpy).not.toHaveBeenCalled()
  })

  it("maps SQL rows to a Set of first-try problem IDs and deduplicates bounded problemIds", async () => {
    firstTryGroupBySpy.mockResolvedValueOnce([
      { problemId: 1, firstTry: true },
      { problemId: 2, firstTry: false },
      { problemId: 9, firstTry: true },
    ])

    const ids = await getUserFirstTryProblemIds("user-77", [1, 2, 1, 9])

    expect(ids).toEqual(new Set([1, 9]))
    const whereSql = renderSql(distinctOnWhereSpy.mock.calls[0]?.[0])
    expect(whereSql.params).toEqual(["user-77", 1, 2, 9])
  })

  it("isFirstTrySubmission validates inputs and verifies the earliest graded submissionId matches", async () => {
    expect(await isFirstTrySubmission("", 10)).toBe(false)
    expect(await isFirstTrySubmission("user-1", 0)).toBe(false)
    expect(await isFirstTrySubmission("user-1", -4)).toBe(false)

    submissionLookupLimitSpy.mockResolvedValueOnce([])
    expect(await isFirstTrySubmission("user-1", 55)).toBe(false)

    // Matching earliest graded submission #101 -> true
    submissionLookupLimitSpy.mockResolvedValueOnce([{ problemId: 7 }])
    firstTryGroupBySpy.mockResolvedValueOnce([
      { problemId: 7, submissionId: 101, firstTry: true },
    ])
    expect(await isFirstTrySubmission("user-1", 101)).toBe(true)

    // Regression: Attempt #2+ re-evaluation (#202) on an already first-try-solved
    // problem (earliest graded submission #101) must NOT return true
    submissionLookupLimitSpy.mockResolvedValueOnce([{ problemId: 7 }])
    firstTryGroupBySpy.mockResolvedValueOnce([
      { problemId: 7, submissionId: 101, firstTry: true },
    ])
    expect(await isFirstTrySubmission("user-1", 202)).toBe(false)

    // Earliest graded submission failed -> false
    submissionLookupLimitSpy.mockResolvedValueOnce([{ problemId: 8 }])
    firstTryGroupBySpy.mockResolvedValueOnce([
      { problemId: 8, submissionId: 102, firstTry: false },
    ])
    expect(await isFirstTrySubmission("user-1", 102)).toBe(false)
  })

  it("evaluateFirstTryProblemIds handles all First Try edge cases accurately", () => {
    const t1 = new Date("2026-12-10T10:00:00Z")
    const t2 = new Date("2026-12-10T10:05:00Z")

    const result = evaluateFirstTryProblemIds([
      // Problem 1: Attempt #1 passes all queued testcases -> TRUE
      {
        problemId: 1,
        submissionId: 101,
        submittedAt: t1,
        queuedTestcases: [
          { testcaseId: 1, status: "finished" },
          { testcaseId: 2, status: "finished" },
        ],
        gradedTestcases: [
          { testcaseId: 1, passed: true },
          { testcaseId: 2, passed: true },
        ],
      },
      // Problem 2: Attempt #1 fails, Attempt #2 passes -> FALSE
      {
        problemId: 2,
        submissionId: 201,
        submittedAt: t1,
        queuedTestcases: [
          { testcaseId: 1, status: "finished" },
          { testcaseId: 2, status: "finished" },
        ],
        gradedTestcases: [
          { testcaseId: 1, passed: true },
          { testcaseId: 2, passed: false },
        ],
      },
      {
        problemId: 2,
        submissionId: 202,
        submittedAt: t2,
        queuedTestcases: [
          { testcaseId: 1, status: "finished" },
          { testcaseId: 2, status: "finished" },
        ],
        gradedTestcases: [
          { testcaseId: 1, passed: true },
          { testcaseId: 2, passed: true },
        ],
      },
      // Problem 3: Infra-error Attempt #1 with 0 graded testcases + Attempt #2 passes -> TRUE
      {
        problemId: 3,
        submissionId: 301,
        submittedAt: t1,
        queuedTestcases: [{ testcaseId: 1, status: "failed" }],
        gradedTestcases: [],
      },
      {
        problemId: 3,
        submissionId: 302,
        submittedAt: t2,
        queuedTestcases: [{ testcaseId: 1, status: "finished" }],
        gradedTestcases: [{ testcaseId: 1, passed: true }],
      },
      // Problem 4: Partially finished Attempt #1 (TC1 passed, TC2 still running) -> FALSE
      {
        problemId: 4,
        submissionId: 401,
        submittedAt: t1,
        queuedTestcases: [
          { testcaseId: 1, status: "finished" },
          { testcaseId: 2, status: "running" },
        ],
        gradedTestcases: [{ testcaseId: 1, passed: true }],
      },
      // Problem 5: Partially failed runner queue on Attempt #1 (TC1 passed, TC2 status='failed') -> FALSE
      {
        problemId: 5,
        submissionId: 501,
        submittedAt: t1,
        queuedTestcases: [
          { testcaseId: 1, status: "finished" },
          { testcaseId: 2, status: "failed" },
        ],
        gradedTestcases: [{ testcaseId: 1, passed: true }],
      },
      // Problem 6: Tie-break by submissionId ASC when submittedAt is identical (earlier ID failed) -> FALSE
      {
        problemId: 6,
        submissionId: 602,
        submittedAt: t1,
        queuedTestcases: [{ testcaseId: 1, status: "finished" }],
        gradedTestcases: [{ testcaseId: 1, passed: true }],
      },
      {
        problemId: 6,
        submissionId: 601,
        submittedAt: t1,
        queuedTestcases: [{ testcaseId: 1, status: "finished" }],
        gradedTestcases: [{ testcaseId: 1, passed: false }],
      },
    ])

    expect(result).toEqual(new Set([1, 3]))
  })
})

describe("getUserProviders", () => {
  it("returns all providers disconnected with empty accountIds when user has no linked rows", async () => {
    userProvidersWhereSpy.mockResolvedValueOnce([])

    const result = await getUserProviders("user-empty")

    expect(result).toEqual({
      github: false,
      discord: false,
      google: false,
      accountIds: {},
    })
    const whereSql = renderSql(userProvidersWhereSpy.mock.calls[0]?.[0])
    expect(whereSql.params).toEqual(["user-empty"])
  })

  it("maps linked google, github, and discord rows to booleans and Better Auth account primary keys while ignoring unknown providers", async () => {
    userProvidersWhereSpy.mockResolvedValueOnce([
      { id: "acc-google-1", provider: "google" },
      { id: "acc-discord-2", provider: "discord" },
      { id: "acc-credential-3", provider: "credential" },
    ])

    const result = await getUserProviders("user-42")

    expect(result).toEqual({
      github: false,
      discord: true,
      google: true,
      accountIds: {
        google: "acc-google-1",
        discord: "acc-discord-2",
      },
    })
  })
})
