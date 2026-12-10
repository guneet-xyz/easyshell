import { beforeEach, describe, expect, it, vi } from "vitest"

const mockEnv: { NEXT_PUBLIC_APP_URL?: string } = {
  NEXT_PUBLIC_APP_URL: undefined,
}

vi.mock("@/env", () => ({
  env: mockEnv,
}))

const {
  DEFAULT_SITE_URL,
  absoluteUrl,
  buildProblemMetadata,
  buildSeriesMetadata,
  buildWikiMetadata,
  getSiteUrl,
  stripInlineMarkdown,
} = await import("@/lib/seo")

beforeEach(() => {
  mockEnv.NEXT_PUBLIC_APP_URL = undefined
})

describe("getSiteUrl & absoluteUrl", () => {
  it("falls back to https://easyshell.sh when NEXT_PUBLIC_APP_URL is unset", () => {
    expect(getSiteUrl()).toBe(DEFAULT_SITE_URL)
    expect(absoluteUrl("/")).toBe("https://easyshell.sh/")
    expect(absoluteUrl("/browse")).toBe("https://easyshell.sh/browse")
    expect(absoluteUrl("sitemap.xml")).toBe("https://easyshell.sh/sitemap.xml")
  })

  it("uses NEXT_PUBLIC_APP_URL and strips trailing slashes", () => {
    mockEnv.NEXT_PUBLIC_APP_URL = "https://staging.easyshell.sh///"
    expect(getSiteUrl()).toBe("https://staging.easyshell.sh")
    expect(absoluteUrl("/")).toBe("https://staging.easyshell.sh/")
    expect(absoluteUrl("/series/shell-basics")).toBe(
      "https://staging.easyshell.sh/series/shell-basics",
    )
  })
})

describe("stripInlineMarkdown", () => {
  it("strips inline code backticks and collapses excess whitespace", () => {
    expect(
      stripInlineMarkdown("Use `grep`, `sort`  and `uniq -c` to count lines."),
    ).toBe("Use grep, sort and uniq -c to count lines.")
  })
})

describe("buildProblemMetadata", () => {
  it("builds human-readable title, description, canonical, and social cards", () => {
    const meta = buildProblemMetadata({
      slug: "five-hundred-reasons",
      title: "Five Hundred Reasons",
      description: "Find endpoints returning `500` in access logs.",
      difficulty: "medium",
      tags: ["awk", "grep", "logs"],
    })

    expect(meta.title).toBe("Five Hundred Reasons")
    expect(meta.description).toContain(
      "Find endpoints returning 500 in access logs.",
    )
    expect(meta.description).toContain("Medium")
    expect(meta.keywords).toEqual(["awk", "grep", "logs"])
    expect(meta.alternates?.canonical).toBe("/problems/five-hundred-reasons")
    expect(meta.openGraph?.title).toBe("Five Hundred Reasons | easyshell")
    expect(meta.openGraph?.url).toBe("/problems/five-hundred-reasons")
    expect(meta.twitter?.title).toBe("Five Hundred Reasons | easyshell")
  })

  it("returns noindex metadata for missing problems", () => {
    const meta = buildProblemMetadata(null)
    expect(meta.title).toBe("Problem Not Found")
    expect(meta.robots).toEqual({ index: false, follow: false })
  })
})

describe("buildSeriesMetadata", () => {
  it("builds track title, deduplicated problem count, clean description, and canonical URL", () => {
    const meta = buildSeriesMetadata({
      slug: "text-surgery",
      name: "Text Surgery",
      description: "Slice and stitch text with `sed` and `awk`.",
      sections: [
        { problems: ["shout-it-out", "line-forty-two"] },
        { problems: ["line-forty-two", "penny-pincher"] },
      ],
    })

    expect(meta.title).toBe("Text Surgery Track")
    expect(meta.description).toBe(
      "Slice and stitch text with sed and awk. 3 hands-on shell challenges in live Linux sandboxes.",
    )
    expect(meta.alternates?.canonical).toBe("/series/text-surgery")
    expect(meta.openGraph?.title).toBe("Text Surgery Track | easyshell")
    expect(meta.openGraph?.url).toBe("/series/text-surgery")
  })

  it("returns noindex metadata for missing series", () => {
    const meta = buildSeriesMetadata(null)
    expect(meta.title).toBe("Track Not Found")
    expect(meta.robots).toEqual({ index: false, follow: false })
  })
})

describe("buildWikiMetadata", () => {
  it("builds editorial title, description, and canonical URL", () => {
    const meta = buildWikiMetadata({
      slug: "grep-version",
      title: "Grep Version",
      type: "editorial",
    })

    expect(meta.title).toBe("Grep Version Editorial")
    expect(meta.description).toContain("Grep Version")
    expect(meta.alternates?.canonical).toBe("/wiki/grep-version")
    expect(meta.openGraph?.title).toBe("Grep Version Editorial | easyshell")
  })

  it("returns noindex metadata for missing wiki pages", () => {
    const meta = buildWikiMetadata(null)
    expect(meta.title).toBe("Wiki Page Not Found")
    expect(meta.robots).toEqual({ index: false, follow: false })
  })
})
