import { describe, expect, it, vi } from "vitest"

import {
  buildGitHubBugReportUrl,
  GITHUB_BUG_REPORT_LABELS,
  GITHUB_NEW_ISSUE_URL,
  MAX_GITHUB_BUG_REPORT_URL_LENGTH,
  summarizeBrowser,
} from "@/lib/github-bug-report"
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

describe("buildGitHubBugReportUrl", () => {
  it("builds a pre-filled GitHub issue URL with category, user form inputs, Correlation ID, session and submission IDs", () => {
    const urlStr = buildGitHubBugReportUrl({
      correlationId: "ES-7K9M2P",
      pageUrl: "/problems/lfcs-grep-basics?tab=submissions&submission=105",
      category: "grading",
      title: "Live verify misses matching ACL entry",
      description: "Ran setfacl as instructed, clicked Evaluate, got 50/100.",
      expectedBehavior: "Expected 100/100 pass.",
      problemSlug: "lfcs-grep-basics",
      terminalSessionId: 42,
      lastSubmissionId: 105,
      viewport: { width: 1440, height: 900 },
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    })

    expect(urlStr.startsWith(`${GITHUB_NEW_ISSUE_URL}?`)).toBe(true)
    expect(urlStr.length).toBeLessThanOrEqual(MAX_GITHUB_BUG_REPORT_URL_LENGTH)

    const parsed = new URL(urlStr)
    expect(parsed.searchParams.get("labels")).toBe(GITHUB_BUG_REPORT_LABELS)
    expect(parsed.searchParams.get("title")).toBe(
      "[Grading / Verification] lfcs-grep-basics: Live verify misses matching ACL entry",
    )

    const body = parsed.searchParams.get("body") ?? ""
    expect(body).toContain("### What happened?")
    expect(body).toContain(
      "Ran setfacl as instructed, clicked Evaluate, got 50/100.",
    )
    expect(body).toContain("### Expected behavior")
    expect(body).toContain("Expected 100/100 pass.")
    expect(body).toContain("### Diagnostic Context (auto-filled)")
    expect(body).toContain("- **Category:** Grading / Verification")
    expect(body).toContain("- **Correlation ID:** `ES-7K9M2P`")
    expect(body).toContain(
      "- **Page:** `/problems/lfcs-grep-basics?tab=submissions&submission=105`",
    )
    expect(body).toContain("- **Problem:** `lfcs-grep-basics`")
    expect(body).toContain("- **Terminal Session ID:** `#42`")
    expect(body).toContain("- **Last Submission ID:** `#105`")
    expect(body).toContain("- **Viewport:** `1440x900`")
    expect(body).toContain("- **Browser:** `Chrome 131 on Linux`")
  })

  it("omits optional fields when absent and redacts sensitive tokens in URL and description", () => {
    const urlStr = buildGitHubBugReportUrl({
      correlationId: "ES-ABCDEF",
      pageUrl: "/browse?token=super-secret-value&tag=linux",
      category: "ui",
      description: "Got error with Bearer my-secret-token-123 in console",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Gecko/20100101 Firefox/133.0",
    })

    const parsed = new URL(urlStr)
    expect(parsed.searchParams.get("title")).toBe("[UI / Layout] Bug: ")
    const body = parsed.searchParams.get("body") ?? ""
    expect(body).toContain("Bearer [REDACTED]")
    expect(body).not.toContain("my-secret-token-123")
    expect(body).toContain("- **Category:** UI / Layout")
    expect(body).toContain("- **Correlation ID:** `ES-ABCDEF`")
    expect(body).toContain("- **Page:** `/browse?token=[REDACTED]&tag=linux`")
    expect(body).not.toContain("super-secret-value")
    expect(body).not.toContain("**Problem:**")
    expect(body).not.toContain("**Terminal Session ID:**")
    expect(body).not.toContain("**Last Submission ID:**")
    expect(body).not.toContain("### Expected behavior")
    expect(body).toContain("- **Browser:** `Firefox 133 on macOS`")
  })

  it("clamps total URL length safely while preserving Correlation ID even with huge descriptions", () => {
    const urlStr = buildGitHubBugReportUrl({
      correlationId: "ES-999999",
      pageUrl: `/problems/${"very-long-segment-".repeat(300)}?q=${"é".repeat(500)}`,
      category: "terminal",
      title: "Long title ".repeat(40),
      description: "Detailed step ".repeat(400),
      expectedBehavior: "Expected output ".repeat(200),
      problemSlug: "slug-".repeat(200),
      terminalSessionId: 99999,
      lastSubmissionId: 88888,
      viewport: "1920x1080",
      userAgent: "CustomAgent/".repeat(200),
    })

    expect(urlStr.length).toBeLessThanOrEqual(MAX_GITHUB_BUG_REPORT_URL_LENGTH)
    const parsed = new URL(urlStr)
    expect(parsed.searchParams.get("body")).toContain("ES-999999")
  })

  it("summarizes common user agents concisely", () => {
    expect(
      summarizeBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      ),
    ).toBe("Edge 131 on Windows")
    expect(
      summarizeBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15",
      ),
    ).toBe("Safari 18 on macOS")
    expect(summarizeBrowser("")).toBeNull()
  })
})

describe("telemetry validation & allowlist", () => {
  it("accepts every allowlisted telemetry event name including bug_report.open", () => {
    expect(TELEMETRY_EVENT_NAMES).toContain("bug_report.open")
    for (const eventName of TELEMETRY_EVENT_NAMES) {
      const parsed = telemetryPayloadSchema.safeParse({
        eventName,
        route: "/problems/sample",
        properties: { correlationId: "ES-7K9M2P" },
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
      correlationId: "ES-7K9M2P",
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
    expect(clean?.correlationId).toBe("ES-7K9M2P")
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
