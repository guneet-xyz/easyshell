import { describe, expect, it } from "vitest"

import {
  buildActivityHeatmap,
  computeDifficultyBreakdown,
  computeSeriesProgress,
  getActivityLevel,
  mergeAggregatedDailyActivityCounts,
  mergeDailyActivityCounts,
  summarizeExamAttempts,
} from "@/lib/profile-stats"

describe("computeDifficultyBreakdown", () => {
  it("aggregates solved counts and percentages across easy, medium, and hard", () => {
    const catalog = [
      { slug: "p1", difficulty: "easy" as const },
      { slug: "p2", difficulty: "easy" as const },
      { slug: "p3", difficulty: "medium" as const },
      { slug: "p4", difficulty: "medium" as const },
      { slug: "p5", difficulty: "hard" as const },
    ]
    const result = computeDifficultyBreakdown(catalog, [
      "p1",
      "p3",
      "p5",
      "deleted-problem",
    ])
    expect(result).toEqual({
      easy: 1,
      medium: 1,
      hard: 1,
      totalEasy: 2,
      totalMedium: 2,
      totalHard: 1,
      totalSolved: 3,
      totalProblems: 5,
      completionPercentage: 60,
    })
  })

  it("handles empty catalogs and zero solved gracefully", () => {
    expect(computeDifficultyBreakdown([], [])).toEqual({
      easy: 0,
      medium: 0,
      hard: 0,
      totalEasy: 0,
      totalMedium: 0,
      totalHard: 0,
      totalSolved: 0,
      totalProblems: 0,
      completionPercentage: 0,
    })
  })
})

describe("getActivityLevel", () => {
  it("maps activity counts into 5 discrete intensity buckets", () => {
    expect(getActivityLevel(0)).toBe(0)
    expect(getActivityLevel(-3)).toBe(0)
    expect(getActivityLevel(Number.NaN)).toBe(0)
    expect(getActivityLevel(1)).toBe(1)
    expect(getActivityLevel(2)).toBe(2)
    expect(getActivityLevel(3)).toBe(2)
    expect(getActivityLevel(4)).toBe(3)
    expect(getActivityLevel(5)).toBe(3)
    expect(getActivityLevel(6)).toBe(4)
    expect(getActivityLevel(20)).toBe(4)
  })
})

describe("mergeDailyActivityCounts", () => {
  it("merges daily activity rows with graded submissions per UTC date", () => {
    const { byDate, solveDates } = mergeDailyActivityCounts(
      [
        { activityDate: "2026-12-08", solvesCount: 2 },
        { activityDate: "invalid-date", solvesCount: 5 },
      ],
      [
        {
          problemId: 1,
          submittedAt: new Date("2026-12-09T10:00:00Z"),
          passed: false,
        },
        {
          problemId: 1,
          submittedAt: new Date("2026-12-09T11:00:00Z"),
          passed: true,
        },
        {
          problemId: 1,
          submittedAt: new Date("2026-12-09T12:00:00Z"),
          passed: true,
        },
        {
          problemId: 2,
          submittedAt: new Date("2026-12-10T08:00:00Z"),
          passed: false,
        },
      ],
    )

    expect(byDate.get("2026-12-08")).toEqual({
      submissions: 0,
      solves: 2,
      total: 2,
    })
    // 3 submissions on Dec 9, 1 distinct solved problem
    expect(byDate.get("2026-12-09")).toEqual({
      submissions: 3,
      solves: 1,
      total: 3,
    })
    // Failed-only day still shows on heatmap, but does NOT count toward solve streak
    expect(byDate.get("2026-12-10")).toEqual({
      submissions: 1,
      solves: 0,
      total: 1,
    })
    expect(solveDates).toEqual(["2026-12-08", "2026-12-09"])
  })
})

describe("mergeAggregatedDailyActivityCounts", () => {
  it("merges persisted daily solves with SQL-aggregated per-UTC-date counts", () => {
    const { byDate, solveDates } = mergeAggregatedDailyActivityCounts(
      [
        { activityDate: "2026-12-08", solvesCount: 2 },
        { activityDate: "invalid-date", solvesCount: 5 },
      ],
      [
        { activityDate: "2026-12-09", submissionsCount: 3, solvesCount: 1 },
        { activityDate: "2026-12-10", submissionsCount: 1, solvesCount: 0 },
        // Historical solve older than 52-week heatmap window: 0 recent submissions, 1 solve
        { activityDate: "2024-06-01", submissionsCount: 0, solvesCount: 1 },
        { activityDate: "not-a-date", submissionsCount: 4, solvesCount: 2 },
      ],
    )

    expect(byDate.get("2026-12-08")).toEqual({
      submissions: 0,
      solves: 2,
      total: 2,
    })
    expect(byDate.get("2026-12-09")).toEqual({
      submissions: 3,
      solves: 1,
      total: 3,
    })
    expect(byDate.get("2026-12-10")).toEqual({
      submissions: 1,
      solves: 0,
      total: 1,
    })
    expect(byDate.get("2024-06-01")).toEqual({
      submissions: 0,
      solves: 1,
      total: 1,
    })
    expect(solveDates).toEqual(["2024-06-01", "2026-12-08", "2026-12-09"])
  })
})

describe("buildActivityHeatmap", () => {
  it("builds a Sunday-aligned heatmap grid ending on todayStr with totals", () => {
    // 2026-12-12 is a Saturday (dayOfWeek = 6), so 4 full weeks = 28 days
    const heatmap = buildActivityHeatmap(
      {
        "2026-12-10": { submissions: 3, solves: 2, total: 3 },
        "2026-12-12": 6,
        "2020-01-01": 5, // outside 4-week window
      },
      { weeks: 4, todayStr: "2026-12-12" },
    )

    expect(heatmap.weeks).toHaveLength(4)
    expect(heatmap.endDate).toBe("2026-12-12")
    expect(heatmap.activeDays).toBe(2)
    expect(heatmap.totalActivity).toBe(9)
    expect(heatmap.totalSolves).toBe(8)

    const lastWeek = heatmap.weeks[3]!
    const lastDay = lastWeek[6]!
    expect(lastDay.date).toBe("2026-12-12")
    expect(lastDay.level).toBe(4)

    const dec10 = lastWeek[4]!
    expect(dec10.date).toBe("2026-12-10")
    expect(dec10.level).toBe(2)
    expect(dec10.submissions).toBe(3)
    expect(dec10.solves).toBe(2)
  })

  it("throws on an invalid todayStr", () => {
    expect(() => buildActivityHeatmap({}, { todayStr: "2026-02-30" })).toThrow(
      /Invalid UTC date string/,
    )
  })
})

describe("computeSeriesProgress", () => {
  it("computes completed, in-progress, and not-started series sorted by progress", () => {
    const allSeries = [
      {
        slug: "not-started",
        name: "Not Started",
        sections: [{ problems: ["p4", "p5"] }],
      },
      {
        slug: "in-progress",
        name: "In Progress",
        sections: [{ problems: ["p1", "p2", "p4", "missing-slug"] }],
      },
      {
        slug: "completed",
        name: "Completed",
        sections: [{ problems: ["p1", "p2", "p2"] }],
      },
    ]

    const result = computeSeriesProgress(
      allSeries,
      ["p1", "p2", "p3", "p4", "p5"],
      ["p1", "p2"],
    )

    expect(result).toEqual([
      {
        slug: "completed",
        name: "Completed",
        solved: 2,
        total: 2,
        percentage: 100,
        status: "completed",
      },
      {
        slug: "in-progress",
        name: "In Progress",
        solved: 2,
        total: 3,
        percentage: 67,
        status: "in_progress",
      },
      {
        slug: "not-started",
        name: "Not Started",
        solved: 0,
        total: 2,
        percentage: 0,
        status: "not_started",
      },
    ])
  })
})

describe("summarizeExamAttempts", () => {
  it("computes best score, pass counts, and orders recent attempts newest-first", () => {
    const summary = summarizeExamAttempts(
      [
        {
          id: 1,
          title: "LFCS Quick Practice Exam",
          status: "completed",
          totalScore: 60,
          maxScore: 100,
          passingScore: 67,
          startedAt: new Date("2026-12-01T10:00:00Z"),
        },
        {
          id: 2,
          title: "LFCS Full Mock Exam",
          status: "completed",
          totalScore: 84,
          maxScore: 100,
          passingScore: 67,
          startedAt: new Date("2026-12-05T10:00:00Z"),
        },
        {
          id: 3,
          title: "LFCS Quick Practice Exam",
          status: "in_progress",
          totalScore: 20,
          maxScore: 100,
          passingScore: 67,
          startedAt: new Date("2026-12-10T10:00:00Z"),
        },
      ],
      2,
    )

    expect(summary.totalAttempts).toBe(3)
    expect(summary.completedAttempts).toBe(2)
    expect(summary.passedAttempts).toBe(1)
    expect(summary.bestPercentage).toBe(84)
    expect(summary.recentAttempts.map((a) => a.id)).toEqual([3, 2])
    expect(summary.recentAttempts[0]!.passed).toBe(false)
    expect(summary.recentAttempts[1]!.passed).toBe(true)
  })

  it("doesn't count an exam that is being graded or couldn't be graded", () => {
    const exam = {
      title: "Exam",
      status: "completed" as const,
      totalScore: 0,
      maxScore: 100,
      passingScore: 67,
      startedAt: new Date("2026-12-01T10:00:00Z"),
    }
    expect(
      summarizeExamAttempts([
        { ...exam, id: 1, grading: true },
        { ...exam, id: 2, maxScore: 0 },
      ]),
    ).toMatchObject({
      totalAttempts: 2,
      completedAttempts: 0,
      passedAttempts: 0,
      bestPercentage: null,
    })
  })

  it("handles empty attempt lists", () => {
    expect(summarizeExamAttempts([])).toEqual({
      totalAttempts: 0,
      completedAttempts: 0,
      passedAttempts: 0,
      bestPercentage: null,
      recentAttempts: [],
    })
  })
})
