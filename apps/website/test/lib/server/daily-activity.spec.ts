import { type SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { DailyActivityDbExecutor } from "@easyshell/db/daily-activity"

// ── Mocks MUST be registered before importing the SUT ─────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("@/lib/server/problems", () => ({
  getProblems: vi.fn().mockResolvedValue([]),
  getPublicProblemInfo: vi.fn(),
}))

type AnyFn = (...args: unknown[]) => unknown

const selectFromSpy = vi.fn<AnyFn>()
const selectLeftJoinSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const selectGroupBySpy = vi.fn<AnyFn>()
const selectOrderBySpy = vi.fn<AnyFn>()
const selectLimitSpy = vi.fn<AnyFn>()
const selectResultQueue: Array<unknown> = []

const insertTableSpy = vi.fn<AnyFn>()
const insertValuesSpy = vi.fn<AnyFn>()
const onConflictDoUpdateSpy = vi.fn<AnyFn>()

function nextSelectResult(): Promise<unknown> {
  if (selectResultQueue.length === 0) {
    return Promise.resolve([])
  }
  const next = selectResultQueue.shift()
  if (next instanceof Error) {
    return Promise.reject(next)
  }
  return Promise.resolve(next)
}

function makeSelectChain() {
  type Then = (
    onResolve: (v: unknown) => unknown,
    onReject?: (e: unknown) => unknown,
  ) => Promise<unknown>

  const chain: {
    from: (table: unknown) => typeof chain
    leftJoin: (table: unknown, on: unknown) => typeof chain
    where: (cond: unknown) => typeof chain
    groupBy: (...cols: unknown[]) => typeof chain
    orderBy: (...cols: unknown[]) => typeof chain
    limit: (n: number) => typeof chain
    then: Then
  } = {
    from: (table: unknown) => {
      selectFromSpy(table)
      return chain
    },
    leftJoin: (table: unknown, on: unknown) => {
      selectLeftJoinSpy(table, on)
      return chain
    },
    where: (cond: unknown) => {
      selectWhereSpy(cond)
      return chain
    },
    groupBy: (...cols: unknown[]) => {
      selectGroupBySpy(...cols)
      return chain
    },
    orderBy: (...cols: unknown[]) => {
      selectOrderBySpy(...cols)
      return chain
    },
    limit: (n: number) => {
      selectLimitSpy(n)
      return chain
    },
    then: (onResolve, onReject) => nextSelectResult().then(onResolve, onReject),
  }
  return chain
}

const dbMock = {
  select: vi.fn(() => makeSelectChain()),
  insert: vi.fn((table: unknown) => {
    insertTableSpy(table)
    return {
      values: (vals: unknown) => {
        insertValuesSpy(vals)
        return {
          onConflictDoUpdate: (cfg: unknown) => onConflictDoUpdateSpy(cfg),
        }
      },
    }
  }),
}

vi.mock("@/db", () => ({
  db: dbMock,
}))

// ── Import SUTs AFTER mocks are registered ────────────────────────────────
const { getUtcDateWindow, recordSubmissionDailySolveIfPassed } =
  await import("@easyshell/db/daily-activity")
const { submissions, submissionTestcaseQueue, userDailyActivity } =
  await import("@easyshell/db/schema")
const {
  DAILY_ACTIVITY_BACKFILL_MAX_DAYS,
  backfillUserDailyActivity,
  getUserStreak,
  recordUserDailySolve,
} = await import("../../../src/lib/server/daily-activity")

const pgDialect = new PgDialect()

function renderSql(fragment: unknown): { sql: string; params: unknown[] } {
  return pgDialect.sqlToQuery(fragment as SQL)
}

beforeEach(() => {
  vi.clearAllMocks()
  selectResultQueue.length = 0
  onConflictDoUpdateSpy.mockReset().mockResolvedValue([])
})

describe("getUtcDateWindow", () => {
  it("computes half-open [start, end) UTC bounds including year rollover and leap day", () => {
    const normal = getUtcDateWindow("2026-12-14")
    expect(normal.start.toISOString()).toBe("2026-12-14T00:00:00.000Z")
    expect(normal.end.toISOString()).toBe("2026-12-15T00:00:00.000Z")

    const yearEnd = getUtcDateWindow("2026-12-31")
    expect(yearEnd.start.toISOString()).toBe("2026-12-31T00:00:00.000Z")
    expect(yearEnd.end.toISOString()).toBe("2027-01-01T00:00:00.000Z")

    const leapDay = getUtcDateWindow("2024-02-29")
    expect(leapDay.start.toISOString()).toBe("2024-02-29T00:00:00.000Z")
    expect(leapDay.end.toISOString()).toBe("2024-03-01T00:00:00.000Z")
  })

  it("failure path: rejects invalid calendar dates and malformed strings", () => {
    expect(() => getUtcDateWindow("2026-02-29")).toThrow(
      /Invalid UTC activity date/,
    )
    expect(() => getUtcDateWindow("2026-13-01")).toThrow(
      /Invalid UTC activity date/,
    )
    expect(() => getUtcDateWindow("not-a-date")).toThrow(
      /Invalid UTC activity date/,
    )
  })
})

describe("recordUserDailySolve", () => {
  it("scopes the solve-count query strictly to the single UTC date window and upserts with GREATEST", async () => {
    selectResultQueue.push([{ solvesCount: 3 }])

    await recordUserDailySolve("user-1", "2026-12-14")

    expect(selectFromSpy).toHaveBeenCalledTimes(1)
    expect(selectFromSpy).toHaveBeenCalledWith(submissions)

    const whereRendered = renderSql(selectWhereSpy.mock.calls[0]?.[0])
    expect(whereRendered.sql).toContain('"easyshell_submissions"."user_id" =')
    expect(whereRendered.sql).toContain(
      '"easyshell_submissions"."submitted_at" >=',
    )
    expect(whereRendered.sql).toContain(
      '"easyshell_submissions"."submitted_at" <',
    )
    expect(whereRendered.sql).toContain("exists (select 1 from")
    expect(whereRendered.sql).toContain("not exists (select 1 from")
    expect(whereRendered.params).toContain("user-1")
    expect(whereRendered.params).toContain("2026-12-14T00:00:00.000Z")
    expect(whereRendered.params).toContain("2026-12-15T00:00:00.000Z")

    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).toHaveBeenCalledWith(userDailyActivity)
    expect(insertValuesSpy.mock.calls[0]?.[0]).toMatchObject({
      userId: "user-1",
      activityDate: "2026-12-14",
      solvesCount: 3,
    })

    const conflictArg = onConflictDoUpdateSpy.mock.calls[0]?.[0] as {
      target: unknown[]
      set: { solvesCount: SQL; updatedAt: Date }
    }
    expect(conflictArg.target).toEqual([
      userDailyActivity.userId,
      userDailyActivity.activityDate,
    ])
    const setSql = renderSql(conflictArg.set.solvesCount)
    expect(setSql.sql).toContain("GREATEST")
    expect(setSql.params).toContain(3)
  })

  it("floors solvesCount at 1 even if the day query returns 0", async () => {
    selectResultQueue.push([{ solvesCount: 0 }])

    await recordUserDailySolve("user-1", "2026-12-14")

    expect(insertValuesSpy.mock.calls[0]?.[0]).toMatchObject({
      userId: "user-1",
      activityDate: "2026-12-14",
      solvesCount: 1,
    })
  })

  it("failure path: throws on invalid activityDate without hitting the database", async () => {
    await expect(recordUserDailySolve("user-1", "2026-02-30")).rejects.toThrow(
      /Invalid UTC activity date/,
    )
    expect(selectFromSpy).not.toHaveBeenCalled()
    expect(insertTableSpy).not.toHaveBeenCalled()
  })
})

describe("recordSubmissionDailySolveIfPassed", () => {
  it("records daily solve when all queued testcases are finished and passed", async () => {
    // 1st select: queue LEFT JOIN submission_testcase; 2nd select: single-day count
    selectResultQueue.push(
      [
        { status: "finished", passed: true },
        { status: "finished", passed: true },
      ],
      [{ solvesCount: 2 }],
    )

    const recorded = await recordSubmissionDailySolveIfPassed(
      dbMock as unknown as DailyActivityDbExecutor,
      42,
      "user-1",
      new Date("2026-12-14T23:59:59.000Z"),
    )

    expect(recorded).toBe(true)
    expect(selectFromSpy).toHaveBeenNthCalledWith(1, submissionTestcaseQueue)
    expect(selectLeftJoinSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).toHaveBeenCalledWith(userDailyActivity)
    expect(insertValuesSpy.mock.calls[0]?.[0]).toMatchObject({
      userId: "user-1",
      activityDate: "2026-12-14",
      solvesCount: 2,
    })
  })

  it("does not upsert when any testcase is still pending or running (partial submission)", async () => {
    selectResultQueue.push([
      { status: "finished", passed: true },
      { status: "running", passed: null },
    ])

    const recorded = await recordSubmissionDailySolveIfPassed(
      dbMock as unknown as DailyActivityDbExecutor,
      42,
      "user-1",
      new Date("2026-12-14T12:00:00.000Z"),
    )

    expect(recorded).toBe(false)
    expect(selectFromSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("does not upsert when any testcase failed or has 0 testcases", async () => {
    selectResultQueue.push([
      { status: "finished", passed: true },
      { status: "finished", passed: false },
    ])

    const failedResult = await recordSubmissionDailySolveIfPassed(
      dbMock as unknown as DailyActivityDbExecutor,
      42,
      "user-1",
      new Date("2026-12-14T12:00:00.000Z"),
    )
    expect(failedResult).toBe(false)
    expect(insertTableSpy).not.toHaveBeenCalled()

    selectResultQueue.push([])
    const emptyResult = await recordSubmissionDailySolveIfPassed(
      dbMock as unknown as DailyActivityDbExecutor,
      43,
      "user-1",
      new Date("2026-12-14T12:00:00.000Z"),
    )
    expect(emptyResult).toBe(false)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })
})

describe("getUserStreak", () => {
  it("steady-state pure read: reads only user_daily_activity with zero submission scans and zero writes", async () => {
    selectResultQueue.push([
      { activityDate: "2026-12-12", solvesCount: 1 },
      { activityDate: "2026-12-13", solvesCount: 2 },
      { activityDate: "2026-12-14", solvesCount: 1 },
    ])

    const streak = await getUserStreak("user-1", "2026-12-14")

    expect(streak).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      solvedToday: true,
      totalActiveDays: 3,
      lastActiveDate: "2026-12-14",
    })
    // Exactly 1 SELECT against user_daily_activity, ZERO submission queries, ZERO inserts.
    expect(selectFromSpy).toHaveBeenCalledTimes(1)
    expect(selectFromSpy).toHaveBeenCalledWith(userDailyActivity)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("pure read when backfillIfEmpty is false and user_daily_activity is empty", async () => {
    selectResultQueue.push([])

    const streak = await getUserStreak("user-new", "2026-12-14", {
      backfillIfEmpty: false,
    })

    expect(streak).toEqual({
      currentStreak: 0,
      longestStreak: 0,
      solvedToday: false,
      totalActiveDays: 0,
      lastActiveDate: null,
    })
    expect(selectFromSpy).toHaveBeenCalledTimes(1)
    expect(selectFromSpy).toHaveBeenCalledWith(userDailyActivity)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("performs only a LIMIT 1 check and zero writes for a user with empty activity and no passed submissions", async () => {
    // 1st select: user_daily_activity -> []; 2nd select: LIMIT 1 passed check -> []
    selectResultQueue.push([], [])

    const streak = await getUserStreak("user-zero", "2026-12-14")

    expect(streak.totalActiveDays).toBe(0)
    expect(selectFromSpy).toHaveBeenCalledTimes(2)
    expect(selectFromSpy).toHaveBeenNthCalledWith(1, userDailyActivity)
    expect(selectFromSpy).toHaveBeenNthCalledWith(2, submissions)
    expect(selectLimitSpy).toHaveBeenCalledWith(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("performs a bounded one-time backfill when user_daily_activity is empty for a user with historical solves", async () => {
    // 1st select: user_daily_activity -> []
    // 2nd select: LIMIT 1 passed check -> [{ id: 10 }]
    // 3rd select: SQL-aggregated historical solves by UTC date
    selectResultQueue.push(
      [],
      [{ id: 10 }],
      [
        { activityDate: "2026-12-14", solvesCount: 2 },
        { activityDate: "2026-12-13", solvesCount: 1 },
      ],
    )

    const streak = await getUserStreak("user-legacy", "2026-12-14")

    expect(streak).toEqual({
      currentStreak: 2,
      longestStreak: 2,
      solvedToday: true,
      totalActiveDays: 2,
      lastActiveDate: "2026-12-14",
    })
    expect(selectFromSpy).toHaveBeenCalledTimes(3)
    expect(selectLimitSpy).toHaveBeenNthCalledWith(1, 1)
    expect(selectLimitSpy).toHaveBeenNthCalledWith(
      2,
      DAILY_ACTIVITY_BACKFILL_MAX_DAYS,
    )
    expect(selectGroupBySpy).toHaveBeenCalledTimes(1)
    expect(selectOrderBySpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).toHaveBeenCalledWith(userDailyActivity)
    expect(insertValuesSpy.mock.calls[0]?.[0]).toHaveLength(2)
  })

  it("failure path: returns computed streak even if the best-effort backfill upsert fails", async () => {
    selectResultQueue.push([{ activityDate: "2026-12-14", solvesCount: 1 }])
    onConflictDoUpdateSpy.mockRejectedValueOnce(new Error("read-only replica"))

    const streak = await backfillUserDailyActivity("user-legacy", "2026-12-14")

    expect(streak).toEqual({
      currentStreak: 1,
      longestStreak: 1,
      solvedToday: true,
      totalActiveDays: 1,
      lastActiveDate: "2026-12-14",
    })
  })

  it("failure path: throws when todayStr is not a valid UTC date", async () => {
    selectResultQueue.push([{ activityDate: "2026-12-14", solvesCount: 1 }])

    await expect(getUserStreak("user-1", "invalid-date")).rejects.toThrow(
      /Invalid UTC date string/,
    )
  })
})
