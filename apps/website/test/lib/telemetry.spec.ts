import { describe, expect, it } from "vitest"

import {
  isServerOnlyTelemetryEvent,
  isValidLandingCta,
  LANDING_CTA_VALUES,
  MAX_TELEMETRY_BATCH_SIZE,
  MAX_TELEMETRY_PROPERTIES_BYTES,
  sanitizeTelemetryProperties,
  SERVER_ONLY_TELEMETRY_EVENT_NAMES,
  TELEMETRY_EVENT_NAMES,
  telemetryEventInputSchema,
  telemetryPayloadSchema,
} from "@/lib/telemetry"

describe("telemetry schema & allowlist", () => {
  it("includes all top-of-funnel events in the allowlist", () => {
    expect(TELEMETRY_EVENT_NAMES).toContain("landing.cta_click")
    expect(TELEMETRY_EVENT_NAMES).toContain("problem.view")
    expect(TELEMETRY_EVENT_NAMES).toContain("daily.share")
    expect(TELEMETRY_EVENT_NAMES).toContain("auth.signup")
    expect(TELEMETRY_EVENT_NAMES).toContain("auth.guest_to_registered")
  })

  it("marks auth lifecycle events as server-only", () => {
    for (const eventName of SERVER_ONLY_TELEMETRY_EVENT_NAMES) {
      expect(isServerOnlyTelemetryEvent(eventName)).toBe(true)
    }
    expect(isServerOnlyTelemetryEvent("landing.cta_click")).toBe(false)
    expect(isServerOnlyTelemetryEvent("problem.view")).toBe(false)
    expect(isServerOnlyTelemetryEvent("daily.share")).toBe(false)
  })

  it("accepts every bounded landing CTA value on landing.cta_click", () => {
    for (const cta of LANDING_CTA_VALUES) {
      expect(isValidLandingCta(cta)).toBe(true)
      const parsed = telemetryPayloadSchema.safeParse({
        eventName: "landing.cta_click",
        route: "/",
        problemSlug: "say-hello",
        properties: { cta, correlationId: "ES-123456" },
      })
      expect(parsed.success).toBe(true)
      if (parsed.success) {
        expect(parsed.data[0]?.properties?.cta).toBe(cta)
      }
    }
  })

  it("rejects arbitrary/unbounded cta strings on landing.cta_click", () => {
    expect(isValidLandingCta("arbitrary_user_supplied_cta")).toBe(false)
    expect(isValidLandingCta(123)).toBe(false)
    expect(isValidLandingCta(null)).toBe(false)

    const singleParsed = telemetryEventInputSchema.safeParse({
      eventName: "landing.cta_click",
      route: "/",
      properties: { cta: "unbounded-user-email@example.com" },
    })
    expect(singleParsed.success).toBe(false)
    if (!singleParsed.success) {
      expect(singleParsed.error.issues[0]?.message).toMatch(
        /Invalid landing CTA/,
      )
    }

    expect(
      telemetryPayloadSchema.safeParse({
        eventName: "landing.cta_click",
        route: "/",
        properties: { cta: "unbounded-user-email@example.com" },
      }).success,
    ).toBe(false)
  })

  it("rejects non-allowlisted event names and invalid routes", () => {
    expect(
      telemetryPayloadSchema.safeParse({
        eventName: "unknown.event",
        route: "/",
      }).success,
    ).toBe(false)

    expect(
      telemetryPayloadSchema.safeParse({
        eventName: "problem.view",
        route: "   ",
      }).success,
    ).toBe(false)
  })

  it("normalizes routes without a leading slash and trims empty problemSlug to null", () => {
    const parsed = telemetryPayloadSchema.safeParse({
      eventName: "daily.share",
      route: "daily",
      problemSlug: "   ",
      properties: { solved: true },
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data[0]).toMatchObject({
        eventName: "daily.share",
        route: "/daily",
        problemSlug: null,
        properties: { solved: true },
      })
    }
  })

  it("enforces batch size limits and flat property byte limits", () => {
    const oversizedBatch = Array.from({
      length: MAX_TELEMETRY_BATCH_SIZE + 1,
    }).map(() => ({
      eventName: "problem.view" as const,
      route: "/problems/say-hello",
    }))
    expect(
      telemetryPayloadSchema.safeParse({ events: oversizedBatch }).success,
    ).toBe(false)

    const clean = sanitizeTelemetryProperties({
      cta: "hero_live_sandbox",
      nested: { pii: "nope" },
      badNum: Number.NaN,
    })
    expect(clean).toEqual({ cta: "hero_live_sandbox" })
    expect(
      new TextEncoder().encode(JSON.stringify(clean)).byteLength,
    ).toBeLessThanOrEqual(MAX_TELEMETRY_PROPERTIES_BYTES)
  })
})
