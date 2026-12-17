import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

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

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { ProblemLinkBase } = await import("@/components/problem-link")

function renderProblemLink(
  props: React.ComponentProps<typeof ProblemLinkBase>,
): string {
  return renderToStaticMarkup(
    React.createElement(
      TooltipProvider,
      null,
      React.createElement(ProblemLinkBase, props),
    ),
  )
}

describe("ProblemLinkBase difficulty badge styling", () => {
  it("renders crisp light & dark emerald styles for easy problems", () => {
    const html = renderProblemLink({
      slug: "say-hello",
      difficulty: "easy",
      status: "solved",
    })

    expect(html).toContain('href="/problems/say-hello"')
    expect(html).toContain("say-hello")
    expect(html).toContain("bg-emerald-50")
    expect(html).toContain("dark:bg-emerald-950/60")
    expect(html).toContain("text-emerald-800")
    expect(html).toContain("dark:text-emerald-300")
  })

  it("renders crisp light & dark amber styles for medium problems", () => {
    const html = renderProblemLink({
      slug: "grep-version",
      difficulty: "medium",
      status: "attempted",
    })

    expect(html).toContain('href="/problems/grep-version"')
    expect(html).toContain("bg-amber-50")
    expect(html).toContain("dark:bg-amber-950/60")
    expect(html).toContain("text-amber-800")
    expect(html).toContain("dark:text-amber-300")
  })

  it("renders crisp light & dark rose styles for hard problems", () => {
    const html = renderProblemLink({
      slug: "sre-nginx-502-bad-upstream",
      difficulty: "hard",
    })

    expect(html).toContain('href="/problems/sre-nginx-502-bad-upstream"')
    expect(html).toContain("bg-rose-50")
    expect(html).toContain("dark:bg-rose-950/60")
    expect(html).toContain("text-rose-800")
    expect(html).toContain("dark:text-rose-300")
  })

  it("falls back to accessible neutral styling when difficulty is omitted", () => {
    const html = renderProblemLink({
      slug: "mystery-lab",
    })

    expect(html).toContain('href="/problems/mystery-lab"')
    expect(html).toContain("bg-neutral-100")
    expect(html).toContain("dark:bg-neutral-800")
  })
})
