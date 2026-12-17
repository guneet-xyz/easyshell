import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────

const { queryState } = vi.hoisted(() => ({
  queryState: {
    summaryRows: [] as Array<{
      problemId: number
      passed: boolean
      lastSubmittedAt: Date | string | number | null
    }>,
    shouldThrow: false,
    bookmarks: [] as Array<number>,
    firstTryIds: new Set<number>(),
    streak: {
      currentStreak: 0,
      longestStreak: 0,
      solvedToday: false,
      totalActiveDays: 0,
      lastActiveDate: null as string | null,
    },
    backfilledStreak: {
      currentStreak: 0,
      longestStreak: 0,
      solvedToday: false,
      totalActiveDays: 0,
      lastActiveDate: null as string | null,
    },
  },
}))

vi.mock("@/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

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
        groupBy: vi.fn(() => {
          if (queryState.shouldThrow) {
            return Promise.reject(new Error("database connection lost"))
          }
          return Promise.resolve(queryState.summaryRows)
        }),
      })),
    })),
  })),
  select: vi.fn(() => ({
    from: vi.fn(() => ({
      where: vi.fn(() => ({})),
    })),
  })),
}

vi.mock("@/db", () => ({
  db: dbMock,
}))

const getUserBookmarksMock = vi.fn(async () => queryState.bookmarks)
vi.mock("@/lib/server/bookmarks", () => ({
  getUserBookmarks: getUserBookmarksMock,
}))

const getUserFirstTryProblemIdsMock = vi.fn(async () => queryState.firstTryIds)
vi.mock("@/lib/server/queries", () => ({
  getUserFirstTryProblemIds: getUserFirstTryProblemIdsMock,
}))

const getUserStreakMock = vi.fn(async () => queryState.streak)
const backfillUserDailyActivityMock = vi.fn(
  async () => queryState.backfilledStreak,
)
vi.mock("@/lib/server/daily-activity", () => ({
  getUserStreak: getUserStreakMock,
  backfillUserDailyActivity: backfillUserDailyActivityMock,
}))

// ── Import SUT AFTER mocks ────────────────────────────────────────────────
const { getUserBrowseProgress } =
  await import("../../../src/lib/server/browse-hub")

beforeEach(() => {
  vi.clearAllMocks()
  queryState.summaryRows = []
  queryState.shouldThrow = false
  queryState.bookmarks = []
  queryState.firstTryIds = new Set<number>()
  queryState.streak = {
    currentStreak: 0,
    longestStreak: 0,
    solvedToday: false,
    totalActiveDays: 0,
    lastActiveDate: null,
  }
  queryState.backfilledStreak = {
    currentStreak: 0,
    longestStreak: 0,
    solvedToday: false,
    totalActiveDays: 0,
    lastActiveDate: null,
  }
})

// Note (#530): getUserBrowseProgress now calls getUserStreak with
// `{ backfillIfEmpty: false }` for a pure read on `user_daily_activity`, and
// only triggers a one-time `backfillUserDailyActivity` when `totalActiveDays`
// is 0 yet `problemSummaryQuery` reports at least one solved problem.
describe("getUserBrowseProgress", () => {
  it("happy path: batches submission statuses, normalized timestamps, bookmarks, and streak without backfill", async () => {
    const solvedAt = new Date("2026-12-12T10:00:00.000Z")
    const attemptedAtIso = "2026-12-12T12:30:00.000Z"

    queryState.summaryRows = [
      { problemId: 1, passed: true, lastSubmittedAt: solvedAt },
      { problemId: 4, passed: false, lastSubmittedAt: attemptedAtIso },
      { problemId: 9, passed: false, lastSubmittedAt: "not-a-valid-date" },
    ]
    queryState.bookmarks = [4, 12]
    queryState.firstTryIds = new Set([1, 4])
    queryState.streak = {
      currentStreak: 4,
      longestStreak: 7,
      solvedToday: true,
      totalActiveDays: 10,
      lastActiveDate: "2026-12-12",
    }

    const result = await getUserBrowseProgress("user-123", "2026-12-12")

    expect(result.statusesByProblemId).toEqual({
      1: "solved",
      4: "attempted",
      9: "attempted",
    })
    expect(result.firstTryProblemIds).toEqual([1])
    expect(result.lastActivityByProblemId).toEqual({
      1: solvedAt.getTime(),
      4: new Date(attemptedAtIso).getTime(),
    })
    expect(result.bookmarkedProblemIds).toEqual([4, 12])
    expect(result.streak).toEqual(queryState.streak)
    expect(getUserBookmarksMock).toHaveBeenCalledWith("user-123")
    expect(getUserStreakMock).toHaveBeenCalledWith("user-123", "2026-12-12", {
      backfillIfEmpty: false,
    })
    expect(backfillUserDailyActivityMock).not.toHaveBeenCalled()
  })

  it("handles a brand-new user with zero activity without triggering backfill", async () => {
    const result = await getUserBrowseProgress("new-guest", "2026-12-12")

    expect(result.statusesByProblemId).toEqual({})
    expect(result.lastActivityByProblemId).toEqual({})
    expect(result.bookmarkedProblemIds).toEqual([])
    expect(result.streak.currentStreak).toBe(0)
    expect(backfillUserDailyActivityMock).not.toHaveBeenCalled()
  })

  it("does not trigger backfill when the user has only attempted (non-passing) problems", async () => {
    queryState.summaryRows = [
      {
        problemId: 4,
        passed: false,
        lastSubmittedAt: new Date("2026-12-12T10:00:00.000Z"),
      },
    ]

    const result = await getUserBrowseProgress("attempted-only", "2026-12-12")

    expect(result.statusesByProblemId).toEqual({ 4: "attempted" })
    expect(result.streak.totalActiveDays).toBe(0)
    expect(backfillUserDailyActivityMock).not.toHaveBeenCalled()
  })

  it("runs a one-time backfill when user_daily_activity is empty for a user with solved problems", async () => {
    queryState.summaryRows = [
      {
        problemId: 1,
        passed: true,
        lastSubmittedAt: new Date("2026-12-12T10:00:00.000Z"),
      },
    ]
    queryState.backfilledStreak = {
      currentStreak: 2,
      longestStreak: 5,
      solvedToday: true,
      totalActiveDays: 5,
      lastActiveDate: "2026-12-12",
    }

    const result = await getUserBrowseProgress("legacy-user", "2026-12-12")

    expect(getUserStreakMock).toHaveBeenCalledWith(
      "legacy-user",
      "2026-12-12",
      { backfillIfEmpty: false },
    )
    expect(backfillUserDailyActivityMock).toHaveBeenCalledTimes(1)
    expect(backfillUserDailyActivityMock).toHaveBeenCalledWith(
      "legacy-user",
      "2026-12-12",
    )
    expect(result.streak).toEqual(queryState.backfilledStreak)
  })

  it("failure path: throws on empty userId", async () => {
    await expect(getUserBrowseProgress("", "2026-12-12")).rejects.toThrow(
      /userId is required/,
    )
  })

  it("failure path: propagates database errors cleanly", async () => {
    queryState.shouldThrow = true

    await expect(
      getUserBrowseProgress("user-123", "2026-12-12"),
    ).rejects.toThrow(/database connection lost/)
  })
})
