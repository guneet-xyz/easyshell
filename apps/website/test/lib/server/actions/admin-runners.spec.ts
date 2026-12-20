import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const listQueryMock = vi.fn().mockResolvedValue({ runners: [] })
const heartbeatRowsMock = vi.fn().mockResolvedValue([])
const dbSelectMock = vi.fn(() => ({
  from: heartbeatRowsMock,
}))

function makeCoordinatorClient() {
  return {
    admin: {
      runners: {
        list: { query: listQueryMock },
      },
    },
  }
}

const createCoordinatorClientMock = vi
  .fn()
  .mockImplementation(makeCoordinatorClient)

vi.mock("@easyshell/coordinator/client", () => ({
  createCoordinatorClient: createCoordinatorClientMock,
}))

vi.mock("@easyshell/db/schema", () => ({
  runnerHeartbeats: {
    runnerId: "runner_heartbeat.runner_id",
    reportedAt: "runner_heartbeat.reported_at",
    sessionConcurrencyUsed: "runner_heartbeat.session_concurrency_used",
    sessionConcurrencyMax: "runner_heartbeat.session_concurrency_max",
    submissionConcurrencyUsed: "runner_heartbeat.submission_concurrency_used",
    submissionConcurrencyMax: "runner_heartbeat.submission_concurrency_max",
  },
}))

vi.mock("@/db", () => ({
  db: {
    select: dbSelectMock,
  },
}))

vi.mock("@/env", () => ({
  env: {
    COORDINATOR_URL: "http://localhost:4100",
    WEBSITE_TOKEN: "tok",
    ADMIN_EMAILS: "admin@example.com",
  },
}))

const requireAdminMock = vi.fn().mockResolvedValue({
  id: "u-1",
  email: "admin@example.com",
  name: "Admin",
  username: "admin",
})

vi.mock("@/lib/server/admin", () => ({
  requireAdmin: requireAdminMock,
}))

// ─── SUT import (dynamic, after mocks) ──────────────────────────────────────
const adminRunnersModule = await import("@/lib/server/actions/admin-runners")
const { listRunners } = adminRunnersModule

beforeEach(() => {
  vi.clearAllMocks()
  requireAdminMock.mockResolvedValue({
    id: "u-1",
    email: "admin@example.com",
    name: "Admin",
    username: "admin",
  })
  listQueryMock.mockResolvedValue({ runners: [] })
  heartbeatRowsMock.mockResolvedValue([])
  dbSelectMock.mockImplementation(() => ({
    from: heartbeatRowsMock,
  }))
  createCoordinatorClientMock.mockImplementation(makeCoordinatorClient)
})

describe("admin-runners read-only boundary", () => {
  it("exports ONLY read-only listRunners and removes all runner mutation server actions", () => {
    const exportedFns = Object.entries(adminRunnersModule)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name)

    expect(exportedFns).toEqual(["listRunners"])
    expect("createRunner" in adminRunnersModule).toBe(false)
    expect("revokeRunner" in adminRunnersModule).toBe(false)
    expect("rotateRunnerToken" in adminRunnersModule).toBe(false)
    expect("updateRunnerLabels" in adminRunnersModule).toBe(false)
  })
})

describe("listRunners", () => {
  it("calls requireAdmin('/admin/runners'), attaches heartbeat usage, and returns non-secret fields only", async () => {
    const registeredAt = new Date("2026-12-10T00:00:00Z")
    const lastSeenAt = new Date("2026-12-17T12:00:00Z")
    const reportedAt = new Date("2026-12-17T12:00:00Z")

    listQueryMock.mockResolvedValueOnce({
      runners: [
        {
          id: "r-1",
          name: "kojiro",
          public_url: "http://100.64.0.10:4200",
          region: "home-lab",
          labels: { runtime: "alpine-shell,linux-container", priority: "100" },
          version: "0.17.0",
          status: "active",
          last_seen_at: lastSeenAt,
          revoked_at: null,
          registered_at: registeredAt,
          capabilities: [
            { mode: "session", concurrency: 64 },
            { mode: "submission", concurrency: 8 },
          ],
          host_memory: {
            mem_total_mb: 30_720,
            mem_available_mb: 25_088,
            effective_free_mem_mb: 18_944,
            min_free_mem_mb: 6_144,
            // Extra unexpected field must be stripped by allowlist
            internal_secret: "should-never-leak",
          },
          // Defensive test: even if unexpected secret-like fields appear in payload,
          // listRunners must not forward them.
          secretHash: "should-never-leak",
          runner_token: "should-never-leak",
        },
        {
          id: "r-2",
          name: "staging-vm",
          public_url: "http://100.64.0.11:4200",
          region: null,
          labels: { runtime: "linux-systemd" },
          version: null,
          status: "stale",
          last_seen_at: registeredAt,
          revoked_at: null,
          registered_at: registeredAt,
          capabilities: [{ mode: "session", concurrency: 16 }],
        },
      ],
    })

    heartbeatRowsMock.mockResolvedValueOnce([
      {
        runnerId: "r-1",
        reportedAt,
        sessionConcurrencyUsed: 12,
        sessionConcurrencyMax: 64,
        submissionConcurrencyUsed: 2,
        submissionConcurrencyMax: 8,
      },
    ])

    const result = await listRunners()

    expect(requireAdminMock).toHaveBeenCalledTimes(1)
    expect(requireAdminMock).toHaveBeenCalledWith("/admin/runners")
    expect(listQueryMock).toHaveBeenCalledTimes(1)
    expect(dbSelectMock).toHaveBeenCalledTimes(1)
    expect(heartbeatRowsMock).toHaveBeenCalledTimes(1)

    expect(result).toEqual({
      runners: [
        {
          id: "r-1",
          name: "kojiro",
          region: "home-lab",
          labels: { runtime: "alpine-shell,linux-container", priority: "100" },
          version: "0.17.0",
          status: "active",
          last_seen_at: lastSeenAt,
          revoked_at: null,
          registered_at: registeredAt,
          capabilities: [
            { mode: "session", concurrency: 64 },
            { mode: "submission", concurrency: 8 },
          ],
          heartbeat: {
            reportedAt,
            sessionUsed: 12,
            sessionMax: 64,
            submissionUsed: 2,
            submissionMax: 8,
          },
          hostMemory: {
            memTotalMb: 30_720,
            memAvailableMb: 25_088,
            effectiveFreeMemMb: 18_944,
            minFreeMemMb: 6_144,
          },
        },
        {
          id: "r-2",
          name: "staging-vm",
          region: null,
          labels: { runtime: "linux-systemd" },
          version: null,
          status: "stale",
          last_seen_at: registeredAt,
          revoked_at: null,
          registered_at: registeredAt,
          capabilities: [{ mode: "session", concurrency: 16 }],
          heartbeat: null,
        },
      ],
    })

    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain("should-never-leak")
    expect(serialized).not.toContain("public_url")
    expect(serialized).not.toContain("100.64.0.10")
  })

  it("instantiates the coordinator client with env.WEBSITE_TOKEN and a UUID correlationId", async () => {
    await listRunners()

    expect(createCoordinatorClientMock).toHaveBeenCalledTimes(1)
    const opts = createCoordinatorClientMock.mock.calls[0]?.[0] as {
      url: string
      token: string
      correlationId?: string
    }
    expect(opts.url).toBe("http://localhost:4100")
    expect(opts.token).toBe("tok")
    expect(opts.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
  })

  it("strips sensitive label keys at the Server Action boundary before returning runners", async () => {
    const now = new Date("2026-12-17T12:00:00Z")
    listQueryMock.mockResolvedValueOnce({
      runners: [
        {
          id: "r-sec",
          name: "kojiro",
          public_url: "http://100.64.0.10:4200",
          region: "in-central",
          labels: {
            runtime: "alpine-shell,linux-container",
            priority: "100",
            tier: "primary",
            runner_token: "leaked-token-value",
            api_secret: "leaked-secret-value",
            secretHash: "leaked-hash-value",
            password: "leaked-password-value",
            private_key: "leaked-key-value",
            auth_header: "leaked-auth-value",
          },
          version: "0.17.0",
          status: "active",
          last_seen_at: now,
          revoked_at: null,
          registered_at: now,
          capabilities: [{ mode: "session", concurrency: 64 }],
        },
      ],
    })

    const result = await listRunners()

    expect(result.runners).toHaveLength(1)
    expect(result.runners[0]?.labels).toEqual({
      runtime: "alpine-shell,linux-container",
      priority: "100",
      tier: "primary",
    })

    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain("leaked-token-value")
    expect(serialized).not.toContain("leaked-secret-value")
    expect(serialized).not.toContain("leaked-hash-value")
    expect(serialized).not.toContain("leaked-password-value")
    expect(serialized).not.toContain("leaked-key-value")
    expect(serialized).not.toContain("leaked-auth-value")
  })

  it("throws Response(403) BEFORE touching the coordinator or database when requireAdmin rejects", async () => {
    requireAdminMock.mockRejectedValueOnce(
      new Response("Forbidden", { status: 403 }),
    )

    const err = await listRunners().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Response)
    if (err instanceof Response) {
      expect(err.status).toBe(403)
    }
    expect(createCoordinatorClientMock).not.toHaveBeenCalled()
    expect(listQueryMock).not.toHaveBeenCalled()
    expect(dbSelectMock).not.toHaveBeenCalled()
    expect(heartbeatRowsMock).not.toHaveBeenCalled()
  })
})
