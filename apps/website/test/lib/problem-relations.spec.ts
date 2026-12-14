import { beforeEach, describe, expect, it, vi } from "vitest"

import type { ProblemRelationRef } from "@/lib/problem-relations"
import type { SeriesDefinition } from "@/lib/series"
import type { CertificationTrack } from "@/lib/tracks"

// ── Mocks MUST be registered before importing the SUT ───────────────────────
const { envState } = vi.hoisted(() => ({
  envState: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

// ── Import SUT after mocks ──────────────────────────────────────────────────
const { resolveProblemRelations } = await import("@/lib/problem-relations")

const DIFFICULTY_RANK = { easy: 1, medium: 2, hard: 3 } as const

const PROBLEMS: Array<ProblemRelationRef> = [
  {
    id: 1,
    slug: "say-hello",
    title: "Say Hello",
    difficulty: "easy",
    tags: ["shell-basics"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 2,
    slug: "cat-out-loud",
    title: "Cat Out Loud",
    difficulty: "easy",
    tags: ["shell-basics", "files"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 3,
    slug: "dear-diary",
    title: "Dear Diary",
    difficulty: "easy",
    tags: ["shell-basics", "files"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 10,
    slug: "grep-mail",
    title: "Grep Mail",
    difficulty: "easy",
    tags: ["regex", "text-processing"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 11,
    slug: "grep-hard-detour",
    title: "Grep Hard Detour",
    difficulty: "hard",
    tags: ["regex", "text-processing", "files"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 12,
    slug: "grep-version",
    title: "Grep Version",
    difficulty: "medium",
    tags: ["regex", "files", "text-processing"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 13,
    slug: "grep-version-2",
    title: "Grep Version 2",
    difficulty: "hard",
    tags: ["regex", "files", "text-processing"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 20,
    slug: "redact-the-ex",
    title: "Redact the Ex",
    difficulty: "easy",
    tags: ["text-processing", "regex"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 21,
    slug: "between-the-lines",
    title: "Between the Lines",
    difficulty: "medium",
    tags: ["text-processing", "regex"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 22,
    slug: "count-lines",
    title: "Count Lines",
    difficulty: "easy",
    tags: ["text-processing"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 30,
    slug: "filter-logs",
    title: "Filter Logs",
    difficulty: "easy",
    tags: ["json", "logs"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 31,
    slug: "combine-json",
    title: "Combine JSON",
    difficulty: "medium",
    tags: ["json", "files"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 32,
    slug: "group-chat",
    title: "Group Chat",
    difficulty: "medium",
    tags: ["json"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 90,
    slug: "lfcs-etc-hosts-and-nsswitch",
    title: "Hosts and NSSwitch",
    difficulty: "easy",
    tags: ["lfcs", "networking"],
    runtime: "linux-container",
    grading_mode: "live_verify",
  },
  {
    id: 91,
    slug: "lfcs-sshd-hardening",
    title: "SSHD Hardening",
    difficulty: "medium",
    tags: ["lfcs", "networking", "security", "services"],
    runtime: "linux-container",
    grading_mode: "live_verify",
  },
  {
    id: 92,
    slug: "lfcs-nginx-reverse-proxy",
    title: "Nginx Reverse Proxy",
    difficulty: "medium",
    tags: ["lfcs", "networking", "http", "services"],
    runtime: "linux-container",
    grading_mode: "live_verify",
  },
  {
    id: 93,
    slug: "lfcs-nginx-tls-self-signed",
    title: "Nginx TLS Self-Signed",
    difficulty: "hard",
    tags: ["lfcs", "networking", "http", "security"],
    runtime: "linux-container",
    grading_mode: "live_verify",
  },
  {
    id: 94,
    slug: "pulse-check",
    title: "Pulse Check",
    difficulty: "easy",
    tags: ["http"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
  {
    id: 99,
    slug: "isolated-crypto",
    title: "Isolated Crypto",
    difficulty: "easy",
    tags: ["encoding"],
    runtime: "alpine-shell",
    grading_mode: "live_verify",
  },
]

const SERIES: Array<SeriesDefinition> = [
  {
    slug: "shell-basics",
    name: "Shell Basics",
    description: "Shell fundamentals",
    sections: [
      {
        title: "First Steps",
        description: "Print and read",
        problems: ["say-hello", "cat-out-loud"],
      },
      {
        title: "Talking Back",
        description: "Redirection",
        problems: ["dear-diary"],
      },
    ],
  },
  {
    slug: "parsing",
    name: "Parsing",
    description: "Parse data",
    sections: [
      {
        title: "JSON",
        description: "Parse JSON",
        problems: ["filter-logs", "combine-json"],
      },
      {
        title: "Regex with GREP",
        description: "Use grep",
        // Intentional hard problem placed before a medium problem to verify
        // harder problems are strictly excluded as prerequisites.
        problems: [
          "grep-mail",
          "grep-hard-detour",
          "grep-version",
          "grep-version-2",
        ],
      },
    ],
  },
  {
    slug: "text-surgery",
    name: "Text Surgery",
    description: "Classic text tools",
    sections: [
      {
        title: "Text Tools",
        description: "Counts and regex",
        problems: ["count-lines", "redact-the-ex", "between-the-lines"],
      },
    ],
  },
  {
    slug: "data-wrangling",
    name: "Data Wrangling",
    description: "Advanced jq",
    sections: [
      {
        title: "JSON Gymnastics",
        description: "Grouping",
        problems: ["group-chat"],
      },
    ],
  },
  {
    slug: "lfcs-labs",
    name: "LFCS Hands-On Labs",
    description: "Ubuntu labs",
    sections: [
      {
        title: "Networking",
        description: "Network labs",
        problems: [
          "lfcs-etc-hosts-and-nsswitch",
          "lfcs-sshd-hardening",
          "lfcs-nginx-reverse-proxy",
          "lfcs-nginx-tls-self-signed",
        ],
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
      domainCountLabel: "1 domain",
    },
    domains: [
      {
        slug: "networking",
        name: "Networking",
        weight: 100,
        description: "Networking domain",
        keyConcepts: [],
        problemSlugs: [
          "lfcs-etc-hosts-and-nsswitch",
          "lfcs-sshd-hardening",
          "lfcs-nginx-reverse-proxy",
          "lfcs-nginx-tls-self-signed",
          "pulse-check",
        ],
      },
    ],
  },
]

beforeEach(() => {
  vi.clearAllMocks()
})

describe("resolveProblemRelations", () => {
  it("returns empty prerequisites for the first problem in a series while still recommending related problems", () => {
    const result = resolveProblemRelations({
      currentSlug: "say-hello",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })

    expect(result.prerequisites).toEqual([])
    expect(result.related.length).toBeGreaterThan(0)
    expect(result.related.map((p) => p.slug)).toContain("cat-out-loud")
    expect(result.related[0]?.reason).toBe("More in Shell Basics")
  })

  it("derives earlier foundations strictly at equal-or-lower difficulty and excludes harder preceding problems", () => {
    // In Parsing -> Regex with GREP: [grep-mail (easy), grep-hard-detour (hard), grep-version (medium), grep-version-2 (hard)]
    const result = resolveProblemRelations({
      currentSlug: "grep-version",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })

    // grep-hard-detour is hard > medium, so it must NEVER appear as a prerequisite
    expect(result.prerequisites.map((p) => p.slug)).toEqual(["grep-mail"])
    expect(result.prerequisites[0]?.reason).toBe("Earlier in Parsing")
    expect(
      result.prerequisites.every(
        (p) => DIFFICULTY_RANK[p.difficulty] <= DIFFICULTY_RANK.medium,
      ),
    ).toBe(true)

    // grep-hard-detour can appear in related problems instead (disjoint from prerequisites)
    expect(result.related.map((p) => p.slug)).toContain("grep-hard-detour")
  })

  it("bridges to the previous section of the same series only when sharing a specific topic tag", () => {
    // dear-diary (Talking Back) shares "shell-basics" & "files" with cat-out-loud (First Steps)
    const bridged = resolveProblemRelations({
      currentSlug: "dear-diary",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })
    expect(bridged.prerequisites.map((p) => p.slug)).toEqual([
      "cat-out-loud",
      "say-hello",
    ])
    expect(bridged.prerequisites[0]?.reason).toBe("Earlier in Shell Basics")

    // grep-mail (Regex section) shares ZERO tags with Parsing's JSON section -> must NOT bridge
    const nonBridged = resolveProblemRelations({
      currentSlug: "grep-mail",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })
    expect(nonBridged.prerequisites).toEqual([])
  })

  it("applies curated conceptual progression overrides while respecting catalog difficulty bounds", () => {
    const result = resolveProblemRelations({
      currentSlug: "group-chat",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })

    expect(result.prerequisites.map((p) => p.slug)).toEqual([
      "filter-logs",
      "combine-json",
    ])
    expect(result.prerequisites[0]?.reason).toBe("JSON foundation")

    // If a curated prerequisite were marked harder than current in a custom catalog,
    // the strict difficulty invariant must still filter it out.
    const harderOverrideCatalog = PROBLEMS.map((p) =>
      p.slug === "combine-json" ? { ...p, difficulty: "hard" as const } : p,
    )
    const guarded = resolveProblemRelations({
      currentSlug: "group-chat",
      problems: harderOverrideCatalog,
      seriesList: SERIES,
      tracks: TRACKS,
    })
    expect(guarded.prerequisites.map((p) => p.slug)).toEqual(["filter-logs"])
  })

  it("ranks related problems by weighted canonical tag similarity and emits Shared reason cues when solved", () => {
    // Deliberate #185 spoiler behavior: Shared:<tags> cues are revealed only
    // when the learner has solved the current problem (isSolved: true).
    const result = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      isSolved: true,
    })

    // grep-version, grep-hard-detour, grep-mail precede grep-version-2 in Parsing
    expect(result.prerequisites.map((p) => p.slug)).toEqual([
      "grep-version",
      "grep-hard-detour",
      "grep-mail",
    ])

    // Remaining regex + text-processing problems should outrank single-tag text-processing
    const relatedSlugs = result.related.map((p) => p.slug)
    expect(relatedSlugs.indexOf("between-the-lines")).toBeLessThan(
      relatedSlugs.indexOf("count-lines"),
    )
    expect(relatedSlugs.indexOf("redact-the-ex")).toBeLessThan(
      relatedSlugs.indexOf("count-lines"),
    )
    expect(
      result.related.find((p) => p.slug === "between-the-lines")?.reason,
    ).toBe("Shared: regex, text-processing")
  })

  it("masks tag-naming Shared reason cues as 'Similar topic' on unsolved problems while preserving structural cues (#185)", () => {
    const unsolved = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      isSolved: false,
    })

    // Structural prerequisite cues remain visible even when unsolved
    expect(unsolved.prerequisites[0]?.reason).toBe("Earlier in Parsing")

    // Tag-naming related cues must NOT leak hidden canonical tags before solve
    expect(
      unsolved.related.find((p) => p.slug === "between-the-lines")?.reason,
    ).toBe("Similar topic")
    expect(unsolved.related.every((p) => !p.reason.startsWith("Shared:"))).toBe(
      true,
    )

    // Omitting isSolved defaults safely to masked (false)
    const defaultUnsolved = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })
    expect(
      defaultUnsolved.related.find((p) => p.slug === "between-the-lines")
        ?.reason,
    ).toBe("Similar topic")

    // Structural series and LFCS domain cues remain visible when unsolved
    const seriesStructural = resolveProblemRelations({
      currentSlug: "say-hello",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      isSolved: false,
    })
    expect(seriesStructural.related[0]?.reason).toBe("More in Shell Basics")

    const lfcsStructural = resolveProblemRelations({
      currentSlug: "lfcs-nginx-tls-self-signed",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedTrackSlug: "lfcs",
      isSolved: false,
    })
    expect(
      lfcsStructural.related.some((p) => p.reason === "Same LFCS domain"),
    ).toBe(true)

    // Once solved, Shared: <tags> cues are revealed
    const solved = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      isSolved: true,
    })
    expect(
      solved.related.find((p) => p.slug === "between-the-lines")?.reason,
    ).toBe("Shared: regex, text-processing")
  })

  it("matches LFCS track domains cleanly without recommending heavier container labs as prereqs for alpine-shell problems", () => {
    // pulse-check is alpine-shell at the end of LFCS Networking domain;
    // linux-container labs must NOT be listed as its prerequisites.
    const pulse = resolveProblemRelations({
      currentSlug: "pulse-check",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
    })
    expect(pulse.prerequisites).toEqual([])
    expect(pulse.related.map((p) => p.slug)).toContain(
      "lfcs-nginx-reverse-proxy",
    )

    // lfcs-nginx-tls-self-signed gets LFCS Networking prereqs + related domain problems
    const tls = resolveProblemRelations({
      currentSlug: "lfcs-nginx-tls-self-signed",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedTrackSlug: "lfcs",
    })
    expect(tls.prerequisites.map((p) => p.slug)).toContain(
      "lfcs-nginx-reverse-proxy",
    )
    expect(tls.prerequisites.every((p) => p.href.endsWith("?track=lfcs"))).toBe(
      true,
    )
    expect(tls.related.some((p) => p.reason === "Same LFCS domain")).toBe(true)
  })

  it("preserves ?series= query context only on links that belong to the active series", () => {
    const result = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedSeriesSlug: "parsing",
    })

    // Prerequisites are in "parsing" -> preserve ?series=parsing
    for (const prereq of result.prerequisites) {
      expect(prereq.href).toBe(`/problems/${prereq.slug}?series=parsing`)
    }

    // Related problems from "text-surgery" are NOT in "parsing" -> clean href without ?series=
    const redact = result.related.find((p) => p.slug === "redact-the-ex")
    expect(redact?.href).toBe("/problems/redact-the-ex")
  })

  it("passes through solved and attempted problem statuses cleanly", () => {
    const result = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      problemStatuses: {
        "grep-version": "solved",
        "grep-mail": "attempted",
        "between-the-lines": "solved",
      },
    })

    expect(
      result.prerequisites.find((p) => p.slug === "grep-version")?.status,
    ).toBe("solved")
    expect(
      result.prerequisites.find((p) => p.slug === "grep-mail")?.status,
    ).toBe("attempted")
    expect(
      result.prerequisites.find((p) => p.slug === "grep-hard-detour")?.status,
    ).toBeUndefined()
    expect(
      result.related.find((p) => p.slug === "between-the-lines")?.status,
    ).toBe("solved")
  })

  it("guarantees zero self-links, zero duplicates, and zero overlap across every problem in the catalog", () => {
    for (const problem of PROBLEMS) {
      const result = resolveProblemRelations({
        currentSlug: problem.slug,
        problems: PROBLEMS,
        seriesList: SERIES,
        tracks: TRACKS,
      })

      const prereqSlugs = result.prerequisites.map((p) => p.slug)
      const relatedSlugs = result.related.map((p) => p.slug)

      // Zero self-links
      expect(prereqSlugs).not.toContain(problem.slug)
      expect(relatedSlugs).not.toContain(problem.slug)

      // Zero internal duplicates
      expect(new Set(prereqSlugs).size).toBe(prereqSlugs.length)
      expect(new Set(relatedSlugs).size).toBe(relatedSlugs.length)

      // Zero overlap between prerequisites and related
      const prereqSet = new Set(prereqSlugs)
      for (const relSlug of relatedSlugs) {
        expect(prereqSet.has(relSlug)).toBe(false)
      }

      // Strict difficulty ordering on prerequisites
      for (const prereq of result.prerequisites) {
        expect(DIFFICULTY_RANK[prereq.difficulty]).toBeLessThanOrEqual(
          DIFFICULTY_RANK[problem.difficulty],
        )
      }
    }
  })

  it("is deterministic regardless of problem array input order and honors custom caps", () => {
    const forward = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      maxPrerequisites: 2,
      maxRelated: 2,
    })

    const reversed = resolveProblemRelations({
      currentSlug: "grep-version-2",
      problems: [...PROBLEMS].reverse(),
      seriesList: SERIES,
      tracks: TRACKS,
      maxPrerequisites: 2,
      maxRelated: 2,
    })

    expect(forward).toEqual(reversed)
    expect(forward.prerequisites).toHaveLength(2)
    expect(forward.related).toHaveLength(2)
  })

  it("failure/boundary paths: handles unknown slug, empty catalog, and isolated problem cleanly", () => {
    expect(
      resolveProblemRelations({
        currentSlug: "does-not-exist",
        problems: PROBLEMS,
        seriesList: SERIES,
        tracks: TRACKS,
      }),
    ).toEqual({ prerequisites: [], related: [] })

    expect(
      resolveProblemRelations({
        currentSlug: "say-hello",
        problems: [],
        seriesList: SERIES,
        tracks: TRACKS,
      }),
    ).toEqual({ prerequisites: [], related: [] })

    // Isolated problem with unique tag and no series/track membership
    expect(
      resolveProblemRelations({
        currentSlug: "isolated-crypto",
        problems: PROBLEMS,
        seriesList: SERIES,
        tracks: TRACKS,
      }),
    ).toEqual({ prerequisites: [], related: [] })
  })
})
