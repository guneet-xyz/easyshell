import { beforeEach, describe, expect, it, vi } from "vitest"

import type { BrowseProblemSummary } from "../../src/lib/browse-hub"
import type { SeriesDefinition } from "../../src/lib/series"
import type { CertificationTrack } from "../../src/lib/tracks"

// ── Mocks registered before SUT import ─────────────────────────────────────
vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const { buildBrowseHubModel, inferTargetDifficultyOrder } =
  await import("../../src/lib/browse-hub")
const { getTrackBySlug } = await import("../../src/lib/tracks")

function makeProblem(
  id: number,
  slug: string,
  difficulty: "easy" | "medium" | "hard",
  tags: Array<string> = ["shell"],
): BrowseProblemSummary {
  return {
    id,
    slug,
    title: slug
      .split("-")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" "),
    description: `Description for ${slug}`,
    difficulty,
    tags,
  }
}

const SAMPLE_PROBLEMS: Array<BrowseProblemSummary> = [
  makeProblem(1, "say-hello", "easy"),
  makeProblem(2, "cat-out-loud", "easy"),
  makeProblem(3, "dear-diary", "easy"),
  makeProblem(4, "find-that-file", "easy"),
  makeProblem(5, "show-hidden-files", "easy"),
  makeProblem(6, "grep-version", "medium"),
  makeProblem(7, "filter-logs", "medium"),
  makeProblem(8, "combine-json", "medium"),
  makeProblem(9, "lfcs-fix-broken-nginx", "medium"),
  makeProblem(10, "lfcs-sshd-hardening", "hard"),
  makeProblem(11, "lfcs-inode-exhaustion-triage", "hard"),
  makeProblem(12, "bot-hunter", "hard"),
]

const SAMPLE_SERIES: Array<SeriesDefinition> = [
  {
    slug: "shell-basics",
    name: "Shell Basics",
    description: "Learn `echo`, `cat`, and redirects from scratch.",
    sections: [
      {
        title: "First Steps",
        description: "Basics",
        problems: ["say-hello", "cat-out-loud", "dear-diary"],
      },
    ],
  },
  {
    slug: "file-management",
    name: "File Management",
    description: "Locate and organize files with `find`.",
    sections: [
      {
        title: "Locating",
        description: "Find files",
        problems: ["find-that-file", "show-hidden-files"],
      },
    ],
  },
  {
    slug: "parsing",
    name: "Parsing",
    description: "Parse logs and JSON.",
    sections: [
      {
        title: "JSON & Grep",
        description: "Extract fields",
        problems: ["grep-version", "filter-logs", "combine-json"],
      },
    ],
  },
  {
    slug: "linux-networking-and-firewalls",
    name: "Linux Networking & Firewalls",
    description: "Ubuntu networking & firewall labs.",
    sections: [
      {
        title: "Ops & Net",
        description: "Real services",
        problems: [
          "lfcs-fix-broken-nginx",
          "lfcs-sshd-hardening",
          "lfcs-inode-exhaustion-triage",
        ],
      },
    ],
  },
]

const SAMPLE_LFCS_TRACK: CertificationTrack = getTrackBySlug("lfcs")!

beforeEach(() => {
  vi.clearAllMocks()
})

describe("inferTargetDifficultyOrder", () => {
  it("keeps newcomers on Easy first", () => {
    expect(inferTargetDifficultyOrder({ easy: 0, medium: 0, hard: 0 })).toEqual(
      ["easy", "medium", "hard"],
    )
    expect(inferTargetDifficultyOrder({ easy: 4, medium: 0, hard: 0 })).toEqual(
      ["easy", "medium", "hard"],
    )
  })

  it("steps up to Medium after 5 easy solves or any medium solve", () => {
    expect(inferTargetDifficultyOrder({ easy: 5, medium: 0, hard: 0 })).toEqual(
      ["medium", "easy", "hard"],
    )
    expect(inferTargetDifficultyOrder({ easy: 2, medium: 2, hard: 0 })).toEqual(
      ["medium", "easy", "hard"],
    )
  })

  it("stretches into Medium then Hard after 5 medium solves", () => {
    expect(inferTargetDifficultyOrder({ easy: 5, medium: 5, hard: 0 })).toEqual(
      ["medium", "hard", "easy"],
    )
  })

  it("prioritizes Hard for advanced learners", () => {
    expect(inferTargetDifficultyOrder({ easy: 3, medium: 2, hard: 1 })).toEqual(
      ["hard", "medium", "easy"],
    )
    expect(inferTargetDifficultyOrder({ easy: 5, medium: 8, hard: 0 })).toEqual(
      ["hard", "medium", "easy"],
    )
  })
})

describe("buildBrowseHubModel", () => {
  it("returns starter mode with welcoming first-step cards and starter labs for unauthenticated / 0-progress users", () => {
    const model = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: SAMPLE_SERIES,
      lfcsTrack: SAMPLE_LFCS_TRACK,
      problemStatuses: null,
      bookmarkedProblemIds: [],
      streak: null,
      dailyChallengeSlug: "cat-out-loud",
    })

    expect(model.mode).toBe("starter")
    expect(model.hasActivity).toBe(false)
    expect(model.allSolved).toBe(false)
    expect(model.difficulty.totalSolved).toBe(0)
    expect(model.difficulty.totalProblems).toBe(SAMPLE_PROBLEMS.length)

    // Starter hub selects Shell Basics and its first problem
    expect(model.starter.firstProblem?.slug).toBe("say-hello")
    expect(model.starter.beginnerSeries).toMatchObject({
      slug: "shell-basics",
      name: "Shell Basics",
      cleanDescription: "Learn echo, cat, and redirects from scratch.",
      total: 3,
      href: "/series/shell-basics",
    })
    expect(model.starter.lfcsTrack).toMatchObject({
      slug: "lfcs",
      code: "LFCS",
      domainCount: 5,
      href: "/tracks/lfcs",
    })

    // Up Next surfaces 4 easy starter labs and skips today's daily challenge ("cat-out-loud")
    expect(model.upNext).toHaveLength(4)
    expect(model.upNext.every((r) => r.reasonKind === "starter")).toBe(true)
    expect(model.upNext.every((r) => r.reasonLabel === "Starter lab")).toBe(
      true,
    )
    expect(model.upNext.map((r) => r.problem.slug)).toEqual([
      "say-hello",
      "dear-diary",
      "find-that-file",
      "show-hidden-files",
    ])
  })

  it("prioritizes most recently attempted problems, then bookmarked unsolved, then active series, then level-appropriate recommendations without duplicates", () => {
    const model = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: SAMPLE_SERIES,
      lfcsTrack: SAMPLE_LFCS_TRACK,
      problemStatuses: {
        "say-hello": "solved",
        "grep-version": "attempted",
        "find-that-file": "attempted",
      },
      lastActivityBySlug: {
        "say-hello": 1_000,
        "grep-version": 2_000,
        "find-that-file": 5_000, // more recent attempt than grep-version
      },
      // Includes: one unsolved bookmark (combine-json), one already-solved bookmark (say-hello),
      // and one bookmark overlapping an attempted problem (find-that-file)
      bookmarkedProblemIds: [1, 4, 8],
      streak: {
        currentStreak: 3,
        longestStreak: 5,
        solvedToday: true,
        totalActiveDays: 7,
        lastActiveDate: "2026-12-12",
      },
    })

    expect(model.mode).toBe("returning")
    expect(model.hasActivity).toBe(true)
    expect(model.streak?.currentStreak).toBe(3)
    expect(model.attemptedCount).toBe(2)
    expect(model.bookmarkedCount).toBe(3)

    // Tier 1a: find-that-file (most recent + bookmarked), then grep-version
    // Tier 2: next unsolved in active series (File Management -> show-hidden-files, Parsing -> filter-logs)
    expect(model.upNext).toHaveLength(4)
    expect(model.upNext[0]).toMatchObject({
      problem: expect.objectContaining({ slug: "find-that-file" }),
      reasonKind: "attempted",
      reasonLabel: "Continue attempt",
      contextLabel: "Attempted & bookmarked",
      ctaLabel: "Continue",
    })
    expect(model.upNext[1]).toMatchObject({
      problem: expect.objectContaining({ slug: "grep-version" }),
      reasonKind: "attempted",
      reasonLabel: "Continue attempt",
      ctaLabel: "Continue",
    })

    // No duplicate slugs and no solved problems in Up Next
    const slugs = model.upNext.map((r) => r.problem.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs).not.toContain("say-hello")
  })

  it("surfaces unsolved bookmarked problems in Tier 1 and excludes solved bookmarks", () => {
    const model = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: SAMPLE_SERIES,
      lfcsTrack: null,
      problemStatuses: {
        "say-hello": "solved",
      },
      bookmarkedProblemIds: [1, 8], // #1 solved, #8 combine-json unsolved
    })

    expect(model.mode).toBe("returning")
    expect(model.upNext[0]).toMatchObject({
      problem: expect.objectContaining({ slug: "combine-json" }),
      reasonKind: "bookmarked",
      reasonLabel: "Bookmarked",
    })
    expect(model.upNext.map((r) => r.problem.slug)).not.toContain("say-hello")
  })

  it("ranks Shell Basics ahead of LFCS Track when user only solved 1 overlapping classic problem, and ranks LFCS Track first when working on LFCS sysadmin labs", () => {
    const singleClassic = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: SAMPLE_SERIES,
      lfcsTrack: SAMPLE_LFCS_TRACK,
      problemStatuses: {
        "say-hello": "solved",
      },
      lastActivityBySlug: {
        "say-hello": 10_000,
      },
    })

    // Shell Basics is direct activity; LFCS track only had 1 overlapping classic solve
    expect(singleClassic.activeItems[0]).toMatchObject({
      kind: "series",
      slug: "shell-basics",
      solved: 1,
      total: 3,
      ctaLabel: "Continue",
      ctaHref: "/problems/cat-out-loud",
    })

    // Now test user actively working on LFCS-specific labs
    const activeLfcs = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: SAMPLE_SERIES,
      lfcsTrack: SAMPLE_LFCS_TRACK,
      problemStatuses: {
        "say-hello": "solved",
        "lfcs-fix-broken-nginx": "solved",
      },
      lastActivityBySlug: {
        "say-hello": 1_000,
        "lfcs-fix-broken-nginx": 9_000,
      },
    })

    // Both the topic series and the LFCS Track appear in activeItems cleanly
    const lfcsCard = activeLfcs.activeItems.find(
      (c) => c.kind === "track" && c.slug === "lfcs",
    )
    expect(lfcsCard).toMatchObject({
      kind: "track",
      slug: "lfcs",
      badgeLabel: "LFCS Track",
      ctaLabel: "Continue",
    })
    expect(lfcsCard!.weightedReadiness).toBeTypeOf("number")
    expect(
      activeLfcs.activeItems.some(
        (c) =>
          c.kind === "series" && c.slug === "linux-networking-and-firewalls",
      ),
    ).toBe(true)

    // Up Next should include a "Next in LFCS" recommendation with Domain context
    const lfcsRec = activeLfcs.upNext.find(
      (r) => r.reasonKind === "active_track",
    )
    expect(lfcsRec).toBeDefined()
    expect(lfcsRec?.reasonLabel).toBe("Next in LFCS")
    expect(lfcsRec?.contextLabel).toMatch(/^Domain: /)
  })

  it("handles a user who completed a series with no other in-progress series", () => {
    const model = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: SAMPLE_SERIES,
      lfcsTrack: null,
      problemStatuses: {
        "say-hello": "solved",
        "cat-out-loud": "solved",
        "dear-diary": "solved",
      },
    })

    expect(model.mode).toBe("returning")
    expect(model.completedSeriesCount).toBe(1)
    expect(model.activeItems[0]).toMatchObject({
      slug: "shell-basics",
      status: "completed",
      percentage: 100,
      ctaLabel: "Review",
      ctaHref: "/series/shell-basics",
    })
    // Remaining active slots suggest unstarted series
    expect(model.activeItems[1]).toMatchObject({
      slug: "file-management",
      status: "not_started",
      ctaLabel: "Start",
    })

    // Up Next recommends unsolved easy problems (3 solved so still Beginner)
    expect(model.upNext).toHaveLength(4)
    expect(model.upNext.every((r) => r.reasonKind === "recommended")).toBe(true)
    expect(model.upNext[0]!.problem.difficulty).toBe("easy")
  })

  it("recommends level-appropriate Medium and Hard problems as user progresses", () => {
    // Solve all 5 easy problems -> should recommend Medium problems next
    const midLearner = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: [],
      lfcsTrack: null,
      problemStatuses: {
        "say-hello": "solved",
        "cat-out-loud": "solved",
        "dear-diary": "solved",
        "find-that-file": "solved",
        "show-hidden-files": "solved",
      },
    })

    expect(
      midLearner.upNext
        .slice(0, 4)
        .every((r) => r.problem.difficulty === "medium"),
    ).toBe(true)

    // Solve 1 hard problem -> should recommend remaining Hard problems first
    const advLearner = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: [],
      lfcsTrack: null,
      problemStatuses: {
        "lfcs-sshd-hardening": "solved",
      },
    })

    expect(advLearner.upNext[0]!.problem.difficulty).toBe("hard")
    expect(advLearner.upNext[1]!.problem.difficulty).toBe("hard")
  })

  it("handles 100%-solved edge case cleanly with empty Up Next and Review CTAs", () => {
    const allSolvedStatuses = Object.fromEntries(
      SAMPLE_PROBLEMS.map((p) => [p.slug, "solved" as const]),
    )

    const model = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: SAMPLE_SERIES,
      lfcsTrack: SAMPLE_LFCS_TRACK,
      problemStatuses: allSolvedStatuses,
    })

    expect(model.mode).toBe("returning")
    expect(model.allSolved).toBe(true)
    expect(model.difficulty.completionPercentage).toBe(100)
    expect(model.upNext).toEqual([])
    expect(model.activeItems.length).toBeGreaterThan(0)
    expect(model.activeItems.every((item) => item.status === "completed")).toBe(
      true,
    )
    expect(model.activeItems.every((item) => item.ctaLabel === "Review")).toBe(
      true,
    )
  })

  it("backfills deferred Tier 1 items and daily challenge when few unsolved problems remain", () => {
    // 9 solved, 3 attempted remaining (including daily challenge)
    const statuses: Record<string, "solved" | "attempted"> = {}
    for (const p of SAMPLE_PROBLEMS) {
      statuses[p.slug] = "solved"
    }
    statuses["grep-version"] = "attempted"
    statuses["filter-logs"] = "attempted"
    statuses["combine-json"] = "attempted"

    const model = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: [],
      lfcsTrack: null,
      problemStatuses: statuses,
      dailyChallengeSlug: "bot-hunter",
    })

    expect(model.upNext.map((r) => r.problem.slug)).toEqual([
      "grep-version",
      "filter-logs",
      "combine-json",
    ])
    expect(model.upNext.every((r) => r.reasonKind === "attempted")).toBe(true)

    // When ONLY the daily challenge is unsolved, it backfills cleanly
    const onlyDailyLeft: Record<string, "solved"> = {}
    for (const p of SAMPLE_PROBLEMS) {
      if (p.slug !== "bot-hunter") onlyDailyLeft[p.slug] = "solved"
    }
    const dailyFallback = buildBrowseHubModel({
      problems: SAMPLE_PROBLEMS,
      allSeries: [],
      lfcsTrack: null,
      problemStatuses: onlyDailyLeft,
      dailyChallengeSlug: "bot-hunter",
    })
    expect(dailyFallback.upNext).toHaveLength(1)
    expect(dailyFallback.upNext[0]!.problem.slug).toBe("bot-hunter")
  })

  it("handles empty catalogs, unknown bookmark/series references, duplicate catalog slugs, and invalid limits without throwing", () => {
    const emptyModel = buildBrowseHubModel({
      problems: [],
      allSeries: SAMPLE_SERIES,
      lfcsTrack: SAMPLE_LFCS_TRACK,
      problemStatuses: { "ghost-problem": "solved" },
      bookmarkedProblemIds: [999, 999],
      lastActivityBySlug: { "say-hello": Number.NaN },
      upNextLimit: Number.NaN,
      activeItemsLimit: -5,
    })

    expect(emptyModel.mode).toBe("starter")
    expect(emptyModel.allSolved).toBe(false)
    expect(emptyModel.starter.firstProblem).toBeNull()
    expect(emptyModel.upNext).toEqual([])
    expect(emptyModel.activeItems).toEqual([])
    expect(emptyModel.bookmarkedCount).toBe(0)

    // Duplicate catalog slugs are deduplicated cleanly
    const dupModel = buildBrowseHubModel({
      problems: [SAMPLE_PROBLEMS[0]!, SAMPLE_PROBLEMS[0]!],
      allSeries: SAMPLE_SERIES,
      lfcsTrack: null,
      upNextLimit: 0,
    })
    expect(dupModel.difficulty.totalProblems).toBe(1)
    expect(dupModel.upNext).toEqual([])
  })
})
