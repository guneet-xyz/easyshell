import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────
const { envState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    ADMIN_EMAILS: "admin@test.local",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

// ── Import SUT after mocks are registered ─────────────────────────────────
const {
  CKAD_TRACK_MASTER_BADGE,
  CKAD_TRACK_MASTER_BADGE_ID,
  FIRST_TRY_ACHIEVEMENT_DEFINITIONS,
  LFCS_TRACK_MASTER_BADGE,
  LFCS_TRACK_MASTER_BADGE_ID,
  SERIES_BADGE_DEFINITIONS,
  computeFirstTryAchievements,
  computeSeriesBadge,
  computeSeriesBadges,
  computeTrackMasterBadge,
  getFallbackSeriesBadgeDefinition,
  getSeriesBadgeDefinition,
  normalizeSolvedSlugs,
  partitionBadges,
} = await import("@/lib/series-badges")

const { getUniqueSeriesProblems } = await import("@/lib/series")
const { getTrackBySlug } = await import("@/lib/tracks")
const { SeriesList } = await import("../../../../packages/problems/data/series")

const SAMPLE_SERIES = [
  {
    slug: "shell-basics",
    name: "Shell Basics",
    description: "Learn shell fundamentals.",
    sections: [
      {
        title: "Section 1",
        description: "First section",
        problems: ["prob-a", "prob-b"],
      },
      {
        title: "Section 2",
        description: "Second section with duplicate slug",
        problems: ["prob-b", "prob-c"],
      },
    ],
  },
  {
    slug: "data-wrangling",
    name: "Data Wrangling",
    description: "Parse JSON and CSV.",
    sections: [
      {
        title: "JSON",
        description: "Parse JSON",
        problems: ["prob-d", "prob-e"],
      },
    ],
  },
] as const

beforeEach(() => {
  vi.clearAllMocks()
})

describe("series badge registry integrity", () => {
  it("defines a unique, complete badge definition for all 19 topic series in production SeriesList", () => {
    expect(SeriesList.length).toBe(19)

    const seenTitles = new Set<string>()
    const seenIcons = new Set<string>()

    for (const series of SeriesList) {
      const def = getSeriesBadgeDefinition(series.slug)
      expect(
        def,
        `Missing badge definition for series "${series.slug}"`,
      ).not.toBeNull()
      if (!def) continue

      expect(SERIES_BADGE_DEFINITIONS[series.slug]).toEqual(def)
      expect(def.slug).toBe(series.slug)
      expect(def.kind).toBe("series")
      expect(def.tier).toBe("series")
      expect(def.title.trim().length).toBeGreaterThan(0)
      expect(def.shortTitle.trim().length).toBeGreaterThan(0)
      expect(def.description.trim().length).toBeGreaterThan(0)
      expect(def.href).toBe(`/series/${series.slug}`)

      expect(seenTitles.has(def.title)).toBe(false)
      seenTitles.add(def.title)
      expect(seenIcons.has(def.icon)).toBe(false)
      seenIcons.add(def.icon)
    }
  })

  it("exposes dynamic, count-agnostic LFCS Track Master and CKAD Track Master badges", () => {
    expect(getSeriesBadgeDefinition(LFCS_TRACK_MASTER_BADGE_ID)).toEqual(
      LFCS_TRACK_MASTER_BADGE,
    )
    expect(LFCS_TRACK_MASTER_BADGE.kind).toBe("track")
    expect(LFCS_TRACK_MASTER_BADGE.tier).toBe("mastery")
    expect(LFCS_TRACK_MASTER_BADGE.href).toBe("/tracks/lfcs")
    expect(LFCS_TRACK_MASTER_BADGE.description).not.toMatch(/\d+/)

    expect(getSeriesBadgeDefinition(CKAD_TRACK_MASTER_BADGE_ID)).toEqual(
      CKAD_TRACK_MASTER_BADGE,
    )
    expect(CKAD_TRACK_MASTER_BADGE.kind).toBe("track")
    expect(CKAD_TRACK_MASTER_BADGE.tier).toBe("mastery")
    expect(CKAD_TRACK_MASTER_BADGE.href).toBe("/tracks/ckad")
    expect(CKAD_TRACK_MASTER_BADGE.description).not.toMatch(/\d+/)
  })
})

describe("normalizeSolvedSlugs", () => {
  it("extracts strictly solved slugs from iterables and status records", () => {
    expect(
      Array.from(
        normalizeSolvedSlugs(["prob-a", " prob-b ", "prob-a", "", "   "]),
      ),
    ).toEqual(["prob-a", "prob-b"])

    expect(
      Array.from(
        normalizeSolvedSlugs({
          "prob-a": "solved",
          "prob-b": "attempted",
          "prob-c": "solved",
        }),
      ),
    ).toEqual(["prob-a", "prob-c"])
  })

  it("returns an empty set for null, undefined, or empty inputs", () => {
    expect(normalizeSolvedSlugs(null).size).toBe(0)
    expect(normalizeSolvedSlugs(undefined).size).toBe(0)
    expect(normalizeSolvedSlugs([]).size).toBe(0)
    expect(normalizeSolvedSlugs({}).size).toBe(0)
  })
})

describe("computeSeriesBadge", () => {
  it("marks 0% solved (and attempted-only) as locked", () => {
    const zeroSolved = computeSeriesBadge(SAMPLE_SERIES[0], [])
    expect(zeroSolved).toMatchObject({
      id: "shell-basics",
      title: "Shell Fluent",
      status: "locked",
      solved: 0,
      total: 3,
      percentage: 0,
    })

    const attemptedOnly = computeSeriesBadge(SAMPLE_SERIES[0], {
      "prob-a": "attempted",
      "prob-b": "attempted",
    })
    expect(attemptedOnly.status).toBe("locked")
    expect(attemptedOnly.solved).toBe(0)
    expect(attemptedOnly.percentage).toBe(0)
  })

  it("marks partial solves as in_progress and deduplicates repeated slugs across sections", () => {
    const partial = computeSeriesBadge(SAMPLE_SERIES[0], [
      "prob-b",
      "prob-b",
      "unrelated-slug",
    ])
    expect(partial).toMatchObject({
      status: "in_progress",
      solved: 1,
      total: 3,
      percentage: 33,
    })
  })

  it("marks 100% solved as earned", () => {
    const earned = computeSeriesBadge(SAMPLE_SERIES[0], [
      "prob-a",
      "prob-b",
      "prob-c",
    ])
    expect(earned).toMatchObject({
      status: "earned",
      solved: 3,
      total: 3,
      percentage: 100,
    })
  })

  it("respects availableSlugs filtering when provided", () => {
    const filtered = computeSeriesBadge(
      SAMPLE_SERIES[0],
      ["prob-a", "prob-b"],
      { availableSlugs: ["prob-a", "prob-b"] },
    )
    expect(filtered).toMatchObject({
      status: "earned",
      solved: 2,
      total: 2,
      percentage: 100,
    })
  })

  it("handles unknown series slugs and empty series safely without false positives or NaN", () => {
    expect(getSeriesBadgeDefinition("")).toBeNull()
    expect(getSeriesBadgeDefinition("nonexistent-series")).toBeNull()

    const fallbackDef = getFallbackSeriesBadgeDefinition({
      slug: "future-series",
      name: "Future Series",
    })
    expect(fallbackDef.title).toBe("Future Series Finisher")
    expect(fallbackDef.href).toBe("/series/future-series")

    const unknownSeriesBadge = computeSeriesBadge(
      {
        slug: "future-series",
        name: "Future Series",
        sections: [{ title: "Intro", description: "", problems: ["x-1"] }],
      },
      ["x-1"],
    )
    expect(unknownSeriesBadge).toMatchObject({
      id: "future-series",
      title: "Future Series Finisher",
      status: "earned",
      solved: 1,
      total: 1,
      percentage: 100,
    })

    const emptySeriesBadge = computeSeriesBadge(
      {
        slug: "shell-basics",
        name: "Shell Basics",
        sections: [],
      },
      ["prob-a"],
    )
    expect(emptySeriesBadge).toMatchObject({
      status: "locked",
      solved: 0,
      total: 0,
      percentage: 0,
    })
    expect(Number.isNaN(emptySeriesBadge.percentage)).toBe(false)
  })
})

describe("computeTrackMasterBadge", () => {
  it("computes LFCS Track Master dynamically from all active Series composed into LFCS", () => {
    const lfcs = getTrackBySlug("lfcs")!
    const allLfcsSlugs = Array.from(
      new Set(lfcs.domains.flatMap((d) => d.problemSlugs)),
    )

    const locked = computeTrackMasterBadge(lfcs, [])
    expect(locked).toMatchObject({
      id: LFCS_TRACK_MASTER_BADGE_ID,
      title: "LFCS Track Master",
      status: "locked",
      solved: 0,
      total: allLfcsSlugs.length,
      percentage: 0,
    })

    const missingOne = computeTrackMasterBadge(lfcs, allLfcsSlugs.slice(0, -1))
    expect(missingOne).toMatchObject({
      status: "in_progress",
      solved: allLfcsSlugs.length - 1,
      total: allLfcsSlugs.length,
    })

    const earned = computeTrackMasterBadge(lfcs, [
      ...allLfcsSlugs,
      allLfcsSlugs[0]!,
      "not-a-real-lab",
    ])
    expect(earned).toMatchObject({
      id: LFCS_TRACK_MASTER_BADGE_ID,
      title: "LFCS Track Master",
      tier: "mastery",
      status: "earned",
      solved: allLfcsSlugs.length,
      total: allLfcsSlugs.length,
      percentage: 100,
    })
  })

  it("remains locked when availableSlugs results in 0 labs", () => {
    const ckad = getTrackBySlug("ckad")!
    const empty = computeTrackMasterBadge(ckad, ["ckad-init-sidecar-pod"], {
      availableSlugs: [],
    })
    expect(empty).toMatchObject({
      status: "locked",
      solved: 0,
      total: 0,
      percentage: 0,
    })
  })
})

describe("computeSeriesBadges & partitionBadges", () => {
  it("computes all 19 series badges plus LFCS and CKAD mastery badges (21 total) for production SeriesList", () => {
    const shellBasics = SeriesList.find((s) => s.slug === "shell-basics")!
    const shellSlugs = getUniqueSeriesProblems(shellBasics)
    const ckadTrack = getTrackBySlug("ckad")!
    const ckadSlugs = Array.from(
      new Set(ckadTrack.domains.flatMap((d) => d.problemSlugs)),
    )

    const summary = computeSeriesBadges(SeriesList, [
      ...shellSlugs,
      ...ckadSlugs,
      "find-that-file",
    ])

    // 19 topic series + 2 track mastery badges = 21 total
    expect(summary.totalCount).toBe(21)
    // Earned: shell-basics + all 5 k8s series + ckad-track-master = 7
    expect(summary.earnedCount).toBe(7)
    // In progress: file-management (find-that-file) + lfcs-track-master (shell-basics + find-that-file) = 2
    expect(summary.inProgressCount).toBe(2)
    expect(summary.lockedCount).toBe(12)

    const { earned, inProgress, locked } = partitionBadges(summary.badges)
    expect(earned).toHaveLength(7)
    // Mastery tier badge is ordered first among earned badges
    expect(earned[0]?.id).toBe(CKAD_TRACK_MASTER_BADGE_ID)
    expect(earned[1]?.id).toBe("shell-basics")
    expect(inProgress.map((b) => b.id).sort()).toEqual([
      "file-management",
      LFCS_TRACK_MASTER_BADGE_ID,
    ])
    expect(locked).toHaveLength(12)
  })

  it("deduplicates duplicate series entries and handles empty series list cleanly", () => {
    const empty = computeSeriesBadges([], null)
    expect(empty).toEqual({
      badges: [],
      earnedCount: 0,
      inProgressCount: 0,
      lockedCount: 0,
      totalCount: 0,
    })

    const deduped = computeSeriesBadges(
      [
        SAMPLE_SERIES[0],
        SAMPLE_SERIES[0],
        { slug: "   ", name: "Blank", sections: [] },
        SAMPLE_SERIES[1],
      ],
      ["prob-a", "prob-b", "prob-c", "prob-d"],
      { includeTrackMastery: false },
    )

    expect(deduped.totalCount).toBe(2)
    expect(deduped.earnedCount).toBe(1)
    expect(deduped.inProgressCount).toBe(1)
    expect(deduped.lockedCount).toBe(0)
  })

  it("sorts in-progress badges by highest completion percentage first", () => {
    const summary = computeSeriesBadges(
      SAMPLE_SERIES,
      ["prob-a", "prob-d"], // shell-basics: 1/3 (33%), data-wrangling: 1/2 (50%)
      { includeTrackMastery: false },
    )
    const { inProgress } = partitionBadges(summary.badges)
    expect(inProgress.map((b) => b.id)).toEqual([
      "data-wrangling",
      "shell-basics",
    ])
  })

  it("computes multi-track mastery badges automatically when custom tracks are provided", () => {
    const ckadTrack = {
      slug: "ckad",
      code: "CKAD",
      shortTitle: "CKAD Certification Track",
      domains: [
        {
          slug: "app-design",
          name: "App Design",
          weight: 50,
          description: "Pods",
          keyConcepts: [],
          seriesSlugs: ["k8s-workloads-and-storage"],
          problemSlugs: ["ckad-pod-1", "ckad-pod-2"],
        },
        {
          slug: "networking",
          name: "Networking",
          weight: 50,
          description: "Services",
          keyConcepts: [],
          seriesSlugs: ["k8s-services-and-networking"],
          problemSlugs: ["ckad-svc-1"],
        },
      ],
    }

    const masterBadge = computeTrackMasterBadge(ckadTrack, ["ckad-pod-1"])
    expect(masterBadge).toMatchObject({
      id: "ckad-track-master",
      slug: "ckad",
      kind: "track",
      tier: "mastery",
      title: "CKAD Track Master",
      href: "/tracks/ckad",
      status: "in_progress",
      solved: 1,
      total: 3,
      percentage: 33,
    })

    const summary = computeSeriesBadges(
      SAMPLE_SERIES,
      ["ckad-pod-1", "ckad-pod-2", "ckad-svc-1"],
      {
        includeTrackMastery: true,
        tracks: [ckadTrack],
      },
    )
    expect(summary.totalCount).toBe(3)
    const ckadBadge = summary.badges.find((b) => b.id === "ckad-track-master")
    expect(ckadBadge).toMatchObject({
      status: "earned",
      solved: 3,
      total: 3,
      percentage: 100,
    })
  })
})

describe("computeFirstTryAchievements", () => {
  it("defines all 4 tiered First Try achievements in ascending threshold order", () => {
    expect(
      FIRST_TRY_ACHIEVEMENT_DEFINITIONS.map((d) => ({
        title: d.title,
        target: d.target,
        accent: d.accent,
      })),
    ).toEqual([
      { title: "First Shot", target: 1, accent: "amber" },
      { title: "Sharp Shooter", target: 10, accent: "orange" },
      { title: "One-Shot Specialist", target: 25, accent: "violet" },
      { title: "Flawless Operator", target: 50, accent: "emerald" },
    ])
  })

  it("marks all 4 tiers locked at 0 solves (and clamps negative / NaN safely)", () => {
    for (const input of [0, -5, Number.NaN, Number.NEGATIVE_INFINITY]) {
      const summary = computeFirstTryAchievements(input)
      expect(summary.firstTryCount).toBe(0)
      expect(summary.earnedCount).toBe(0)
      expect(summary.inProgressCount).toBe(0)
      expect(summary.lockedCount).toBe(4)
      expect(summary.totalCount).toBe(4)
      expect(summary.achievements.every((a) => a.status === "locked")).toBe(
        true,
      )
      expect(summary.achievements.every((a) => a.percentage === 0)).toBe(true)
    }
  })

  it("transitions cleanly across 1, 7, 10, 25, and 50 first-try solves", () => {
    const at1 = computeFirstTryAchievements(1)
    expect(at1.earnedCount).toBe(1)
    expect(at1.inProgressCount).toBe(1)
    expect(at1.lockedCount).toBe(2)
    expect(at1.achievements.map((a) => a.status)).toEqual([
      "earned",
      "in_progress",
      "locked",
      "locked",
    ])
    expect(at1.achievements[1]).toMatchObject({
      title: "Sharp Shooter",
      current: 1,
      target: 10,
      percentage: 10,
    })

    const at7 = computeFirstTryAchievements(7)
    expect(at7.achievements[1]).toMatchObject({
      status: "in_progress",
      current: 7,
      target: 10,
      percentage: 70,
    })

    const at10 = computeFirstTryAchievements(10)
    expect(at10.earnedCount).toBe(2)
    expect(at10.inProgressCount).toBe(1)
    expect(at10.lockedCount).toBe(1)
    expect(at10.achievements.map((a) => a.status)).toEqual([
      "earned",
      "earned",
      "in_progress",
      "locked",
    ])
    expect(at10.achievements[2]).toMatchObject({
      title: "One-Shot Specialist",
      current: 10,
      target: 25,
      percentage: 40,
    })

    const at25 = computeFirstTryAchievements(25)
    expect(at25.earnedCount).toBe(3)
    expect(at25.inProgressCount).toBe(1)
    expect(at25.lockedCount).toBe(0)
    expect(at25.achievements.map((a) => a.status)).toEqual([
      "earned",
      "earned",
      "earned",
      "in_progress",
    ])
    expect(at25.achievements[3]).toMatchObject({
      title: "Flawless Operator",
      current: 25,
      target: 50,
      percentage: 50,
    })

    const at50 = computeFirstTryAchievements(50)
    expect(at50.earnedCount).toBe(4)
    expect(at50.inProgressCount).toBe(0)
    expect(at50.lockedCount).toBe(0)
    expect(at50.achievements.every((a) => a.status === "earned")).toBe(true)
    expect(at50.achievements.every((a) => a.percentage === 100)).toBe(true)

    const at75 = computeFirstTryAchievements(75)
    expect(at75.firstTryCount).toBe(75)
    expect(at75.achievements[3]?.current).toBe(50)
    expect(at75.achievements[3]?.percentage).toBe(100)
  })
})
