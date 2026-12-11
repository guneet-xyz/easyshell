import { describe, expect, it } from "vitest"

import {
  MAX_BUG_BREADCRUMB_MESSAGE_LENGTH,
  utf8ByteLength,
} from "@/lib/bug-reports"
import {
  BreadcrumbCollector,
  clampReplayEvents,
  DEFAULT_MAX_BREADCRUMBS,
  redactSensitiveText,
  ReplayRingBuffer,
} from "@/lib/client/diagnostics"

describe("BreadcrumbCollector", () => {
  it("keeps at most 40 entries by default and evicts oldest entries first", () => {
    const collector = new BreadcrumbCollector()
    expect(DEFAULT_MAX_BREADCRUMBS).toBe(40)

    for (let i = 1; i <= 55; i += 1) {
      collector.push({
        category: "navigation",
        message: `Event ${i}`,
        timestamp: `2026-12-11T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
      })
    }

    const entries = collector.getAll()
    expect(entries).toHaveLength(40)
    expect(entries[0]?.message).toBe("Event 16")
    expect(entries[entries.length - 1]?.message).toBe("Event 55")
  })

  it("redacts sensitive tokens, JWTs, credentials, and truncates long messages", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"
    const raw = `Auth failed: Bearer super-secret-token-123 jwt=${jwt} url=wss://user:pass@example.com/ws?ticket=abc123&ok=1`
    const redacted = redactSensitiveText(raw)

    expect(redacted).toContain("Bearer [REDACTED]")
    expect(redacted).not.toContain("super-secret-token-123")
    expect(redacted).toContain("[REDACTED_JWT]")
    expect(redacted).not.toContain("eyJhbGciOiJIUzI1NiI")
    expect(redacted).toContain(
      "wss://[REDACTED]@example.com/ws?ticket=[REDACTED]&ok=1",
    )
    expect(redacted).not.toContain("pass@")
    expect(redacted).not.toContain("abc123")

    const longInput = "a".repeat(MAX_BUG_BREADCRUMB_MESSAGE_LENGTH + 200)
    const truncated = redactSensitiveText(longInput)
    expect(truncated.length).toBe(MAX_BUG_BREADCRUMB_MESSAGE_LENGTH)
    expect(truncated.endsWith("…")).toBe(true)
  })
})

describe("ReplayRingBuffer and clampReplayEvents", () => {
  it("retains only the last 2 checkout windows and keeps Meta+FullSnapshot paired", () => {
    const buffer = new ReplayRingBuffer(2)

    // Window 1
    buffer.push({ type: 4, timestamp: 1, data: { href: "/1" } }, true)
    buffer.push({ type: 2, timestamp: 2, data: { node: "snap-1" } }, true)
    buffer.push({ type: 3, timestamp: 3, data: { delta: "w1-a" } }, false)

    // Window 2
    buffer.push({ type: 4, timestamp: 30_001, data: { href: "/2" } }, true)
    buffer.push({ type: 2, timestamp: 30_002, data: { node: "snap-2" } }, true)
    buffer.push({ type: 3, timestamp: 30_003, data: { delta: "w2-a" } }, false)

    // Window 3 -> evicts Window 1
    buffer.push({ type: 4, timestamp: 60_001, data: { href: "/3" } }, true)
    buffer.push({ type: 2, timestamp: 60_002, data: { node: "snap-3" } }, true)
    buffer.push({ type: 3, timestamp: 60_003, data: { delta: "w3-a" } }, false)

    const events = buffer.getEvents() as Array<{ timestamp: number }>
    expect(events.map((e) => e.timestamp)).toEqual([
      30_001, 30_002, 30_003, 60_001, 60_002, 60_003,
    ])
  })

  it("drops older windows first and preserves the latest FullSnapshot within maxBytes", () => {
    const events = [
      { type: 4, timestamp: 1, data: { href: "/old" } },
      { type: 2, timestamp: 2, data: { payload: "x".repeat(200) } },
      { type: 3, timestamp: 3, data: { payload: "y".repeat(200) } },
      { type: 4, timestamp: 4, data: { href: "/new" } },
      { type: 2, timestamp: 5, data: { payload: "latest-snap" } },
      { type: 3, timestamp: 6, data: { payload: "latest-delta" } },
    ]

    const latestWindowBytes = utf8ByteLength(JSON.stringify(events.slice(3)))
    const clamped = clampReplayEvents(events, latestWindowBytes + 10)
    expect(clamped).not.toBeNull()
    expect(utf8ByteLength(clamped!)).toBeLessThanOrEqual(latestWindowBytes + 10)

    const parsed = JSON.parse(clamped!) as Array<{
      type: number
      timestamp: number
    }>
    expect(parsed.map((e) => e.timestamp)).toEqual([4, 5, 6])
    expect(parsed.some((e) => e.type === 2)).toBe(true)
  })

  it("trims oldest post-snapshot incremental events while keeping the latest FullSnapshot under 512 KiB", () => {
    const maxBytes = 512 * 1024
    const events: Array<{
      type: number
      timestamp: number
      data: { chunk: string }
    }> = [
      { type: 4, timestamp: 1000, data: { chunk: "meta" } },
      { type: 2, timestamp: 1001, data: { chunk: "S".repeat(100_000) } },
    ]
    // Add 100 incremental events of ~8 KiB each (~800 KiB total > 512 KiB)
    for (let i = 0; i < 100; i += 1) {
      events.push({
        type: 3,
        timestamp: 2000 + i,
        data: { chunk: `${i}:${"d".repeat(8000)}` },
      })
    }

    const clamped = clampReplayEvents(events, maxBytes)
    expect(clamped).not.toBeNull()
    expect(utf8ByteLength(clamped!)).toBeLessThanOrEqual(maxBytes)

    const parsed = JSON.parse(clamped!) as Array<{
      type: number
      timestamp: number
    }>
    // Must preserve Meta (4) + FullSnapshot (2) at the start
    expect(parsed[0]?.type).toBe(4)
    expect(parsed[1]?.type).toBe(2)
    expect(parsed[1]?.timestamp).toBe(1001)
    // Must retain the most recent incremental events at the tail
    expect(parsed[parsed.length - 1]?.timestamp).toBe(2099)
    expect(parsed.length).toBeGreaterThan(2)
    expect(parsed.length).toBeLessThan(events.length)
  })

  it("returns null when even the latest FullSnapshot alone exceeds maxBytes", () => {
    const events = [{ type: 2, timestamp: 1, data: { huge: "z".repeat(4000) } }]
    expect(clampReplayEvents(events, 500)).toBeNull()
  })
})
