import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const selectWhereSpy = vi.fn()
const joinWhereSpy = vi.fn()
const deleteWhereSpy = vi.fn().mockResolvedValue([])
const txExecuteSpy = vi.fn().mockResolvedValue([])
const txDeleteWhereSpy = vi.fn().mockResolvedValue([])
const txSelectWhereSpy = vi.fn().mockResolvedValue([])
const txInsertValuesSpy = vi.fn().mockResolvedValue([])

vi.mock("@easyshell/db/schema", () => ({
  submissions: { userId: "user_id", submittedAt: "submitted_at" },
  terminalSessions: {
    id: "id",
    userId: "user_id",
    createdAt: "created_at",
  },
  terminalSessionLogs: {
    sessionId: "session_id",
    startedAt: "started_at",
  },
  verification: {
    id: "id",
    identifier: "identifier",
    value: "value",
    createdAt: "created_at",
    expiresAt: "expires_at",
  },
}))

const mockTx = {
  execute: txExecuteSpy,
  delete: vi.fn(() => ({
    where: txDeleteWhereSpy,
  })),
  select: vi.fn(() => ({
    from: vi.fn(() => ({
      where: txSelectWhereSpy,
    })),
  })),
  insert: vi.fn(() => ({
    values: txInsertValuesSpy,
  })),
}

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: selectWhereSpy,
        innerJoin: vi.fn(() => ({
          where: joinWhereSpy,
        })),
      })),
    })),
    delete: vi.fn(() => ({
      where: deleteWhereSpy,
    })),
    transaction: vi.fn(
      async <T>(fn: (tx: typeof mockTx) => Promise<T>): Promise<T> =>
        fn(mockTx),
    ),
  },
}))

const {
  ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER,
  ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT,
  ANONYMOUS_SIGN_IN_IP_RATE_LIMIT_IDENTIFIER,
  ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT,
  MAGIC_LINK_RATE_LIMIT_IDENTIFIER,
  SESSION_CREATION_RATE_LIMIT,
  SUBMISSION_RATE_LIMIT,
  TERMINAL_COMMAND_RATE_LIMIT,
  UNKNOWN_CLIENT_IP,
  checkAndRecordAnonymousSessionIpRateLimit,
  checkAndRecordAnonymousSignInIpRateLimit,
  checkAndRecordMagicLinkRateLimit,
  checkSessionCreationRateLimit,
  checkSubmissionRateLimit,
  checkTerminalCommandRateLimit,
  parseTrustedProxies,
  releaseAnonymousSessionIpRateLimitAudit,
  resolveClientIp,
} = await import("@/lib/server/rate-limit")

const NOW = new Date("2026-12-10T12:00:00.000Z")

beforeEach(() => {
  vi.clearAllMocks()
  selectWhereSpy.mockResolvedValue([{ total: 0, oldest: null }])
  joinWhereSpy.mockResolvedValue([{ total: 0, oldest: null }])
  deleteWhereSpy.mockResolvedValue([])
  txExecuteSpy.mockResolvedValue([])
  txDeleteWhereSpy.mockResolvedValue([])
  txSelectWhereSpy.mockResolvedValue([])
  txInsertValuesSpy.mockResolvedValue([])
})

describe("checkSessionCreationRateLimit", () => {
  it("allows session creation when under the rolling 10-minute cap", async () => {
    selectWhereSpy.mockResolvedValueOnce([{ total: 4, oldest: NOW }])

    const result = await checkSessionCreationRateLimit("u-1", { now: NOW })

    expect(result).toEqual({
      allowed: true,
      remaining: SESSION_CREATION_RATE_LIMIT.max - 4,
      limit: SESSION_CREATION_RATE_LIMIT.max,
      windowMs: SESSION_CREATION_RATE_LIMIT.windowMs,
    })
  })

  it("rejects with retryAfterSeconds when at or above the cap", async () => {
    // Oldest session was created 7 minutes ago → 3 minutes (180s) left in 10-min window
    const oldest = new Date(NOW.getTime() - 7 * 60 * 1000)
    selectWhereSpy.mockResolvedValueOnce([{ total: 15, oldest }])

    const result = await checkSessionCreationRateLimit("u-1", { now: NOW })

    expect(result.allowed).toBe(false)
    if (!result.allowed) {
      expect(result.remaining).toBe(0)
      expect(result.retryAfterSeconds).toBe(180)
      expect(result.message).toContain("3 minutes")
    }
  })
})

describe("checkSubmissionRateLimit", () => {
  it("allows submissions when under the hourly cap", async () => {
    selectWhereSpy.mockResolvedValueOnce([{ total: 10, oldest: NOW }])

    const result = await checkSubmissionRateLimit("u-1", { now: NOW })

    expect(result).toEqual({
      allowed: true,
      remaining: SUBMISSION_RATE_LIMIT.max - 10,
      limit: SUBMISSION_RATE_LIMIT.max,
      windowMs: SUBMISSION_RATE_LIMIT.windowMs,
    })
  })

  it("rejects when hourly submission limit is reached", async () => {
    // Oldest submission was 55 minutes ago → 5 minutes (300s) left
    const oldest = new Date(NOW.getTime() - 55 * 60 * 1000)
    selectWhereSpy.mockResolvedValueOnce([{ total: 60, oldest }])

    const result = await checkSubmissionRateLimit("u-1", { now: NOW })

    expect(result.allowed).toBe(false)
    if (!result.allowed) {
      expect(result.retryAfterSeconds).toBe(300)
      expect(result.message).toContain("60 per hour")
      expect(result.message).toContain("5 minutes")
    }
  })
})

describe("checkTerminalCommandRateLimit", () => {
  it("allows commands when under the per-minute cap", async () => {
    joinWhereSpy.mockResolvedValueOnce([{ total: 12, oldest: NOW }])

    const result = await checkTerminalCommandRateLimit("u-1", { now: NOW })

    expect(result).toEqual({
      allowed: true,
      remaining: TERMINAL_COMMAND_RATE_LIMIT.max - 12,
      limit: TERMINAL_COMMAND_RATE_LIMIT.max,
      windowMs: TERMINAL_COMMAND_RATE_LIMIT.windowMs,
    })
  })

  it("rejects command bursts with exact second-level retry hint", async () => {
    // Oldest command was 45 seconds ago → 15 seconds left in 60s window
    const oldest = new Date(NOW.getTime() - 45 * 1000).toISOString()
    joinWhereSpy.mockResolvedValueOnce([{ total: 60, oldest }])

    const result = await checkTerminalCommandRateLimit("u-1", { now: NOW })

    expect(result.allowed).toBe(false)
    if (!result.allowed) {
      expect(result.retryAfterSeconds).toBe(15)
      expect(result.message).toContain("15 seconds")
    }
  })
})

describe("resolveClientIp & parseTrustedProxies", () => {
  it("parses comma-separated proxy entries and filters out malformed IPs/CIDRs", () => {
    expect(parseTrustedProxies(undefined)).toEqual([])
    expect(parseTrustedProxies("  127.0.0.1 , 10.0.0.0/8 , ")).toEqual([
      "127.0.0.1",
      "10.0.0.0/8",
    ])
    expect(
      parseTrustedProxies("not-a-cidr, 172.18.0.0/33, 2001:db8::/129"),
    ).toEqual([])
    expect(
      parseTrustedProxies("not-a-cidr, 127.0.0.1, 172.18.0.0/33, 10.0.0.0/8"),
    ).toEqual(["127.0.0.1", "10.0.0.0/8"])
  })

  // #524: Forwarded headers must never be trusted without explicit TRUSTED_PROXIES.
  it("returns null for single-value x-forwarded-for, x-real-ip, and cf-connecting-ip when trustedProxies is unset", () => {
    expect(
      resolveClientIp(new Headers({ "x-forwarded-for": "203.0.113.5" })),
    ).toBeNull()
    expect(
      resolveClientIp(new Headers({ "x-real-ip": "203.0.113.5" })),
    ).toBeNull()
    expect(
      resolveClientIp(new Headers({ "cf-connecting-ip": "203.0.113.5" })),
    ).toBeNull()
    expect(
      resolveClientIp(new Headers({ "x-forwarded-for": "203.0.113.5" }), {
        trustedProxies: ["not-a-valid-cidr"],
      }),
    ).toBeNull()
  })

  // #524: Never fall through to unvalidated x-real-ip when x-forwarded-for is multi-valued and trustedProxies is unset.
  it("ignores spoofed multi-value x-forwarded-for and x-real-ip when trustedProxies is unset", () => {
    const h = new Headers({
      "x-forwarded-for": "1.2.3.4, 203.0.113.9",
      "x-real-ip": "203.0.113.9",
      "cf-connecting-ip": "203.0.113.9",
    })
    expect(resolveClientIp(h)).toBeNull()
  })

  it("strips trusted proxy hops right-to-left when trustedProxies is configured", () => {
    const h = new Headers({
      "x-forwarded-for": "198.51.100.7, 203.0.113.42, 10.0.1.5, 127.0.0.1",
    })
    expect(
      resolveClientIp(h, { trustedProxies: ["127.0.0.1", "10.0.0.0/8"] }),
    ).toBe("203.0.113.42")
  })

  it("handles Cloudflare + reverse-proxy multi-hop x-forwarded-for chains when trustedProxies includes both", () => {
    const h = new Headers({
      "x-forwarded-for": "198.51.100.1, 203.0.113.77, 173.245.48.10, 10.0.0.2",
      "cf-connecting-ip": "203.0.113.77",
    })
    expect(
      resolveClientIp(h, {
        trustedProxies: ["10.0.0.0/8", "173.245.48.0/20"],
      }),
    ).toBe("203.0.113.77")
  })

  it("does not fall through to x-real-ip or cf-connecting-ip when x-forwarded-for has malformed hops or only trusted proxies", () => {
    const malformedXff = new Headers({
      "x-forwarded-for": "203.0.113.10, not-an-ip, 10.0.0.1",
      "x-real-ip": "203.0.113.10",
      "cf-connecting-ip": "203.0.113.10",
    })
    expect(
      resolveClientIp(malformedXff, { trustedProxies: ["10.0.0.0/8"] }),
    ).toBeNull()

    const allTrustedXff = new Headers({
      "x-forwarded-for": "10.0.0.5, 127.0.0.1",
      "x-real-ip": "203.0.113.88",
    })
    expect(
      resolveClientIp(allTrustedXff, {
        trustedProxies: ["127.0.0.1", "10.0.0.0/8"],
      }),
    ).toBeNull()
  })

  it("resolves single-value x-real-ip or cf-connecting-ip when x-forwarded-for is absent and trustedProxies is configured", () => {
    expect(
      resolveClientIp(new Headers({ "x-real-ip": "203.0.113.11" }), {
        trustedProxies: ["127.0.0.1"],
      }),
    ).toBe("203.0.113.11")

    expect(
      resolveClientIp(new Headers({ "cf-connecting-ip": "203.0.113.55" }), {
        trustedProxies: ["173.245.48.0/20"],
      }),
    ).toBe("203.0.113.55")

    // Multi-value single-IP headers must be rejected
    expect(
      resolveClientIp(new Headers({ "x-real-ip": "1.2.3.4, 203.0.113.11" }), {
        trustedProxies: ["127.0.0.1"],
      }),
    ).toBeNull()
  })

  it("normalizes IPv4-mapped IPv6 addresses (compressed and uncompressed dotted-quad) to IPv4 and handles plain-object headers case-insensitively", () => {
    expect(
      resolveClientIp(
        { "X-Real-IP": "::ffff:203.0.113.11" },
        { trustedProxies: ["127.0.0.1"] },
      ),
    ).toBe("203.0.113.11")

    expect(
      resolveClientIp(
        new Headers({ "x-real-ip": "0:0:0:0:0:ffff:203.0.113.11" }),
        { trustedProxies: ["127.0.0.1"] },
      ),
    ).toBe("203.0.113.11")

    expect(
      resolveClientIp(
        new Headers({
          "x-real-ip": "0000:0000:0000:0000:0000:FFFF:203.0.113.11",
        }),
        { trustedProxies: ["127.0.0.1"] },
      ),
    ).toBe("203.0.113.11")

    // Uncompressed dotted-quad IPv4-mapped IPv6 proxy hops match IPv4 trusted CIDRs
    expect(
      resolveClientIp(
        new Headers({
          "x-forwarded-for": "203.0.113.42, 0:0:0:0:0:ffff:10.0.0.5",
        }),
        { trustedProxies: ["10.0.0.0/8"] },
      ),
    ).toBe("203.0.113.42")
  })

  it("returns null for malformed IP values even when trustedProxies is configured", () => {
    const h = new Headers({ "x-forwarded-for": "not-an-ip" })
    expect(resolveClientIp(h, { trustedProxies: ["127.0.0.1"] })).toBeNull()
  })
})

describe("fail-closed IP audit rate limits for null/unresolvable client IPs (#524)", () => {
  it("buckets null and blank IPs into UNKNOWN_CLIENT_IP for anonymous session limits and denies once the fallback cap is reached", async () => {
    txSelectWhereSpy.mockResolvedValueOnce([])
    const first = await checkAndRecordAnonymousSessionIpRateLimit(null, {
      now: NOW,
    })

    // Note (#541/#546): checkAndRecordIpAuditRateLimit now returns the inserted
    // auditId so callers can roll back the row on runner capacity exhaustion.
    expect(first).toEqual({
      allowed: true,
      remaining: ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT.max - 1,
      limit: ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT.max,
      windowMs: ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT.windowMs,
      auditId: expect.any(String),
    })
    const insertedRow = txInsertValuesSpy.mock.calls[0]?.[0] as {
      id: string
      identifier: string
      value: string
    }
    expect(first.allowed && first.auditId).toBe(insertedRow.id)
    expect(txInsertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER,
        value: JSON.stringify({ ip: UNKNOWN_CLIENT_IP }),
      }),
    )

    // Reaching the fallback cap rejects subsequent null/blank-IP requests
    txInsertValuesSpy.mockClear()
    const rows = Array.from(
      { length: ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT.max },
      (_, idx) => ({
        value: JSON.stringify({ ip: UNKNOWN_CLIENT_IP }),
        createdAt: new Date(NOW.getTime() - (idx + 1) * 30_000),
      }),
    )
    txSelectWhereSpy.mockResolvedValueOnce(rows)

    const denied = await checkAndRecordAnonymousSessionIpRateLimit("   ", {
      now: NOW,
    })
    expect(denied.allowed).toBe(false)
    if (!denied.allowed) {
      expect(denied.limit).toBe(ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT.max)
      expect(denied.retryAfterSeconds).toBeGreaterThan(0)
    }
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
  })

  it("buckets null IPs into UNKNOWN_CLIENT_IP for anonymous sign-in limits and denies once the fallback cap is reached", async () => {
    const rows = Array.from(
      { length: ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT.max },
      (_, idx) => ({
        value: JSON.stringify({ ip: UNKNOWN_CLIENT_IP }),
        createdAt: new Date(NOW.getTime() - (idx + 1) * 60_000),
      }),
    )
    txSelectWhereSpy.mockResolvedValueOnce(rows)

    const denied = await checkAndRecordAnonymousSignInIpRateLimit(null, {
      now: NOW,
    })

    expect(denied.allowed).toBe(false)
    if (!denied.allowed) {
      expect(denied.limit).toBe(ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT.max)
      expect(denied.message).toContain("Too many guest sessions")
    }
    expect(txInsertValuesSpy).not.toHaveBeenCalled()

    // Under cap records under UNKNOWN_CLIENT_IP
    txSelectWhereSpy.mockResolvedValueOnce([])
    const allowed = await checkAndRecordAnonymousSignInIpRateLimit(null, {
      now: NOW,
    })
    expect(allowed.allowed).toBe(true)
    expect(txInsertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: ANONYMOUS_SIGN_IN_IP_RATE_LIMIT_IDENTIFIER,
        value: JSON.stringify({ ip: UNKNOWN_CLIENT_IP }),
      }),
    )
  })
  it("releases only the matching anon-session-rl:ip audit row and skips blank audit ids (#541)", async () => {
    await releaseAnonymousSessionIpRateLimitAudit("   ")
    expect(deleteWhereSpy).not.toHaveBeenCalled()

    await releaseAnonymousSessionIpRateLimitAudit("audit-uuid-123")
    expect(deleteWhereSpy).toHaveBeenCalledTimes(1)

    // Inspect the Drizzle SQL AST chunks to verify both id AND identifier are enforced
    const flatten = (node: unknown): unknown[] => {
      if (node == null) return []
      if (typeof node !== "object") return [node]
      const chunks = (node as { queryChunks?: unknown[] }).queryChunks
      if (Array.isArray(chunks)) return chunks.flatMap(flatten)
      if ("value" in node) return [(node as { value: unknown }).value]
      return [node]
    }
    const tokens = flatten(deleteWhereSpy.mock.calls[0]?.[0])
    expect(tokens).toContain("audit-uuid-123")
    expect(tokens).toContain(ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER)
  })
})

describe("checkAndRecordMagicLinkRateLimit", () => {
  it("allows a fresh email/IP and records an audit row in easyshell_verification", async () => {
    txSelectWhereSpy.mockResolvedValueOnce([])

    const res = await checkAndRecordMagicLinkRateLimit(
      { email: "Alice@Example.com", ip: "203.0.113.10" },
      { now: NOW },
    )

    expect(res).toEqual({ allowed: true })
    expect(txExecuteSpy).toHaveBeenCalledTimes(1)
    expect(txDeleteWhereSpy).toHaveBeenCalledTimes(1)
    expect(txInsertValuesSpy).toHaveBeenCalledTimes(1)
    const inserted = txInsertValuesSpy.mock.calls[0]?.[0] as {
      identifier: string
      value: string
      createdAt: Date
      expiresAt: Date
    }
    expect(inserted.identifier).toBe(MAGIC_LINK_RATE_LIMIT_IDENTIFIER)
    expect(JSON.parse(inserted.value)).toEqual({
      email: "alice@example.com",
      ip: "203.0.113.10",
    })
    expect(inserted.createdAt).toEqual(NOW)
    expect(inserted.expiresAt.getTime()).toBe(
      NOW.getTime() + 24 * 60 * 60 * 1000,
    )
  })

  it("enforces per-email 60-second cooldown case-insensitively without inserting", async () => {
    txSelectWhereSpy.mockResolvedValueOnce([
      {
        value: JSON.stringify({
          email: "alice@example.com",
          ip: "198.51.100.1",
        }),
        createdAt: new Date(NOW.getTime() - 25_000),
      },
    ])

    const res = await checkAndRecordMagicLinkRateLimit(
      { email: "ALICE@example.com", ip: "203.0.113.20" },
      { now: NOW },
    )

    expect(res.allowed).toBe(false)
    if (!res.allowed) {
      expect(res.reason).toBe("email_cooldown")
      expect(res.retryAfterSeconds).toBe(35)
    }
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
  })

  it("enforces per-IP daily cap even across different target emails (#345)", async () => {
    const rows = Array.from({ length: 3 }, (_, idx) => ({
      value: JSON.stringify({
        email: `user${idx}@example.com`,
        ip: "203.0.113.99",
      }),
      createdAt: new Date(NOW.getTime() - (idx + 2) * 60_000),
    }))
    txSelectWhereSpy.mockResolvedValueOnce(rows)

    const res = await checkAndRecordMagicLinkRateLimit(
      { email: "brand-new@example.com", ip: "203.0.113.99" },
      { now: NOW, config: { perIpDailyMax: 3, globalDailyMax: 500 } },
    )

    expect(res.allowed).toBe(false)
    if (!res.allowed) {
      expect(res.reason).toBe("ip_daily_limit")
    }
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
  })

  it("enforces global daily cap across distinct IPs and emails", async () => {
    const rows = Array.from({ length: 5 }, (_, idx) => ({
      value: JSON.stringify({
        email: `user${idx}@example.com`,
        ip: `203.0.113.${idx + 1}`,
      }),
      createdAt: new Date(NOW.getTime() - (idx + 2) * 60_000),
    }))
    txSelectWhereSpy.mockResolvedValueOnce(rows)

    const res = await checkAndRecordMagicLinkRateLimit(
      { email: "fresh@example.com", ip: "198.51.100.50" },
      { now: NOW, config: { perIpDailyMax: 20, globalDailyMax: 5 } },
    )

    expect(res.allowed).toBe(false)
    if (!res.allowed) {
      expect(res.reason).toBe("global_daily_limit")
    }
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
  })

  it("buckets null and whitespace IPs into UNKNOWN_CLIENT_IP and enforces per-IP daily cap (#524)", async () => {
    const rows = Array.from({ length: 2 }, (_, idx) => ({
      value: JSON.stringify({
        email: `user${idx}@example.com`,
        ip: UNKNOWN_CLIENT_IP,
      }),
      createdAt: new Date(NOW.getTime() - (idx + 2) * 60_000),
    }))
    txSelectWhereSpy.mockResolvedValueOnce(rows)

    const res = await checkAndRecordMagicLinkRateLimit(
      { email: "new-target@example.com", ip: "   " },
      { now: NOW, config: { perIpDailyMax: 2, globalDailyMax: 500 } },
    )

    expect(res.allowed).toBe(false)
    if (!res.allowed) {
      expect(res.reason).toBe("ip_daily_limit")
    }
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
  })
})
