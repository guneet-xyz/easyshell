import { describe, expect, it, vi } from "vitest"

import type { ProblemNavRef } from "@/lib/problem-navigation"
import type { SeriesDefinition } from "@/lib/series"
import type { CertificationTrack } from "@/lib/tracks"

// ── Mocks registered before SUT import ─────────────────────────────────────
vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const {
  DRAWER_SEARCH_THRESHOLD,
  applyDrawerStatusesById,
  applyDrawerStatusesBySlug,
  buildProblemHref,
  buildProblemNavDrawer,
  buildWorkspaceHref,
  extractSingleSearchParam,
  filterDrawerGroups,
  resolveProblemNavigation,
  shouldShowDrawerSearch,
  summarizeDrawerGroupProgress,
  summarizeDrawerProgress,
} = await import("@/lib/problem-navigation")

const PROBLEMS: Array<ProblemNavRef> = [
  { id: 3, slug: "prob-c", title: "Problem C", difficulty: "hard" },
  { id: 1, slug: "prob-a", title: "Problem A", difficulty: "easy" },
  { id: 2, slug: "prob-b", title: "Problem B", difficulty: "medium" },
  { id: 4, slug: "prob-d", title: "Problem D", difficulty: "easy" },
]

const SERIES: Array<SeriesDefinition> = [
  {
    slug: "starter-series",
    name: "Starter Series",
    description: "Intro series",
    sections: [
      { title: "Part 1", description: "First", problems: ["prob-b", "prob-a"] },
      {
        title: "Part 2",
        description: "Second",
        // Intentional duplicate + missing problem to test deduplication & filtering
        problems: ["prob-a", "prob-d", "missing-slug"],
      },
    ],
  },
]

const TRACKS: Array<CertificationTrack> = [
  {
    slug: "lfcs",
    code: "LFCS",
    title: "Linux Foundation Certified System Administrator",
    shortTitle: "LFCS Certification Track",
    provider: "Linux Foundation",
    description: "LFCS track",
    exam: {
      duration: "2 hours",
      format: "Performance-based",
      passingScore: 67,
      passingScoreLabel: "67%",
      domainCountLabel: "2 domains",
    },
    domains: [
      {
        slug: "domain-1",
        name: "Domain 1",
        weight: 50,
        description: "First domain",
        keyConcepts: [],
        seriesSlugs: ["series-1"],
        problemSlugs: ["prob-a", "prob-c"],
      },
      {
        slug: "domain-2",
        name: "Domain 2",
        weight: 50,
        description: "Second domain",
        keyConcepts: [],
        seriesSlugs: ["series-2"],
        // Duplicate prob-c across domains should be deduplicated
        problemSlugs: ["prob-c", "prob-d"],
      },
    ],
  },
]

describe("resolveProblemNavigation", () => {
  it("resolves catalog order sorted by ID ascending with clean start/end boundaries", () => {
    const first = resolveProblemNavigation({
      currentSlug: "prob-a",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })
    expect(first).toMatchObject({
      kind: "catalog",
      label: "All Problems",
      href: "/browse",
      position: 1,
      total: 4,
      previous: null,
      next: { id: 2, slug: "prob-b", href: "/problems/prob-b" },
    })

    const middle = resolveProblemNavigation({
      currentSlug: "prob-b",
      problems: PROBLEMS,
    })
    expect(middle?.previous?.href).toBe("/problems/prob-a")
    expect(middle?.next?.href).toBe("/problems/prob-c")
    expect(middle?.position).toBe(2)

    const last = resolveProblemNavigation({
      currentSlug: "prob-d",
      problems: PROBLEMS,
    })
    expect(last?.previous?.slug).toBe("prob-c")
    expect(last?.next).toBeNull()
  })

  it("resolves series order and preserves ?series= query param on Prev/Next links", () => {
    const nav = resolveProblemNavigation({
      currentSlug: "prob-a",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedSeriesSlug: "starter-series",
    })

    expect(nav).toMatchObject({
      kind: "series",
      label: "Starter Series",
      href: "/series/starter-series",
      position: 2,
      total: 3,
      previous: {
        slug: "prob-b",
        href: "/problems/prob-b?series=starter-series",
      },
      next: {
        slug: "prob-d",
        href: "/problems/prob-d?series=starter-series",
      },
    })
  })

  it("resolves track order across domains with deduplication and preserves ?track=", () => {
    const nav = resolveProblemNavigation({
      currentSlug: "prob-c",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedTrackSlug: "lfcs",
    })

    expect(nav).toMatchObject({
      kind: "track",
      label: "LFCS Track",
      href: "/tracks/lfcs",
      position: 2,
      total: 3,
      previous: { slug: "prob-a", href: "/problems/prob-a?track=lfcs" },
      next: { slug: "prob-d", href: "/problems/prob-d?track=lfcs" },
    })
  })

  it("falls back cleanly to catalog order when requested series/track is unknown or omits current problem", () => {
    const unknownSeries = resolveProblemNavigation({
      currentSlug: "prob-c",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedSeriesSlug: "does-not-exist",
    })
    expect(unknownSeries?.kind).toBe("catalog")
    expect(unknownSeries?.position).toBe(3)

    // prob-c is not in starter-series -> falls back to catalog
    const notInSeries = resolveProblemNavigation({
      currentSlug: "prob-c",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedSeriesSlug: "starter-series",
    })
    expect(notInSeries?.kind).toBe("catalog")
    expect(notInSeries?.previous?.slug).toBe("prob-b")
    expect(notInSeries?.next?.slug).toBe("prob-d")
  })

  it("returns null when currentSlug is not present in the catalog", () => {
    const nav = resolveProblemNavigation({
      currentSlug: "nonexistent-problem",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })
    expect(nav).toBeNull()
  })
})

describe("buildProblemHref & extractSingleSearchParam", () => {
  it("builds problem hrefs with optional series or track context", () => {
    expect(buildProblemHref("say-hello")).toBe("/problems/say-hello")
    expect(buildProblemHref("say-hello", { series: "shell-basics" })).toBe(
      "/problems/say-hello?series=shell-basics",
    )
    expect(buildProblemHref("say-hello", { track: "lfcs" })).toBe(
      "/problems/say-hello?track=lfcs",
    )
  })

  it("extracts single search param safely from string, array, or undefined", () => {
    expect(extractSingleSearchParam("shell-basics")).toBe("shell-basics")
    expect(extractSingleSearchParam(["lfcs", "other"])).toBe("lfcs")
    expect(extractSingleSearchParam("   ")).toBeNull()
    expect(extractSingleSearchParam(undefined)).toBeNull()
    expect(extractSingleSearchParam([])).toBeNull()
  })

  it("builds workspace hrefs while preserving active series or track context", () => {
    const seriesParams = new URLSearchParams(
      "series=starter-series&tab=testcases",
    )
    expect(
      buildWorkspaceHref("/problems/prob-a", seriesParams, {
        tab: "submissions",
        submission: 42,
      }),
    ).toBe(
      "/problems/prob-a?series=starter-series&tab=submissions&submission=42",
    )

    const trackParams = new URLSearchParams(
      "track=lfcs&tab=submissions&submission=42",
    )
    expect(
      buildWorkspaceHref("/problems/prob-a", trackParams, {
        tab: "submissions",
        submission: null,
      }),
    ).toBe("/problems/prob-a?track=lfcs&tab=submissions")

    expect(
      buildWorkspaceHref("/problems/prob-a", null, {
        tab: "testcases",
        testcase: 2,
      }),
    ).toBe("/problems/prob-a?tab=testcases&testcase=2")
  })
})

describe("buildProblemNavDrawer & progress/filter helpers", () => {
  it("groups series problems by sections in /series/[slug] order and preserves ?series= hrefs", () => {
    const drawer = buildProblemNavDrawer({
      currentSlug: "prob-a",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedSeriesSlug: "starter-series",
      statusByProblemId: { 1: "solved", 2: "attempted" },
    })

    expect(drawer).not.toBeNull()
    expect(drawer).toMatchObject({
      kind: "series",
      label: "Starter Series",
      overviewHref: "/series/starter-series",
      currentSlug: "prob-a",
      currentProblemId: 1,
      total: 3,
      problemIds: [2, 1, 4],
    })
    expect(drawer?.groups.map((g) => g.title)).toEqual(["Part 1", "Part 2"])
    expect(
      drawer?.groups[0]?.items.map((i) => [i.slug, i.status, i.href]),
    ).toEqual([
      ["prob-b", "attempted", "/problems/prob-b?series=starter-series"],
      ["prob-a", "solved", "/problems/prob-a?series=starter-series"],
    ])
    // Missing slug is omitted while valid slugs remain in order
    expect(drawer?.groups[1]?.items.map((i) => i.slug)).toEqual([
      "prob-a",
      "prob-d",
    ])

    const summary = summarizeDrawerProgress(drawer!)
    expect(summary).toEqual({
      total: 3,
      solved: 1,
      attempted: 1,
      unsolved: 2,
      percentage: 33,
    })
    expect(summarizeDrawerGroupProgress(drawer!.groups[0]!)).toEqual({
      solved: 1,
      total: 2,
    })
  })

  it("groups track problems by weighted exam domains without double-counting shared problems in overall progress", () => {
    const drawer = buildProblemNavDrawer({
      currentSlug: "prob-c",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedTrackSlug: "lfcs",
      statusByProblemId: { 3: "solved", 1: "attempted" },
    })

    expect(drawer).not.toBeNull()
    expect(drawer).toMatchObject({
      kind: "track",
      label: "LFCS Track",
      overviewHref: "/tracks/lfcs",
      currentSlug: "prob-c",
      currentProblemId: 3,
      total: 3,
      problemIds: [1, 3, 4],
    })
    expect(
      drawer?.groups.map((g) => ({ title: g.title, weight: g.weight })),
    ).toEqual([
      { title: "Domain 1", weight: 50 },
      { title: "Domain 2", weight: 50 },
    ])
    // prob-c appears in both domains, but overall progress deduplicates by slug!
    expect(summarizeDrawerProgress(drawer!)).toEqual({
      total: 3,
      solved: 1,
      attempted: 1,
      unsolved: 2,
      percentage: 33,
    })
    expect(summarizeDrawerGroupProgress(drawer!.groups[0]!)).toEqual({
      solved: 1,
      total: 2,
    })
    expect(summarizeDrawerGroupProgress(drawer!.groups[1]!)).toEqual({
      solved: 1,
      total: 2,
    })
  })

  it("orders All Problems strictly by problem #number ascending when no series/track is active", () => {
    const drawer = buildProblemNavDrawer({
      currentSlug: "prob-c",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })

    expect(drawer).not.toBeNull()
    expect(drawer?.kind).toBe("catalog")
    expect(drawer?.label).toBe("All Problems")
    expect(drawer?.overviewHref).toBe("/browse")
    expect(drawer?.groups).toHaveLength(1)
    expect(drawer?.groups[0]?.items.map((i) => i.id)).toEqual([1, 2, 3, 4])
    expect(drawer?.groups[0]?.items[0]?.href).toBe("/problems/prob-a")
  })

  it("applies server ID statuses and optimistic slug overrides monotonically", () => {
    const base = buildProblemNavDrawer({
      currentSlug: "prob-a",
      problems: PROBLEMS,
    })!

    const withServer = applyDrawerStatusesById(base, {
      1: "solved",
      2: "attempted",
    })
    expect(summarizeDrawerProgress(withServer).solved).toBe(1)

    // Optimistic solve on prob-b upgrades progress; attempted on prob-a does NOT downgrade solved
    const withLive = applyDrawerStatusesBySlug(withServer, {
      "prob-a": "attempted",
      "prob-b": "solved",
    })
    expect(summarizeDrawerProgress(withLive)).toEqual({
      total: 4,
      solved: 2,
      attempted: 0,
      unsolved: 2,
      percentage: 50,
    })

    // No-op override preserves object reference
    expect(applyDrawerStatusesBySlug(withLive, { "prob-a": "solved" })).toBe(
      withLive,
    )
  })

  it("filters drawer groups by status (All / Unsolved / Solved) and #id/title/slug search", () => {
    const drawer = buildProblemNavDrawer({
      currentSlug: "prob-a",
      problems: PROBLEMS,
      seriesList: SERIES,
      requestedSeriesSlug: "starter-series",
      statusByProblemId: { 1: "solved", 2: "attempted" },
    })!

    const solvedOnly = filterDrawerGroups(drawer.groups, { status: "solved" })
    expect(solvedOnly.flatMap((g) => g.items.map((i) => i.slug))).toEqual([
      "prob-a",
      "prob-a",
    ])

    // Unsolved includes both attempted (prob-b) and never-attempted (prob-d)
    const unsolvedOnly = filterDrawerGroups(drawer.groups, {
      status: "unsolved",
    })
    expect(unsolvedOnly.map((g) => g.items.map((i) => i.slug))).toEqual([
      ["prob-b"],
      ["prob-d"],
    ])

    // Search by #id matches exact/prefix problem number
    const byHashId = filterDrawerGroups(drawer.groups, {
      status: "all",
      search: "#4",
    })
    expect(byHashId).toHaveLength(1)
    expect(byHashId[0]?.items.map((i) => i.slug)).toEqual(["prob-d"])

    // Search by title
    const byTitle = filterDrawerGroups(drawer.groups, {
      status: "all",
      search: "problem b",
    })
    expect(byTitle.flatMap((g) => g.items.map((i) => i.slug))).toEqual([
      "prob-b",
    ])

    // Non-matching search drops all empty groups
    expect(
      filterDrawerGroups(drawer.groups, { status: "all", search: "zzzzz" }),
    ).toEqual([])

    expect(shouldShowDrawerSearch(DRAWER_SEARCH_THRESHOLD)).toBe(false)
    expect(shouldShowDrawerSearch(DRAWER_SEARCH_THRESHOLD + 1)).toBe(true)
  })

  it("failure path: returns null when currentSlug is not present in the catalog", () => {
    expect(
      buildProblemNavDrawer({
        currentSlug: "does-not-exist",
        problems: PROBLEMS,
        seriesList: SERIES,
        tracks: TRACKS,
      }),
    ).toBeNull()
  })
})
