import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUTs ───────────────────────

const { searchParamsState } = vi.hoisted(() => ({
  searchParamsState: {
    current: new URLSearchParams(),
  },
}))

vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("next/navigation", () => ({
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

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { ProblemHeadingStatus } =
  await import("@/app/problems/[problemSlug]/_components/problem/heading-status")
const { ProblemNavBar, ProblemNavDrawerPanel } =
  await import("@/app/problems/[problemSlug]/_components/problem/nav-bar")
const { LiveVerifyResults } =
  await import("@/app/problems/[problemSlug]/_components/submissions/live-verify-results")
const {
  applyDrawerStatusesBySlug,
  buildProblemNavDrawer,
  resolveProblemNavigation,
  summarizeDrawerProgress,
} = await import("@/lib/problem-navigation")
const {
  getProblemFirstTryOverridesSnapshot,
  getProblemStatusOverridesSnapshot,
  mergeProblemFirstTry,
  mergeProblemStatus,
  notifyProblemStatusChange,
  resetProblemStatusSyncForTest,
} = await import("@/lib/client/problem-status-sync")

function renderWithTooltip(element: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(TooltipProvider, null, element),
  )
}

const PROBLEMS = [
  { id: 1, slug: "say-hello", title: "Say Hello", difficulty: "easy" as const },
  {
    id: 2,
    slug: "cat-out-loud",
    title: "Cat Out Loud",
    difficulty: "easy" as const,
  },
  {
    id: 10,
    slug: "grep-version",
    title: "Grep Version",
    difficulty: "medium" as const,
  },
]

const SERIES = [
  {
    slug: "shell-basics",
    name: "Shell Basics",
    description: "Core shell commands",
    sections: [
      {
        title: "First Steps",
        description: "Basics",
        problems: ["say-hello", "cat-out-loud"],
      },
      {
        title: "Text Search",
        description: "Grep",
        problems: ["grep-version"],
      },
    ],
  },
]

const TRACKS = [
  {
    slug: "lfcs",
    code: "LFCS",
    title: "Linux Foundation Certified System Administrator",
    shortTitle: "LFCS Certification Track",
    provider: "Linux Foundation",
    description: "LFCS prep",
    exam: {
      duration: "2 hours",
      format: "Performance-based",
      passingScore: 67,
      passingScoreLabel: "67%",
      domainCountLabel: "5 official domains",
    },
    domains: [
      {
        slug: "essential-commands",
        name: "Essential Commands",
        weight: 20,
        description: "Core CLI",
        keyConcepts: [],
        seriesSlugs: ["shell-basics"],
        problemSlugs: ["say-hello", "grep-version"],
      },
    ],
  },
]

beforeEach(() => {
  resetProblemStatusSyncForTest()
  searchParamsState.current = new URLSearchParams()
})

describe("ProblemHeadingStatus", () => {
  it("renders green solved icon, amber attempted icon, and muted not-attempted icon with accessible labels", () => {
    const solvedHtml = renderWithTooltip(
      React.createElement(ProblemHeadingStatus, {
        slug: "say-hello",
        initialStatus: "solved",
      }),
    )
    expect(solvedHtml).toContain('data-testid="problem-heading-status"')
    expect(solvedHtml).toContain('data-status="solved"')
    expect(solvedHtml).toContain("text-emerald-700")
    expect(solvedHtml).toContain("dark:text-emerald-400")
    expect(solvedHtml).toContain('<span class="sr-only">Solved</span>')

    const attemptedHtml = renderWithTooltip(
      React.createElement(ProblemHeadingStatus, {
        slug: "say-hello",
        initialStatus: "attempted",
      }),
    )
    expect(attemptedHtml).toContain('data-status="attempted"')
    expect(attemptedHtml).toContain("text-amber-700")
    expect(attemptedHtml).toContain('<span class="sr-only">Attempted</span>')

    const unsolvedHtml = renderWithTooltip(
      React.createElement(ProblemHeadingStatus, {
        slug: "say-hello",
        initialStatus: null,
      }),
    )
    expect(unsolvedHtml).toContain('data-status="unsolved"')
    expect(unsolvedHtml).toContain("text-neutral-600")
    expect(unsolvedHtml).toContain('<span class="sr-only">Not Attempted</span>')
  })

  it("renders First Try badge alongside solved icon when initialFirstTry is true and omits it when not solved", () => {
    const firstTryHtml = renderWithTooltip(
      React.createElement(ProblemHeadingStatus, {
        slug: "say-hello",
        initialStatus: "solved",
        initialFirstTry: true,
      }),
    )
    expect(firstTryHtml).toContain('data-testid="first-try-badge"')
    expect(firstTryHtml).toContain('aria-label="Solved on first try"')
    expect(firstTryHtml).toContain("First Try")
    expect(firstTryHtml).toContain('data-status="solved"')

    const attemptedHtml = renderWithTooltip(
      React.createElement(ProblemHeadingStatus, {
        slug: "say-hello",
        initialStatus: "attempted",
        initialFirstTry: true,
      }),
    )
    expect(attemptedHtml).not.toContain('data-testid="first-try-badge"')
  })
})

describe("ProblemNavBar overall progress & drawer trigger", () => {
  it("renders Series progress badge, mini progress bar, and clickable drawer trigger for authenticated users", () => {
    const navigation = resolveProblemNavigation({
      currentSlug: "cat-out-loud",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedSeriesSlug: "shell-basics",
    })
    const drawer = buildProblemNavDrawer({
      currentSlug: "cat-out-loud",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedSeriesSlug: "shell-basics",
      statusByProblemId: { 1: "solved" },
    })

    const html = renderWithTooltip(
      React.createElement(ProblemNavBar, {
        navigation,
        drawer,
        isAuthenticated: true,
        userId: "user-1",
      }),
    )

    // Deliberate PO review update: @container on <nav>, overflow-hidden on trigger button,
    // responsive " solved" suffix hidden below @[420px] (with sr-only fallback),
    // container-queried mini progress bar (@[480px]:inline-flex), and WCAG 1.4.11 bg-emerald-700 fill.
    expect(html).toContain("@container")
    expect(html).toContain('data-testid="problem-nav-drawer-trigger"')
    expect(html).toContain("overflow-hidden")
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain("Shell Basics")
    expect(html).toContain('data-testid="problem-nav-progress-badge"')
    expect(html).toContain(
      '1/3<span class="hidden @[420px]:ml-1 @[420px]:inline">solved</span><span class="sr-only @[420px]:hidden"> solved</span>',
    )
    // Regression guard: inside an inline-flex pill, CSS Flexbox strips leading
    // whitespace from child spans; spacing must come from @[420px]:ml-1.
    expect(html).not.toContain(
      '<span class="hidden @[420px]:inline"> solved</span>',
    )
    expect(html).toContain('data-testid="problem-nav-mini-progress"')
    expect(html).toContain("@[480px]:inline-flex")
    expect(html).toContain("bg-emerald-700")
    expect(html).toContain("width:33%")
    expect(html).toContain("/problems/say-hello?series=shell-basics")
    expect(html).toContain("/problems/grep-version?series=shell-basics")
  })

  it("renders Track progress badge and preserves ?track= links", () => {
    const navigation = resolveProblemNavigation({
      currentSlug: "say-hello",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedTrackSlug: "lfcs",
    })
    const drawer = buildProblemNavDrawer({
      currentSlug: "say-hello",
      problems: PROBLEMS,
      seriesList: SERIES,
      tracks: TRACKS,
      requestedTrackSlug: "lfcs",
      statusByProblemId: { 1: "solved", 10: "solved" },
    })

    const html = renderWithTooltip(
      React.createElement(ProblemNavBar, {
        navigation,
        drawer,
        isAuthenticated: true,
        userId: "user-1",
      }),
    )

    expect(html).toContain("LFCS Track")
    expect(html).toContain(
      '2/2<span class="hidden @[420px]:ml-1 @[420px]:inline">solved</span>',
    )
    expect(html).toContain("width:100%")
    expect(html).toContain("/problems/grep-version?track=lfcs")
  })

  it("renders clean position badge without noisy 0/Y progress bar for unauthenticated visitors even if stale overrides exist", () => {
    notifyProblemStatusChange("grep-version", "solved")

    const catalogNav = resolveProblemNavigation({
      currentSlug: "grep-version",
      problems: PROBLEMS,
    })
    const catalogDrawer = buildProblemNavDrawer({
      currentSlug: "grep-version",
      problems: PROBLEMS,
    })

    const catalogHtml = renderWithTooltip(
      React.createElement(ProblemNavBar, {
        navigation: catalogNav,
        drawer: catalogDrawer,
        isAuthenticated: false,
        userId: null,
      }),
    )

    expect(catalogHtml).toContain("All Problems")
    expect(catalogHtml).toContain('data-testid="problem-nav-position-badge"')
    expect(catalogHtml).toContain("#10 · 3/3")
    expect(catalogHtml).not.toContain(
      'data-testid="problem-nav-progress-badge"',
    )
    expect(catalogHtml).not.toContain('data-testid="problem-nav-mini-progress"')

    const seriesNav = resolveProblemNavigation({
      currentSlug: "cat-out-loud",
      problems: PROBLEMS,
      seriesList: SERIES,
      requestedSeriesSlug: "shell-basics",
    })
    const seriesDrawer = buildProblemNavDrawer({
      currentSlug: "cat-out-loud",
      problems: PROBLEMS,
      seriesList: SERIES,
      requestedSeriesSlug: "shell-basics",
    })
    const seriesHtml = renderWithTooltip(
      React.createElement(ProblemNavBar, {
        navigation: seriesNav,
        drawer: seriesDrawer,
        isAuthenticated: false,
        userId: null,
      }),
    )
    expect(seriesHtml).toContain("2/3")
    expect(seriesHtml).not.toContain('data-testid="problem-nav-progress-badge"')
  })

  it("syncs live solve event immediately to both ProblemHeadingStatus and ProblemNavBar progress", () => {
    const navigation = resolveProblemNavigation({
      currentSlug: "cat-out-loud",
      problems: PROBLEMS,
      seriesList: SERIES,
      requestedSeriesSlug: "shell-basics",
    })
    const initialDrawer = buildProblemNavDrawer({
      currentSlug: "cat-out-loud",
      problems: PROBLEMS,
      seriesList: SERIES,
      requestedSeriesSlug: "shell-basics",
      statusByProblemId: { 1: "solved" },
    })!

    // Simulate confetti solve event on attempt #1 for the currently open problem
    notifyProblemStatusChange("cat-out-loud", "solved", { firstTry: true })
    const overrides = getProblemStatusOverridesSnapshot()
    const firstTryOverrides = getProblemFirstTryOverridesSnapshot()

    const mergedHeadingStatus = mergeProblemStatus(
      null,
      overrides["cat-out-loud"],
    )
    const mergedFirstTry = mergeProblemFirstTry(
      false,
      firstTryOverrides["cat-out-loud"],
    )
    const headingHtml = renderWithTooltip(
      React.createElement(ProblemHeadingStatus, {
        slug: "cat-out-loud",
        initialStatus: mergedHeadingStatus,
        initialFirstTry: mergedFirstTry,
        userId: "user-1",
      }),
    )
    expect(headingHtml).toContain('data-status="solved"')
    expect(headingHtml).toContain('<span class="sr-only">Solved</span>')
    expect(headingHtml).toContain('data-testid="first-try-badge"')

    const updatedDrawer = applyDrawerStatusesBySlug(
      initialDrawer,
      overrides,
      firstTryOverrides,
    )
    const navHtml = renderWithTooltip(
      React.createElement(ProblemNavBar, {
        navigation,
        drawer: updatedDrawer,
        isAuthenticated: true,
        userId: "user-1",
      }),
    )
    expect(navHtml).toContain(
      '2/3<span class="hidden @[420px]:ml-1 @[420px]:inline">solved</span>',
    )
    expect(navHtml).toContain("width:67%")

    const drawerHtml = renderToStaticMarkup(
      React.createElement(ProblemNavDrawerPanel, {
        drawer: updatedDrawer,
        navigation: { position: 2, total: 3 },
        showProgress: true,
        progress: summarizeDrawerProgress(updatedDrawer),
        statusFilter: "all",
        searchQuery: "",
        onStatusFilterChange: vi.fn(),
        onSearchQueryChange: vi.fn(),
        onClose: vi.fn(),
        useDialogPrimitives: false,
      }),
    )
    expect(drawerHtml).toContain('data-testid="first-try-badge"')
    expect(drawerHtml).toContain("First Try")
  })

  it("edge/failure paths: returns empty markup when navigation is null and falls back to link when drawer is omitted", () => {
    expect(
      renderWithTooltip(
        React.createElement(ProblemNavBar, { navigation: null }),
      ),
    ).toBe("")

    const nav = resolveProblemNavigation({
      currentSlug: "say-hello",
      problems: PROBLEMS,
    })
    const fallbackHtml = renderWithTooltip(
      React.createElement(ProblemNavBar, { navigation: nav }),
    )
    expect(fallbackHtml).toContain('href="/browse"')
    expect(fallbackHtml).toContain("All Problems")
  })
})

describe("ProblemNavDrawerPanel content across Series, Track, and All Problems", () => {
  it("renders Series sections with per-section solved counts, status icons, Current indicator, and omits search for <= 15 problems", () => {
    const drawer = buildProblemNavDrawer({
      currentSlug: "cat-out-loud",
      problems: PROBLEMS,
      seriesList: SERIES,
      requestedSeriesSlug: "shell-basics",
      statusByProblemId: { 1: "solved", 2: "attempted" },
    })!

    const html = renderToStaticMarkup(
      React.createElement(ProblemNavDrawerPanel, {
        drawer,
        navigation: { position: 2, total: 3 },
        showProgress: true,
        progress: summarizeDrawerProgress(drawer),
        statusFilter: "all",
        searchQuery: "",
        onStatusFilterChange: vi.fn(),
        onSearchQueryChange: vi.fn(),
        onClose: vi.fn(),
        useDialogPrimitives: false,
      }),
    )

    expect(html).toContain("Shell Basics")
    expect(html).toContain('href="/series/shell-basics"')
    expect(html).toContain("View series overview")
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuenow="33"')
    expect(html).toContain("First Steps")
    expect(html).toContain("Text Search")
    expect(html).toContain("1/2")
    expect(html).toContain("0/1")
    expect(html).toContain('<span class="sr-only">Solved</span>')
    expect(html).toContain('<span class="sr-only">Attempted</span>')
    expect(html).toContain('<span class="sr-only">Unsolved</span>')
    expect(html).toContain('aria-current="page"')
    expect(html).toContain("Current")
    // <= 15 problems -> no search input
    expect(html).not.toContain('aria-label="Search problems"')
  })

  it("renders Track domains with exam weights and preserves ?track= links", () => {
    const drawer = buildProblemNavDrawer({
      currentSlug: "say-hello",
      problems: PROBLEMS,
      tracks: TRACKS,
      requestedTrackSlug: "lfcs",
      statusByProblemId: { 1: "solved" },
    })!

    const html = renderToStaticMarkup(
      React.createElement(ProblemNavDrawerPanel, {
        drawer,
        navigation: { position: 1, total: 2 },
        showProgress: true,
        progress: summarizeDrawerProgress(drawer),
        statusFilter: "all",
        searchQuery: "",
        onStatusFilterChange: vi.fn(),
        onSearchQueryChange: vi.fn(),
        onClose: vi.fn(),
        useDialogPrimitives: false,
      }),
    )

    expect(html).toContain("LFCS Track")
    expect(html).toContain('href="/tracks/lfcs"')
    expect(html).toContain("Essential Commands")
    expect(html).toContain("20%")
    expect(html).toContain("1/2")
    expect(html).toContain("/problems/grep-version?track=lfcs")
  })

  it("renders All Problems in #id order and shows search input when total > 15", () => {
    const manyProblems = Array.from({ length: 18 }, (_, i) => ({
      id: 18 - i,
      slug: `prob-${18 - i}`,
      title: `Problem ${18 - i}`,
      difficulty: (i % 3 === 0 ? "easy" : i % 3 === 1 ? "medium" : "hard") as
        "easy" | "medium" | "hard",
    }))

    const drawer = buildProblemNavDrawer({
      currentSlug: "prob-5",
      problems: manyProblems,
      statusByProblemId: { 1: "solved", 5: "solved" },
    })!

    const html = renderToStaticMarkup(
      React.createElement(ProblemNavDrawerPanel, {
        drawer,
        navigation: { position: 5, total: 18 },
        showProgress: true,
        progress: summarizeDrawerProgress(drawer),
        statusFilter: "all",
        searchQuery: "",
        onStatusFilterChange: vi.fn(),
        onSearchQueryChange: vi.fn(),
        onClose: vi.fn(),
        useDialogPrimitives: false,
      }),
    )

    expect(html).toContain("All Problems")
    expect(html).toContain('href="/browse"')
    expect(html).toContain('aria-label="Search problems"')
    // Ordered strictly ascending by #number (#1 before #2 before #18)
    expect(html.indexOf("#1<")).toBeLessThan(html.indexOf("#2<"))
    expect(html.indexOf("#2<")).toBeLessThan(html.indexOf("#18<"))
    expect(html).toContain("bg-emerald-700")
  })
})

describe("LiveVerifyResults submission link context preservation", () => {
  const passedResult = {
    passed: true,
    score: 10,
    max_score: 10,
    checks: [{ name: "Check 1", passed: true, weight: 10 }],
  }

  it("preserves ?series= and ?track= query params on the Submission link", () => {
    searchParamsState.current = new URLSearchParams("series=shell-basics")
    const seriesHtml = renderToStaticMarkup(
      React.createElement(LiveVerifyResults, {
        result: passedResult,
        submissionId: 77,
        problemSlug: "say-hello",
      }),
    )
    expect(seriesHtml).toContain(
      'href="/problems/say-hello?series=shell-basics&amp;tab=submissions&amp;submission=77"',
    )

    searchParamsState.current = new URLSearchParams("track=lfcs&tab=testcases")
    const trackHtml = renderToStaticMarkup(
      React.createElement(LiveVerifyResults, {
        result: passedResult,
        submissionId: 88,
        problemSlug: "grep-version",
      }),
    )
    expect(trackHtml).toContain(
      'href="/problems/grep-version?track=lfcs&amp;tab=submissions&amp;submission=88"',
    )
  })
})
