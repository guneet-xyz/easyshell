import fs from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────
const { envState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    ADMIN_EMAILS: "admin@test.local",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    NEXT_PUBLIC_APP_URL: "https://easyshell.sh",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({
  env: envState,
}))

// ── Import the SUT after mocks are registered ─────────────────────────────
const {
  PREFERRED_STARTER_SANDBOX_SLUG,
  TERMINAL_PREVIEW_SCENARIOS,
  buildHomepageDailyHighlight,
  buildHomepageExamHighlights,
  getReferencedHomepageProblemSlugs,
  resolveActiveTerminalScenario,
  resolveHeroCtaConfig,
  resolveTerminalPreviewScenarios,
  resolveTerminalTabIndex,
} = await import("@/lib/homepage")

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..")
const PROBLEMS_DIR = path.join(REPO_ROOT, "packages/problems/data/problems")

function getDiskProblemSlugs(): Set<string> {
  return new Set(
    fs
      .readdirSync(PROBLEMS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("homepage catalog integrity", () => {
  it("verifies every hardcoded homepage problem slug exists in packages/problems", () => {
    const diskSlugs = getDiskProblemSlugs()
    const referencedSlugs = getReferencedHomepageProblemSlugs()

    expect(referencedSlugs.length).toBeGreaterThanOrEqual(4)
    expect(referencedSlugs).toContain(PREFERRED_STARTER_SANDBOX_SLUG)

    for (const slug of referencedSlugs) {
      expect(
        diskSlugs.has(slug),
        `Expected problem slug "${slug}" on disk`,
      ).toBe(true)
      const configPath = path.join(PROBLEMS_DIR, slug, "config.ts")
      expect(
        fs.existsSync(configPath),
        `Expected config.ts for "${slug}"`,
      ).toBe(true)
    }
  })

  it("matches TerminalPreview scenario titles, difficulties, and grading modes against problem configs", () => {
    expect(TERMINAL_PREVIEW_SCENARIOS.length).toBe(3)
    const ids = new Set(TERMINAL_PREVIEW_SCENARIOS.map((s) => s.id))
    expect(ids.size).toBe(TERMINAL_PREVIEW_SCENARIOS.length)

    for (const scenario of TERMINAL_PREVIEW_SCENARIOS) {
      const configSource = fs.readFileSync(
        path.join(PROBLEMS_DIR, scenario.problemSlug, "config.ts"),
        "utf8",
      )
      expect(configSource).toContain(`title: "${scenario.problemTitle}"`)
      expect(configSource).toContain(`difficulty: "${scenario.difficulty}"`)
      if (scenario.gradingMode === "live_verify") {
        expect(configSource).toContain(`grading_mode: "live_verify"`)
      }
      expect(scenario.passedCount).toBe(scenario.totalCount)
      expect(scenario.checks.length).toBeGreaterThanOrEqual(3)
    }
  })
})

describe("resolveHeroCtaConfig", () => {
  const sampleProblems = [
    {
      id: 54,
      slug: "five-hundred-reasons",
      title: "Five Hundred Reasons",
      description: "Find the guilty endpoint.",
      difficulty: "medium" as const,
    },
    {
      id: 1,
      slug: "say-hello",
      title: "Say Hello to the Shell",
      description: 'Print "Hello, World!"',
      difficulty: "easy" as const,
    },
    {
      id: 2,
      slug: "cat-out-loud",
      title: "Cat Out Loud",
      description: "Print file contents.",
      difficulty: "easy" as const,
    },
  ]

  it("happy path: prefers say-hello as the instant sandbox CTA and formats dynamic counts", () => {
    const config = resolveHeroCtaConfig(sampleProblems, 60)

    expect(config).toEqual({
      starterSlug: "say-hello",
      starterHref: "/problems/say-hello",
      starterTitle: "Say Hello to the Shell",
      browseHref: "/browse",
      browseLabel: "Explore All 3 Labs",
      lfcsHref: "/tracks/lfcs",
      lfcsLabel: "LFCS Track (60 labs)",
    })
  })

  it("falls back to the lowest-ID easy problem when say-hello is absent", () => {
    const withoutStarter = sampleProblems.filter((p) => p.slug !== "say-hello")
    const config = resolveHeroCtaConfig(withoutStarter)

    expect(config.starterSlug).toBe("cat-out-loud")
    expect(config.starterHref).toBe("/problems/cat-out-loud")
    expect(config.lfcsLabel).toBe("LFCS Track")
  })

  it("falls back to lowest-ID problem when no easy problems exist", () => {
    const onlyMedium = sampleProblems.filter((p) => p.difficulty !== "easy")
    const config = resolveHeroCtaConfig(onlyMedium)

    expect(config.starterSlug).toBe("five-hundred-reasons")
    expect(config.starterHref).toBe("/problems/five-hundred-reasons")
  })

  it("edge/failure path: falls back cleanly to /browse when catalog is empty", () => {
    const config = resolveHeroCtaConfig([], 0)

    expect(config).toEqual({
      starterSlug: null,
      starterHref: "/browse",
      starterTitle: "Interactive Sandbox",
      browseHref: "/browse",
      browseLabel: "Explore All Labs",
      lfcsHref: "/tracks/lfcs",
      lfcsLabel: "LFCS Track",
    })
  })
})

describe("buildHomepageDailyHighlight", () => {
  const sampleProblems = [
    {
      id: 1,
      slug: "say-hello",
      title: "Say Hello to the Shell",
      description: "Run `echo` to greet the shell.",
      difficulty: "easy" as const,
    },
    {
      id: 54,
      slug: "five-hundred-reasons",
      title: "Five Hundred Reasons",
      description: "Inspect `access.log`   for 5xx spikes.",
      difficulty: "medium" as const,
    },
  ]

  it("happy path: deterministically selects today's challenge and strips inline markdown", () => {
    const highlight = buildHomepageDailyHighlight(sampleProblems, "2026-12-14")

    expect(highlight).not.toBeNull()
    expect(highlight?.date).toBe("2026-12-14")
    expect(highlight?.dailyHref).toBe("/daily")
    expect(highlight?.problemHref).toBe(`/problems/${highlight?.slug}`)
    expect(highlight?.description).not.toContain("`")
    expect(highlight?.description).not.toContain("  ")
  })

  it("failure path: returns null for an empty problem catalog", () => {
    expect(buildHomepageDailyHighlight([], "2026-12-14")).toBeNull()
  })

  it("failure path: returns null instead of throwing on invalid UTC dates", () => {
    expect(buildHomepageDailyHighlight(sampleProblems, "2026-02-31")).toBeNull()
    expect(buildHomepageDailyHighlight(sampleProblems, "not-a-date")).toBeNull()
  })
})

describe("buildHomepageExamHighlights", () => {
  it("happy path: formats default LFCS & CKAD Full Mock and Quick Practice templates", () => {
    const exams = buildHomepageExamHighlights()

    expect(exams).toHaveLength(4)
    expect(exams[0]).toMatchObject({
      slug: "lfcs-full-mock",
      durationMinutes: 120,
      questionCount: 15,
      passingScore: 67,
      summaryLine: "120 min · 15 tasks · 67% pass",
    })
    expect(exams[1]).toMatchObject({
      slug: "lfcs-quick-mock",
      durationMinutes: 45,
      questionCount: 6,
      passingScore: 67,
      summaryLine: "45 min · 6 tasks · 67% pass",
    })
    expect(exams[2]).toMatchObject({
      slug: "ckad-full-mock",
      durationMinutes: 120,
      questionCount: 10,
      passingScore: 66,
      summaryLine: "120 min · 10 tasks · 66% pass",
    })
    expect(exams[3]).toMatchObject({
      slug: "ckad-quick-mock",
      durationMinutes: 45,
      questionCount: 5,
      passingScore: 66,
      summaryLine: "45 min · 5 tasks · 66% pass",
    })
  })

  it("edge path: returns empty array when given an empty template list", () => {
    expect(buildHomepageExamHighlights([])).toEqual([])
  })
})

describe("resolveTerminalPreviewScenarios & resolveActiveTerminalScenario", () => {
  it("happy path: returns all scenarios when available slugs cover them", () => {
    const diskSlugs = getDiskProblemSlugs()
    const resolved = resolveTerminalPreviewScenarios(diskSlugs)

    expect(resolved).toHaveLength(TERMINAL_PREVIEW_SCENARIOS.length)
  })

  it("filters out scenarios whose slugs are not in the supplied catalog", () => {
    const resolved = resolveTerminalPreviewScenarios(["five-hundred-reasons"])

    expect(resolved).toHaveLength(1)
    expect(resolved[0]?.problemSlug).toBe("five-hundred-reasons")
  })

  it("resolves active scenario by ID and falls back to the first on unknown IDs", () => {
    const active = resolveActiveTerminalScenario(
      TERMINAL_PREVIEW_SCENARIOS,
      "lfcs-admin",
    )
    expect(active.problemSlug).toBe("lfcs-fix-broken-nginx")

    const fallback = resolveActiveTerminalScenario(
      TERMINAL_PREVIEW_SCENARIOS,
      "non-existent-tab",
    )
    expect(fallback.id).toBe(TERMINAL_PREVIEW_SCENARIOS[0]?.id)
  })

  it("failure path: throws an explicit error when given an empty scenario list", () => {
    expect(() => resolveActiveTerminalScenario([], "log-forensics")).toThrow(
      /at least one scenario/,
    )
  })
})

describe("resolveTerminalTabIndex", () => {
  it("happy path: navigates ArrowRight, ArrowLeft, Home, and End with wrap-around", () => {
    expect(resolveTerminalTabIndex("ArrowRight", 0, 3)).toBe(1)
    expect(resolveTerminalTabIndex("ArrowRight", 2, 3)).toBe(0)
    expect(resolveTerminalTabIndex("ArrowLeft", 0, 3)).toBe(2)
    expect(resolveTerminalTabIndex("ArrowLeft", 2, 3)).toBe(1)
    expect(resolveTerminalTabIndex("Home", 2, 3)).toBe(0)
    expect(resolveTerminalTabIndex("End", 0, 3)).toBe(2)
  })

  it("edge/failure path: returns null for unhandled keys or empty tab lists", () => {
    expect(resolveTerminalTabIndex("Enter", 0, 3)).toBeNull()
    expect(resolveTerminalTabIndex("Tab", 1, 3)).toBeNull()
    expect(resolveTerminalTabIndex("ArrowRight", 0, 0)).toBeNull()
  })
})
