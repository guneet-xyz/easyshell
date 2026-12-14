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

const { buildProblemHref, extractSingleSearchParam, resolveProblemNavigation } =
  await import("@/lib/problem-navigation")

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
        problemSlugs: ["prob-a", "prob-c"],
      },
      {
        slug: "domain-2",
        name: "Domain 2",
        weight: 50,
        description: "Second domain",
        keyConcepts: [],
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
})
