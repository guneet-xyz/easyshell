import { drizzle } from "drizzle-orm/postgres-js"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as schema from "@easyshell/db/schema"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const { queryState } = vi.hoisted(() => ({
  queryState: {
    problemSummaryRows: [] as Array<{
      problemId: number
      totalSubmissions: number
      acceptedSubmissions: number
      solved: boolean
    }>,
    dailySubmissionRows: [] as Array<{
      activityDate: string
      submissionsCount: number
      solvesCount: number
    }>,
    pageRows: [] as Array<{
      submissionId: number
      problemId: number
      submittedAt: Date
      passed: boolean
    }>,
    dailyActivityRows: [] as Array<{
      activityDate: string
      solvesCount: number
    }>,
    examRows: [] as Array<{
      id: number
      title: string
      status: "in_progress" | "completed" | "expired"
      totalScore: number
      maxScore: number
      passingScore: number
      startedAt: Date
    }>,
    failNextQueryWith: null as Error | null,
    firstTryIds: new Set<number>(),
    lastCteLimit: null as number | null,
    lastCteOffset: null as number | null,
    lastDirectLimit: null as number | null,
    lastDirectOffset: null as number | null,
  },
}))

const getProblemsMock = vi.fn()
const getPublicProblemInfoMock = vi.fn()
const getAllSeriesMock = vi.fn()
const examQuerySpy = vi.fn()

function maybeReject<T>(value: T): Promise<T> {
  if (queryState.failNextQueryWith) {
    const err = queryState.failNextQueryWith
    queryState.failNextQueryWith = null
    return Promise.reject(err)
  }
  return Promise.resolve(value)
}

// Chainable Drizzle mock distinguishing the queries in profile.ts:
// 1. CTE `profile_summary_graded_submissions` -> problemSummaryRows
// 2. CTE `profile_daily_graded_submissions`   -> dailySubmissionRows
// 3. CTE `profile_user_submissions`           -> pageRows (status === "all")
// 4. Direct `submissions`                     -> pageRows (status === "passed" | "failed")
// 5. Direct `userDailyActivity`               -> dailyActivityRows
// 6. Direct `examAttempts`                    -> examRows
const dbMock = {
  $with: vi.fn((alias: string) => ({
    as: vi.fn((qb: unknown) => ({
      __alias: alias,
      __qb: qb,
      submissionId: `${alias}.submissionId`,
      problemId: `${alias}.problemId`,
      submittedAt: `${alias}.submittedAt`,
      passed: `${alias}.passed`,
    })),
  })),
  with: vi.fn((cte: { __alias?: string }) => {
    const alias = cte?.__alias ?? ""
    return {
      select: vi.fn(() => ({
        from: vi.fn(() => {
          if (alias === "profile_summary_graded_submissions") {
            return {
              groupBy: vi.fn(() => maybeReject(queryState.problemSummaryRows)),
            }
          }
          if (alias === "profile_daily_graded_submissions") {
            return {
              where: vi.fn(() => ({
                groupBy: vi.fn(() =>
                  maybeReject(queryState.dailySubmissionRows),
                ),
              })),
            }
          }
          // profile_user_submissions (status === "all")
          const offset = queryState.lastCteOffset ?? 0
          const limit = queryState.lastCteLimit ?? queryState.pageRows.length
          return {
            innerJoin: vi.fn(() => ({
              leftJoin: vi.fn(() => ({
                groupBy: vi.fn(() => ({
                  orderBy: vi.fn(() =>
                    maybeReject(
                      queryState.pageRows.slice(offset, offset + limit),
                    ),
                  ),
                })),
              })),
            })),
          }
        }),
      })),
    }
  }),
  select: vi.fn((cols: Record<string, unknown>) => ({
    from: vi.fn((table: unknown) => {
      if (table === schema.userDailyActivity) {
        return {
          where: vi.fn(() => maybeReject(queryState.dailyActivityRows)),
        }
      }
      if (table === schema.examAttempts) {
        return {
          where: vi.fn(() => ({
            orderBy: vi.fn(() => ({
              limit: vi.fn(() => {
                examQuerySpy()
                return maybeReject(queryState.examRows)
              }),
            })),
          })),
        }
      }
      // `submissions` table: either CTE subquery (with innerJoin OR orderBy/limit/offset)
      // or direct filtered page query (`status === "passed" | "failed"`).
      const isDirectStatusQuery = "passed" in cols
      return {
        innerJoin: vi.fn(() => ({
          where: vi.fn(() => ({
            groupBy: vi.fn(() => ({})),
          })),
        })),
        where: vi.fn(() => ({
          orderBy: vi.fn(() => ({
            limit: vi.fn((n: number) => ({
              offset: vi.fn((o: number) => {
                if (isDirectStatusQuery) {
                  queryState.lastDirectLimit = n
                  queryState.lastDirectOffset = o
                  return maybeReject(queryState.pageRows.slice(o, o + n))
                }
                queryState.lastCteLimit = n
                queryState.lastCteOffset = o
                return { limit: n, offset: o }
              }),
            })),
          })),
        })),
      }
    }),
  })),
}

vi.mock("@/db", () => ({
  db: dbMock,
}))

vi.mock("@/lib/server/problems", () => ({
  getProblems: getProblemsMock,
  getPublicProblemInfo: getPublicProblemInfoMock,
}))

vi.mock("@/lib/server/series", () => ({
  getAllSeries: getAllSeriesMock,
}))

vi.mock("@/lib/server/queries", () => ({
  getUserFirstTryProblemIds: vi.fn(async () => queryState.firstTryIds),
}))

const {
  buildProfileDailyActivityQuery,
  buildProfileProblemSummaryQuery,
  buildProfileSubmissionsPageQuery,
  getProfileData,
  getProfileSubmissionsPage,
} = await import("@/lib/server/profile")

const mockPgDb = drizzle.mock({ schema })

const CATALOG: Record<
  string,
  {
    id: number
    slug: string
    title: string
    description: string
    difficulty: "easy" | "medium" | "hard"
    tags: Array<string>
  }
> = {
  "say-hello": {
    id: 1,
    slug: "say-hello",
    title: "Say Hello to the Shell",
    description: "Print hello",
    difficulty: "easy",
    tags: ["echo"],
  },
  "lfcs-fix-broken-nginx": {
    id: 2,
    slug: "lfcs-fix-broken-nginx",
    title: "Fix Broken Nginx",
    description: "Repair nginx",
    difficulty: "medium",
    tags: ["nginx"],
  },
  "hard-boss": {
    id: 3,
    slug: "hard-boss",
    title: "Hard Boss",
    description: "Hard task",
    difficulty: "hard",
    tags: ["kernel"],
  },
}

describe("profile SQL query compilation (.toSQL())", () => {
  it("pushes ORDER BY, LIMIT, OFFSET, and EXISTS into profile_user_submissions CTE for status='all'", () => {
    const compiled = buildProfileSubmissionsPageQuery(
      "user-1",
      { offset: 20, limit: 21, status: "all" },
      mockPgDb as never,
    ).toSQL()

    const sqlLower = compiled.sql.toLowerCase()
    const cteStart = sqlLower.indexOf('with "profile_user_submissions" as (')
    const outerSelectStart = sqlLower.indexOf(") select ")
    const joinStart = sqlLower.indexOf(
      'inner join "easyshell_submission_testcase"',
    )

    expect(cteStart).toBeGreaterThanOrEqual(0)
    expect(outerSelectStart).toBeGreaterThan(cteStart)
    expect(joinStart).toBeGreaterThan(outerSelectStart)

    const cteSql = sqlLower.slice(cteStart, outerSelectStart)
    const outerSql = sqlLower.slice(outerSelectStart)
    // LIMIT and OFFSET are pushed inside the CTE before joining testcases
    expect(cteSql).toContain(
      'order by "easyshell_submissions"."submitted_at" desc, "easyshell_submissions"."id" desc',
    )
    expect(cteSql).toContain("limit $2 offset $3")
    // 0-testcase ungraded submissions are excluded before LIMIT/OFFSET
    expect(cteSql).toContain(
      'exists (select 1 from "easyshell_submission_testcase"',
    )
    // Outer query uses NULL-safe coalesce(bool_and(...), false)
    expect(outerSql).toContain("coalesce(bool_and(")
    expect(compiled.params).toEqual(["user-1", 21, 20])
  })

  it("uses correlated EXISTS / NOT EXISTS with index-backed ORDER BY + LIMIT for status='passed'", () => {
    const compiled = buildProfileSubmissionsPageQuery(
      "user-1",
      { offset: 10, limit: 21, status: "passed" },
      mockPgDb as never,
    ).toSQL()

    const sqlLower = compiled.sql.toLowerCase()
    expect(sqlLower).not.toContain("group by")
    expect(sqlLower).toContain(
      'exists (select 1 from "easyshell_submission_testcase"',
    )
    expect(sqlLower).toContain(
      'not exists (select 1 from "easyshell_submission_testcase"',
    )
    expect(sqlLower).toContain(
      'order by "easyshell_submissions"."submitted_at" desc, "easyshell_submissions"."id" desc limit $2 offset $3',
    )
    expect(compiled.params).toEqual(["user-1", 21, 10])
  })

  it("uses correlated EXISTS(success = false) with index-backed ORDER BY + LIMIT for status='failed'", () => {
    const compiled = buildProfileSubmissionsPageQuery(
      "user-1",
      { offset: 5, limit: 21, status: "failed" },
      mockPgDb as never,
    ).toSQL()

    const sqlLower = compiled.sql.toLowerCase()
    expect(sqlLower).not.toContain("group by")
    expect(sqlLower).toContain(
      'exists (select 1 from "easyshell_submission_testcase"',
    )
    expect(sqlLower).toContain('"success" = false')
    expect(sqlLower).toContain(
      '"easyshell_submission_testcase_queue"."status" is distinct from \'failed\'',
    )
    expect(sqlLower).toContain(
      'order by "easyshell_submissions"."submitted_at" desc, "easyshell_submissions"."id" desc limit $2 offset $3',
    )
    expect(compiled.params).toEqual(["user-1", 21, 5])
  })

  it("aggregates per-problem summary counts and solve status in SQL", () => {
    const compiled = buildProfileProblemSummaryQuery(
      "user-1",
      mockPgDb as never,
    ).toSQL()

    const sqlLower = compiled.sql.toLowerCase()
    expect(sqlLower).toContain("count(*)::int")
    expect(sqlLower).toContain("count(*) filter (where")
    expect(sqlLower).toContain("coalesce(bool_or(")
    expect(sqlLower).toContain("coalesce(bool_and(")
    expect(sqlLower).toContain(
      'group by "profile_summary_graded_submissions"."problem_id"',
    )
    expect(compiled.params).toEqual(["user-1"])
  })

  it("aggregates daily UTC activity in SQL with 52-week lookback cutoff and all-time solve preservation", () => {
    const cutoff = new Date("2025-12-06T00:00:00.000Z")
    const compiled = buildProfileDailyActivityQuery(
      "user-1",
      cutoff,
      mockPgDb as never,
    ).toSQL()

    const sqlLower = compiled.sql.toLowerCase()
    expect(sqlLower).toContain("at time zone 'utc', 'yyyy-mm-dd'")
    expect(sqlLower).toContain("count(*) filter (where")
    expect(sqlLower).toContain("count(distinct")
    expect(sqlLower).toContain("::timestamptz or")
    expect(sqlLower).toContain("= true")
    expect(compiled.params).toContain("user-1")
    expect(compiled.params).toContain("2025-12-06T00:00:00.000Z")
  })
})

describe("getProfileData", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    queryState.problemSummaryRows = []
    queryState.dailySubmissionRows = []
    queryState.pageRows = []
    queryState.dailyActivityRows = []
    queryState.examRows = []
    queryState.failNextQueryWith = null
    queryState.firstTryIds = new Set<number>()
    queryState.lastCteLimit = null
    queryState.lastCteOffset = null
    queryState.lastDirectLimit = null
    queryState.lastDirectOffset = null
    getProblemsMock.mockResolvedValue(Object.keys(CATALOG))
    getPublicProblemInfoMock.mockImplementation(async (slug: string) => {
      const item = CATALOG[slug]
      if (!item) throw new Error("Not found")
      return item
    })
    getAllSeriesMock.mockResolvedValue([
      {
        slug: "basics",
        name: "Shell Basics",
        image: "/basics.png",
        description: "Basics",
        sections: [
          { title: "Intro", description: "", problems: ["say-hello"] },
        ],
      },
    ])
  })

  it("aggregates difficulty, streak, heatmap, series, LFCS progress, and owner exam history from SQL aggregates", async () => {
    queryState.problemSummaryRows = [
      {
        problemId: 999, // unknown problem ID counts toward totalSubmissions, skipped for solvedSlugs
        totalSubmissions: 1,
        acceptedSubmissions: 0,
        solved: false,
      },
      {
        problemId: 2,
        totalSubmissions: 1,
        acceptedSubmissions: 1,
        solved: true,
      },
      {
        problemId: 1,
        totalSubmissions: 1,
        acceptedSubmissions: 1,
        solved: true,
      },
    ]
    queryState.dailySubmissionRows = [
      { activityDate: "2026-12-12", submissionsCount: 2, solvesCount: 1 },
      { activityDate: "2026-12-11", submissionsCount: 1, solvesCount: 1 },
    ]
    queryState.pageRows = [
      {
        submissionId: 103,
        problemId: 999, // unknown problem ID skipped in recentSubmissions
        submittedAt: new Date("2026-12-12T10:00:00Z"),
        passed: false,
      },
      {
        submissionId: 102,
        problemId: 2,
        submittedAt: new Date("2026-12-12T09:00:00Z"),
        passed: true,
      },
      {
        submissionId: 101,
        problemId: 1,
        submittedAt: new Date("2026-12-11T09:00:00Z"),
        passed: true,
      },
    ]
    queryState.dailyActivityRows = [
      { activityDate: "2026-12-10", solvesCount: 1 },
    ]
    queryState.examRows = [
      {
        id: 7,
        title: "LFCS Quick Practice Exam",
        status: "completed",
        totalScore: 80,
        maxScore: 100,
        passingScore: 67,
        startedAt: new Date("2026-12-11T15:00:00Z"),
      },
    ]
    queryState.firstTryIds = new Set([1, 999])

    const data = await getProfileData("user-1", {
      isOwnProfile: true,
      todayStr: "2026-12-12",
    })

    expect(data.firstTryCount).toBe(1)
    expect(data.firstTryRate).toBe(50)
    expect(data.firstTryProblemIds).toEqual([1])
    expect(data.firstTryAchievements.earnedCount).toBe(1)
    expect(data.firstTryAchievements.inProgressCount).toBe(1)
    expect(data.firstTryAchievements.achievements[0]?.status).toBe("earned")
    expect(data.firstTryAchievements.achievements[1]?.status).toBe(
      "in_progress",
    )

    expect(data.difficulty).toEqual({
      easy: 1,
      medium: 1,
      hard: 0,
      totalEasy: 1,
      totalMedium: 1,
      totalHard: 1,
      totalSolved: 2,
      totalProblems: 3,
      completionPercentage: 67,
    })
    expect(data.streak.currentStreak).toBe(3)
    expect(data.streak.longestStreak).toBe(3)
    expect(data.totalSubmissions).toBe(3)
    expect(data.acceptedSubmissions).toBe(2)
    expect(data.passRate).toBe(67)
    expect(data.series[0]).toMatchObject({
      slug: "basics",
      status: "completed",
      percentage: 100,
    })
    expect(data.lfcsTrack?.progress.solved).toBe(2)
    expect(data.tracks).toHaveLength(2)
    expect(data.tracks[0]).toEqual(data.lfcsTrack)
    expect(data.tracks[1]?.slug).toBe("ckad")
    expect(data.recentSubmissions).toHaveLength(2)
    expect(data.recentSubmissions[0]).toMatchObject({
      submissionId: 102,
      problemSlug: "lfcs-fix-broken-nginx",
      problemTitle: "Fix Broken Nginx",
      difficulty: "medium",
      passed: true,
    })
    expect(data.hasMoreSubmissions).toBe(false)
    expect(queryState.lastCteLimit).toBe(21)
    expect(queryState.lastCteOffset).toBe(0)
    expect(data.examSummary).toMatchObject({
      totalAttempts: 1,
      passedAttempts: 1,
      bestPercentage: 80,
    })
    expect(examQuerySpy).toHaveBeenCalledTimes(1)
  })

  it("omits private mock exam history when viewing another user's profile and handles empty state", async () => {
    const data = await getProfileData("user-2", {
      isOwnProfile: false,
      todayStr: "2026-12-12",
    })

    expect(data.difficulty.totalSolved).toBe(0)
    expect(data.firstTryCount).toBe(0)
    expect(data.firstTryRate).toBe(0)
    expect(data.firstTryProblemIds).toEqual([])
    expect(data.firstTryAchievements.earnedCount).toBe(0)
    expect(data.firstTryAchievements.lockedCount).toBe(4)
    expect(data.streak.currentStreak).toBe(0)
    expect(data.heatmap.totalActivity).toBe(0)
    expect(data.totalSubmissions).toBe(0)
    expect(data.acceptedSubmissions).toBe(0)
    expect(data.passRate).toBe(0)
    expect(data.recentSubmissions).toEqual([])
    expect(data.hasMoreSubmissions).toBe(false)
    expect(data.examSummary).toBeNull()
    expect(examQuerySpy).not.toHaveBeenCalled()
  })

  it("preserves all-time longestStreak from historical passing days older than 52 weeks", async () => {
    queryState.dailySubmissionRows = [
      // 4-day streak from 2024 (outside 52-week heatmap, submissionsCount = 0)
      { activityDate: "2024-03-01", submissionsCount: 0, solvesCount: 1 },
      { activityDate: "2024-03-02", submissionsCount: 0, solvesCount: 1 },
      { activityDate: "2024-03-03", submissionsCount: 0, solvesCount: 1 },
      { activityDate: "2024-03-04", submissionsCount: 0, solvesCount: 1 },
      // 1 recent solve today
      { activityDate: "2026-12-12", submissionsCount: 2, solvesCount: 1 },
    ]

    const data = await getProfileData("user-1", {
      isOwnProfile: false,
      todayStr: "2026-12-12",
    })

    expect(data.streak.currentStreak).toBe(1)
    expect(data.streak.longestStreak).toBe(4)
    expect(data.streak.totalActiveDays).toBe(5)
    // Heatmap stays scoped to the 52-week window (only 2026-12-12 counts)
    expect(data.heatmap.activeDays).toBe(1)
    expect(data.heatmap.totalActivity).toBe(2)
  })

  it("throws on an invalid todayStr and propagates DB errors", async () => {
    await expect(
      getProfileData("user-1", {
        isOwnProfile: false,
        todayStr: "2026-02-30",
      }),
    ).rejects.toThrow(/Invalid UTC date string/)

    queryState.failNextQueryWith = new Error("connection reset")
    await expect(
      getProfileData("user-1", {
        isOwnProfile: false,
        todayStr: "2026-12-12",
      }),
    ).rejects.toThrow("connection reset")
  })
})

describe("getProfileSubmissionsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    queryState.pageRows = []
    queryState.failNextQueryWith = null
    queryState.firstTryIds = new Set<number>()
    queryState.lastCteLimit = null
    queryState.lastCteOffset = null
    queryState.lastDirectLimit = null
    queryState.lastDirectOffset = null
    getProblemsMock.mockResolvedValue(Object.keys(CATALOG))
    getPublicProblemInfoMock.mockImplementation(async (slug: string) => {
      return CATALOG[slug]!
    })
  })

  it("paginates submissions with status='all' and pushes limit+1/offset into CTE", async () => {
    queryState.pageRows = Array.from({ length: 5 }, (_, idx) => ({
      submissionId: 50 - idx,
      problemId: 1,
      submittedAt: new Date(`2026-12-1${idx > 2 ? 0 : 1}T10:00:00Z`),
      passed: idx % 2 === 0,
    }))

    const page1 = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: 0,
      limit: 2,
      status: "all",
    })
    expect(queryState.lastCteLimit).toBe(3)
    expect(queryState.lastCteOffset).toBe(0)
    expect(page1.items).toHaveLength(2)
    expect(page1.hasMore).toBe(true)

    const page3 = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: 4,
      limit: 2,
      status: "all",
    })
    expect(queryState.lastCteLimit).toBe(3)
    expect(queryState.lastCteOffset).toBe(4)
    expect(page3.items).toHaveLength(1)
    expect(page3.hasMore).toBe(false)
  })

  it("paginates filtered status='passed' and status='failed' queries accurately", async () => {
    queryState.pageRows = [
      {
        submissionId: 22,
        problemId: 2,
        submittedAt: new Date("2026-12-12T10:00:00Z"),
        passed: true,
      },
      {
        submissionId: 21,
        problemId: 1,
        submittedAt: new Date("2026-12-11T10:00:00Z"),
        passed: true,
      },
    ]

    const passedPage = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: 0,
      limit: 1,
      status: "passed",
    })
    expect(queryState.lastDirectLimit).toBe(2)
    expect(queryState.lastDirectOffset).toBe(0)
    expect(passedPage.items).toHaveLength(1)
    expect(passedPage.items[0]?.passed).toBe(true)
    expect(passedPage.hasMore).toBe(true)

    queryState.pageRows = [
      {
        submissionId: 19,
        problemId: 3,
        submittedAt: new Date("2026-12-10T10:00:00Z"),
        passed: false,
      },
    ]
    const failedPage = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: 0,
      limit: 5,
      status: "failed",
    })
    expect(queryState.lastDirectLimit).toBe(6)
    expect(queryState.lastDirectOffset).toBe(0)
    expect(failedPage.items).toHaveLength(1)
    expect(failedPage.items[0]?.passed).toBe(false)
    expect(failedPage.hasMore).toBe(false)
  })

  it("falls back safely when offset or limit are non-finite or out of range", async () => {
    queryState.pageRows = Array.from({ length: 3 }, (_, idx) => ({
      submissionId: 100 - idx,
      problemId: 1,
      submittedAt: new Date("2026-12-10T10:00:00Z"),
      passed: true,
    }))

    const nanResult = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: Number.NaN,
      limit: Number.NaN,
    })
    expect(queryState.lastCteOffset).toBe(0)
    expect(queryState.lastCteLimit).toBe(21)
    expect(nanResult.items).toHaveLength(3)
    expect(nanResult.hasMore).toBe(false)

    const infResult = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: Number.POSITIVE_INFINITY,
      limit: Number.NEGATIVE_INFINITY,
    })
    expect(queryState.lastCteOffset).toBe(0)
    expect(queryState.lastCteLimit).toBe(21)
    expect(infResult.items).toHaveLength(3)
    expect(infResult.hasMore).toBe(false)

    await getProfileSubmissionsPage({
      userId: "user-1",
      offset: -10,
      limit: 500,
    })
    expect(queryState.lastCteOffset).toBe(0)
    expect(queryState.lastCteLimit).toBe(51)

    await getProfileSubmissionsPage({
      userId: "user-1",
      offset: 0,
      limit: 0,
    })
    expect(queryState.lastCteLimit).toBe(2)
  })

  it("propagates database errors on failure", async () => {
    queryState.failNextQueryWith = new Error("query timeout")
    await expect(
      getProfileSubmissionsPage({ userId: "user-1", offset: 0, limit: 20 }),
    ).rejects.toThrow("query timeout")
  })
})
