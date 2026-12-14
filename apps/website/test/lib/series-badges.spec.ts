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
  computeLfcsMasterBadge,
  computeSeriesBadge,
  computeSeriesBadges,
  getFallbackSeriesBadgeDefinition,
  getLfcsStageALabSlugs,
  getSeriesBadgeDefinition,
  LFCS_STAGE_A_MASTER_BADGE,
  LFCS_STAGE_A_MASTER_BADGE_ID,
  normalizeSolvedSlugs,
  partitionBadges,
  SERIES_BADGE_DEFINITIONS,
} = await import("@/lib/series-badges")

const { getUniqueSeriesProblems } = await import("@/lib/series")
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
    slug: "parsing",
    name: "Parsing",
    description: "Parse JSON and logs.",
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
  it("defines a unique, complete badge definition for every series in production SeriesList", () => {
    expect(SeriesList.length).toBe(10)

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

  it("exposes the LFCS Stage-A Track Master badge covering all 44 LFCS labs", () => {
    expect(getSeriesBadgeDefinition(LFCS_STAGE_A_MASTER_BADGE_ID)).toEqual(
      LFCS_STAGE_A_MASTER_BADGE,
    )
    expect(LFCS_STAGE_A_MASTER_BADGE.kind).toBe("track")
    expect(LFCS_STAGE_A_MASTER_BADGE.tier).toBe("mastery")
    expect(LFCS_STAGE_A_MASTER_BADGE.href).toBe("/tracks/lfcs")

    const lfcsLabSlugs = getLfcsStageALabSlugs()
    expect(lfcsLabSlugs).toHaveLength(44)
    expect(new Set(lfcsLabSlugs).size).toBe(44)

    const lfcsSeries = SeriesList.find((s) => s.slug === "lfcs-labs")
    expect(lfcsSeries).toBeDefined()
    const lfcsSeriesSlugs = getUniqueSeriesProblems(lfcsSeries!)
    expect(lfcsSeriesSlugs).toHaveLength(44)
    expect(new Set(lfcsSeriesSlugs)).toEqual(new Set(lfcsLabSlugs))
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

describe("computeLfcsMasterBadge", () => {
  it("stays locked at 0 solved and in_progress when missing even 1 of the 44 LFCS labs", () => {
    const all44 = getLfcsStageALabSlugs()

    const locked = computeLfcsMasterBadge([])
    expect(locked).toMatchObject({
      id: LFCS_STAGE_A_MASTER_BADGE_ID,
      status: "locked",
      solved: 0,
      total: 44,
      percentage: 0,
    })

    const fortyThree = computeLfcsMasterBadge(all44.slice(0, 43))
    expect(fortyThree).toMatchObject({
      status: "in_progress",
      solved: 43,
      total: 44,
      percentage: 98,
    })
  })

  it("earns LFCS Stage-A Track Master when all 44 LFCS labs are solved (deduplicating extra slugs)", () => {
    const all44 = getLfcsStageALabSlugs()
    const earned = computeLfcsMasterBadge([
      ...all44,
      all44[0]!,
      "say-hello",
      "not-a-real-lab",
    ])

    expect(earned).toMatchObject({
      id: LFCS_STAGE_A_MASTER_BADGE_ID,
      title: "LFCS Stage-A Master",
      tier: "mastery",
      status: "earned",
      solved: 44,
      total: 44,
      percentage: 100,
    })
  })

  it("remains locked if lfcsLabSlugs is explicitly empty (never falsely earned)", () => {
    const empty = computeLfcsMasterBadge(["lfcs-fix-broken-nginx"], {
      lfcsLabSlugs: [],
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
  it("computes all 10 series badges plus LFCS Stage-A Master badge (11 total) for production SeriesList", () => {
    const shellBasics = SeriesList.find((s) => s.slug === "shell-basics")!
    const shellSlugs = getUniqueSeriesProblems(shellBasics)
    const lfcsSlugs = getLfcsStageALabSlugs()

    const summary = computeSeriesBadges(SeriesList, [
      ...shellSlugs,
      ...lfcsSlugs,
      "find-that-file",
    ])

    expect(summary.totalCount).toBe(11)
    expect(summary.earnedCount).toBe(3) // shell-basics, lfcs-labs, lfcs-stage-a-master
    expect(summary.inProgressCount).toBe(1) // file-management (find-that-file)
    expect(summary.lockedCount).toBe(7)

    const { earned, inProgress, locked } = partitionBadges(summary.badges)
    expect(earned).toHaveLength(3)
    // Mastery tier badge is ordered first among earned badges
    expect(earned[0]?.id).toBe(LFCS_STAGE_A_MASTER_BADGE_ID)
    expect(earned[1]?.id).toBe("shell-basics")
    expect(earned[2]?.id).toBe("lfcs-labs")
    expect(inProgress.map((b) => b.id)).toEqual(["file-management"])
    expect(locked).toHaveLength(7)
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
      { includeLfcsMaster: false },
    )

    expect(deduped.totalCount).toBe(2)
    expect(deduped.earnedCount).toBe(1)
    expect(deduped.inProgressCount).toBe(1)
    expect(deduped.lockedCount).toBe(0)
  })

  it("sorts in-progress badges by highest completion percentage first", () => {
    const summary = computeSeriesBadges(
      SAMPLE_SERIES,
      ["prob-a", "prob-d"], // shell-basics: 1/3 (33%), parsing: 1/2 (50%)
      { includeLfcsMaster: false },
    )
    const { inProgress } = partitionBadges(summary.badges)
    expect(inProgress.map((b) => b.id)).toEqual(["parsing", "shell-basics"])
  })
})
