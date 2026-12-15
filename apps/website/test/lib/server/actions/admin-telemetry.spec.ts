import { getTableConfig } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks MUST be registered before importing the SUT ──────────────────────

const { requireAdminMock, dbQueryQueue, getProblemsMock, getPublicInfoMock } =
  vi.hoisted(() => ({
    requireAdminMock: vi.fn(),
    dbQueryQueue: [] as Array<unknown[]>,
    getProblemsMock: vi.fn(),
    getPublicInfoMock: vi.fn(),
  }))

vi.mock("@/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    ADMIN_EMAILS: "admin@test.local",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@easyshell/db/schema", () => ({
  submissions: {
    id: "submissions.id",
    problemId: "submissions.problemId",
    submittedAt: "submissions.submittedAt",
  },
  submissionTestcases: {
    submissionId: "submission_testcases.submissionId",
    passed: "submission_testcases.passed",
  },
  telemetryEvents: {
    id: "telemetry_events.id",
    eventName: "telemetry_events.eventName",
    route: "telemetry_events.route",
    problemSlug: "telemetry_events.problemSlug",
    properties: "telemetry_events.properties",
    createdAt: "telemetry_events.createdAt",
  },
}))

vi.mock("@/lib/server/admin", () => ({
  requireAdmin: requireAdminMock,
}))

vi.mock("@/lib/server/problems", () => ({
  getProblems: getProblemsMock,
  getPublicProblemInfo: getPublicInfoMock,
}))

function createSelectChain() {
  const chain: Record<string, unknown> = {}
  chain.from = vi.fn(() => chain)
  chain.innerJoin = vi.fn(() => chain)
  chain.where = vi.fn(() => chain)
  chain.groupBy = vi.fn(() => chain)
  chain.orderBy = vi.fn(() => chain)
  chain.as = vi.fn(() => ({
    problemId: "graded_submissions.problemId",
    passed: "graded_submissions.passed",
  }))
  chain.limit = vi.fn(async () => dbQueryQueue.shift() ?? [])
  return chain
}

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => createSelectChain()),
  },
}))

const { getAdminTelemetryOverview } =
  await import("@/lib/server/actions/admin-telemetry")

beforeEach(() => {
  vi.clearAllMocks()
  dbQueryQueue.length = 0
  requireAdminMock.mockResolvedValue({
    user: { id: "admin-1", email: "admin@test.local" },
  })
  getProblemsMock.mockResolvedValue(["say-hello", "lfcs-fix-broken-nginx"])
  getPublicInfoMock.mockImplementation(async (slug: string) => ({
    id: slug === "say-hello" ? 1 : 42,
    slug,
    title: slug,
  }))
})

describe("getAdminTelemetryOverview", () => {
  it("enforces requireAdmin before querying the database", async () => {
    requireAdminMock.mockRejectedValueOnce(
      new Response("Forbidden", { status: 403 }),
    )

    await expect(getAdminTelemetryOverview(7)).rejects.toBeInstanceOf(Response)
  })

  it("combines bounded funnel, CTA, lab telemetry, and submission pass/fail queries into the overview", async () => {
    const now = new Date("2026-12-14T05:00:00Z")
    // Order matches Promise.all in getAdminTelemetryOverview:
    // 1. featureRows
    dbQueryQueue.push([
      { eventName: "landing.cta_click", total: 100 },
      { eventName: "problem.view", total: 80 },
      { eventName: "terminal.launch", total: 60 },
      { eventName: "submission.submit", total: 20 },
      { eventName: "submission.evaluate", total: 10 },
      { eventName: "auth.signup", total: 10 },
      { eventName: "auth.guest_to_registered", total: 4 },
      { eventName: "daily.share", total: 6 },
      { eventName: "bug_report.open", total: 2 },
    ])
    // 2. landingCtaRows
    dbQueryQueue.push([
      { cta: "hero_live_sandbox", total: 70 },
      { cta: "daily_solve", total: 30 },
    ])
    // 3. problemSignalRows
    dbQueryQueue.push([
      {
        problemSlug: "lfcs-fix-broken-nginx",
        problemViews: 80,
        terminalLaunches: 60,
        terminalResets: 5,
        terminalErrors: 3,
        hintReveals: 12,
        bugReportOpens: 2,
      },
    ])
    // 4. submissionOutcomeRows (includes one unknown problemId 999 that must be skipped safely)
    dbQueryQueue.push([
      { problemId: 42, passedSubmissions: 10, failedSubmissions: 20 },
      { problemId: 999, passedSubmissions: 0, failedSubmissions: 5 },
    ])
    // 5. recentErrorRows
    dbQueryQueue.push([
      {
        id: 7,
        eventName: "terminal.error",
        route: "/problems/lfcs-fix-broken-nginx",
        problemSlug: "lfcs-fix-broken-nginx",
        properties: { correlationId: "ES-ABCDEF" },
        createdAt: now,
      },
    ])

    const overview = await getAdminTelemetryOverview(30)

    expect(overview.days).toBe(30)
    expect(overview.totalEvents).toBe(292)
    expect(overview.bugReportOpensCount).toBe(2)

    expect(overview.activationFunnel.steps.map((s) => s.count)).toEqual([
      100, 80, 60, 30,
    ])
    expect(overview.activationFunnel.steps[1]?.stepConversionPct).toBe(80)
    expect(overview.activationFunnel.steps[2]?.stepConversionPct).toBe(75)
    expect(overview.activationFunnel.steps[3]?.stepConversionPct).toBe(50)
    expect(overview.activationFunnel.authSignupCount).toBe(10)
    expect(overview.activationFunnel.authGuestToRegisteredCount).toBe(4)
    expect(overview.activationFunnel.dailyShareCount).toBe(6)
    expect(overview.activationFunnel.landingCtaBreakdown).toEqual([
      { cta: "hero_live_sandbox", count: 70 },
      { cta: "daily_solve", count: 30 },
    ])

    expect(overview.highFrictionLabs).toHaveLength(1)
    expect(overview.highFrictionLabs[0]).toMatchObject({
      problemSlug: "lfcs-fix-broken-nginx",
      problemViews: 80,
      terminalLaunches: 60,
      terminalResets: 5,
      terminalErrors: 3,
      hintReveals: 12,
      bugReportOpens: 2,
      passedSubmissions: 10,
      failedSubmissions: 20,
      passRatePct: 33.3,
      failRatePct: 66.7,
    })

    expect(overview.recentErrorEvents).toEqual([
      {
        id: 7,
        eventName: "terminal.error",
        route: "/problems/lfcs-fix-broken-nginx",
        problemSlug: "lfcs-fix-broken-nginx",
        properties: { correlationId: "ES-ABCDEF" },
        createdAt: now.toISOString(),
      },
    ])
  })

  it("handles completely empty tables without errors", async () => {
    dbQueryQueue.push([], [], [], [], [])

    const overview = await getAdminTelemetryOverview(7)

    expect(overview.totalEvents).toBe(0)
    expect(overview.activationFunnel.hasAnyActivity).toBe(false)
    expect(overview.highFrictionLabs).toEqual([])
    expect(overview.recentErrorEvents).toEqual([])
  })

  it("is backed by a covering submitted_at DESC index on easyshell_submissions (#582)", async () => {
    const actualSchema = await vi.importActual<
      typeof import("@easyshell/db/schema")
    >("@easyshell/db/schema")
    const tableConfig = getTableConfig(actualSchema.submissions)
    const coveringIndex = tableConfig.indexes.find(
      (idx) => idx.config.name === "submissions_submitted_at_problem_id_idx",
    )

    expect(coveringIndex).toBeDefined()
    expect(coveringIndex?.config.method ?? "btree").toBe("btree")
    expect(coveringIndex?.config.unique).toBe(false)
    expect(
      coveringIndex?.config.columns.map((col) => ({
        name: "name" in col ? col.name : null,
        order: "indexConfig" in col ? col.indexConfig?.order : null,
        nulls: "indexConfig" in col ? col.indexConfig?.nulls : null,
      })),
    ).toEqual([
      { name: "submitted_at", order: "desc", nulls: "first" },
      { name: "problem_id", order: "asc", nulls: "last" },
      { name: "id", order: "asc", nulls: "last" },
    ])
  })
})
