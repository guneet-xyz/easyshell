import fs from "node:fs"
import path from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUTs ───────────────────────

const { envState, searchParamsState, pathnameState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "https://easyshell.sh",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  searchParamsState: {
    current: new URLSearchParams(),
  },
  pathnameState: {
    current: "/browse",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    prefetch: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => pathnameState.current,
  useSearchParams: () => searchParamsState.current,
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

vi.mock("@/components/report-bug-button", () => ({
  ReportBugButton: () =>
    React.createElement("button", { type: "button" }, "Report bug"),
}))

vi.mock("@/lib/server/auth", () => ({
  auth: vi.fn().mockResolvedValue(null),
}))

vi.mock("@/lib/server/daily-activity", () => ({
  getDailyChallengeForDate: vi.fn().mockResolvedValue({
    date: "2026-12-20",
    problem: {
      id: 42,
      slug: "say-hello",
      title: "Say Hello to the Shell",
      description: "Print Hello, World! to stdout.",
      difficulty: "easy",
    },
  }),
  getUserProblemDailySummary: vi.fn().mockResolvedValue(null),
  getUserStreak: vi.fn().mockResolvedValue(null),
}))

// ── Import SUTs AFTER mocks are registered ───────────────────────────────────

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { Footer } = await import("@/components/footer")
const { Problems } = await import("@/components/problems")
const { ProblemList } = await import("@/app/browse/_components/problems")
const DailyPage = (await import("@/app/daily/page")).default
const { getAllTracks } = await import("@/lib/tracks")
const { groupStudyGuidesByTrack } = await import("@/lib/wiki-guides")

const SRC_ROOT = path.resolve(process.cwd(), "src")

beforeEach(() => {
  vi.clearAllMocks()
  searchParamsState.current = new URLSearchParams()
  pathnameState.current = "/browse"
})

describe("/daily primary emerald CTA & clickable title", () => {
  it("renders emerald Solve Today's Challenge button to the left of Editorial and links the challenge title", async () => {
    const element = await DailyPage()
    const html = renderToStaticMarkup(
      React.createElement(TooltipProvider, null, element),
    )

    const solveIdx = html.indexOf("Solve Today&#x27;s Challenge")
    const editorialIdx = html.indexOf(">Editorial<")
    expect(solveIdx).toBeGreaterThan(-1)
    expect(editorialIdx).toBeGreaterThan(solveIdx)
    expect(html).toContain("bg-emerald-700")
    expect(html).toContain('href="/problems/say-hello"')
    expect(html).toMatch(
      /<h2[^>]*><a[^>]*href="\/problems\/say-hello"[^>]*>Say Hello to the Shell<\/a><\/h2>/,
    )
  })
})

describe("/browse layout order, single search clear icon, and mobile table hygiene", () => {
  it("renders ProblemList above Daily/Starter/UpNext promos in /browse/page.tsx", () => {
    const browsePageSource = fs.readFileSync(
      path.join(SRC_ROOT, "app/browse/page.tsx"),
      "utf8",
    )

    const problemListIdx = browsePageSource.indexOf("<ProblemList")
    const dailyIdx = browsePageSource.indexOf("<DailyChallengeCard")
    const starterIdx = browsePageSource.indexOf("<StarterHub")
    const upNextIdx = browsePageSource.indexOf("<UpNextStrip")

    expect(problemListIdx).toBeGreaterThan(-1)
    expect(dailyIdx).toBeGreaterThan(problemListIdx)
    expect(starterIdx).toBeGreaterThan(problemListIdx)
    expect(upNextIdx).toBeGreaterThan(problemListIdx)
  })

  it("uses type=text with role=searchbox so WebKit never renders a duplicate native clear button", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        TooltipProvider,
        null,
        React.createElement(ProblemList, {
          problems: [
            {
              id: 1,
              slug: "say-hello",
              title: "Say Hello to the Shell",
              description: "Greet the shell.",
              difficulty: "easy",
              tags: ["shell-basics"],
              runtime: "alpine-shell",
              grading_mode: "script",
              seriesSlugs: ["shell-basics"],
              seriesNames: ["Shell Basics"],
              trackSlugs: ["lfcs"],
            },
          ],
          tags: ["shell-basics"],
          hasSession: false,
        }),
      ),
    )

    expect(html).toContain('role="searchbox"')
    expect(html).toContain('type="text"')
    expect(html).not.toContain('type="search"')
    expect(html).toContain("[&amp;::-webkit-search-cancel-button]:hidden")
  })

  it("hides anonymous Status column on < sm mobile and places runtime/track pills consistently below title", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        TooltipProvider,
        null,
        React.createElement(Problems, {
          hasSession: false,
          problems: [
            {
              id: 170,
              slug: "ckad-pod-probe",
              title: "Configure a Liveness Probe",
              description: "Add an HTTP liveness probe.",
              difficulty: "medium",
              tags: ["kubernetes"],
              runtime: "k8s-cluster",
              grading_mode: "live_verify",
              seriesSlugs: ["ckad-labs"],
              seriesNames: ["CKAD Labs"],
              trackSlugs: ["ckad"],
            },
          ],
        }),
      ),
    )

    expect(html).toContain("hidden sm:block")
    expect(html).toContain("hidden sm:flex")
    expect(html).toContain("K8s VM")
    expect(html).toContain("CKAD")
  })
})

describe("Footer global navigation", () => {
  it("includes the Exams link alongside Browse, Series, Tracks, and Wiki", () => {
    const html = renderToStaticMarkup(React.createElement(Footer))

    expect(html).toContain('href="/browse"')
    expect(html).toContain('href="/series"')
    expect(html).toContain('href="/tracks"')
    expect(html).toContain('href="/exams"')
    expect(html).toContain(">Exams<")
    expect(html).toContain('href="/wiki"')
  })
})

describe("/wiki grouped LFCS & CKAD Study Guides", () => {
  it("groups the 10 official study guides into LFCS Study Guides (5) and CKAD Study Guides (5)", () => {
    const tracks = getAllTracks()
    const now = new Date("2026-12-20T00:00:00Z")
    const guidePages = tracks.flatMap((track) =>
      track.domains
        .filter((d) => Boolean(d.studyGuideSlug))
        .map((d) => ({
          slug: d.studyGuideSlug!,
          title: `${track.code}: ${d.name}`,
          type: "guide" as const,
          lastEdited: now,
        })),
    )

    const groups = groupStudyGuidesByTrack(
      guidePages,
      tracks,
      new Set(["say-hello"]),
    )

    expect(groups).toHaveLength(2)
    expect(groups[0]?.heading).toBe("LFCS Study Guides")
    expect(groups[0]?.trackSlug).toBe("lfcs")
    expect(groups[0]?.guides).toHaveLength(5)
    expect(groups[1]?.heading).toBe("CKAD Study Guides")
    expect(groups[1]?.trackSlug).toBe("ckad")
    expect(groups[1]?.guides).toHaveLength(5)
  })
})

describe("Responsive & layout guardrails on /, /tracks, /series, and problem workspace", () => {
  it("keeps ProblemHeading inside the scroll container and uses compact mobile #id badge", () => {
    const problemIndexSource = fs.readFileSync(
      path.join(
        SRC_ROOT,
        "app/problems/[problemSlug]/_components/problem/index.tsx",
      ),
      "utf8",
    )
    const headingSource = fs.readFileSync(
      path.join(
        SRC_ROOT,
        "app/problems/[problemSlug]/_components/problem/heading.tsx",
      ),
      "utf8",
    )

    expect(problemIndexSource).toContain(
      'data-testid="problem-description-scroll"',
    )
    expect(problemIndexSource.indexOf("<ProblemHeading")).toBeGreaterThan(
      problemIndexSource.indexOf('data-testid="problem-description-scroll"'),
    )
    expect(headingSource).toContain("sm:hidden")
    expect(headingSource).not.toContain("text-6xl")
  })

  it("prevents mobile hero clipping on /tracks/[slug], /series/[slug], and /", () => {
    const trackPageSource = fs.readFileSync(
      path.join(SRC_ROOT, "app/tracks/[slug]/page.tsx"),
      "utf8",
    )
    const seriesPageSource = fs.readFileSync(
      path.join(SRC_ROOT, "app/series/[slug]/page.tsx"),
      "utf8",
    )
    const homePageSource = fs.readFileSync(
      path.join(SRC_ROOT, "app/page.tsx"),
      "utf8",
    )

    expect(trackPageSource).toContain("min-w-0 lg:col-span-8")
    expect(trackPageSource).toContain("lg:col-span-4")
    expect(trackPageSource).toContain("line-clamp-2")

    expect(seriesPageSource).toContain("min-w-0 lg:col-span-8")
    expect(seriesPageSource).toContain("lg:col-span-4")

    expect(homePageSource).toContain("VMs &amp; Containers")
    expect(homePageSource).toContain("line-clamp-3")
    expect(homePageSource).toContain("grid-cols-2 gap-4")
    expect(homePageSource).toContain("sm:grid-cols-3")
  })
})
