import { describe, expect, it } from "vitest"

import {
  DEFAULT_VISIBLE_TAG_LIMIT,
  getTagCounts,
  getVisibleTags,
  matchesProblemTagFilter,
} from "@/lib/browse-filters"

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
