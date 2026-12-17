import { describe, expect, it, vi } from "vitest"

import type { BrowseProblemItem } from "@/lib/browse-filters"

// ── Mocks registered before SUT import ─────────────────────────────────────
vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const {
  countActiveBrowseFilters,
  createDefaultBrowseFilterState,
  DEFAULT_BROWSE_PAGE_SIZE,
  DEFAULT_VISIBLE_TAG_LIMIT,
  filterAndSortBrowseProblems,
  formatBrowseResultCount,
  getDifficultyCounts,
  getGradingModeCounts,
  getPaginationPageNumbers,
  getRuntimeCounts,
  getRuntimeLabel,
  getStatusCounts,
  getTagCounts,
  getVisibleTags,
  hasActiveBrowseFilters,
  matchesProblemSearch,
  matchesProblemStatusFilter,
  matchesProblemTagFilter,
  paginateItems,
  parseBrowseSearchParams,
  serializeBrowseSearchParams,
} = await import("@/lib/browse-filters")

const SAMPLE_PROBLEMS: Array<BrowseProblemItem> = [
  {
    id: 1,
    slug: "say-hello",
    title: "Say Hello to the Shell",
    description: "Print `hello world` to stdout.",
    difficulty: "easy",
    tags: ["shell-basics"],
    runtime: "alpine-shell",
    grading_mode: "script",
    status: "solved",
    bookmarked: false,
    seriesSlugs: ["shell-basics"],
    seriesNames: ["Shell Basics"],
    trackSlugs: ["lfcs"],
  },
  {
    id: 2,
    slug: "find-that-file",
    title: "Find That File",
    description: "Locate nested files with `find`.",
    difficulty: "easy",
    tags: ["files", "shell-basics"],
    runtime: "alpine-shell",
    grading_mode: "script",
    status: "attempted",
    bookmarked: true,
    seriesSlugs: ["file-management"],
    seriesNames: ["File Management"],
    trackSlugs: ["lfcs"],
  },
  {
    id: 42,
    slug: "combine-json",
    title: "Combine JSON Reports",
    description: "Merge JSON arrays using `jq`.",
    difficulty: "medium",
    tags: ["json", "text-processing"],
    runtime: "alpine-shell",
    grading_mode: "script",
    status: undefined,
    bookmarked: true,
    seriesSlugs: ["data-wrangling"],
    seriesNames: ["Data Wrangling"],
    trackSlugs: [],
  },
  {
    id: 104,
    slug: "lfcs-fix-broken-nginx",
    title: "Fix Broken Nginx Virtual Host",
    description: "Repair the nginx reverse proxy config and reload.",
    difficulty: "medium",
    tags: ["networking", "http", "lfcs", "troubleshooting"],
    runtime: "linux-container",
    grading_mode: "live_verify",
    status: undefined,
    bookmarked: false,
    seriesSlugs: ["lfcs-labs"],
    seriesNames: ["LFCS Hands-On Labs"],
    trackSlugs: ["lfcs"],
  },
  {
    id: 129,
    slug: "lfcs-inode-exhaustion-triage",
    title: "Inode Exhaustion Triage",
    description: "Diagnose and clear inode starvation on `/srv/data`.",
    difficulty: "hard",
    tags: ["storage", "files", "lfcs"],
    runtime: "linux-container",
    grading_mode: "live_verify",
    status: "solved",
    bookmarked: true,
    seriesSlugs: ["lfcs-labs"],
    seriesNames: ["LFCS Hands-On Labs"],
    trackSlugs: ["lfcs"],
  },
]

// Updated for opt-in tag filtering (#508): no selected tags shows all problems,
// and selecting one or more tags filters to problems matching any selected tag.
describe("matchesProblemTagFilter", () => {
  it("shows all problems (including untagged) when no tags are selected", () => {
    expect(matchesProblemTagFilter(["json", "http"], new Set())).toBe(true)
    expect(matchesProblemTagFilter([], new Set())).toBe(true)
  })

  it("matches problems carrying at least one selected tag", () => {
    expect(matchesProblemTagFilter(["json", "http"], new Set(["json"]))).toBe(
      true,
    )
    expect(
      matchesProblemTagFilter(["json", "http"], new Set(["logs", "http"])),
    ).toBe(true)
  })

  it("excludes problems without any of the selected tags", () => {
    expect(
      matchesProblemTagFilter(["text-processing", "regex"], new Set(["json"])),
    ).toBe(false)
    expect(matchesProblemTagFilter([], new Set(["json"]))).toBe(false)
  })
})

describe("getTagCounts", () => {
  it("counts problems per tag and sorts by count descending then alphabetically", () => {
    const counts = getTagCounts([
      { tags: ["files", "shell-basics"] },
      { tags: ["files", "regex"] },
      { tags: ["json", "http"] },
      { tags: ["http", "security"] },
    ])

    expect(counts).toEqual([
      { tag: "files", count: 2 },
      { tag: "http", count: 2 },
      { tag: "json", count: 1 },
      { tag: "regex", count: 1 },
      { tag: "security", count: 1 },
      { tag: "shell-basics", count: 1 },
    ])
  })

  it("deduplicates repeated tags within a single problem and handles empty input", () => {
    expect(getTagCounts([])).toEqual([])
    expect(getTagCounts([{ tags: ["json", "json"] }])).toEqual([
      { tag: "json", count: 1 },
    ])
  })
})

describe("getVisibleTags", () => {
  const sampleCounts = Array.from({ length: 16 }, (_, idx) => ({
    tag: `tag-${String(idx + 1).padStart(2, "0")}`,
    count: 20 - idx,
  }))

  it("returns only the top N tags when collapsed and none beyond the cutoff are selected", () => {
    const visible = getVisibleTags(sampleCounts, new Set(["tag-01"]), false)
    expect(visible).toHaveLength(DEFAULT_VISIBLE_TAG_LIMIT)
    expect(visible[0]?.tag).toBe("tag-01")
    expect(visible[DEFAULT_VISIBLE_TAG_LIMIT - 1]?.tag).toBe("tag-12")
  })

  it("keeps selected tags beyond the cutoff visible even while collapsed", () => {
    const visible = getVisibleTags(sampleCounts, new Set(["tag-15"]), false, 12)
    expect(visible).toHaveLength(13)
    expect(visible.map((v) => v.tag)).toContain("tag-15")
  })

  it("returns all tags when expanded or when total tags are within the limit", () => {
    expect(getVisibleTags(sampleCounts, new Set(), true, 12)).toHaveLength(16)
    expect(
      getVisibleTags(sampleCounts.slice(0, 5), new Set(), false, 12),
    ).toHaveLength(5)
  })
})

describe("matchesProblemSearch", () => {
  const nginx = SAMPLE_PROBLEMS[3]!
  const jsonProblem = SAMPLE_PROBLEMS[2]!

  it("matches by problem ID with or without leading #", () => {
    expect(matchesProblemSearch(jsonProblem, "42")).toBe(true)
    expect(matchesProblemSearch(jsonProblem, "#42")).toBe(true)
    expect(matchesProblemSearch(nginx, "#104")).toBe(true)
    expect(matchesProblemSearch(jsonProblem, "#999")).toBe(false)
  })

  it("matches title, slug, description, tags, series, and multi-token queries", () => {
    expect(matchesProblemSearch(nginx, "nginx")).toBe(true)
    expect(matchesProblemSearch(nginx, "fixbrokennginx")).toBe(true)
    expect(matchesProblemSearch(nginx, "reverse proxy")).toBe(true)
    expect(matchesProblemSearch(nginx, "lfcs networking")).toBe(true)
    expect(matchesProblemSearch(jsonProblem, "data wrangling jq")).toBe(true)
  })

  it("returns false when any token fails to match", () => {
    expect(matchesProblemSearch(nginx, "nginx storage")).toBe(false)
    expect(matchesProblemSearch(jsonProblem, "nonexistent")).toBe(false)
  })

  it("matches everything when query is blank or whitespace", () => {
    expect(matchesProblemSearch(nginx, "")).toBe(true)
    expect(matchesProblemSearch(nginx, "   ")).toBe(true)
  })
})

describe("matchesProblemStatusFilter", () => {
  it("evaluates solved, attempted, unsolved, and bookmarked when signed in", () => {
    expect(
      matchesProblemStatusFilter(SAMPLE_PROBLEMS[0]!, "solved", true),
    ).toBe(true)
    expect(
      matchesProblemStatusFilter(SAMPLE_PROBLEMS[0]!, "unsolved", true),
    ).toBe(false)
    expect(
      matchesProblemStatusFilter(SAMPLE_PROBLEMS[1]!, "attempted", true),
    ).toBe(true)
    expect(
      matchesProblemStatusFilter(SAMPLE_PROBLEMS[1]!, "unsolved", true),
    ).toBe(true)
    expect(
      matchesProblemStatusFilter(SAMPLE_PROBLEMS[1]!, "bookmarked", true),
    ).toBe(true)
    expect(
      matchesProblemStatusFilter(SAMPLE_PROBLEMS[3]!, "bookmarked", true),
    ).toBe(false)
  })

  it("ignores personal status filter when unauthenticated (hasSession = false)", () => {
    for (const problem of SAMPLE_PROBLEMS) {
      expect(matchesProblemStatusFilter(problem, "solved", false)).toBe(true)
      expect(matchesProblemStatusFilter(problem, "bookmarked", false)).toBe(
        true,
      )
    }
  })
})

describe("filterAndSortBrowseProblems", () => {
  it("filters by status, series, track, runtime, grading, difficulty, and tags", () => {
    const base = createDefaultBrowseFilterState()

    expect(
      filterAndSortBrowseProblems(
        SAMPLE_PROBLEMS,
        { ...base, status: "unsolved" },
        { hasSession: true },
      ).map((p) => p.slug),
    ).toEqual(["find-that-file", "combine-json", "lfcs-fix-broken-nginx"])

    expect(
      filterAndSortBrowseProblems(
        SAMPLE_PROBLEMS,
        { ...base, status: "bookmarked" },
        { hasSession: true },
      ).map((p) => p.slug),
    ).toEqual([
      "find-that-file",
      "combine-json",
      "lfcs-inode-exhaustion-triage",
    ])

    expect(
      filterAndSortBrowseProblems(
        SAMPLE_PROBLEMS,
        { ...base, status: "solved" },
        { hasSession: false },
      ),
    ).toHaveLength(SAMPLE_PROBLEMS.length)

    expect(
      filterAndSortBrowseProblems(SAMPLE_PROBLEMS, {
        ...base,
        series: "lfcs-labs",
      }).map((p) => p.id),
    ).toEqual([104, 129])

    expect(
      filterAndSortBrowseProblems(SAMPLE_PROBLEMS, {
        ...base,
        track: "lfcs",
        grading: "live_verify",
        runtime: "linux-container",
      }).map((p) => p.id),
    ).toEqual([104, 129])

    expect(
      filterAndSortBrowseProblems(SAMPLE_PROBLEMS, {
        ...base,
        difficulties: new Set(["medium", "hard"]),
        tags: new Set(["files", "http"]),
      }).map((p) => p.id),
    ).toEqual([104, 129])
  })

  it("sorts deterministically by ID and difficulty ascending/descending", () => {
    const base = createDefaultBrowseFilterState()

    expect(
      filterAndSortBrowseProblems(SAMPLE_PROBLEMS, {
        ...base,
        sort: "id-desc",
      }).map((p) => p.id),
    ).toEqual([129, 104, 42, 2, 1])

    expect(
      filterAndSortBrowseProblems(SAMPLE_PROBLEMS, {
        ...base,
        sort: "difficulty-asc",
      }).map((p) => p.id),
    ).toEqual([1, 2, 42, 104, 129])

    expect(
      filterAndSortBrowseProblems(SAMPLE_PROBLEMS, {
        ...base,
        sort: "difficulty-desc",
      }).map((p) => p.id),
    ).toEqual([129, 42, 104, 1, 2])
  })

  it("returns empty array when no problems match combined filters", () => {
    const base = createDefaultBrowseFilterState()
    const result = filterAndSortBrowseProblems(SAMPLE_PROBLEMS, {
      ...base,
      runtime: "linux-container",
      grading: "script",
    })
    expect(result).toEqual([])
  })
})

describe("parseBrowseSearchParams & serializeBrowseSearchParams", () => {
  it("returns clean defaults for empty params and serializes defaults to empty string", () => {
    const parsed = parseBrowseSearchParams(new URLSearchParams())
    expect(parsed.search).toBe("")
    expect(parsed.status).toBe("all")
    expect(parsed.difficulties.size).toBe(0)
    expect(parsed.tags.size).toBe(0)
    expect(parsed.series).toBeNull()
    expect(parsed.track).toBeNull()
    expect(parsed.runtime).toBe("all")
    expect(parsed.grading).toBe("all")
    expect(parsed.sort).toBe("id-asc")
    expect(parsed.page).toBe(1)
    expect(parsed.pageSize).toBe(DEFAULT_BROWSE_PAGE_SIZE)
    expect(parsed.showTags).toBe(false)

    expect(serializeBrowseSearchParams(parsed).toString()).toBe("")
  })

  it("round-trips full filter state deterministically", () => {
    const input = new URLSearchParams(
      "q=nginx&status=unsolved&difficulty=hard,easy&tags=networking,http&track=lfcs&runtime=linux-container&grading=live_verify&sort=difficulty-desc&page=2&pageSize=50&showTags=1",
    )
    const parsed = parseBrowseSearchParams(input, {
      validTags: new Set(["http", "networking", "storage"]),
      validTracks: new Set(["lfcs"]),
    })

    expect(parsed.search).toBe("nginx")
    expect(parsed.status).toBe("unsolved")
    expect(Array.from(parsed.difficulties)).toEqual(["hard", "easy"])
    expect(Array.from(parsed.tags)).toEqual(["networking", "http"])
    expect(parsed.track).toBe("lfcs")
    expect(parsed.runtime).toBe("linux-container")
    expect(parsed.grading).toBe("live_verify")
    expect(parsed.sort).toBe("difficulty-desc")
    expect(parsed.page).toBe(2)
    expect(parsed.pageSize).toBe(50)
    expect(parsed.showTags).toBe(true)

    const serialized = serializeBrowseSearchParams(parsed).toString()
    expect(serialized).toBe(
      "q=nginx&status=unsolved&difficulty=easy%2Chard&tags=http%2Cnetworking&track=lfcs&runtime=linux-container&grading=live_verify&sort=difficulty-desc&page=2&pageSize=50&showTags=1",
    )
    // Idempotent second round-trip
    expect(
      serializeBrowseSearchParams(
        parseBrowseSearchParams(new URLSearchParams(serialized)),
      ).toString(),
    ).toBe(serialized)
  })

  it("sanitizes invalid, unknown, and out-of-range URL params gracefully", () => {
    const parsed = parseBrowseSearchParams(
      {
        q: "  ",
        status: "invalid-status",
        difficulty: "easy,medium,hard,bogus",
        tags: "http,not-a-real-tag",
        series: "unknown-series",
        track: "unknown-track",
        runtime: "windows-95",
        grading: "magic",
        sort: "random",
        page: "-4",
        pageSize: "999",
        showTags: "nope",
      },
      {
        validTags: new Set(["http"]),
        validSeries: new Set(["shell-basics"]),
        validTracks: new Set(["lfcs"]),
      },
    )

    expect(parsed.search).toBe("")
    expect(parsed.status).toBe("all")
    // Selecting all 3 valid difficulties normalizes back to empty ("all")
    expect(parsed.difficulties.size).toBe(0)
    expect(Array.from(parsed.tags)).toEqual(["http"])
    expect(parsed.series).toBeNull()
    expect(parsed.track).toBeNull()
    expect(parsed.runtime).toBe("all")
    expect(parsed.grading).toBe("all")
    expect(parsed.sort).toBe("id-asc")
    expect(parsed.page).toBe(1)
    expect(parsed.pageSize).toBe(DEFAULT_BROWSE_PAGE_SIZE)
    expect(parsed.showTags).toBe(false)
  })
})

describe("paginateItems, getPaginationPageNumbers & formatBrowseResultCount", () => {
  const items = Array.from({ length: 133 }, (_, i) => i + 1)

  it("paginates cleanly and clamps out-of-range page numbers", () => {
    const p1 = paginateItems(items, 1, 25)
    expect(p1.page).toBe(1)
    expect(p1.totalPages).toBe(6)
    expect(p1.startIndex).toBe(1)
    expect(p1.endIndex).toBe(25)
    expect(p1.items).toHaveLength(25)
    expect(p1.hasPreviousPage).toBe(false)
    expect(p1.hasNextPage).toBe(true)

    const last = paginateItems(items, 99, 25)
    expect(last.page).toBe(6)
    expect(last.startIndex).toBe(126)
    expect(last.endIndex).toBe(133)
    expect(last.items).toHaveLength(8)
    expect(last.hasPreviousPage).toBe(true)
    expect(last.hasNextPage).toBe(false)

    const neg = paginateItems(items, -2, 25)
    expect(neg.page).toBe(1)
  })

  it("handles empty item lists cleanly", () => {
    const empty = paginateItems([], 3, 25)
    expect(empty).toEqual({
      items: [],
      page: 1,
      pageSize: 25,
      totalItems: 0,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
      hasPreviousPage: false,
      hasNextPage: false,
    })
  })

  it("builds compact pagination page number sequences with ellipsis", () => {
    expect(getPaginationPageNumbers(1, 1)).toEqual([1])
    expect(getPaginationPageNumbers(2, 6)).toEqual([1, 2, 3, 4, 5, 6])
    expect(getPaginationPageNumbers(1, 10)).toEqual([1, 2, "ellipsis", 10])
    expect(getPaginationPageNumbers(5, 10)).toEqual([
      1,
      "ellipsis",
      4,
      5,
      6,
      "ellipsis",
      10,
    ])
    expect(getPaginationPageNumbers(10, 10)).toEqual([1, "ellipsis", 9, 10])
  })

  it("formats filtered, unfiltered, and zero result counts clearly", () => {
    expect(
      formatBrowseResultCount(
        { totalItems: 133, startIndex: 1, endIndex: 25 },
        133,
      ),
    ).toBe("Showing 1–25 of 133 problems")
    expect(
      formatBrowseResultCount(
        { totalItems: 24, startIndex: 1, endIndex: 24 },
        133,
      ),
    ).toBe("Showing 1–24 of 24 matching (133 total)")
    expect(
      formatBrowseResultCount(
        { totalItems: 0, startIndex: 0, endIndex: 0 },
        133,
      ),
    ).toBe("0 of 133 problems")
  })
})

describe("count helpers & active filter counts", () => {
  it("computes status, difficulty, runtime, and grading counts accurately", () => {
    expect(getStatusCounts(SAMPLE_PROBLEMS)).toEqual({
      all: 5,
      unsolved: 3,
      attempted: 1,
      solved: 2,
      bookmarked: 3,
    })
    expect(getDifficultyCounts(SAMPLE_PROBLEMS)).toEqual({
      easy: 2,
      medium: 2,
      hard: 1,
    })
    expect(getRuntimeCounts(SAMPLE_PROBLEMS)).toEqual([
      { runtime: "alpine-shell", label: "Alpine", count: 3 },
      { runtime: "linux-container", label: "Ubuntu", count: 2 },
    ])
    expect(getRuntimeLabel("k8s-cluster")).toBe("K8s VM")
    expect(getRuntimeLabel("linux-systemd")).toBe("Linux VM")
    expect(
      getRuntimeCounts([
        { runtime: "linux-systemd" },
        { runtime: "k8s-cluster" },
      ]),
    ).toEqual([
      { runtime: "linux-systemd", label: "Linux VM", count: 1 },
      { runtime: "k8s-cluster", label: "K8s VM", count: 1 },
    ])
    expect(getGradingModeCounts(SAMPLE_PROBLEMS)).toEqual([
      { grading: "script", label: "Script", count: 3 },
      { grading: "live_verify", label: "Live Verify", count: 2 },
    ])
  })

  it("counts active filters properly for authenticated and unauthenticated visitors", () => {
    const state = {
      ...createDefaultBrowseFilterState(),
      status: "unsolved" as const,
      difficulties: new Set(["easy"] as const),
      tags: new Set(["http", "lfcs"]),
      grading: "live_verify" as const,
    }
    expect(countActiveBrowseFilters(state, { hasSession: true })).toBe(5)
    expect(countActiveBrowseFilters(state, { hasSession: false })).toBe(4)
    expect(
      hasActiveBrowseFilters(createDefaultBrowseFilterState(), {
        hasSession: true,
      }),
    ).toBe(false)
    expect(
      hasActiveBrowseFilters(
        { ...createDefaultBrowseFilterState(), sort: "id-desc" },
        { hasSession: false },
      ),
    ).toBe(true)
  })
})
