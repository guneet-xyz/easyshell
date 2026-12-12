import { describe, expect, it } from "vitest"

import {
  buildSeriesDirectory,
  computeDifficultyCounts,
  computeSectionProgress,
  computeSeriesProgress,
  filterAndSortSeries,
  getSeriesCardCta,
  getUniqueSeriesProblems,
  inferSeriesLevel,
  stripInlineCode,
  summarizeSeriesDirectory,
  type Difficulty,
  type SeriesDefinition,
} from "@/lib/series"

import { SeriesList } from "../../../../packages/problems/data/series"

const SAMPLE_DIFFICULTIES: Record<string, Difficulty> = {
  "prob-a": "easy",
  "prob-b": "easy",
  "prob-c": "medium",
  "prob-d": "medium",
  "prob-e": "hard",
  "prob-f": "hard",
}

const SAMPLE_SERIES: Array<SeriesDefinition> = [
  {
    slug: "shell-basics",
    name: "Shell Basics",
    description: "Learn `echo`, pipes, and quoting from scratch.",
    sections: [
      {
        title: "First Steps",
        description: "Start with `echo`.",
        problems: ["prob-a", "prob-b"],
      },
      {
        title: "Next Steps",
        description: "Build on basics.",
        // Includes duplicate prob-b to verify deduplication
        problems: ["prob-b", "prob-c"],
      },
    ],
  },
  {
    slug: "data-wrangling",
    name: "Data Wrangling",
    description: "Reshape JSON and CSV with `jq` and `awk`.",
    sections: [
      {
        title: "JSON Gymnastics",
        description: "Advanced filters.",
        problems: ["prob-d", "prob-e", "prob-f"],
      },
    ],
  },
  {
    slug: "archive-janitor",
    name: "Archive Janitor",
    description: "Unpack tarballs and clean disk hogs.",
    sections: [
      {
        title: "Unpacking",
        description: "Work with `tar` and `gzip`.",
        problems: ["prob-a", "prob-d"],
      },
    ],
  },
]

describe("stripInlineCode & getUniqueSeriesProblems", () => {
  it("strips inline code backticks and normalizes whitespace", () => {
    expect(stripInlineCode("Use `grep`  and   `awk` together.")).toBe(
      "Use grep and awk together.",
    )
  })

  it("deduplicates problem slugs while preserving first-seen section order", () => {
    expect(getUniqueSeriesProblems(SAMPLE_SERIES[0]!)).toEqual([
      "prob-a",
      "prob-b",
      "prob-c",
    ])
  })

  it("returns an empty array for a series with no sections or empty sections", () => {
    expect(getUniqueSeriesProblems({ sections: [] })).toEqual([])
    expect(
      getUniqueSeriesProblems({
        sections: [{ title: "Empty", description: "", problems: [] }],
      }),
    ).toEqual([])
  })
})

describe("computeDifficultyCounts & inferSeriesLevel", () => {
  it("counts difficulties from both Record and Map lookups and ignores unknown slugs", () => {
    const slugs = ["prob-a", "prob-c", "prob-e", "unknown-slug"]
    expect(computeDifficultyCounts(slugs, SAMPLE_DIFFICULTIES)).toEqual({
      easy: 1,
      medium: 1,
      hard: 1,
    })

    const difficultyMap = new Map<string, Difficulty>(
      Object.entries(SAMPLE_DIFFICULTIES),
    )
    expect(computeDifficultyCounts(slugs, difficultyMap)).toEqual({
      easy: 1,
      medium: 1,
      hard: 1,
    })
  })

  it("infers Beginner, Intermediate, Advanced, and Mixed levels accurately", () => {
    expect(inferSeriesLevel({ easy: 10, medium: 4, hard: 0 })).toBe("Beginner")
    expect(inferSeriesLevel({ easy: 3, medium: 4, hard: 1 })).toBe(
      "Intermediate",
    )
    expect(inferSeriesLevel({ easy: 0, medium: 6, hard: 4 })).toBe("Advanced")
    expect(inferSeriesLevel({ easy: 0, medium: 0, hard: 0 })).toBe("Mixed")
  })
})

describe("computeSeriesProgress & computeSectionProgress", () => {
  it("computes in-progress status, percentage, and next unsolved problem", () => {
    const progress = computeSeriesProgress(
      SAMPLE_SERIES[0]!,
      {
        "prob-a": "solved",
        "prob-b": "attempted",
      },
      SAMPLE_DIFFICULTIES,
    )

    expect(progress).toEqual({
      problemSlugs: ["prob-a", "prob-b", "prob-c"],
      total: 3,
      solved: 1,
      attempted: 1,
      percentage: 33,
      status: "in_progress",
      nextUnsolvedSlug: "prob-b",
      firstProblemSlug: "prob-a",
      difficulties: { easy: 2, medium: 1, hard: 0 },
      level: "Beginner",
    })
  })

  it("marks a series as in_progress when problems are attempted even with 0 solved", () => {
    const progress = computeSeriesProgress(
      SAMPLE_SERIES[0]!,
      { "prob-a": "attempted" },
      SAMPLE_DIFFICULTIES,
    )

    expect(progress.status).toBe("in_progress")
    expect(progress.solved).toBe(0)
    expect(progress.attempted).toBe(1)
    expect(progress.percentage).toBe(0)
    expect(progress.nextUnsolvedSlug).toBe("prob-a")
  })

  it("marks a series as completed with null nextUnsolvedSlug at 100%", () => {
    const progress = computeSeriesProgress(
      SAMPLE_SERIES[0]!,
      {
        "prob-a": "solved",
        "prob-b": "solved",
        "prob-c": "solved",
      },
      SAMPLE_DIFFICULTIES,
    )

    expect(progress.status).toBe("completed")
    expect(progress.percentage).toBe(100)
    expect(progress.nextUnsolvedSlug).toBeNull()
  })

  it("handles unauthenticated users (null statuses) and empty series without NaN", () => {
    const unauth = computeSeriesProgress(
      SAMPLE_SERIES[1]!,
      null,
      SAMPLE_DIFFICULTIES,
    )
    expect(unauth.status).toBe("not_started")
    expect(unauth.solved).toBe(0)
    expect(unauth.percentage).toBe(0)
    expect(unauth.nextUnsolvedSlug).toBe("prob-d")
    expect(unauth.level).toBe("Advanced")

    const empty = computeSeriesProgress({ sections: [] }, null)
    expect(empty.total).toBe(0)
    expect(empty.percentage).toBe(0)
    expect(empty.status).toBe("not_started")
    expect(empty.nextUnsolvedSlug).toBeNull()
    expect(empty.firstProblemSlug).toBeNull()
    expect(empty.level).toBe("Mixed")
  })

  it("computes section progress and handles empty sections safely", () => {
    expect(
      computeSectionProgress(["prob-a", "prob-b", "prob-b"], {
        "prob-a": "solved",
        "prob-b": "attempted",
      }),
    ).toEqual({
      total: 2,
      solved: 1,
      attempted: 1,
      percentage: 50,
    })

    expect(computeSectionProgress([], null)).toEqual({
      total: 0,
      solved: 0,
      attempted: 0,
      percentage: 0,
    })
  })
})

describe("buildSeriesDirectory, filterAndSortSeries & summarizeSeriesDirectory", () => {
  const statuses = {
    "prob-a": "solved" as const,
    "prob-b": "solved" as const,
    "prob-c": "solved" as const,
    "prob-d": "attempted" as const,
  }

  const directory = buildSeriesDirectory(
    SAMPLE_SERIES,
    statuses,
    SAMPLE_DIFFICULTIES,
  )

  it("builds ordered directory items with stripped descriptions and section metadata", () => {
    expect(directory).toHaveLength(3)
    expect(directory[0]?.order).toBe(0)
    expect(directory[0]?.cleanDescription).toBe(
      "Learn echo, pipes, and quoting from scratch.",
    )
    expect(directory[0]?.sectionCount).toBe(2)
    expect(directory[0]?.sectionTitles).toEqual(["First Steps", "Next Steps"])
    expect(directory[0]?.progress.status).toBe("completed")
    expect(directory[1]?.progress.status).toBe("in_progress")
    expect(directory[2]?.progress.status).toBe("in_progress")
  })

  it("filters by search across name, slug, description, and section titles", () => {
    const byName = filterAndSortSeries(directory, {
      search: "wrangling",
      status: "all",
      level: "all",
      sort: "default",
    })
    expect(byName.map((s) => s.slug)).toEqual(["data-wrangling"])

    const bySectionTitle = filterAndSortSeries(directory, {
      search: "  UNPACKING ",
      status: "all",
      level: "all",
      sort: "default",
    })
    expect(bySectionTitle.map((s) => s.slug)).toEqual(["archive-janitor"])

    const byDescription = filterAndSortSeries(directory, {
      search: "jq",
      status: "all",
      level: "all",
      sort: "default",
    })
    expect(byDescription.map((s) => s.slug)).toEqual(["data-wrangling"])
  })

  it("filters by progress status and difficulty level", () => {
    const completed = filterAndSortSeries(directory, {
      search: "",
      status: "completed",
      level: "all",
      sort: "default",
    })
    expect(completed.map((s) => s.slug)).toEqual(["shell-basics"])

    const advanced = filterAndSortSeries(directory, {
      search: "",
      status: "all",
      level: "Advanced",
      sort: "default",
    })
    expect(advanced.map((s) => s.slug)).toEqual(["data-wrangling"])

    // Failure / empty match path
    const noMatch = filterAndSortSeries(directory, {
      search: "nonexistent-topic-xyz",
      status: "all",
      level: "all",
      sort: "default",
    })
    expect(noMatch).toEqual([])
  })

  it("sorts by default order, progress, name, and problem count without mutating input", () => {
    const originalOrder = directory.map((item) => item.slug)

    const byName = filterAndSortSeries(directory, {
      search: "",
      status: "all",
      level: "all",
      sort: "name",
    })
    expect(byName.map((s) => s.slug)).toEqual([
      "archive-janitor",
      "data-wrangling",
      "shell-basics",
    ])

    const byProgress = filterAndSortSeries(directory, {
      search: "",
      status: "all",
      level: "all",
      sort: "progress",
    })
    // shell-basics: 100%, archive-janitor: 50% (1/2), data-wrangling: 0% (0/3, 1 attempted)
    expect(byProgress.map((s) => s.slug)).toEqual([
      "shell-basics",
      "archive-janitor",
      "data-wrangling",
    ])

    const byProblems = filterAndSortSeries(directory, {
      search: "",
      status: "all",
      level: "all",
      sort: "problems",
    })
    // shell-basics (3, order 0), data-wrangling (3, order 1), archive-janitor (2)
    expect(byProblems.map((s) => s.slug)).toEqual([
      "shell-basics",
      "data-wrangling",
      "archive-janitor",
    ])

    // Verify original array was not mutated
    expect(directory.map((item) => item.slug)).toEqual(originalOrder)
  })

  it("summarizes directory counts and deduplicates problems shared across series", () => {
    const summary = summarizeSeriesDirectory(directory, statuses)
    // Unique problems across all 3 sample series: prob-a, prob-b, prob-c, prob-d, prob-e, prob-f (6 total)
    // Solved: prob-a, prob-b, prob-c (3 solved -> 50%)
    expect(summary).toEqual({
      totalSeries: 3,
      completedSeries: 1,
      inProgressSeries: 2,
      notStartedSeries: 0,
      totalUniqueProblems: 6,
      solvedUniqueProblems: 3,
      overallPercentage: 50,
    })

    // Empty input edge case
    expect(summarizeSeriesDirectory([], null)).toEqual({
      totalSeries: 0,
      completedSeries: 0,
      inProgressSeries: 0,
      notStartedSeries: 0,
      totalUniqueProblems: 0,
      solvedUniqueProblems: 0,
      overallPercentage: 0,
    })
  })
})

describe("getSeriesCardCta", () => {
  it("returns Review Series for completed, Continue for in-progress, and Start Series for not-started", () => {
    const completedItems = buildSeriesDirectory(
      [SAMPLE_SERIES[0]!],
      { "prob-a": "solved", "prob-b": "solved", "prob-c": "solved" },
      SAMPLE_DIFFICULTIES,
    )
    expect(getSeriesCardCta(completedItems[0]!)).toEqual({
      label: "Review Series",
      href: "/series/shell-basics",
      kind: "review",
    })

    const inProgressItems = buildSeriesDirectory(
      [SAMPLE_SERIES[0]!],
      { "prob-a": "solved" },
      SAMPLE_DIFFICULTIES,
    )
    expect(getSeriesCardCta(inProgressItems[0]!)).toEqual({
      label: "Continue",
      href: "/problems/prob-b",
      kind: "continue",
    })

    const notStartedItems = buildSeriesDirectory(
      [SAMPLE_SERIES[0]!],
      null,
      SAMPLE_DIFFICULTIES,
    )
    expect(getSeriesCardCta(notStartedItems[0]!)).toEqual({
      label: "Start Series",
      href: "/series/shell-basics",
      kind: "start",
    })
  })

  it("falls back to Start Series when an in-progress item has no nextUnsolvedSlug", () => {
    const base = buildSeriesDirectory(
      [SAMPLE_SERIES[0]!],
      { "prob-a": "solved" },
      SAMPLE_DIFFICULTIES,
    )[0]!
    const malformed = {
      ...base,
      progress: {
        ...base.progress,
        nextUnsolvedSlug: null,
      },
    }
    expect(getSeriesCardCta(malformed)).toEqual({
      label: "Start Series",
      href: "/series/shell-basics",
      kind: "start",
    })
  })
})

describe("production SeriesList catalog integrity", () => {
  it("computes directory entries cleanly for every real series in packages/problems", () => {
    const items = buildSeriesDirectory(SeriesList, null)
    expect(items.length).toBeGreaterThanOrEqual(9)

    for (const item of items) {
      expect(item.slug.length).toBeGreaterThan(0)
      expect(item.name.length).toBeGreaterThan(0)
      expect(item.progress.total).toBeGreaterThan(0)
      expect(Number.isNaN(item.progress.percentage)).toBe(false)
    }
  })
})
