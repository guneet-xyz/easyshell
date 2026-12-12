import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const { queryState } = vi.hoisted(() => ({
  queryState: {
    gradedRows: [] as Array<{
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
  },
}))

const getProblemsMock = vi.fn()
const getPublicProblemInfoMock = vi.fn()
const getAllSeriesMock = vi.fn()

// Build chainable Drizzle mocks distinguishing the 3 queries used by profile.ts:
// 1. CTE query (`db.with(gradedSubmissions).select(...)`) -> gradedRows
// 2. Direct `db.select(...).from(userDailyActivity)` -> dailyActivityRows
// 3. Direct `db.select(...).from(examAttempts)` -> examRows
const makeGradedOrderResult = () => {
  const result = Promise.resolve(queryState.gradedRows) as Promise<
    typeof queryState.gradedRows
  > & {
    limit: (n: number) => {
      offset: (o: number) => Promise<typeof queryState.gradedRows>
    }
  }
  result.limit = (n: number) => ({
    offset: (o: number) =>
      Promise.resolve(queryState.gradedRows.slice(o, o + n)),
  })
  return result
}

const cteFromMock = vi.fn(() => ({
  where: vi.fn(() => ({
    orderBy: vi.fn(() => makeGradedOrderResult()),
  })),
  orderBy: vi.fn(() => makeGradedOrderResult()),
}))

const examQuerySpy = vi.fn()

const dbMock = {
  $with: vi.fn((alias: string) => ({
    as: vi.fn(() => ({
      __alias: alias,
      submissionId: "submissionId",
      problemId: "problemId",
      submittedAt: "submittedAt",
      passed: "passed",
    })),
  })),
  with: vi.fn(() => ({
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          groupBy: vi.fn(() => ({})),
        })),
        where: cteFromMock().where,
        orderBy: cteFromMock().orderBy,
      })),
    })),
  })),
  select: vi.fn(() => ({
    from: vi.fn((table: unknown) => {
      // Distinguish between CTE subquery (submissions), daily activity, and exams.
      const tableName =
        table && typeof table === "object"
          ? Object.values(table as Record<string, unknown>)
              .map((v) => String(v))
              .join(",")
          : ""
      if (tableName.includes("activityDate") || tableName.includes("solves")) {
        return {
          where: vi.fn(() => Promise.resolve(queryState.dailyActivityRows)),
        }
      }
      return {
        where: vi.fn(() => {
          const promise = Promise.resolve(
            queryState.dailyActivityRows,
          ) as Promise<typeof queryState.dailyActivityRows> & {
            orderBy: () => {
              limit: () => Promise<typeof queryState.examRows>
            }
          }
          promise.orderBy = () => ({
            limit: () => {
              examQuerySpy()
              return Promise.resolve(queryState.examRows)
            },
          })
          return promise
        }),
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

const { getProfileData, getProfileSubmissionsPage } =
  await import("@/lib/server/profile")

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

describe("getProfileData", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    queryState.gradedRows = []
    queryState.dailyActivityRows = []
    queryState.examRows = []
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

  it("aggregates difficulty, streak, heatmap, series, LFCS progress, and owner exam history", async () => {
    queryState.gradedRows = [
      {
        submissionId: 103,
        problemId: 999, // unknown problem ID must be skipped cleanly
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

    const data = await getProfileData("user-1", {
      isOwnProfile: true,
      todayStr: "2026-12-12",
    })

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
    expect(data.recentSubmissions).toHaveLength(2)
    expect(data.recentSubmissions[0]).toMatchObject({
      submissionId: 102,
      problemSlug: "lfcs-fix-broken-nginx",
      problemTitle: "Fix Broken Nginx",
      difficulty: "medium",
      passed: true,
    })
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
    expect(data.streak.currentStreak).toBe(0)
    expect(data.heatmap.totalActivity).toBe(0)
    expect(data.recentSubmissions).toEqual([])
    expect(data.hasMoreSubmissions).toBe(false)
    expect(data.examSummary).toBeNull()
    expect(examQuerySpy).not.toHaveBeenCalled()
  })
})

describe("getProfileSubmissionsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getProblemsMock.mockResolvedValue(Object.keys(CATALOG))
    getPublicProblemInfoMock.mockImplementation(async (slug: string) => {
      return CATALOG[slug]!
    })
  })

  it("paginates submissions and sets hasMore when extra rows exist", async () => {
    queryState.gradedRows = Array.from({ length: 5 }, (_, idx) => ({
      submissionId: 50 - idx,
      problemId: 1,
      submittedAt: new Date(`2026-12-1${idx > 2 ? 0 : 1}T10:00:00Z`),
      passed: idx % 2 === 0,
    }))

    const page1 = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: 0,
      limit: 2,
    })
    expect(page1.items).toHaveLength(2)
    expect(page1.hasMore).toBe(true)

    const page3 = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: 4,
      limit: 2,
    })
    expect(page3.items).toHaveLength(1)
    expect(page3.hasMore).toBe(false)
  })

  it("falls back safely when offset or limit are non-finite (NaN / Infinity)", async () => {
    queryState.gradedRows = Array.from({ length: 3 }, (_, idx) => ({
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
    expect(nanResult.items).toHaveLength(3)
    expect(nanResult.hasMore).toBe(false)

    const infResult = await getProfileSubmissionsPage({
      userId: "user-1",
      offset: Number.POSITIVE_INFINITY,
      limit: Number.NEGATIVE_INFINITY,
    })
    expect(infResult.items).toHaveLength(3)
    expect(infResult.hasMore).toBe(false)
  })
})
