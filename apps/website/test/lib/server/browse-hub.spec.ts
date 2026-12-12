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
    streak: {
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

const getUserStreakMock = vi.fn(async () => queryState.streak)
vi.mock("@/lib/server/daily-activity", () => ({
  getUserStreak: getUserStreakMock,
}))

// ── Import SUT AFTER mocks ────────────────────────────────────────────────
const { getUserBrowseProgress } =
  await import("../../../src/lib/server/browse-hub")

beforeEach(() => {
  vi.clearAllMocks()
  queryState.summaryRows = []
  queryState.shouldThrow = false
  queryState.bookmarks = []
  queryState.streak = {
    currentStreak: 0,
    longestStreak: 0,
    solvedToday: false,
    totalActiveDays: 0,
    lastActiveDate: null,
  }
})

describe("getUserBrowseProgress", () => {
  it("happy path: batches submission statuses, normalized timestamps, bookmarks, and streak", async () => {
    const solvedAt = new Date("2026-12-12T10:00:00.000Z")
    const attemptedAtIso = "2026-12-12T12:30:00.000Z"

    queryState.summaryRows = [
      { problemId: 1, passed: true, lastSubmittedAt: solvedAt },
      { problemId: 4, passed: false, lastSubmittedAt: attemptedAtIso },
      { problemId: 9, passed: false, lastSubmittedAt: "not-a-valid-date" },
    ]
    queryState.bookmarks = [4, 12]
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
    expect(result.lastActivityByProblemId).toEqual({
      1: solvedAt.getTime(),
      4: new Date(attemptedAtIso).getTime(),
    })
    expect(result.bookmarkedProblemIds).toEqual([4, 12])
    expect(result.streak).toEqual(queryState.streak)
    expect(getUserBookmarksMock).toHaveBeenCalledWith("user-123")
    expect(getUserStreakMock).toHaveBeenCalledWith("user-123", "2026-12-12")
  })

  it("handles a brand-new user with zero activity", async () => {
    const result = await getUserBrowseProgress("new-guest", "2026-12-12")

    expect(result.statusesByProblemId).toEqual({})
    expect(result.lastActivityByProblemId).toEqual({})
    expect(result.bookmarkedProblemIds).toEqual([])
    expect(result.streak.currentStreak).toBe(0)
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
