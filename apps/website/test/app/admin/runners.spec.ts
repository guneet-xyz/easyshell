import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { RunnerRecord } from "@/app/admin/runners/_lib/runner-stats"

// ─── Mocks MUST be registered before importing the SUTs ──────────────────────

const { requireAdminMock, listRunnersMock, refreshMock } = vi.hoisted(() => ({
  requireAdminMock: vi.fn(),
  listRunnersMock: vi.fn(),
  refreshMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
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

vi.mock("@/lib/server/admin", () => ({
  requireAdmin: requireAdminMock,
}))

vi.mock("@/lib/server/actions/admin-runners", () => ({
  listRunners: listRunnersMock,
}))

// ─── SUT imports (after mocks) ───────────────────────────────────────────────

const {
  classifyHeartbeatFreshness,
  computeFleetSummary,
  computeHostMemoryMetrics,
  computeRunnerUsage,
  computeUtilization,
  formatMemoryGiB,
  formatRelativeAge,
  parseRunnerLabels,
} = await import("@/app/admin/runners/_lib/runner-stats")
const { RunnerFleetDashboard } =
  await import("@/app/admin/runners/_components/RunnerFleetDashboard")
const { default: AdminRunnersPage } = await import("@/app/admin/runners/page")

const FIXED_NOW = new Date("2026-12-17T12:00:00Z")

function makeRunner(overrides: Partial<RunnerRecord> = {}): RunnerRecord {
  return {
    id: "runner-uuid-0001",
    name: "kojiro",
    region: "in-central",
    labels: {
      runtime: "alpine-shell,linux-container",
      priority: "100",
      tier: "primary",
    },
    version: "0.17.0",
    status: "active",
    last_seen_at: new Date("2026-12-17T11:59:50Z"),
    revoked_at: null,
    registered_at: new Date("2026-12-10T12:00:00Z"),
    capabilities: [
      { mode: "session", concurrency: 64 },
      { mode: "submission", concurrency: 8 },
    ],
    heartbeat: {
      reportedAt: new Date("2026-12-17T11:59:50Z"),
      sessionUsed: 16,
      sessionMax: 64,
      submissionUsed: 2,
      submissionMax: 8,
    },
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  requireAdminMock.mockResolvedValue({
    id: "admin-1",
    email: "admin@example.com",
    name: "Admin",
    username: "admin",
  })
  listRunnersMock.mockResolvedValue({ runners: [] })
})

describe("runner-stats pure computations", () => {
  it("computes utilization percentages cleanly without NaN or Infinity on 0 max capacity and edge inputs", () => {
    expect(computeUtilization(0, 0)).toEqual({
      used: 0,
      max: 0,
      headroom: 0,
      pct: 0,
      barWidthPct: 0,
      level: "idle",
    })

    expect(computeUtilization(5, 0)).toEqual({
      used: 5,
      max: 0,
      headroom: 0,
      pct: 0,
      barWidthPct: 0,
      level: "idle",
    })

    expect(computeUtilization(Number.NaN, Number.NaN)).toEqual({
      used: 0,
      max: 0,
      headroom: 0,
      pct: 0,
      barWidthPct: 0,
      level: "idle",
    })

    expect(computeUtilization(-3, -10)).toEqual({
      used: 0,
      max: 0,
      headroom: 0,
      pct: 0,
      barWidthPct: 0,
      level: "idle",
    })

    expect(computeUtilization(16, 64)).toEqual({
      used: 16,
      max: 64,
      headroom: 48,
      pct: 25,
      barWidthPct: 25,
      level: "healthy",
    })

    expect(computeUtilization(48, 64)).toEqual({
      used: 48,
      max: 64,
      headroom: 16,
      pct: 75,
      barWidthPct: 75,
      level: "elevated",
    })

    expect(computeUtilization(60, 64)).toEqual({
      used: 60,
      max: 64,
      headroom: 4,
      pct: 94,
      barWidthPct: 94,
      level: "high",
    })

    // Over-capacity clamps visual bar width to 100 and headroom to 0
    expect(computeUtilization(70, 64)).toEqual({
      used: 70,
      max: 64,
      headroom: 0,
      pct: 109,
      barWidthPct: 100,
      level: "high",
    })
  })

  it("handles an empty runner list without NaN and marks all runtimes offline", () => {
    const { fleet, runners } = computeFleetSummary([], FIXED_NOW)

    expect(runners).toEqual([])
    expect(fleet.totalRunners).toBe(0)
    expect(fleet.activeCount).toBe(0)
    expect(fleet.staleCount).toBe(0)
    expect(fleet.drainingCount).toBe(0)
    expect(fleet.revokedCount).toBe(0)
    expect(fleet.deregisteredCount).toBe(0)
    expect(fleet.sessions).toEqual({
      used: 0,
      max: 0,
      headroom: 0,
      pct: 0,
      barWidthPct: 0,
      level: "idle",
    })
    expect(fleet.submissions).toEqual({
      used: 0,
      max: 0,
      headroom: 0,
      pct: 0,
      barWidthPct: 0,
      level: "idle",
    })
    expect(fleet.onlineRuntimeCount).toBe(0)
    expect(fleet.runtimeCoverage.every((item) => !item.online)).toBe(true)
    expect(fleet.runtimeCoverage.map((item) => item.runtime)).toEqual([
      "alpine-shell",
      "linux-container",
      "linux-systemd",
      "docker-dind",
      "k8s-cluster",
    ])
  })

  it("aggregates fleet session/submission usage and runtime availability ONLY across active runners", () => {
    const runners: RunnerRecord[] = [
      makeRunner({
        id: "r-active-1",
        name: "kojiro",
        status: "active",
        labels: { runtime: "alpine-shell,linux-container", priority: "100" },
        heartbeat: {
          reportedAt: FIXED_NOW,
          sessionUsed: 20,
          sessionMax: 80,
          submissionUsed: 4,
          submissionMax: 10,
        },
      }),
      makeRunner({
        id: "r-active-2",
        name: "default-runner",
        status: "active",
        labels: {}, // Implicitly supports alpine-shell only
        heartbeat: {
          reportedAt: FIXED_NOW,
          sessionUsed: 10,
          sessionMax: 20,
          submissionUsed: 1,
          submissionMax: 10,
        },
      }),
      makeRunner({
        id: "r-stale",
        name: "kvm-stale",
        status: "stale",
        labels: { runtime: "linux-systemd" },
        heartbeat: {
          reportedAt: new Date("2026-12-17T10:00:00Z"),
          sessionUsed: 5,
          sessionMax: 50,
          submissionUsed: 3,
          submissionMax: 10,
        },
      }),
      makeRunner({
        id: "r-draining",
        name: "draining-node",
        status: "draining",
        labels: { runtime: "docker-dind" },
        heartbeat: {
          reportedAt: FIXED_NOW,
          sessionUsed: 2,
          sessionMax: 10,
          submissionUsed: 0,
          submissionMax: 4,
        },
      }),
      makeRunner({
        id: "r-revoked",
        name: "old-runner",
        status: "revoked",
        labels: { runtime: "k8s-cluster" },
        heartbeat: null,
      }),
    ]

    const { fleet, runners: summaries } = computeFleetSummary(
      runners,
      FIXED_NOW,
    )

    expect(fleet.totalRunners).toBe(5)
    expect(fleet.activeCount).toBe(2)
    expect(fleet.staleCount).toBe(1)
    expect(fleet.drainingCount).toBe(1)
    expect(fleet.revokedCount).toBe(1)
    expect(fleet.deregisteredCount).toBe(0)

    // Only active runners contribute to fleet live usage: (20+10)/(80+20) = 30/100 (30%)
    expect(fleet.sessions).toMatchObject({
      used: 30,
      max: 100,
      headroom: 70,
      pct: 30,
    })
    // Active submissions: (4+1)/(10+10) = 5/20 (25%)
    expect(fleet.submissions).toMatchObject({
      used: 5,
      max: 20,
      headroom: 15,
      pct: 25,
    })

    // Runtime coverage: alpine-shell (2 active), linux-container (1 active), rest offline
    expect(fleet.onlineRuntimeCount).toBe(2)
    expect(fleet.runtimeCoverage).toEqual([
      {
        runtime: "alpine-shell",
        activeRunnerCount: 2,
        totalRunnerCount: 2,
        online: true,
      },
      {
        runtime: "linux-container",
        activeRunnerCount: 1,
        totalRunnerCount: 1,
        online: true,
      },
      {
        runtime: "linux-systemd",
        activeRunnerCount: 0,
        totalRunnerCount: 1,
        online: false,
      },
      {
        runtime: "docker-dind",
        activeRunnerCount: 0,
        totalRunnerCount: 1,
        online: false,
      },
      {
        runtime: "k8s-cluster",
        activeRunnerCount: 0,
        totalRunnerCount: 1,
        online: false,
      },
    ])

    // Active runners sorted first alphabetically, followed by draining, stale, revoked
    expect(summaries.map((s) => s.runner.name)).toEqual([
      "default-runner",
      "kojiro",
      "draining-node",
      "kvm-stale",
      "old-runner",
    ])
  })

  it("extracts priority, falls back to capability concurrency when heartbeat is null, and strips sensitive label keys", () => {
    const parsed = parseRunnerLabels({
      runtime: "linux-systemd, linux-container",
      priority: "50",
      tier: "dedicated",
      runner_token: "super-secret-value",
      api_secret: "another-secret",
      secretHash: "deadbeef",
    })

    expect(parsed.explicitRuntimes).toEqual([
      "linux-systemd",
      "linux-container",
    ])
    expect(parsed.isDefaultRuntime).toBe(false)
    expect(parsed.priority).toBe("50")
    expect(parsed.metadataLabels).toEqual([["tier", "dedicated"]])

    const noHeartbeatRunner = makeRunner({
      heartbeat: null,
      capabilities: [
        { mode: "session", concurrency: 32 },
        { mode: "submission", concurrency: 4 },
      ],
    })
    const summary = computeRunnerUsage(noHeartbeatRunner, FIXED_NOW)
    expect(summary.hasHeartbeat).toBe(false)
    expect(summary.sessions).toMatchObject({
      used: 0,
      max: 32,
      headroom: 32,
      pct: 0,
    })
    expect(summary.submissions).toMatchObject({
      used: 0,
      max: 4,
      headroom: 4,
      pct: 0,
    })
  })

  it("formats relative heartbeat age and freshness thresholds cleanly", () => {
    expect(formatRelativeAge(new Date("2026-12-17T11:59:58Z"), FIXED_NOW)).toBe(
      "just now",
    )
    expect(formatRelativeAge(new Date("2026-12-17T11:59:45Z"), FIXED_NOW)).toBe(
      "15s ago",
    )
    expect(formatRelativeAge(new Date("2026-12-17T11:55:00Z"), FIXED_NOW)).toBe(
      "5m ago",
    )
    expect(formatRelativeAge(new Date("2026-12-17T09:00:00Z"), FIXED_NOW)).toBe(
      "3h ago",
    )
    expect(formatRelativeAge(new Date("2026-12-15T12:00:00Z"), FIXED_NOW)).toBe(
      "2d ago",
    )
    expect(formatRelativeAge("invalid-date", FIXED_NOW)).toBe("unknown")

    expect(
      classifyHeartbeatFreshness(new Date("2026-12-17T11:59:50Z"), FIXED_NOW),
    ).toBe("fresh")
    expect(
      classifyHeartbeatFreshness(new Date("2026-12-17T11:59:00Z"), FIXED_NOW),
    ).toBe("aging")
    expect(
      classifyHeartbeatFreshness(new Date("2026-12-17T11:55:00Z"), FIXED_NOW),
    ).toBe("stale")
  })

  it("computes Host RAM metrics cleanly, handles 0 total without NaN, and flags high pressure when floor is reached", () => {
    expect(computeHostMemoryMetrics(null)).toBeNull()
    expect(computeHostMemoryMetrics(undefined)).toBeNull()

    expect(
      computeHostMemoryMetrics({
        memTotalMb: 0,
        memAvailableMb: 0,
        effectiveFreeMemMb: 0,
        minFreeMemMb: 0,
      }),
    ).toEqual({
      usedMb: 0,
      totalMb: 0,
      availableMb: 0,
      effectiveFreeMb: 0,
      minFreeMb: 0,
      pct: 0,
      barWidthPct: 0,
      level: "idle",
    })

    // 5.5 / 30.0 GiB used (18%), 24.5 GiB free, 18.5 GiB schedulable, 6.0 GiB floor
    expect(
      computeHostMemoryMetrics({
        memTotalMb: 30_720,
        memAvailableMb: 25_088,
        effectiveFreeMemMb: 18_944,
        minFreeMemMb: 6_144,
      }),
    ).toEqual({
      usedMb: 5_632,
      totalMb: 30_720,
      availableMb: 25_088,
      effectiveFreeMb: 18_944,
      minFreeMb: 6_144,
      pct: 18,
      barWidthPct: 18,
      level: "healthy",
    })

    // Even at 80% used, 0 schedulable RAM (at minFree floor) escalates level to "high"
    expect(
      computeHostMemoryMetrics({
        memTotalMb: 30_720,
        memAvailableMb: 6_144,
        effectiveFreeMemMb: 0,
        minFreeMemMb: 6_144,
      })?.level,
    ).toBe("high")

    expect(formatMemoryGiB(5_632)).toBe("5.5")
    expect(formatMemoryGiB(30_720)).toBe("30.0")
    expect(formatMemoryGiB(25_088)).toBe("24.5")
  })
})

describe("/admin/runners read-only dashboard rendering", () => {
  it("renders fleet KPIs, runtime coverage badges, per-runner utilization bars, and ZERO mutation UI", async () => {
    listRunnersMock.mockResolvedValueOnce({
      runners: [
        makeRunner({
          id: "runner-kojiro-1234",
          name: "kojiro",
          status: "active",
          labels: {
            runtime: "alpine-shell,linux-container",
            priority: "100",
            host: "ryzen-7600x",
            secret_token: "never-render-this-secret",
          },
          heartbeat: {
            reportedAt: new Date("2026-12-17T11:59:50Z"),
            sessionUsed: 16,
            sessionMax: 64,
            submissionUsed: 2,
            submissionMax: 8,
          },
        }),
        makeRunner({
          id: "runner-stale-5678",
          name: "kvm-backup",
          status: "stale",
          labels: { runtime: "linux-systemd" },
          heartbeat: {
            reportedAt: new Date("2026-12-17T11:00:00Z"),
            sessionUsed: 0,
            sessionMax: 0,
            submissionUsed: 0,
            submissionMax: 0,
          },
        }),
      ],
    })

    const element = await AdminRunnersPage()
    const html = renderToStaticMarkup(element)

    // Strict read-only invariant: ZERO forms, inputs, textareas, or mutation buttons
    expect(html).not.toMatch(/<form\b/i)
    expect(html).not.toMatch(/<input\b/i)
    expect(html).not.toMatch(/<textarea\b/i)
    expect(html).not.toContain("Create runner")
    expect(html).not.toContain("Rotate token")
    expect(html).not.toContain("Revoke runner")
    expect(html).not.toContain("Save labels")
    expect(html).not.toContain("Edit labels")
    expect(html).not.toContain("RUNNER_TOKEN")
    expect(html).not.toContain("never-render-this-secret")

    // Exactly ONE button on the page: the manual Refresh button
    const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/gi) ?? []
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toContain('data-testid="refresh-runners-button"')
    expect(buttons[0]).toContain("Refresh")

    // Top 4 KPI cards
    expect(html).toContain('data-testid="kpi-active-runners"')
    expect(html).toContain('data-testid="kpi-live-sessions"')
    expect(html).toContain('data-testid="kpi-live-submissions"')
    expect(html).toContain('data-testid="kpi-runtime-coverage"')
    expect(html).toContain("1 / 2")
    expect(html).toContain("1 stale")
    expect(html).toContain("16 / 64")
    expect(html).toContain("25%")
    expect(html).toContain("2 / 8")
    expect(html).toContain("2 / 5 online")

    // Runtime availability badges (online vs offline) & WCAG AA contrast (no text-neutral-500 or opacity-80)
    expect(html).toContain(
      'data-testid="runtime-coverage-alpine-shell" data-online="true"',
    )
    expect(html).toContain(
      'data-testid="runtime-coverage-linux-container" data-online="true"',
    )
    expect(html).toContain(
      'data-testid="runtime-coverage-linux-systemd" data-online="false"',
    )
    expect(html).not.toContain("text-neutral-500")
    expect(html).not.toContain("opacity-80")
    expect(html).toContain("text-neutral-600")

    // Per-runner details: priority badge, runtime pills, utilization progress bars, no NaN
    expect(html).toContain('data-testid="runner-card-kojiro"')
    expect(html).toContain('data-testid="runner-priority-kojiro"')
    expect(html).toContain("priority: 100")
    expect(html).toContain("host=ryzen-7600x")
    expect(html).toContain('data-testid="runner-card-kvm-backup"')
    expect(html).not.toContain('data-testid="runner-priority-kvm-backup"')
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuetext="25% (16 of 64)"')
    expect(html).toContain('aria-valuetext="25% (2 of 8)"')
    expect(html).not.toContain("NaN")
    expect(html).not.toContain("Infinity")
  })

  it("clamps aria-valuenow to 0..100 and reports exact over-capacity usage in aria-valuetext", () => {
    const html = renderToStaticMarkup(
      React.createElement(RunnerFleetDashboard, {
        runners: [
          makeRunner({
            name: "overloaded",
            status: "active",
            heartbeat: {
              reportedAt: FIXED_NOW,
              sessionUsed: 70,
              sessionMax: 64,
              submissionUsed: 12,
              submissionMax: 8,
            },
          }),
        ],
        now: FIXED_NOW,
      }),
    )

    const progressBars =
      html.match(/<div\b[^>]*role="progressbar"[^>]*>/gi) ?? []
    expect(progressBars).toHaveLength(4)

    for (const bar of progressBars) {
      const valueNowMatch = bar.match(/aria-valuenow="(\d+)"/)
      expect(valueNowMatch).not.toBeNull()
      const valueNow = Number(valueNowMatch?.[1])
      expect(valueNow).toBeGreaterThanOrEqual(0)
      expect(valueNow).toBeLessThanOrEqual(100)
      expect(valueNow).toBe(100)
    }

    expect(html).toContain('aria-valuetext="109% (70 of 64)"')
    expect(html).toContain('aria-valuetext="150% (12 of 8)"')
  })

  it("renders accessible Host RAM progress bar with clamped aria-valuenow when hostMemory is present and omits it when absent", () => {
    const html = renderToStaticMarkup(
      React.createElement(RunnerFleetDashboard, {
        runners: [
          makeRunner({
            id: "r-kojiro",
            name: "kojiro",
            status: "active",
            hostMemory: {
              memTotalMb: 30_720,
              memAvailableMb: 25_088,
              effectiveFreeMemMb: 18_944,
              minFreeMemMb: 6_144,
            },
          }),
          makeRunner({
            id: "r-legacy",
            name: "legacy",
            status: "active",
            hostMemory: null,
          }),
        ],
        now: FIXED_NOW,
      }),
    )

    expect(html).toContain('data-testid="runner-host-memory-kojiro"')
    expect(html).toContain("Host RAM")
    expect(html).toContain("5.5 / 30.0 GiB used")
    expect(html).toContain("24.5 GiB free")
    expect(html).toContain("18.5 GiB schedulable")
    expect(html).toContain("6.0 GiB floor")
    expect(html).toContain('aria-label="kojiro host memory utilization"')
    expect(html).toContain('aria-valuenow="18"')
    expect(html).toContain(
      'aria-valuetext="18% (5.5 / 30.0 GiB used, 24.5 GiB free)"',
    )
    expect(html).not.toContain('data-testid="runner-host-memory-legacy"')
    expect(html).not.toContain("text-neutral-500")
    expect(html).not.toContain("opacity-80")
    expect(html).not.toContain("NaN")
  })

  it("renders empty runner fleet gracefully without NaN or create-runner prompts", () => {
    const html = renderToStaticMarkup(
      React.createElement(RunnerFleetDashboard, {
        runners: [],
        now: FIXED_NOW,
      }),
    )

    expect(html).toContain('data-testid="runners-empty-state"')
    expect(html).toContain("No runners registered")
    expect(html).toContain("0 / 0")
    expect(html).toContain("0%")
    expect(html).toContain("0 / 5 online")
    expect(html).not.toContain("Create one below")
    expect(html).not.toContain("NaN")
    expect(html).not.toMatch(/<form\b/i)
  })

  it("renders Forbidden when requireAdmin rejects with a 403 Response", async () => {
    requireAdminMock.mockRejectedValueOnce(
      new Response("Forbidden", { status: 403 }),
    )

    const element = await AdminRunnersPage()
    const html = renderToStaticMarkup(element)

    expect(html).toContain("Not authorized")
    expect(listRunnersMock).not.toHaveBeenCalled()
  })
})
