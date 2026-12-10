import { describe, expect, it } from "vitest"

import {
  calculateStreak,
  formatDailyShareText,
  formatElapsedTime,
  getUtcDateString,
  parseUtcDayNumber,
  selectDailyChallenge,
  shiftUtcDate,
} from "@/lib/server/daily-challenge"

const SAMPLE_PROBLEMS = Array.from({ length: 15 }, (_, idx) => ({
  id: idx + 1,
  slug: `problem-${idx + 1}`,
}))

describe("selectDailyChallenge", () => {
  it("is deterministic for the same UTC date regardless of input order", () => {
    const forward = selectDailyChallenge(SAMPLE_PROBLEMS, "2026-12-10")
    const reversed = selectDailyChallenge(
      [...SAMPLE_PROBLEMS].reverse(),
      "2026-12-10",
    )
    expect(forward).toEqual(reversed)
  })

  it("covers every problem exactly once in every N-day window without recent repeats", () => {
    const n = SAMPLE_PROBLEMS.length
    const start = "2026-06-15"
    const window1: string[] = []
    for (let i = 0; i < n; i++) {
      window1.push(
        selectDailyChallenge(SAMPLE_PROBLEMS, shiftUtcDate(start, i)).slug,
      )
    }
    expect(new Set(window1).size).toBe(n)

    // Cycle wraps cleanly: day N matches day 0, so the boundary between day N-1
    // and day N never repeats a recent problem.
    const nextDay = selectDailyChallenge(
      SAMPLE_PROBLEMS,
      shiftUtcDate(start, n),
    ).slug
    expect(nextDay).toBe(window1[0])
    expect(nextDay).not.toBe(window1[n - 1])
  })

  it("handles dates before the 2026-01-01 epoch cleanly", () => {
    const picked = selectDailyChallenge(SAMPLE_PROBLEMS, "2025-12-31")
    expect(SAMPLE_PROBLEMS).toContainEqual(picked)
  })

  it("throws on empty problem lists or invalid dates", () => {
    expect(() => selectDailyChallenge([], "2026-12-10")).toThrow()
    expect(() => selectDailyChallenge(SAMPLE_PROBLEMS, "2026-02-30")).toThrow()
    expect(() => selectDailyChallenge(SAMPLE_PROBLEMS, "not-a-date")).toThrow()
  })
})

describe("calculateStreak", () => {
  it("returns zeroes when there is no activity", () => {
    expect(calculateStreak([], "2026-12-10")).toEqual({
      currentStreak: 0,
      longestStreak: 0,
      solvedToday: false,
      totalActiveDays: 0,
      lastActiveDate: null,
    })
  })

  it("counts consecutive days ending today", () => {
    expect(
      calculateStreak(["2026-12-08", "2026-12-09", "2026-12-10"], "2026-12-10"),
    ).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      solvedToday: true,
      totalActiveDays: 3,
      lastActiveDate: "2026-12-10",
    })
  })

  it("keeps the current streak alive when the user solved yesterday but not yet today", () => {
    expect(
      calculateStreak(["2026-12-07", "2026-12-08", "2026-12-09"], "2026-12-10"),
    ).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      solvedToday: false,
      totalActiveDays: 3,
      lastActiveDate: "2026-12-09",
    })
  })

  it("resets current streak to 0 after a gap of 2+ days while retaining longest streak", () => {
    expect(
      calculateStreak(
        [
          "2026-11-28",
          "2026-11-29",
          "2026-11-30",
          "2026-12-01",
          "2026-12-02",
          "2026-12-08",
        ],
        "2026-12-10",
      ),
    ).toEqual({
      currentStreak: 0,
      longestStreak: 5,
      solvedToday: false,
      totalActiveDays: 6,
      lastActiveDate: "2026-12-08",
    })
  })

  it("tracks a shorter current streak alongside an earlier longer streak", () => {
    expect(
      calculateStreak(
        [
          "2026-12-01",
          "2026-12-02",
          "2026-12-03",
          "2026-12-04",
          "2026-12-09",
          "2026-12-10",
        ],
        "2026-12-10",
      ),
    ).toEqual({
      currentStreak: 2,
      longestStreak: 4,
      solvedToday: true,
      totalActiveDays: 6,
      lastActiveDate: "2026-12-10",
    })
  })

  it("handles month, year, and leap-year boundaries, duplicates, unsorted inputs, and future dates", () => {
    expect(
      calculateStreak(
        [
          "2024-03-01",
          "2024-02-28",
          "2024-02-29",
          "2024-02-29",
          "2024-03-02", // future relative to todayStr
          "invalid-date",
        ],
        "2024-03-01",
      ),
    ).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      solvedToday: true,
      totalActiveDays: 3,
      lastActiveDate: "2024-03-01",
    })

    expect(
      calculateStreak(["2025-12-31", "2026-01-01"], "2026-01-01").currentStreak,
    ).toBe(2)
  })
})

describe("date and share formatting helpers", () => {
  it("formats UTC dates and parses calendar validity strictly", () => {
    expect(getUtcDateString(new Date("2026-12-10T23:59:59Z"))).toBe(
      "2026-12-10",
    )
    expect(parseUtcDayNumber("2026-02-29")).toBeNull()
    expect(parseUtcDayNumber("2024-02-29")).not.toBeNull()
  })

  it("formats elapsed durations cleanly", () => {
    expect(formatElapsedTime(42)).toBe("42s")
    expect(formatElapsedTime(125)).toBe("2m 5s")
    expect(formatElapsedTime(3600)).toBe("1h")
    expect(formatElapsedTime(3660)).toBe("1h 1m")
  })

  it("formats shareable daily challenge text cleanly", () => {
    expect(
      formatDailyShareText({
        date: "2026-12-10",
        problemId: 42,
        problemTitle: "Top of the Pops",
        solved: true,
        streak: 5,
        hintsUsed: 0,
        elapsedSeconds: 84,
      }),
    ).toBe(
      [
        "easyshell Daily #2026-12-10 — #42 Top of the Pops",
        "Solved · 1m 24s · Streak: 5 days · No hints",
        "https://easyshell.sh/daily",
      ].join("\n"),
    )

    expect(
      formatDailyShareText({
        date: "2026-12-10",
        problemId: 1,
        problemTitle: "Say Hello to the Shell",
        solved: false,
        streak: 1,
        hintsUsed: 1,
      }),
    ).toBe(
      [
        "easyshell Daily #2026-12-10 — #1 Say Hello to the Shell",
        "In progress · Streak: 1 day · 1 hint",
        "https://easyshell.sh/daily",
      ].join("\n"),
    )
  })
})
