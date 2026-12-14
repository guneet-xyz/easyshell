import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState, getProblemMetadataMock } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  getProblemMetadataMock: vi.fn(),
}))

vi.mock("@/env", () => ({ env: envState }))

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

vi.mock("@/lib/server/problems", () => ({
  getProblemMetadata: getProblemMetadataMock,
}))

// ── Import the SUTs after mocks are registered ───────────────────────────────

const { Spoiler, formatSpoilerLabel, getHideAriaLabel, toggleSpoilerState } =
  await import("@/components/spoiler")
const { ProblemAbout } =
  await import("@/app/problems/[problemSlug]/_components/problem/about")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("Spoiler helpers", () => {
  it("formats reveal labels with non-negative counts and omits invalid counts", () => {
    expect(formatSpoilerLabel("Show tags", 3)).toBe("Show tags (3)")
    expect(formatSpoilerLabel("Show tags", 0)).toBe("Show tags (0)")
    expect(formatSpoilerLabel("Show tags")).toBe("Show tags")
    expect(formatSpoilerLabel("Show tags", -1)).toBe("Show tags")
    expect(formatSpoilerLabel("Show tags", Number.NaN)).toBe("Show tags")
  })

  it("derives an accessible hide label from the reveal label", () => {
    expect(getHideAriaLabel("Show tags", "Hide")).toBe("Hide tags")
    expect(getHideAriaLabel("Spoiler", "Hide")).toBe("Hide")
  })

  it("toggles spoiler visibility state cleanly in both directions", () => {
    const revealed = toggleSpoilerState(false)
    expect(revealed).toBe(true)
    const reHidden = toggleSpoilerState(revealed)
    expect(reHidden).toBe(false)
  })
})

describe("Spoiler component", () => {
  const sampleChildren = React.createElement(
    React.Fragment,
    null,
    React.createElement("span", null, "regex"),
    React.createElement("span", null, "files"),
    React.createElement("span", null, "text-processing"),
  )

  it("renders a collapsed accessible button by default and omits spoiler text from DOM", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        Spoiler,
        {
          label: "Show tags",
          count: 3,
        },
        sampleChildren,
      ),
    )

    expect(html).toContain("<button")
    expect(html).toContain('type="button"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain("Show tags (3)")
    expect(html).toContain("<svg")
    expect(html).toContain("focus-visible:ring-2")
    expect(html).not.toContain("blur-sm")
    expect(html).not.toContain("regex")
    expect(html).not.toContain("files")
    expect(html).not.toContain("text-processing")
  })

  it("reveals children alongside a Hide toggle when expanded", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        Spoiler,
        {
          label: "Show tags",
          count: 3,
          defaultRevealed: true,
        },
        sampleChildren,
      ),
    )

    expect(html).toContain("regex")
    expect(html).toContain("files")
    expect(html).toContain("text-processing")
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('aria-label="Hide tags"')
    expect(html).toContain(">Hide<")
    expect(html).not.toContain("Show tags (3)")
    expect(html).not.toContain("blur-sm")
  })

  it("supports controlled revealed -> hidden state transitions and optional allowHide=false", () => {
    const hiddenHtml = renderToStaticMarkup(
      React.createElement(
        Spoiler,
        {
          label: "Show tags",
          count: 3,
          revealed: false,
        },
        sampleChildren,
      ),
    )
    expect(hiddenHtml).toContain('aria-expanded="false"')
    expect(hiddenHtml).not.toContain("regex")

    const revealedHtml = renderToStaticMarkup(
      React.createElement(
        Spoiler,
        {
          label: "Show tags",
          count: 3,
          revealed: true,
        },
        sampleChildren,
      ),
    )
    expect(revealedHtml).toContain('aria-expanded="true"')
    expect(revealedHtml).toContain("regex")
    expect(revealedHtml).toContain(">Hide<")

    const nonHideableHtml = renderToStaticMarkup(
      React.createElement(
        Spoiler,
        {
          label: "Show tags",
          count: 3,
          revealed: true,
          allowHide: false,
        },
        sampleChildren,
      ),
    )
    expect(nonHideableHtml).toContain("regex")
    expect(nonHideableHtml).not.toContain(">Hide<")
  })
})

describe("ProblemAbout tag spoiler behavior", () => {
  it("hides problem tags behind Show tags (N) when unsolved", async () => {
    getProblemMetadataMock.mockResolvedValue({
      tags: ["regex", "files", "text-processing"],
      series: [],
    })

    const element = await ProblemAbout({
      slug: "grep-version",
      isSolved: false,
    })
    const html = renderToStaticMarkup(element)

    expect(html).toContain("Tags")
    expect(html).toContain("Show tags (3)")
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain("regex")
    expect(html).not.toContain("text-processing")
    expect(html).not.toContain("blur-sm")
  })

  it("auto-reveals problem tags without click friction when already solved", async () => {
    getProblemMetadataMock.mockResolvedValue({
      tags: ["regex", "files", "text-processing"],
      series: [{ slug: "linux-basics", name: "Linux Basics" }],
    })

    const element = await ProblemAbout({
      slug: "grep-version",
      isSolved: true,
    })
    const html = renderToStaticMarkup(element)

    expect(html).toContain("Tags")
    expect(html).toContain("regex")
    expect(html).toContain("files")
    expect(html).toContain("text-processing")
    expect(html).toContain("Linux Basics")
    expect(html).toContain('aria-expanded="true"')
    expect(html).not.toContain("Show tags (3)")
  })

  it("failure/edge path: omits the Tags spoiler row when a problem has no tags", async () => {
    getProblemMetadataMock.mockResolvedValue({
      tags: [],
      series: [],
    })

    const element = await ProblemAbout({
      slug: "empty-tags-problem",
      isSolved: false,
    })
    const html = renderToStaticMarkup(element)

    expect(html).not.toContain("Show tags (0)")
    expect(html).not.toContain(">Tags<")
  })
})
