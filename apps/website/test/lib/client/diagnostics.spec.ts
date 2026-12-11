import { beforeEach, describe, expect, it } from "vitest"

import {
  clearDiagnosticContext,
  CORRELATION_ID_PATTERN,
  CORRELATION_ID_STORAGE_KEY,
  DEFAULT_MAX_RECENT_ERRORS,
  ErrorRingBuffer,
  generateCorrelationId,
  getDiagnosticContext,
  getOrCreateCorrelationId,
  inferProblemSlugFromPath,
  MAX_DIAGNOSTIC_ERROR_LENGTH,
  parseSubmissionIdFromSearch,
  redactSensitiveText,
  resetCorrelationIdForTest,
  setDiagnosticContext,
} from "@/lib/client/diagnostics"

class MemoryStorage implements Pick<Storage, "getItem" | "setItem"> {
  private readonly store = new Map<string, string>()
  getItem(key: string): string | null {
    return this.store.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
}

describe("Correlation ID (ES-XXXXXX)", () => {
  beforeEach(() => {
    resetCorrelationIdForTest()
  })

  it("generates Crockford Base32 IDs matching ES-XXXXXX without ambiguous chars", () => {
    for (let i = 0; i < 50; i += 1) {
      const id = generateCorrelationId()
      expect(id).toMatch(CORRELATION_ID_PATTERN)
      expect(id.slice(3)).not.toMatch(/[ILOU]/)
    }
  })

  it("persists a single Correlation ID per tab in sessionStorage", () => {
    const storage = new MemoryStorage()
    const first = getOrCreateCorrelationId(storage)
    expect(first).toMatch(CORRELATION_ID_PATTERN)
    expect(storage.getItem(CORRELATION_ID_STORAGE_KEY)).toBe(first)

    // Subsequent calls return the exact same ID even after in-memory cache reset
    resetCorrelationIdForTest()
    const second = getOrCreateCorrelationId(storage)
    expect(second).toBe(first)
  })

  it("regenerates if sessionStorage contains a malformed ID and falls back if storage throws", () => {
    const storage = new MemoryStorage()
    storage.setItem(CORRELATION_ID_STORAGE_KEY, "invalid-id")
    const regenerated = getOrCreateCorrelationId(storage)
    expect(regenerated).toMatch(CORRELATION_ID_PATTERN)
    expect(storage.getItem(CORRELATION_ID_STORAGE_KEY)).toBe(regenerated)

    resetCorrelationIdForTest()
    const throwingStorage: Pick<Storage, "getItem" | "setItem"> = {
      getItem() {
        throw new Error("storage blocked")
      },
      setItem() {
        throw new Error("storage blocked")
      },
    }
    const fallbackA = getOrCreateCorrelationId(throwingStorage)
    const fallbackB = getOrCreateCorrelationId(throwingStorage)
    expect(fallbackA).toMatch(CORRELATION_ID_PATTERN)
    expect(fallbackB).toBe(fallbackA)
  })
})

describe("DiagnosticContext", () => {
  beforeEach(() => {
    clearDiagnosticContext()
  })

  it("preserves terminalSessionId and lastSubmissionId when staying on the same problemSlug", () => {
    setDiagnosticContext({
      problemSlug: "lfcs-grep-basics",
      terminalSessionId: 42,
    })
    setDiagnosticContext({
      lastSubmissionId: 99,
    })

    // Switching to Submissions tab keeps the same problemSlug
    setDiagnosticContext({ problemSlug: "lfcs-grep-basics" })

    expect(getDiagnosticContext()).toEqual({
      problemSlug: "lfcs-grep-basics",
      terminalSessionId: 42,
      lastSubmissionId: 99,
    })
  })

  it("clears terminalSessionId and lastSubmissionId when navigating to a different problem", () => {
    setDiagnosticContext({
      problemSlug: "lfcs-grep-basics",
      terminalSessionId: 42,
      lastSubmissionId: 99,
    })

    setDiagnosticContext({ problemSlug: "lfcs-users-groups" })
    expect(getDiagnosticContext()).toEqual({
      problemSlug: "lfcs-users-groups",
    })

    // Setting explicit submission on problem switch retains the new submission ID
    setDiagnosticContext({
      problemSlug: "lfcs-systemd-units",
      lastSubmissionId: 205,
    })
    expect(getDiagnosticContext()).toEqual({
      problemSlug: "lfcs-systemd-units",
      lastSubmissionId: 205,
    })

    // Leaving problem pages clears problem context
    setDiagnosticContext({ problemSlug: null })
    expect(getDiagnosticContext()).toEqual({
      problemSlug: null,
    })
  })
})

describe("ErrorRingBuffer and redactSensitiveText", () => {
  it("caps stored errors at 10 entries by default and evicts oldest first", () => {
    expect(DEFAULT_MAX_RECENT_ERRORS).toBe(10)
    const buffer = new ErrorRingBuffer()

    for (let i = 1; i <= 15; i += 1) {
      buffer.push({
        source: "console",
        message: `Error ${i}`,
        timestamp: `2026-12-11T00:00:${String(i).padStart(2, "0")}.000Z`,
      })
    }

    const entries = buffer.getAll()
    expect(entries).toHaveLength(10)
    expect(entries[0]?.message).toBe("Error 6")
    expect(buffer.getLatest()?.message).toBe("Error 15")
  })

  it("redacts bearer tokens, JWTs, URL credentials, query secrets, and truncates long messages", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"
    const raw = `Auth failed: Bearer super-secret-token-123 jwt=${jwt} url=wss://user:pass@example.com/ws?ticket=abc123&ok=1`
    const redacted = redactSensitiveText(raw, 500)

    expect(redacted).toContain("Bearer [REDACTED]")
    expect(redacted).not.toContain("super-secret-token-123")
    expect(redacted).toContain("[REDACTED_JWT]")
    expect(redacted).not.toContain("eyJhbGciOiJIUzI1NiI")
    expect(redacted).toContain(
      "wss://[REDACTED]@example.com/ws?ticket=[REDACTED]&ok=1",
    )
    expect(redacted).not.toContain("pass@")
    expect(redacted).not.toContain("abc123")

    const longInput = "a".repeat(MAX_DIAGNOSTIC_ERROR_LENGTH + 100)
    const truncated = redactSensitiveText(longInput)
    expect(truncated.length).toBe(MAX_DIAGNOSTIC_ERROR_LENGTH)
    expect(truncated.endsWith("…")).toBe(true)
  })
})

describe("Route diagnostic parsers", () => {
  it("extracts problemSlug from /problems/[slug] paths", () => {
    expect(inferProblemSlugFromPath("/problems/lfcs-grep-basics")).toBe(
      "lfcs-grep-basics",
    )
    expect(inferProblemSlugFromPath("/problems/my%20problem/extra")).toBe(
      "my problem",
    )
    expect(inferProblemSlugFromPath("/browse")).toBeNull()
  })

  it("parses positive integer submission IDs from query strings", () => {
    expect(parseSubmissionIdFromSearch("?tab=submissions&submission=123")).toBe(
      123,
    )
    expect(parseSubmissionIdFromSearch("submission=45")).toBe(45)
    expect(parseSubmissionIdFromSearch("?submission=abc")).toBeNull()
    expect(parseSubmissionIdFromSearch("?submission=0")).toBeNull()
    expect(parseSubmissionIdFromSearch("")).toBeNull()
  })
})
