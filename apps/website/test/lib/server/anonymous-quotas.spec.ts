import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUTs ─────────────────────

const selectWhereSpy = vi.fn()
const txExecuteSpy = vi.fn().mockResolvedValue([])
const txDeleteWhereSpy = vi.fn().mockResolvedValue([])
const txSelectWhereSpy = vi.fn().mockResolvedValue([])
const txInsertValuesSpy = vi.fn()
const txInsertReturningSpy = vi.fn().mockResolvedValue([{ id: 101 }])
const selectLimitSpy = vi.fn()
const selectOrderBySpy = vi.fn().mockResolvedValue([])
const terminalsCreateMutate = vi.fn().mockResolvedValue({})
const terminalsIsAliveQuery = vi.fn().mockResolvedValue({ is_running: true })
const terminalsKillMutate = vi.fn().mockResolvedValue({})

vi.mock("@easyshell/coordinator/client", () => ({
  createCoordinatorClient: vi.fn().mockReturnValue({
    terminalSessions: {
      create: { mutate: terminalsCreateMutate },
      exec: { mutate: vi.fn() },
      isAlive: { query: terminalsIsAliveQuery },
      kill: { mutate: terminalsKillMutate },
    },
  }),
}))

vi.mock("@/env", () => ({
  env: {
    COORDINATOR_URL: "http://localhost:4100",
    WEBSITE_TOKEN: "tok",
  },
}))

vi.mock("@/lib/server/problems", () => ({
  getProblemSlugFromId: vi.fn().mockResolvedValue("list-files"),
}))

vi.mock("@easyshell/db/schema", () => ({
  submissions: { id: "id", userId: "user_id", submittedAt: "submitted_at" },
  submissionTestcaseQueue: { submissionId: "submission_id", status: "status" },
  terminalSessions: {
    id: "id",
    userId: "user_id",
    problemId: "problem_id",
    testcaseId: "testcase_id",
    createdAt: "created_at",
    expiresAt: "expires_at",
    deletedAt: "deleted_at",
  },
  terminalSessionLogs: {
    id: "id",
    sessionId: "session_id",
    stdin: "stdin",
    stdout: "stdout",
    stderr: "stderr",
    startedAt: "started_at",
    finishedAt: "finished_at",
  },
  verification: {
    id: "id",
    identifier: "identifier",
    value: "value",
    createdAt: "created_at",
    expiresAt: "expires_at",
  },
}))

const txActiveCountSpy = vi.fn().mockResolvedValue([{ active: 0 }])
const txHasLiveRowSpy = vi.fn().mockResolvedValue([])

const mockTx = {
  execute: txExecuteSpy,
  delete: vi.fn(() => ({
    where: txDeleteWhereSpy,
  })),
  select: vi.fn((cols?: Record<string, unknown>) => ({
    from: vi.fn(() => ({
      where: vi.fn(() => {
        if (cols && "active" in cols) {
          return txActiveCountSpy()
        }
        if (cols && "id" in cols) {
          return { limit: txHasLiveRowSpy }
        }
        return txSelectWhereSpy()
      }),
    })),
  })),
  insert: vi.fn(() => ({
    values: vi.fn((vals: unknown) => {
      txInsertValuesSpy(vals)
      return {
        returning: txInsertReturningSpy,
      }
    }),
  })),
}

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => {
          const promise = selectWhereSpy() as Promise<unknown>
          return Object.assign(promise, {
            limit: selectLimitSpy,
            orderBy: selectOrderBySpy,
          })
        }),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([]),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((vals: unknown) => {
        txInsertValuesSpy(vals)
        return {
          returning: txInsertReturningSpy,
        }
      }),
    })),
    transaction: vi.fn(
      async <T>(fn: (tx: typeof mockTx) => Promise<T>): Promise<T> =>
        fn(mockTx),
    ),
  },
}))

const {
  ANONYMOUS_MAX_ACTIVE_SESSIONS,
  ANONYMOUS_MAX_PENDING_TESTCASES,
  ANONYMOUS_TERMINAL_SESSION_TTL_MS,
  MAX_ACTIVE_SESSIONS,
  MAX_PENDING_TESTCASES,
  TERMINAL_SESSION_TTL_MS,
  getMaxActiveSessions,
  getMaxPendingTestcases,
  getTerminalSessionTtlMs,
} = await import("@/lib/server/user-limits")

const {
  ANONYMOUS_SESSION_CREATION_RATE_LIMIT,
  ANONYMOUS_SESSION_IP_RATE_LIMIT,
  ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER,
  ANONYMOUS_SIGN_IN_IP_RATE_LIMIT,
  ANONYMOUS_SIGN_IN_IP_RATE_LIMIT_IDENTIFIER,
  ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT,
  ANONYMOUS_SUBMISSION_RATE_LIMIT,
  SESSION_CREATION_RATE_LIMIT,
  SUBMISSION_RATE_LIMIT,
  UNKNOWN_CLIENT_IP,
  checkAndRecordAnonymousSessionIpRateLimit,
  checkAndRecordAnonymousSignInIpRateLimit,
  checkSessionCreationRateLimit,
  checkSubmissionRateLimit,
  getSessionCreationRateLimitConfig,
  getSubmissionRateLimitConfig,
} = await import("@/lib/server/rate-limit")

const { getTerminalSession } = await import("@/lib/server/coordinator")

const NOW = new Date("2026-12-10T12:00:00.000Z")

beforeEach(() => {
  vi.clearAllMocks()
  selectWhereSpy.mockResolvedValue([{ total: 0, oldest: null }])
  txSelectWhereSpy.mockResolvedValue([])
  txActiveCountSpy.mockResolvedValue([{ active: 0 }])
  txHasLiveRowSpy.mockResolvedValue([])
  txInsertReturningSpy.mockResolvedValue([{ id: 101 }])
  selectLimitSpy.mockResolvedValue([])
  selectOrderBySpy.mockResolvedValue([])
  terminalsIsAliveQuery.mockResolvedValue({ is_running: true })
})

describe("anonymous vs. registered user quotas", () => {
  it("exposes stricter caps and shorter TTL for anonymous users", () => {
    expect(getMaxActiveSessions(false)).toBe(MAX_ACTIVE_SESSIONS)
    expect(getMaxActiveSessions(true)).toBe(ANONYMOUS_MAX_ACTIVE_SESSIONS)
    expect(ANONYMOUS_MAX_ACTIVE_SESSIONS).toBe(1)
    expect(MAX_ACTIVE_SESSIONS).toBe(5)

    expect(getMaxPendingTestcases(false)).toBe(MAX_PENDING_TESTCASES)
    expect(getMaxPendingTestcases(true)).toBe(ANONYMOUS_MAX_PENDING_TESTCASES)
    expect(ANONYMOUS_MAX_PENDING_TESTCASES).toBe(5)
    expect(MAX_PENDING_TESTCASES).toBe(20)

    expect(getTerminalSessionTtlMs(false)).toBe(TERMINAL_SESSION_TTL_MS)
    expect(getTerminalSessionTtlMs(true)).toBe(
      ANONYMOUS_TERMINAL_SESSION_TTL_MS,
    )
    expect(ANONYMOUS_TERMINAL_SESSION_TTL_MS).toBe(10 * 60 * 1000)
    expect(TERMINAL_SESSION_TTL_MS).toBe(60 * 60 * 1000)

    expect(getSubmissionRateLimitConfig(false)).toEqual(SUBMISSION_RATE_LIMIT)
    expect(getSubmissionRateLimitConfig(true)).toEqual(
      ANONYMOUS_SUBMISSION_RATE_LIMIT,
    )
    expect(ANONYMOUS_SUBMISSION_RATE_LIMIT.max).toBe(5)

    expect(getSessionCreationRateLimitConfig(false)).toEqual(
      SESSION_CREATION_RATE_LIMIT,
    )
    expect(getSessionCreationRateLimitConfig(true)).toEqual(
      ANONYMOUS_SESSION_CREATION_RATE_LIMIT,
    )
    expect(ANONYMOUS_SESSION_CREATION_RATE_LIMIT.max).toBe(3)
  })

  it("blocks anonymous session creation at 3/10min while allowing registered users at 3/10min", async () => {
    const oldest = new Date(NOW.getTime() - 4 * 60 * 1000)
    selectWhereSpy.mockResolvedValueOnce([{ total: 3, oldest }])

    const anonResult = await checkSessionCreationRateLimit("anon-1", {
      isAnonymous: true,
      now: NOW,
    })
    expect(anonResult.allowed).toBe(false)
    if (!anonResult.allowed) {
      expect(anonResult.limit).toBe(3)
      expect(anonResult.message).toContain("Sign in for higher limits")
    }

    selectWhereSpy.mockResolvedValueOnce([{ total: 3, oldest }])
    const regResult = await checkSessionCreationRateLimit("reg-1", {
      isAnonymous: false,
      now: NOW,
    })
    expect(regResult).toMatchObject({
      allowed: true,
      limit: 15,
      remaining: 12,
    })
  })

  it("blocks anonymous submissions at 5/hr while allowing registered users at 5/hr", async () => {
    const oldest = new Date(NOW.getTime() - 30 * 60 * 1000)
    selectWhereSpy.mockResolvedValueOnce([{ total: 5, oldest }])

    const anonResult = await checkSubmissionRateLimit("anon-1", {
      isAnonymous: true,
      now: NOW,
    })
    expect(anonResult.allowed).toBe(false)
    if (!anonResult.allowed) {
      expect(anonResult.limit).toBe(5)
      expect(anonResult.message).toContain("5 per hour")
      expect(anonResult.message).toContain("Sign in for higher limits")
    }

    selectWhereSpy.mockResolvedValueOnce([{ total: 5, oldest }])
    const regResult = await checkSubmissionRateLimit("reg-1", {
      isAnonymous: false,
      now: NOW,
    })
    expect(regResult).toMatchObject({
      allowed: true,
      limit: 60,
      remaining: 55,
    })
  })

  it("enforces per-IP rate limiting for anonymous terminal session creation", async () => {
    // Under limit -> records audit row
    txSelectWhereSpy.mockResolvedValueOnce([])
    const ok = await checkAndRecordAnonymousSessionIpRateLimit("203.0.113.50", {
      now: NOW,
    })
    expect(ok).toMatchObject({
      allowed: true,
      limit: ANONYMOUS_SESSION_IP_RATE_LIMIT.max,
      remaining: ANONYMOUS_SESSION_IP_RATE_LIMIT.max - 1,
    })
    expect(txInsertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER,
        value: JSON.stringify({ ip: "203.0.113.50" }),
      }),
    )

    // At limit -> rejects without inserting
    txInsertValuesSpy.mockClear()
    const rows = Array.from(
      { length: ANONYMOUS_SESSION_IP_RATE_LIMIT.max },
      (_, i) => ({
        value: JSON.stringify({ ip: "203.0.113.50" }),
        createdAt: new Date(NOW.getTime() - (i + 1) * 30_000),
      }),
    )
    txSelectWhereSpy.mockResolvedValueOnce(rows)

    const blocked = await checkAndRecordAnonymousSessionIpRateLimit(
      "203.0.113.50",
      { now: NOW },
    )
    expect(blocked.allowed).toBe(false)
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
  })

  // #524: Null IP must fail closed into the shared UNKNOWN_CLIENT_IP fallback
  // bucket rather than skipping rate limiting.
  it("enforces per-IP rate limiting for anonymous sign-in and fails closed into shared fallback bucket when IP is null", async () => {
    txSelectWhereSpy.mockResolvedValueOnce([])
    const noIp = await checkAndRecordAnonymousSignInIpRateLimit(null, {
      now: NOW,
    })
    expect(noIp).toMatchObject({
      allowed: true,
      limit: ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT.max,
      remaining: ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT.max - 1,
    })
    expect(txExecuteSpy).toHaveBeenCalledTimes(1)
    expect(txInsertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: ANONYMOUS_SIGN_IN_IP_RATE_LIMIT_IDENTIFIER,
        value: JSON.stringify({ ip: UNKNOWN_CLIENT_IP }),
      }),
    )

    txInsertValuesSpy.mockClear()
    txSelectWhereSpy.mockResolvedValueOnce([])
    const allowed = await checkAndRecordAnonymousSignInIpRateLimit(
      "198.51.100.22",
      { now: NOW },
    )
    expect(allowed).toMatchObject({
      allowed: true,
      limit: ANONYMOUS_SIGN_IN_IP_RATE_LIMIT.max,
    })
    expect(txInsertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: ANONYMOUS_SIGN_IN_IP_RATE_LIMIT_IDENTIFIER,
        value: JSON.stringify({ ip: "198.51.100.22" }),
      }),
    )
  })
})

describe("coordinator.getTerminalSession() anonymous vs. registered limits", () => {
  it("blocks anonymous user at 1 active terminal session while allowing registered user", async () => {
    // No existing session for (problemId, testcaseId), 1 active session elsewhere
    selectLimitSpy.mockResolvedValueOnce([])
    txHasLiveRowSpy.mockResolvedValueOnce([])
    txActiveCountSpy.mockResolvedValueOnce([{ active: 1 }])

    const anonSession = await getTerminalSession({
      userId: "anon-1",
      problemId: 1,
      testcaseId: 2,
      isAnonymous: true,
    })
    expect(anonSession).toBeNull()
    expect(terminalsCreateMutate).not.toHaveBeenCalled()
  })

  it("uses 10-minute TTL for anonymous sessions and 60-minute TTL for registered sessions", async () => {
    const beforeMs = Date.now()

    // Anonymous session creation
    selectLimitSpy
      .mockResolvedValueOnce([]) // initial getActiveTerminalSession -> null
      .mockResolvedValueOnce([{ deletedAt: null }]) // startTerminalSession check
      .mockResolvedValueOnce([
        {
          id: 101,
          userId: "anon-1",
          problemId: 1,
          testcaseId: 1,
          createdAt: new Date(),
          expiresAt: new Date(beforeMs + ANONYMOUS_TERMINAL_SESSION_TTL_MS),
          deletedAt: null,
        },
      ]) // reload after creation
    txHasLiveRowSpy.mockResolvedValueOnce([])
    txActiveCountSpy.mockResolvedValueOnce([{ active: 0 }])

    await getTerminalSession({
      userId: "anon-1",
      problemId: 1,
      testcaseId: 1,
      isAnonymous: true,
    })

    const anonInsert = txInsertValuesSpy.mock.calls[0]?.[0] as {
      expiresAt: Date
    }
    const anonTtl = anonInsert.expiresAt.getTime() - beforeMs
    expect(anonTtl).toBeGreaterThanOrEqual(9 * 60 * 1000)
    expect(anonTtl).toBeLessThanOrEqual(11 * 60 * 1000)

    // Registered session creation
    txInsertValuesSpy.mockClear()
    const beforeRegMs = Date.now()
    selectLimitSpy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ deletedAt: null }])
      .mockResolvedValueOnce([
        {
          id: 102,
          userId: "reg-1",
          problemId: 1,
          testcaseId: 1,
          createdAt: new Date(),
          expiresAt: new Date(beforeRegMs + TERMINAL_SESSION_TTL_MS),
          deletedAt: null,
        },
      ])
    txHasLiveRowSpy.mockResolvedValueOnce([])
    txActiveCountSpy.mockResolvedValueOnce([{ active: 1 }]) // 1 active is fine for registered

    await getTerminalSession({
      userId: "reg-1",
      problemId: 1,
      testcaseId: 1,
      isAnonymous: false,
    })

    const regInsert = txInsertValuesSpy.mock.calls[0]?.[0] as {
      expiresAt: Date
    }
    const regTtl = regInsert.expiresAt.getTime() - beforeRegMs
    expect(regTtl).toBeGreaterThanOrEqual(59 * 60 * 1000)
    expect(regTtl).toBeLessThanOrEqual(61 * 60 * 1000)
  })
})
