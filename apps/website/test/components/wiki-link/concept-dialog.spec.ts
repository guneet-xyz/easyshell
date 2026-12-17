import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUTs ───────────────────────

const {
  envState,
  pushMock,
  trackEventMock,
  getWikiConceptMock,
  getWikiMetadataMock,
  getWikiPagesMock,
} = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  pushMock: vi.fn(),
  trackEventMock: vi.fn(),
  getWikiConceptMock: vi.fn(),
  getWikiMetadataMock: vi.fn(),
  getWikiPagesMock: vi.fn(),
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}))

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => React.createElement("a", { href, ...rest }, children),
}))

vi.mock("@/lib/client/telemetry", () => ({
  trackEvent: trackEventMock,
}))

vi.mock("@/lib/server/actions/get-wiki-concept", () => ({
  getWikiConcept: getWikiConceptMock,
}))

vi.mock("@/lib/server/actions/get-wiki-metadata", () => ({
  getWikiMetadata: getWikiMetadataMock,
}))

vi.mock("@/lib/server/wiki", () => ({
  getWikiPages: getWikiPagesMock,
}))

// ── Import the SUTs after mocks are registered ───────────────────────────────

const {
  ConceptDialogTrigger,
  ConceptLink,
  clearWikiConceptCache,
  getCachedWikiConcept,
  loadWikiConcept,
} = await import("@/components/wiki-link/concept-dialog")
const { WikiLinkBase } = await import("@/components/wiki-link")
const { ProblemRelatedWiki, WikiPageCard } =
  await import("@/app/problems/[problemSlug]/_components/problem/wiki")

beforeEach(() => {
  vi.clearAllMocks()
  clearWikiConceptCache()
})

describe("ConceptDialogTrigger & ConceptLink SSR rendering", () => {
  it("renders an accessible dialog trigger button with aria-haspopup='dialog' and no navigation link", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        ConceptDialogTrigger,
        {
          slug: "lfcs-guide-essential-commands",
          title: "LFCS Study Guide: Essential Commands",
          kind: "guide",
          className: "guide-trigger",
        },
        "Essential Commands Guide",
      ),
    )

    expect(html).toContain("<button")
    expect(html).toContain('type="button"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain("Essential Commands Guide")
    expect(html).not.toContain('href="/wiki/lfcs-guide-essential-commands"')
  })

  it("renders curated ConceptLink pills as dialog triggers and falls back gracefully on unknown slugs", () => {
    const validHtml = renderToStaticMarkup(
      React.createElement(ConceptLink, { slug: "redirecting-output" }),
    )
    expect(validHtml).toContain("<button")
    expect(validHtml).toContain('aria-haspopup="dialog"')
    expect(validHtml).toContain("Redirecting Output")

    const unknownHtml = renderToStaticMarkup(
      React.createElement(ConceptLink, { slug: "unknown-concept-xyz" }),
    )
    expect(unknownHtml).toContain("<code")
    expect(unknownHtml).toContain("unknown-concept-xyz")
    expect(unknownHtml).not.toContain('aria-haspopup="dialog"')
  })
})

describe("WikiLinkBase inline dialog vs editorial link separation", () => {
  it("opens non-editorial study guides and curated concepts via ConceptDialogTrigger instead of navigating away", () => {
    const guideHtml = renderToStaticMarkup(
      React.createElement(WikiLinkBase, {
        slug: "lfcs-guide-networking",
        metadata: {
          title: "LFCS Study Guide: Networking (25%)",
          type: "guide",
          lastEdited: new Date("2026-11-10T00:00:00Z"),
        },
      }),
    )

    expect(guideHtml).toContain("<button")
    expect(guideHtml).toContain('aria-haspopup="dialog"')
    expect(guideHtml).toContain("GUIDE")
    expect(guideHtml).toContain("lfcs-guide-networking")
    expect(guideHtml).not.toContain('href="/wiki/lfcs-guide-networking"')

    const conceptHtml = renderToStaticMarkup(
      React.createElement(WikiLinkBase, {
        slug: "chaining",
        metadata: null,
      }),
    )

    expect(conceptHtml).toContain("<button")
    expect(conceptHtml).toContain('aria-haspopup="dialog"')
    expect(conceptHtml).toContain("CONCEPT")
    expect(conceptHtml).toContain("Command Chaining")
  })

  it("never opens editorial wiki links in ConceptDialog", () => {
    const editorialHtml = renderToStaticMarkup(
      React.createElement(WikiLinkBase, {
        slug: "grep-version",
        metadata: {
          title: "Grep Version",
          type: "editorial",
          lastEdited: new Date("2026-11-10T00:00:00Z"),
        },
      }),
    )

    expect(editorialHtml).toContain('<a href="/problems/grep-version"')
    expect(editorialHtml).not.toContain('aria-haspopup="dialog"')
    expect(editorialHtml).toContain("WIKI")
  })
})

describe("ProblemRelatedWiki & WikiPageCard (#514 spoiler preservation)", () => {
  it("keeps unsolved editorial cards gated behind EditorialConfirmTrigger (no direct /wiki link)", () => {
    const html = renderToStaticMarkup(
      React.createElement(WikiPageCard, {
        page: {
          slug: "grep-logs",
          title: "Grep Logs",
          type: "editorial",
          lastEdited: new Date("2026-11-01T00:00:00Z"),
        },
        isSolved: false,
      }),
    )

    expect(html).toContain("<button")
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain("SPOILERS")
    expect(html).toContain("EDITORIAL")
    expect(html).not.toContain('href="/wiki/grep-logs"')
  })

  it("preserves direct editorial navigation once solved while wiring study guides to inline ConceptDialogTrigger", () => {
    const solvedEditorialHtml = renderToStaticMarkup(
      React.createElement(WikiPageCard, {
        page: {
          slug: "grep-logs",
          title: "Grep Logs",
          type: "editorial",
          lastEdited: new Date("2026-11-01T00:00:00Z"),
        },
        isSolved: true,
      }),
    )

    expect(solvedEditorialHtml).toContain('<a href="/wiki/grep-logs"')
    expect(solvedEditorialHtml).not.toContain('aria-haspopup="dialog"')

    const guideCardHtml = renderToStaticMarkup(
      React.createElement(WikiPageCard, {
        page: {
          slug: "lfcs-guide-essential-commands",
          title: "LFCS Study Guide: Essential Commands (20%)",
          type: "guide",
          lastEdited: new Date("2026-11-01T00:00:00Z"),
        },
        isSolved: false,
      }),
    )

    expect(guideCardHtml).toContain("<button")
    expect(guideCardHtml).toContain('aria-haspopup="dialog"')
    expect(guideCardHtml).toContain("STUDY GUIDE")
    expect(guideCardHtml).not.toContain(
      'href="/wiki/lfcs-guide-essential-commands"',
    )
  })

  it("renders related study guide and the 3 quick concept chips in ProblemRelatedWiki without duplicating the editorial card", async () => {
    getWikiPagesMock.mockResolvedValueOnce([
      {
        slug: "say-hello",
        title: "Say Hello to the Shell",
        type: "editorial",
        lastEdited: new Date("2026-11-01T00:00:00Z"),
      },
      {
        slug: "lfcs-guide-essential-commands",
        title: "LFCS Study Guide: Essential Commands (20%)",
        type: "guide",
        lastEdited: new Date("2026-11-10T00:00:00Z"),
      },
    ])

    const element = await ProblemRelatedWiki({
      slug: "say-hello",
      isSolved: false,
    })
    const html = renderToStaticMarkup(element)

    // Duplicate editorial card is removed from Description (now lives in the dedicated Editorial tab)
    expect(html).not.toContain("Say Hello to the Shell")
    expect(html).not.toContain('href="/wiki/say-hello"')
    expect(html).toContain("LFCS Study Guide: Essential Commands (20%)")
    expect(html).not.toContain('href="/wiki/lfcs-guide-essential-commands"')
    expect(html).toContain("Quick Concept Guides")
    expect(html).toContain("Command Substitution")
    expect(html).toContain("Command Chaining")
    expect(html).toContain("Redirecting Output")
  })
})

describe("loadWikiConcept in-memory caching", () => {
  it("happy path: caches fetched concepts per slug so reopening avoids duplicate Server Action calls", async () => {
    const sampleResult = {
      slug: "command-substitution",
      title: "Command Substitution",
      kind: "concept" as const,
      summary: "Capture stdout with $(...)",
      category: "Shell Basics",
      fullGuideHref: "/wiki/lfcs-guide-essential-commands",
      serialized: { compiledSource: "compiled", scope: {}, frontmatter: {} },
    }
    getWikiConceptMock.mockResolvedValueOnce(sampleResult)

    const first = await loadWikiConcept("command-substitution")
    const second = await loadWikiConcept("command-substitution")

    expect(first).toEqual(sampleResult)
    expect(second).toEqual(sampleResult)
    expect(getWikiConceptMock).toHaveBeenCalledTimes(1)
    expect(getCachedWikiConcept("command-substitution")).toEqual(sampleResult)
  })

  it("failure path: does not cache null or rejected fetches so retry works cleanly", async () => {
    getWikiConceptMock.mockResolvedValueOnce(null)
    expect(await loadWikiConcept("say-hello")).toBeNull()
    expect(getCachedWikiConcept("say-hello")).toBeUndefined()

    getWikiConceptMock.mockRejectedValueOnce(new Error("Network failure"))
    await expect(loadWikiConcept("chaining")).rejects.toThrow("Network failure")
    expect(getCachedWikiConcept("chaining")).toBeUndefined()
  })
})
