import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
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

const { FirstTryBadge } = await import("@/components/first-try-badge")
const { Problems } = await import("@/components/problems")
const { TooltipProvider } = await import("@/components/ui/tooltip")
const { SeriesBadgesCard } =
  await import("@/app/profile/[username]/_components/series-badges-card")
const { computeFirstTryAchievements } = await import("@/lib/series-badges")

describe("FirstTryBadge", () => {
  it("renders accessible high-contrast amber badge in xs and sm sizes", () => {
    const xsHtml = renderToStaticMarkup(React.createElement(FirstTryBadge))
    expect(xsHtml).toContain('data-testid="first-try-badge"')
    expect(xsHtml).toContain('title="Solved on first try"')
    expect(xsHtml).toContain('aria-label="Solved on first try"')
    expect(xsHtml).toContain("text-amber-800")
    expect(xsHtml).toContain("dark:text-amber-300")
    expect(xsHtml).toContain('aria-hidden="true"')
    expect(xsHtml).toContain("First Try")
    expect(xsHtml).toContain("text-[10px]")

    const smHtml = renderToStaticMarkup(
      React.createElement(FirstTryBadge, {
        size: "sm",
        label: "First Try!",
      }),
    )
    expect(smHtml).toContain("First Try!")
    expect(smHtml).toContain("text-xs")
    expect(smHtml).toContain("size-3")
  })

  it("appears on /browse problem rows only when solved AND firstTry", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        TooltipProvider,
        null,
        React.createElement(Problems, {
          problems: [
            {
              id: 1,
              slug: "say-hello",
              title: "Say Hello",
              description: "Echo hello",
              difficulty: "easy",
              tags: ["echo"],
              runtime: "alpine-shell",
              grading_mode: "script",
              status: "solved",
              firstTry: true,
            },
            {
              id: 2,
              slug: "cat-out-loud",
              title: "Cat Out Loud",
              description: "Cat file",
              difficulty: "easy",
              tags: ["cat"],
              runtime: "alpine-shell",
              grading_mode: "script",
              status: "solved",
              firstTry: false,
            },
            {
              id: 3,
              slug: "grep-version",
              title: "Grep Version",
              description: "Find version",
              difficulty: "medium",
              tags: ["grep"],
              runtime: "alpine-shell",
              grading_mode: "script",
              status: "attempted",
              firstTry: true,
            },
          ],
        }),
      ),
    )

    const badgeMatches = html.match(/data-testid="first-try-badge"/g) ?? []
    expect(badgeMatches).toHaveLength(1)
  })
})

describe("SeriesBadgesCard First Try Achievements subsection", () => {
  it("renders earned, in-progress with progress bar, and locked First Try achievement cards", () => {
    const firstTryAchievements = computeFirstTryAchievements(7)

    const html = renderToStaticMarkup(
      React.createElement(SeriesBadgesCard, {
        badgesSummary: {
          badges: [],
          earnedCount: 0,
          inProgressCount: 0,
          lockedCount: 0,
          totalCount: 0,
        },
        firstTryAchievements,
        isOwnProfile: true,
      }),
    )

    expect(html).toContain('id="first-try-achievements"')
    expect(html).toContain("First Try Achievements")
    expect(html).toContain("1 / 4 earned")
    expect(html).toContain("7 first-try solves")
    expect(html).toContain('data-testid="first-try-achievement-first-try-1"')
    expect(html).toContain('data-status="earned"')
    expect(html).toContain('data-testid="first-try-achievement-first-try-10"')
    expect(html).toContain('data-status="in_progress"')
    expect(html).toContain("7/10 first-try solves")
    expect(html).toContain("3 left")
    expect(html).toContain('data-testid="first-try-achievement-first-try-25"')
    expect(html).toContain('data-testid="first-try-achievement-first-try-50"')
    expect(html).toContain('data-status="locked"')
    expect(html).toContain("First Shot")
    expect(html).toContain("Sharp Shooter")
    expect(html).toContain("One-Shot Specialist")
    expect(html).toContain("Flawless Operator")
  })
})
