import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState, pushMock, recordHintRevealMock, trackEventMock } = vi.hoisted(
  () => ({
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
    recordHintRevealMock: vi.fn(),
    trackEventMock: vi.fn(),
  }),
)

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

vi.mock("@/lib/server/actions/record-hint-reveal", () => ({
  recordHintReveal: recordHintRevealMock,
}))

// ── Import the SUTs after mocks are registered ───────────────────────────────

const { EditorialConfirmTrigger } =
  await import("@/components/editorial-confirm-dialog")
const { EditorialBanner } =
  await import("@/app/problems/[problemSlug]/_components/problem/editorial-banner")
const { HintsAccordion } =
  await import("@/app/problems/[problemSlug]/_components/problem/hints-accordion")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("EditorialConfirmTrigger", () => {
  it("renders a dialog-gated button instead of a direct link when unsolved", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        EditorialConfirmTrigger,
        {
          slug: "grep-logs",
          title: "Grep Logs",
          isSolved: false,
          className: "editorial-btn",
        },
        "Editorial",
      ),
    )

    expect(html).toContain("<button")
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).not.toContain('href="/wiki/grep-logs"')
  })

  it("renders a direct link with zero confirmation friction when already solved", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        EditorialConfirmTrigger,
        {
          slug: "grep-logs",
          title: "Grep Logs",
          isSolved: true,
          className: "editorial-btn",
        },
        "Editorial",
      ),
    )

    expect(html).toContain('<a href="/wiki/grep-logs"')
    expect(html).not.toContain('aria-haspopup="dialog"')
  })
})

describe("EditorialBanner", () => {
  it("renders a confirmation-gated trigger with spoiler notice when unsolved", () => {
    const html = renderToStaticMarkup(
      React.createElement(EditorialBanner, {
        slug: "grep-logs",
        title: "Grep Logs",
        isSolved: false,
      }),
    )

    expect(html).toContain("Full Solution · Spoilers")
    expect(html).toContain("View Editorial")
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).not.toContain('href="/wiki/grep-logs"')
  })

  it("renders a direct editorial link and Solved badge when already solved", () => {
    const html = renderToStaticMarkup(
      React.createElement(EditorialBanner, {
        slug: "grep-logs",
        title: "Grep Logs",
        isSolved: true,
      }),
    )

    expect(html).toContain("Solved")
    expect(html).toContain("Read Grep Logs Editorial")
    expect(html).toContain('href="/wiki/grep-logs"')
    expect(html).not.toContain('aria-haspopup="dialog"')
  })
})

describe("HintsAccordion", () => {
  const sampleHints = [
    {
      hint: 1,
      node: React.createElement("p", null, "SECRET HINT ONE CONTENT"),
    },
    {
      hint: 2,
      node: React.createElement("p", null, "SECRET HINT TWO CONTENT"),
    },
  ]

  it("locks unrevealed hints, omits spoiler DOM content, and flags confirmation", () => {
    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 10,
        problemSlug: "grep-logs",
        hints: sampleHints,
        initialRevealedHints: [],
        isAuthenticated: true,
        isSolved: false,
      }),
    )

    expect(html).toContain("No hints used yet")
    expect(html).toContain("Confirmation required before revealing")
    expect(html).toContain("Hint #1")
    expect(html).toContain("Hint #2")
    expect(html).toContain("Locked")
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).not.toContain("SECRET HINT ONE CONTENT")
    expect(html).not.toContain("SECRET HINT TWO CONTENT")
    expect(recordHintRevealMock).not.toHaveBeenCalled()
  })

  it("marks already-revealed hints as Viewed without dialog gating while keeping unrevealed hints locked", () => {
    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 10,
        problemSlug: "grep-logs",
        hints: sampleHints,
        initialRevealedHints: [1],
        isAuthenticated: true,
        isSolved: false,
      }),
    )

    expect(html).toContain("1 of 2 hints viewed")
    expect(html).toContain("Viewed hints toggle with one click")
    expect(html).toContain("Viewed")
    expect(html).toContain("Locked")
    expect(html).not.toContain("SECRET HINT TWO CONTENT")
    expect(recordHintRevealMock).not.toHaveBeenCalled()
  })
})
