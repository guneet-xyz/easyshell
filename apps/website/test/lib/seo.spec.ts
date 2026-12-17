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
  buildDailyMetadata,
  buildExamsCatalogMetadata,
  buildProblemMetadata,
  buildSeriesCatalogMetadata,
  buildSeriesMetadata,
  buildTrackMetadata,
  buildTracksCatalogMetadata,
  buildWikiMetadata,
  buildWikiTechArticleJsonLd,
  extractMarkdownExcerpt,
  getSiteUrl,
  serializeJsonLd,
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
    expect(meta.openGraph?.images).toEqual(["/opengraph-image"])
    expect(meta.twitter?.title).toBe("Five Hundred Reasons | easyshell")
    expect(meta.twitter?.images).toEqual(["/opengraph-image"])
  })

  it("returns noindex metadata for missing problems", () => {
    const meta = buildProblemMetadata(null)
    expect(meta.title).toBe("Problem Not Found")
    expect(meta.robots).toEqual({ index: false, follow: false })
  })
})

describe("buildSeriesCatalogMetadata & buildSeriesMetadata", () => {
  it("builds series directory catalog metadata with canonical /series URL and lets route OG image resolve", () => {
    const meta = buildSeriesCatalogMetadata()
    expect(meta.title).toBe("Practice Series")
    expect(meta.description).toContain("series")
    expect(meta.alternates?.canonical).toBe("/series")
    expect(meta.openGraph?.title).toBe("Practice Series | easyshell")
    expect(meta.openGraph?.url).toBe("/series")
    expect(meta.openGraph?.images).toBeUndefined()
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Practice Series | easyshell",
    })
    expect(meta.twitter?.images).toBeUndefined()
  })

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
    expect(meta.openGraph?.images).toEqual(["/series/opengraph-image"])
    expect(meta.twitter?.images).toEqual(["/series/opengraph-image"])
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

  it("builds guide title, description, and canonical URL without Editorial suffix", () => {
    const meta = buildWikiMetadata({
      slug: "lfcs-guide-storage",
      title: "LFCS Study Guide: Storage (20%)",
      type: "guide",
    })

    expect(meta.title).toBe("LFCS Study Guide: Storage (20%)")
    expect(meta.description).toContain("reference guide")
    expect(meta.alternates?.canonical).toBe("/wiki/lfcs-guide-storage")
    expect(meta.openGraph?.title).toBe(
      "LFCS Study Guide: Storage (20%) | easyshell",
    )
  })

  it("produces unique, concise meta descriptions per editorial from problem metadata (<= 160 chars)", () => {
    const nginxMeta = buildWikiMetadata({
      slug: "sre-nginx-502-bad-upstream",
      title: "Nginx 502 Bad Upstream",
      type: "editorial",
      description:
        "Debug an Nginx `502 Bad Gateway` by fixing the upstream port in `/etc/nginx/sites-available/checkout`.",
      difficulty: "medium",
      tags: ["nginx", "http", "troubleshooting"],
      series: ["SRE Incident Response"],
    })
    const grepMeta = buildWikiMetadata({
      slug: "grep-version",
      title: "Grep Version",
      type: "editorial",
      description:
        "Locate `__about__.py` and extract the semantic version string using `grep`.",
      difficulty: "easy",
      tags: ["grep", "find"],
      series: ["Shell Basics"],
    })

    expect(nginxMeta.description).not.toBe(grepMeta.description)
    expect(nginxMeta.description).toContain("502 Bad Gateway")
    expect(nginxMeta.description).toContain("easyshell")
    expect((nginxMeta.description ?? "").length).toBeLessThanOrEqual(160)
    expect(grepMeta.description).toContain("__about__.py")
    expect((grepMeta.description ?? "").length).toBeLessThanOrEqual(160)
    expect(nginxMeta.keywords).toEqual([
      "nginx",
      "http",
      "troubleshooting",
      "SRE Incident Response",
    ])
  })

  it("extracts clean markdown excerpts for study guide descriptions", () => {
    const excerpt = extractMarkdownExcerpt(
      "## Exam Overview\n\n**Storage** accounts for **20%** of the LFCS exam with `/etc/fstab`.\n\n```bash\ndf -h\n```",
    )
    expect(excerpt).toBe(
      "Storage accounts for 20% of the LFCS exam with /etc/fstab.",
    )

    const guideMeta = buildWikiMetadata({
      slug: "lfcs-guide-storage",
      title: "LFCS Study Guide: Storage (20%)",
      type: "guide",
      bodyExcerpt: excerpt,
    })
    expect(guideMeta.description).toContain("Storage accounts for 20%")
    expect((guideMeta.description ?? "").length).toBeLessThanOrEqual(160)
  })

  it("bounds fallback meta descriptions to <= 160 chars even for very long titles", () => {
    const longTitle =
      "Comprehensive Linux System Administration Troubleshooting Walkthrough for Distributed Multi-Node Reverse Proxies and Kernel Networking"
    const editorialFallback = buildWikiMetadata({
      slug: "long-editorial",
      title: longTitle,
      type: "editorial",
    })
    const guideFallback = buildWikiMetadata({
      slug: "long-guide",
      title: longTitle,
      type: "guide",
    })

    expect((editorialFallback.description ?? "").length).toBeLessThanOrEqual(
      160,
    )
    expect((guideFallback.description ?? "").length).toBeLessThanOrEqual(160)
  })

  it("returns noindex metadata for missing wiki pages", () => {
    const meta = buildWikiMetadata(null)
    expect(meta.title).toBe("Wiki Page Not Found")
    expect(meta.robots).toEqual({ index: false, follow: false })
  })
})

describe("buildWikiTechArticleJsonLd & serializeJsonLd", () => {
  it("builds valid TechArticle JSON-LD with canonical URL, author/publisher, about topics, and proficiencyLevel", () => {
    const jsonLd = buildWikiTechArticleJsonLd({
      slug: "sre-nginx-502-bad-upstream",
      title: "Nginx 502 Bad Upstream",
      description: "Fix Nginx 502 Bad Gateway in a live Linux sandbox.",
      type: "editorial",
      dateModified: new Date("2026-12-17T00:00:00.000Z"),
      tags: ["nginx", "troubleshooting"],
      series: ["SRE Incidents"],
      difficulty: "hard",
    })

    expect(jsonLd).toMatchObject({
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "Nginx 502 Bad Upstream Editorial",
      description: "Fix Nginx 502 Bad Gateway in a live Linux sandbox.",
      dateModified: "2026-12-17T00:00:00.000Z",
      url: "https://easyshell.sh/wiki/sre-nginx-502-bad-upstream",
      proficiencyLevel: "Advanced",
      author: {
        "@type": "Organization",
        name: "easyshell",
        url: "https://easyshell.sh",
      },
      publisher: {
        "@type": "Organization",
        name: "easyshell",
        url: "https://easyshell.sh",
      },
    })
    expect(jsonLd.about).toEqual([
      { "@type": "Thing", name: "SRE Incidents" },
      { "@type": "Thing", name: "nginx" },
      { "@type": "Thing", name: "troubleshooting" },
    ])
  })

  it("escapes </script> and HTML-sensitive characters in serializeJsonLd while remaining valid JSON", () => {
    const raw = serializeJsonLd({
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "Test </script><script>alert('xss')</script> & line\u2028break",
    })

    expect(raw).not.toContain("</script>")
    expect(raw).not.toContain("<script>")
    expect(raw).toContain("\\u003c/script\\u003e")
    expect(raw).toContain("\\u0026")
    expect(raw).toContain("\\u2028")
    expect(JSON.parse(raw)).toEqual({
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "Test </script><script>alert('xss')</script> & line\u2028break",
    })
  })
})

describe("buildTracksCatalogMetadata & buildTrackMetadata", () => {
  it("builds catalog metadata with canonical /tracks URL", () => {
    const meta = buildTracksCatalogMetadata()
    expect(meta.title).toBe("Certification Tracks")
    expect(meta.alternates?.canonical).toBe("/tracks")
    expect(meta.openGraph?.title).toBe("Certification Tracks | easyshell")
  })

  it("builds track detail metadata with exam facts and canonical URL", () => {
    const meta = buildTrackMetadata({
      slug: "lfcs",
      code: "LFCS",
      title: "Linux Foundation Certified System Administrator",
      shortTitle: "LFCS Certification Track",
      description: "Hands-on prep mapped to official LFCS domains.",
      exam: {
        duration: "2 hours",
        passingScoreLabel: "67% passing score",
        domainCountLabel: "5 official domains",
      },
    })

    expect(meta.title).toBe(
      "LFCS — Linux Foundation Certified System Administrator",
    )
    expect(meta.description).toContain("2 hours")
    expect(meta.description).toContain("67% passing score")
    expect(meta.alternates?.canonical).toBe("/tracks/lfcs")
    expect(meta.openGraph?.title).toBe("LFCS Certification Track | easyshell")
    expect(meta.openGraph?.images).toBeUndefined()
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "LFCS Certification Track | easyshell",
    })
    expect(meta.twitter?.images).toBeUndefined()
  })

  it("returns noindex metadata for missing tracks", () => {
    const meta = buildTrackMetadata(null)
    expect(meta.title).toBe("Certification Track Not Found")
    expect(meta.robots).toEqual({ index: false, follow: false })
  })
})

describe("buildExamsCatalogMetadata & buildDailyMetadata", () => {
  it("builds /exams metadata with summary_large_image and no hardcoded root OG image override", () => {
    const meta = buildExamsCatalogMetadata()

    expect(meta.title).toBe("LFCS & CKAD Timed Mock Exams")
    expect(meta.description).toContain("LFCS & CKAD mock exams")
    expect(meta.alternates?.canonical).toBe("/exams")
    expect(meta.openGraph?.title).toBe(
      "LFCS & CKAD Timed Mock Exams | easyshell",
    )
    expect(meta.openGraph?.url).toBe("/exams")
    expect(meta.openGraph?.images).toBeUndefined()
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "LFCS & CKAD Timed Mock Exams | easyshell",
    })
    expect(meta.twitter?.images).toBeUndefined()
  })

  it("builds /daily metadata with summary_large_image and no hardcoded root OG image override", () => {
    const meta = buildDailyMetadata()

    expect(meta.title).toBe("Daily Linux Challenge")
    expect(meta.description).toContain("daily streak")
    expect(meta.alternates?.canonical).toBe("/daily")
    expect(meta.openGraph?.title).toBe("Daily Linux Challenge | easyshell")
    expect(meta.openGraph?.url).toBe("/daily")
    expect(meta.openGraph?.images).toBeUndefined()
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Daily Linux Challenge | easyshell",
    })
    expect(meta.twitter?.images).toBeUndefined()
  })
})
