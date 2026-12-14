import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks MUST be registered before importing the SUT ──────────────────────

const { insertValuesSpy, authMock } = vi.hoisted(() => ({
  insertValuesSpy: vi.fn(),
  authMock: vi.fn(),
}))

vi.mock("@/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    ADMIN_EMAILS: "admin@test.local",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    TRUSTED_PROXIES: "127.0.0.1",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("@easyshell/db/schema", () => ({
  telemetryEvents: "telemetry_events_table",
}))

vi.mock("@/db", () => ({
  db: {
    insert: vi.fn(() => ({
      values: insertValuesSpy,
    })),
  },
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

const { POST } = await import("@/app/api/telemetry/route")

beforeEach(() => {
  vi.clearAllMocks()
  insertValuesSpy.mockResolvedValue([])
  authMock.mockResolvedValue({ user: { id: "user-1" } })
})

describe("POST /api/telemetry", () => {
  it("accepts valid client funnel events (landing.cta_click, problem.view, daily.share)", async () => {
    const req = new Request("http://localhost:3000/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        events: [
          {
            eventName: "landing.cta_click",
            route: "/",
            problemSlug: "say-hello",
            properties: { cta: "hero_live_sandbox" },
          },
          {
            eventName: "problem.view",
            route: "/problems/say-hello",
            problemSlug: "say-hello",
          },
          {
            eventName: "daily.share",
            route: "/daily",
            problemSlug: "say-hello",
            properties: { solved: true },
          },
        ],
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ accepted: 3 })
    expect(insertValuesSpy).toHaveBeenCalledTimes(1)
  })

  it("rejects client-submitted server-only auth events with 400", async () => {
    const req = new Request("http://localhost:3000/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventName: "auth.signup",
        route: "/login",
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: "Server-only telemetry events cannot be submitted by clients.",
    })
    expect(insertValuesSpy).not.toHaveBeenCalled()
  })

  it("rejects unbounded landing CTA identifiers with 400", async () => {
    const req = new Request("http://localhost:3000/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventName: "landing.cta_click",
        route: "/",
        properties: { cta: "random-unbounded-cta" },
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
    expect(insertValuesSpy).not.toHaveBeenCalled()
  })
})
