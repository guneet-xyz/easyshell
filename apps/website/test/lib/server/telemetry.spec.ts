import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks MUST be registered before importing the SUT ──────────────────────

const insertValuesSpy = vi.fn()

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

const { recordServerTelemetryEvent } = await import("@/lib/server/telemetry")

beforeEach(() => {
  vi.clearAllMocks()
  insertValuesSpy.mockResolvedValue([])
})

describe("recordServerTelemetryEvent", () => {
  it("normalizes route/slug, sanitizes properties, and inserts into telemetryEvents", async () => {
    await recordServerTelemetryEvent({
      userId: "user-123",
      eventName: "auth.signup",
      route: "login",
      problemSlug: "  ",
      properties: {
        source: "oauth",
        nested: { dropMe: true },
      },
    })

    expect(insertValuesSpy).toHaveBeenCalledWith({
      userId: "user-123",
      eventName: "auth.signup",
      route: "/login",
      problemSlug: null,
      properties: { source: "oauth" },
    })
  })

  it("swallows database errors so telemetry writes never break business flows", async () => {
    insertValuesSpy.mockRejectedValueOnce(new Error("connection refused"))

    await expect(
      recordServerTelemetryEvent({
        userId: "user-123",
        eventName: "auth.guest_to_registered",
        route: "/login",
      }),
    ).resolves.toBeUndefined()
  })
})
