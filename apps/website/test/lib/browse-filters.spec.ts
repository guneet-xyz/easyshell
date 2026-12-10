import { describe, expect, it } from "vitest"

import { matchesProblemTagFilter } from "@/lib/browse-filters"

describe("matchesProblemTagFilter", () => {
  const allTags = new Set(["awk", "curl", "jq"])

  it("shows problems with empty tags when all tags are selected (default)", () => {
    expect(matchesProblemTagFilter([], allTags, allTags.size)).toBe(true)
  })

  it("shows problems with empty tags when catalog has no tags at all", () => {
    expect(matchesProblemTagFilter([], new Set(), 0)).toBe(true)
  })

  it("hides untagged problems when the user filters down to specific tags", () => {
    expect(matchesProblemTagFilter([], new Set(["jq"]), allTags.size)).toBe(
      false,
    )
    expect(matchesProblemTagFilter([], new Set(), allTags.size)).toBe(false)
  })

  it("matches tagged problems whenever any tag is in the selected set", () => {
    expect(matchesProblemTagFilter(["jq"], new Set(["jq"]), allTags.size)).toBe(
      true,
    )
    expect(
      matchesProblemTagFilter(["awk", "sed"], new Set(["jq"]), allTags.size),
    ).toBe(false)
  })
})
