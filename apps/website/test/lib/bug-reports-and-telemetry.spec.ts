import { describe, expect, it, vi } from "vitest"

import {
  createBugReportSchema,
  MAX_BUG_BREADCRUMBS,
  MAX_BUG_REPLAY_BYTES,
} from "@/lib/bug-reports"
import {
  MAX_TELEMETRY_BATCH_SIZE,
  MAX_TELEMETRY_PROPERTIES_BYTES,
  sanitizeTelemetryProperties,
  TELEMETRY_EVENT_NAMES,
  telemetryPayloadSchema,
} from "@/lib/telemetry"

vi.mock("@/db", () => ({
  db: {},
}))

const { SlidingWindowRateLimiter } = await import("@/lib/server/rate-limit")

describe("createBugReportSchema", () => {
  const validBase = {
    category: "terminal" as const,
    description: "Terminal disconnected right after pressing Reset Sandbox.",
    pageUrl: "/problems/lfcs-grep-basics",
    problemSlug: "lfcs-grep-basics",
    terminalSessionId: 42,
  }

  it("accepts a valid bug report payload with breadcrumbs and replay", () => {
    const parsed = createBugReportSchema.safeParse({
      ...validBase,
      breadcrumbs: [
        {
          timestamp: "2026-12-11T12:00:00.000Z",
          category: "terminal",
          message: "PTY WebSocket closed (code 1006)",
        },
      ],
      replayEvents: JSON.stringify([
        { type: 4, timestamp: 1 },
        { type: 2, timestamp: 2 },
      ]),
    })

    expect(parsed.success).toBe(true)
  })

  it("rejects descriptions shorter than 10 characters or longer than 4000 characters", () => {
    expect(
      createBugReportSchema.safeParse({ ...validBase, description: "short" })
        .success,
    ).toBe(false)
    expect(
      createBugReportSchema.safeParse({
        ...validBase,
        description: "a".repeat(4001),
      }).success,
    ).toBe(false)
  })

  it("rejects more than 50 breadcrumbs", () => {
    const breadcrumbs = Array.from({ length: MAX_BUG_BREADCRUMBS + 1 }).map(
      (_, idx) => ({
        timestamp: "2026-12-11T12:00:00.000Z",
        category: "console" as const,
        message: `crumb ${idx}`,
      }),
    )

    const result = createBugReportSchema.safeParse({
      ...validBase,
      breadcrumbs,
    })
    expect(result.success).toBe(false)
  })

  it("rejects oversized replay payloads (> 512 KiB) and invalid replay JSON", () => {
    const oversizedReplay = JSON.stringify([
      { type: 2, data: "x".repeat(MAX_BUG_REPLAY_BYTES + 100) },
    ])
    expect(
      createBugReportSchema.safeParse({
        ...validBase,
        replayEvents: oversizedReplay,
      }).success,
    ).toBe(false)

    // Non-array valid JSON must also fail
    expect(
      createBugReportSchema.safeParse({
        ...validBase,
        replayEvents: JSON.stringify({ not: "an-array" }),
      }).success,
    ).toBe(false)

    // Malformed JSON must fail
    expect(
      createBugReportSchema.safeParse({
        ...validBase,
        replayEvents: "[{broken",
      }).success,
    ).toBe(false)
  })
})

describe("telemetry validation & allowlist", () => {
  it("accepts every allowlisted telemetry event name", () => {
    for (const eventName of TELEMETRY_EVENT_NAMES) {
      const parsed = telemetryPayloadSchema.safeParse({
        eventName,
        route: "/problems/sample",
      })
      expect(parsed.success).toBe(true)
    }
  })

  it("rejects non-allowlisted event names", () => {
    const parsed = telemetryPayloadSchema.safeParse({
      eventName: "arbitrary.custom_event",
      route: "/browse",
    })
    expect(parsed.success).toBe(false)
  })

  it("accepts batches up to 20 events and rejects batches over 20 or empty", () => {
    const okBatch = Array.from({ length: MAX_TELEMETRY_BATCH_SIZE }).map(
      () => ({
        eventName: "track.view" as const,
        route: "/tracks/lfcs",
      }),
    )
    const parsedOk = telemetryPayloadSchema.safeParse({ events: okBatch })
    expect(parsedOk.success).toBe(true)
    if (parsedOk.success) {
      expect(parsedOk.data).toHaveLength(MAX_TELEMETRY_BATCH_SIZE)
    }

    const tooLargeBatch = [
      ...okBatch,
      { eventName: "track.view" as const, route: "/tracks/lfcs" },
    ]
    expect(
      telemetryPayloadSchema.safeParse({ events: tooLargeBatch }).success,
    ).toBe(false)
    expect(telemetryPayloadSchema.safeParse({ events: [] }).success).toBe(false)
  })

  it("sanitizes telemetry properties to small flat JSON <= 2 KiB", () => {
    const dirty: Record<string, unknown> = {
      ok: true,
      count: 3,
      nested: { secret: "should-be-dropped" },
      arr: [1, 2, 3],
      inf: Number.POSITIVE_INFINITY,
    }
    for (let i = 0; i < 30; i += 1) {
      dirty[`field_${i}`] = "v".repeat(200)
    }

    const clean = sanitizeTelemetryProperties(dirty)
    expect(clean).not.toBeNull()
    expect(clean?.ok).toBe(true)
    expect(clean?.count).toBe(3)
    expect("nested" in clean!).toBe(false)
    expect("arr" in clean!).toBe(false)
    expect("inf" in clean!).toBe(false)
    expect(
      new TextEncoder().encode(JSON.stringify(clean)).byteLength,
    ).toBeLessThanOrEqual(MAX_TELEMETRY_PROPERTIES_BYTES)
  })
})

describe("SlidingWindowRateLimiter", () => {
  it("blocks after max requests in window and recovers after window elapses", () => {
    const limiter = new SlidingWindowRateLimiter({ max: 3, windowMs: 10_000 })
    const t0 = 1_000_000

    expect(limiter.check("ip:1.2.3.4", t0).allowed).toBe(true)
    expect(limiter.check("ip:1.2.3.4", t0 + 1000).allowed).toBe(true)
    expect(limiter.check("ip:1.2.3.4", t0 + 2000).allowed).toBe(true)

    const blocked = limiter.check("ip:1.2.3.4", t0 + 3000)
    expect(blocked.allowed).toBe(false)
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBe(7)
    }

    // Separate key is unaffected
    expect(limiter.check("ip:5.6.7.8", t0 + 3000).allowed).toBe(true)

    // After first request expires (> t0 + 10_000), request is allowed again
    expect(limiter.check("ip:1.2.3.4", t0 + 10_001).allowed).toBe(true)
  })
})
