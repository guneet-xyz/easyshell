import fs from "node:fs"
import path from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUTs ───────────────────────

const { envState, searchParamsState, trackEventMock, getProblemEditorialMock } =
  vi.hoisted(() => ({
    envState: {
      DATABASE_URL: "postgres://test",
      COORDINATOR_URL: "http://test-coordinator:4100",
      WEBSITE_TOKEN: "test-token",
      BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
      BETTER_AUTH_URL: "http://localhost:3000",
      LOG_LEVEL: "silent",
      NODE_ENV: "test",
    },
    searchParamsState: {
      current: new URLSearchParams(),
    },
    trackEventMock: vi.fn(),
    getProblemEditorialMock: vi.fn(),
  }))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParamsState.current,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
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

vi.mock("@/lib/server/actions/get-problem-editorial", () => ({
  getProblemEditorial: getProblemEditorialMock,
}))

vi.mock("@/lib/server/actions/get-problem-difficulty", () => ({
  getProblemDifficulty: vi.fn(),
}))

vi.mock("@/lib/server/actions/get-problem-status", () => ({
  getProblemStatus: vi.fn(),
}))

vi.mock("@/lib/server/actions/get-wiki-metadata", () => ({
  getWikiMetadata: vi.fn(),
}))

vi.mock("@/lib/server/actions/get-wiki-concept", () => ({
  getWikiConcept: vi.fn(),
}))

vi.mock("@/lib/server/auth", () => ({
  auth: vi.fn().mockResolvedValue(null),
}))

// ── Import SUTs AFTER mocks are registered ───────────────────────────────────

const {
  ProblemEditorialPanel,
  ProblemWorkspaceTabs,
  clearProblemEditorialCache,
  getCachedProblemEditorial,
  loadProblemEditorial,
  resolveInitialLeftPaneTab,
  resolveNextLeftPaneTab,
  shouldAutoRevealEditorial,
} =
  await import("@/app/problems/[problemSlug]/_components/problem/workspace-tabs")
const { WikiEditorialGate, applyEditorialPreviewInert } =
  await import("@/app/wiki/[slug]/_components/wiki-editorial-gate")
const { Markdown } = await import("@/app/wiki/[slug]/_components/markdown")
const { filterWikiWalkthroughs } =
  await import("@/app/wiki/_components/wiki-walkthroughs-browser")
const { getWikiFull, getWikiMetadata } = await import("@/lib/server/wiki")
const { ProblemLink: ServerProblemLink } =
  await import("@/components/problem-link/server")
const { auth: authMock } = await import("@/lib/server/auth")
const {
  getProblemStatusOverridesSnapshot,
  mergeProblemStatus,
  notifyProblemStatusChange,
  resetProblemStatusSyncForTest,
  syncProblemStatusOwner,
} = await import("@/lib/client/problem-status-sync")

beforeEach(() => {
  vi.clearAllMocks()
  searchParamsState.current = new URLSearchParams()
  clearProblemEditorialCache()
  resetProblemStatusSyncForTest()
})

describe("In-workspace Editorial tab state & deep-linking helpers", () => {
  it("selects Editorial tab only when ?tab=editorial and editorial exists", () => {
    expect(resolveInitialLeftPaneTab(null, true)).toBe("description")
    expect(resolveInitialLeftPaneTab("testcases", true)).toBe("description")
    expect(resolveInitialLeftPaneTab("editorial", true)).toBe("editorial")
    expect(resolveInitialLeftPaneTab("editorial", false)).toBe("description")
  })

  it("keeps Editorial open when right-pane tab params (?tab=submissions / ?tab=testcases) change on the same slug", () => {
    expect(
      resolveNextLeftPaneTab({
        currentTab: "editorial",
        prevSlug: "sre-nginx-502-bad-upstream",
        slug: "sre-nginx-502-bad-upstream",
        requestedTab: "submissions",
        hasEditorial: true,
      }),
    ).toBe("editorial")

    expect(
      resolveNextLeftPaneTab({
        currentTab: "editorial",
        prevSlug: "sre-nginx-502-bad-upstream",
        slug: "sre-nginx-502-bad-upstream",
        requestedTab: "testcases",
        hasEditorial: true,
      }),
    ).toBe("editorial")

    expect(
      resolveNextLeftPaneTab({
        currentTab: "editorial",
        prevSlug: "sre-nginx-502-bad-upstream",
        slug: "sre-nginx-502-bad-upstream",
        requestedTab: null,
        hasEditorial: true,
      }),
    ).toBe("editorial")

    // Explicit left-pane param updates work on the same slug
    expect(
      resolveNextLeftPaneTab({
        currentTab: "description",
        prevSlug: "sre-nginx-502-bad-upstream",
        slug: "sre-nginx-502-bad-upstream",
        requestedTab: "editorial",
        hasEditorial: true,
      }),
    ).toBe("editorial")

    // Cross-problem navigation resets according to the new slug's query param
    expect(
      resolveNextLeftPaneTab({
        currentTab: "editorial",
        prevSlug: "lab-1",
        slug: "lab-2",
        requestedTab: "submissions",
        hasEditorial: true,
      }),
    ).toBe("description")
    expect(
      resolveNextLeftPaneTab({
        currentTab: "description",
        prevSlug: "lab-1",
        slug: "lab-2",
        requestedTab: "editorial",
        hasEditorial: true,
      }),
    ).toBe("editorial")
  })

  it("gates unsolved editorials unless explicitly confirmed, solved, or reveal=1", () => {
    expect(
      shouldAutoRevealEditorial({
        isSolved: false,
        hasConfirmed: false,
        revealParam: null,
      }),
    ).toBe(false)
    expect(
      shouldAutoRevealEditorial({
        isSolved: false,
        hasConfirmed: false,
        revealParam: "0",
      }),
    ).toBe(false)
    expect(
      shouldAutoRevealEditorial({
        isSolved: false,
        hasConfirmed: true,
        revealParam: null,
      }),
    ).toBe(true)
    expect(
      shouldAutoRevealEditorial({
        isSolved: true,
        hasConfirmed: false,
        revealParam: null,
      }),
    ).toBe(true)
    expect(
      shouldAutoRevealEditorial({
        isSolved: false,
        hasConfirmed: false,
        revealParam: "1",
      }),
    ).toBe(true)
  })
})

describe("ProblemWorkspaceTabs & ProblemEditorialPanel", () => {
  const sampleDescription = React.createElement(
    "div",
    { "data-testid": "problem-description-body" },
    "Problem statement",
  )

  it("unsolved + ?tab=editorial renders inline spoiler shield with zero editorial leak", () => {
    searchParamsState.current = new URLSearchParams("tab=editorial")
    const html = renderToStaticMarkup(
      React.createElement(ProblemWorkspaceTabs, {
        slug: "sre-nginx-502-bad-upstream",
        title: "Nginx 502 Bad Upstream",
        hasEditorial: true,
        initialProblemStatus: null,
        userId: "user-1",
        nextProblem: {
          id: 99,
          slug: "next-lab",
          title: "Next Lab",
          href: "/problems/next-lab",
        },
        descriptionContent: sampleDescription,
      }),
    )

    expect(html).toContain('data-testid="left-tab-description"')
    expect(html).toContain('data-testid="left-tab-editorial"')
    expect(html).toContain('data-testid="editorial-spoiler-shield"')
    expect(html).toContain("Ready to see the solution walkthrough?")
    expect(html).toContain("Reveal Editorial")
    expect(html).toContain("Back to Description")
    expect(html).not.toContain('data-testid="editorial-solved-pill"')
    expect(getProblemEditorialMock).not.toHaveBeenCalled()
  })

  it("solved problem auto-unlocks editorial tab with emerald Solved — Compare Approaches pill and footer CTAs", () => {
    searchParamsState.current = new URLSearchParams("tab=editorial")
    const html = renderToStaticMarkup(
      React.createElement(ProblemWorkspaceTabs, {
        slug: "sre-nginx-502-bad-upstream",
        title: "Nginx 502 Bad Upstream",
        hasEditorial: true,
        initialProblemStatus: "solved",
        userId: "user-1",
        nextProblem: {
          id: 99,
          slug: "next-lab",
          title: "Next Lab",
          href: "/problems/next-lab",
        },
        descriptionContent: sampleDescription,
      }),
    )

    expect(html).not.toContain('data-testid="editorial-spoiler-shield"')
    expect(html).toContain('data-testid="editorial-solved-pill"')
    expect(html).toContain("Solved — Compare Approaches")
    expect(html).toContain("Next Problem")
    expect(html).toContain('href="/problems/next-lab"')
    expect(html).toContain("Open standalone page")
    expect(html).toContain('href="/wiki/sre-nginx-502-bad-upstream"')
    expect(html).toContain('target="_blank"')
  })

  it("instantly auto-unlocks editorial when problem flips to solved mid-session via status sync", () => {
    searchParamsState.current = new URLSearchParams("tab=editorial")
    syncProblemStatusOwner("user-1")
    notifyProblemStatusChange("sre-nginx-502-bad-upstream", "solved")

    // Verify client optimistic store upgrades attempted -> solved immediately
    const liveStatus = mergeProblemStatus(
      "attempted",
      getProblemStatusOverridesSnapshot()["sre-nginx-502-bad-upstream"],
    )
    expect(liveStatus).toBe("solved")
    expect(
      shouldAutoRevealEditorial({
        isSolved: liveStatus === "solved",
        hasConfirmed: false,
        revealParam: null,
      }),
    ).toBe(true)

    const html = renderToStaticMarkup(
      React.createElement(ProblemWorkspaceTabs, {
        slug: "sre-nginx-502-bad-upstream",
        title: "Nginx 502 Bad Upstream",
        hasEditorial: true,
        initialProblemStatus: liveStatus,
        userId: "user-1",
        descriptionContent: sampleDescription,
      }),
    )

    expect(html).not.toContain('data-testid="editorial-spoiler-shield"')
    expect(html).toContain("Solved — Compare Approaches")
  })

  it("auto-reveals editorial for post-exam deep link ?tab=editorial&reveal=1", () => {
    searchParamsState.current = new URLSearchParams("tab=editorial&reveal=1")
    const html = renderToStaticMarkup(
      React.createElement(ProblemWorkspaceTabs, {
        slug: "sre-nginx-502-bad-upstream",
        title: "Nginx 502 Bad Upstream",
        hasEditorial: true,
        initialProblemStatus: null,
        userId: "user-1",
        descriptionContent: sampleDescription,
      }),
    )

    expect(html).not.toContain('data-testid="editorial-spoiler-shield"')
    expect(html).toContain('data-testid="editorial-unlocked-pill"')
    expect(html).toContain("Solution Walkthrough")
  })

  it("caches fetched editorials per slug and skips caching failures", async () => {
    const sampleResult = {
      slug: "say-hello",
      title: "Say Hello to the Shell",
      lastEdited: "2026-12-17T00:00:00.000Z",
      standaloneHref: "/wiki/say-hello",
      serialized: { compiledSource: "compiled", scope: {}, frontmatter: {} },
    }
    getProblemEditorialMock.mockResolvedValueOnce(sampleResult)

    expect(await loadProblemEditorial("say-hello")).toEqual(sampleResult)
    expect(await loadProblemEditorial("say-hello")).toEqual(sampleResult)
    expect(getProblemEditorialMock).toHaveBeenCalledTimes(1)
    expect(getCachedProblemEditorial("say-hello")).toEqual(sampleResult)

    getProblemEditorialMock.mockResolvedValueOnce(null)
    expect(await loadProblemEditorial("missing-lab")).toBeNull()
    expect(getCachedProblemEditorial("missing-lab")).toBeUndefined()
  })

  it("cross-problem navigation from unlocked lab-1 to unsolved lab-2?tab=editorial remounts cleanly (key={slug}) and stays locked with zero fetch/telemetry", () => {
    const workspaceTabsSource = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/app/problems/[problemSlug]/_components/problem/workspace-tabs.tsx",
      ),
      "utf8",
    )
    expect(workspaceTabsSource).toContain("key={slug}")

    // First render solved lab-1 on Editorial tab
    searchParamsState.current = new URLSearchParams("tab=editorial")
    const lab1Html = renderToStaticMarkup(
      React.createElement(ProblemWorkspaceTabs, {
        slug: "lab-1",
        title: "Lab One",
        hasEditorial: true,
        initialProblemStatus: "solved",
        userId: "user-1",
        descriptionContent: sampleDescription,
      }),
    )
    expect(lab1Html).toContain("Solved — Compare Approaches")

    // Navigate to unsolved lab-2?tab=editorial -> must start locked with zero eager fetch or telemetry
    const lab2Html = renderToStaticMarkup(
      React.createElement(ProblemWorkspaceTabs, {
        slug: "lab-2",
        title: "Lab Two",
        hasEditorial: true,
        initialProblemStatus: null,
        userId: "user-1",
        descriptionContent: sampleDescription,
      }),
    )
    expect(lab2Html).toContain('data-testid="editorial-spoiler-shield"')
    expect(lab2Html).toContain("Lab Two")
    expect(lab2Html).not.toContain("Lab One")
    expect(getProblemEditorialMock).not.toHaveBeenCalled()
    expect(trackEventMock).not.toHaveBeenCalled()
  })

  it("renders Back to Description without Next Problem when no nextProblem exists", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProblemEditorialPanel, {
        slug: "say-hello",
        title: "Say Hello",
        isSolved: true,
        nextProblem: null,
        onBackToDescription: vi.fn(),
      }),
    )

    expect(html).toContain("Back to Description")
    expect(html).not.toContain("Next Problem")
    expect(html).toContain('href="/wiki/say-hello"')
  })
})

describe("Standalone /wiki/[slug] WikiEditorialGate & real SSR HTML", () => {
  const sampleSsrArticle = React.createElement(
    "div",
    null,
    React.createElement("h2", null, "Approach"),
    React.createElement("p", null, "Inspect /var/log/nginx/error.log."),
    React.createElement(
      "pre",
      null,
      React.createElement("code", null, "nginx -t && nginx -s reload"),
    ),
  )

  it("unsolved standalone /wiki/[slug] renders a single consolidated confirmation card + blur + inert while keeping 100% real SSR HTML in the DOM", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        WikiEditorialGate,
        {
          slug: "sre-nginx-502-bad-upstream",
          title: "Nginx 502 Bad Upstream",
          problemId: 140,
          problemTitle: "Nginx 502 Bad Upstream",
          difficulty: "hard",
          isSolved: false,
        },
        sampleSsrArticle,
      ),
    )

    expect(html).toContain('data-testid="wiki-editorial-confirm-card"')
    expect(html).not.toContain('data-testid="wiki-editorial-unlocked-bar"')
    expect(html).toContain("#140 Nginx 502 Bad Upstream")
    expect(html).toContain("hard")
    expect(html).toContain("Show Editorial")
    expect(html).toContain("Practice in Live Terminal")
    expect(html).toContain('href="/problems/sre-nginx-502-bad-upstream"')
    expect(html).toContain('data-locked="true"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain("blur-md")
    // Critical SEO requirement: full SSR content MUST be in initial HTML
    expect(html).toContain("<h2>Approach</h2>")
    expect(html).toContain("Inspect /var/log/nginx/error.log.")
    expect(html).toContain("nginx -t &amp;&amp; nginx -s reload")

    // Verify inert helper locks & unlocks preview DOM node cleanly
    const fakeEl = { inert: false }
    applyEditorialPreviewInert(fakeEl, true)
    expect(fakeEl.inert).toBe(true)
    applyEditorialPreviewInert(fakeEl, false)
    expect(fakeEl.inert).toBe(false)
    applyEditorialPreviewInert(null, true)
  })

  it("solved standalone /wiki/[slug] renders a single calm non-spoiler bar with Solved badge, zero blur, and zero contradictory spoiler copy", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        WikiEditorialGate,
        {
          slug: "sre-nginx-502-bad-upstream",
          title: "Nginx 502 Bad Upstream",
          problemId: 140,
          problemTitle: "Nginx 502 Bad Upstream",
          difficulty: "hard",
          isSolved: true,
        },
        sampleSsrArticle,
      ),
    )

    expect(html).toContain('data-testid="wiki-editorial-unlocked-bar"')
    expect(html).toContain('data-testid="wiki-solved-unlocked-badge"')
    expect(html).toContain("Solved — Editorial Unlocked")
    expect(html).toContain(
      "Follow along or test these commands in a live container.",
    )
    expect(html).toContain("Open in Live Terminal")
    expect(html).not.toContain('data-testid="wiki-editorial-confirm-card"')
    expect(html).not.toContain("Spoiler note")
    expect(html).not.toContain("Try it live")
    expect(html).not.toContain("blur-md")
    expect(html).toContain('data-locked="false"')
    expect(html).toContain("<h2>Approach</h2>")
  })

  it("prevents prototype-key 500s in getWikiFull / getWikiMetadata and degrades gracefully in server ProblemLink", async () => {
    expect(await getWikiFull("constructor")).toBeNull()
    expect(await getWikiMetadata("constructor")).toBeNull()
    expect(await getWikiFull("toString")).toBeNull()
    expect(await getWikiMetadata("toString")).toBeNull()
    expect(await getWikiFull("__proto__")).toBeNull()
    expect(await getWikiMetadata("__proto__")).toBeNull()

    // Server ProblemLink must not throw when auth() fails during SSR
    vi.mocked(authMock).mockRejectedValueOnce(new Error("auth unavailable"))
    const el = await ServerProblemLink({ slug: "grep-version" })
    expect(el).toBeTruthy()
  })

  it("server-renders real editorial MDX to HTML with headings, syntax highlighting, key={slug}, single banner, and NO ssr: false", async () => {
    const wikiDir = path.resolve(process.cwd(), "src/app/wiki/[slug]")
    const markdownSourceFile = fs.readFileSync(
      path.join(wikiDir, "_components/markdown/index.tsx"),
      "utf8",
    )
    const pageSourceFile = fs.readFileSync(
      path.join(wikiDir, "page.tsx"),
      "utf8",
    )

    expect(markdownSourceFile).not.toContain("ssr: false")
    expect(pageSourceFile).not.toContain("ssr: false")
    expect(pageSourceFile).toContain("key={slug}")
    // No duplicate top spoiler banner in page.tsx (consolidated into WikiEditorialGate)
    expect(pageSourceFile).not.toContain("Spoiler note:")
    expect(
      fs.existsSync(path.join(wikiDir, "_components/markdown/dynamic.tsx")),
    ).toBe(false)

    const sampleMdx = [
      "## Approach",
      "",
      "Inspect `/var/log/nginx/error.log` and reload Nginx.",
      "",
      "## Verified Solution",
      "",
      "```bash",
      "nginx -t",
      "nginx -s reload",
      "```",
    ].join("\n")

    const element = await Markdown({ source: sampleMdx })
    const html = renderToStaticMarkup(element)

    expect(html).toContain("Approach")
    expect(html).toContain("Verified Solution")
    expect(html).toContain("<pre")
    expect(html).toContain("hljs language-bash")
    expect(html).toContain("nginx -s reload")
    expect(html).toContain("Copy code to clipboard")
  })
})

describe("/wiki hub filterWikiWalkthroughs", () => {
  const items = [
    {
      slug: "say-hello",
      title: "Say Hello to the Shell",
      lastEditedIso: "2026-12-17T00:00:00.000Z",
      problemId: 1,
      difficulty: "easy" as const,
      description: "Print Hello, World! using echo.",
      tags: ["echo", "basics"],
    },
    {
      slug: "sre-nginx-502-bad-upstream",
      title: "Nginx 502 Bad Upstream",
      lastEditedIso: "2026-12-17T00:00:00.000Z",
      problemId: 140,
      difficulty: "hard" as const,
      description: "Fix upstream port mismatch in Nginx.",
      tags: ["nginx", "troubleshooting"],
    },
  ]

  it("filters by difficulty and search query across title, #id, slug, and tags", () => {
    expect(
      filterWikiWalkthroughs(items, { query: "", difficulty: "all" }),
    ).toHaveLength(2)
    expect(
      filterWikiWalkthroughs(items, { query: "", difficulty: "hard" }).map(
        (i) => i.slug,
      ),
    ).toEqual(["sre-nginx-502-bad-upstream"])
    expect(
      filterWikiWalkthroughs(items, { query: "#140", difficulty: "all" }).map(
        (i) => i.slug,
      ),
    ).toEqual(["sre-nginx-502-bad-upstream"])
    expect(
      filterWikiWalkthroughs(items, { query: "echo", difficulty: "all" }).map(
        (i) => i.slug,
      ),
    ).toEqual(["say-hello"])
    expect(
      filterWikiWalkthroughs(items, {
        query: "nginx",
        difficulty: "easy",
      }),
    ).toHaveLength(0)
  })
  it("adds text matches after the other matches and lists guides only in searches", () => {
    const guide = {
      slug: "lfcs-guide-networking",
      title: "LFCS Networking Study Guide",
      lastEditedIso: "2026-12-17T00:00:00.000Z",
      problemId: null,
      difficulty: null,
      description: "Interfaces, DNS and firewalls.",
      tags: [],
      isGuide: true,
    }
    const search = (
      query: string,
      textMatches: Array<string> | null,
      difficulty: "all" | "easy" = "all",
    ) =>
      filterWikiWalkthroughs([guide, ...items], {
        query,
        difficulty,
        textMatches,
      }).map(({ slug }) => slug)

    expect(search("", null)).toEqual([
      "say-hello",
      "sre-nginx-502-bad-upstream",
    ])
    expect(search("networking", null)).toEqual(["lfcs-guide-networking"])
    expect(
      search("nginx", [
        "say-hello",
        "lfcs-guide-networking",
        "sre-nginx-502-bad-upstream",
        "not-listed",
      ]),
    ).toEqual([
      "sre-nginx-502-bad-upstream",
      "lfcs-guide-networking",
      "say-hello",
    ])
    expect(
      search("nginx", ["say-hello", "lfcs-guide-networking"], "easy"),
    ).toEqual(["say-hello"])
  })
  it("treats curly and straight quotes as the same", () => {
    const quoted = [
      { ...items[0]!, slug: "title", title: "Don't Panic" },
      { ...items[0]!, slug: "summary", description: "Please don’t panic." },
      { ...items[0]!, slug: "tag", tags: ["don't panic"] },
      { ...items[0]!, slug: "other" },
    ]
    for (const query of ["don't panic", "don’t panic", "DON‘T PANIC"]) {
      expect(
        filterWikiWalkthroughs(quoted, { query, difficulty: "all" }).map(
          ({ slug }) => slug,
        ),
        query,
      ).toEqual(["title", "summary", "tag"])
    }
  })
})
