import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const capturedAnonymousOptions: Array<{
  emailDomainName?: string
  generateName?: (ctx?: {
    headers?: Headers
    request?: Request
  }) => Promise<string> | string
  onLinkAccount?: (data: {
    anonymousUser: { user: { id: string }; session: Record<string, unknown> }
    newUser: { user: { id: string }; session: Record<string, unknown> }
  }) => Promise<void>
}> = []

const checkAndRecordAnonymousSignInIpRateLimitMock = vi.fn()
const sendEmailMock = vi.fn().mockResolvedValue(undefined)
const checkAndRecordMagicLinkRateLimitMock = vi.fn()
const recordServerTelemetryEventMock = vi.fn().mockResolvedValue(undefined)

// DB mocks for fixUser()
const dbSelectLimitSpy = vi.fn()
const dbSelectCountSpy = vi.fn()
const dbUpdateSetSpy = vi.fn()
const dbUpdateWhereSpy = vi.fn().mockResolvedValue([])

// Transaction mocks for linkAnonymousAccountData()
const txUpdateCalls: Array<{ table: unknown; values: unknown }> = []
const txInsertCalls: Array<{
  table: unknown
  values: unknown
  conflictMode: "none" | "doNothing" | "doUpdate"
  conflictArg?: unknown
}> = []
const txDeleteCalls: Array<{ table: unknown }> = []
const txSelectResults = new Map<unknown, unknown[]>()

const mockTx = {
  update: vi.fn((table: unknown) => ({
    set: vi.fn((values: unknown) => {
      txUpdateCalls.push({ table, values })
      return {
        where: vi.fn().mockResolvedValue([]),
      }
    }),
  })),
  select: vi.fn(() => ({
    from: vi.fn((table: unknown) => ({
      where: vi.fn(async () => txSelectResults.get(table) ?? []),
    })),
  })),
  insert: vi.fn((table: unknown) => ({
    values: vi.fn((values: unknown) => {
      const record: (typeof txInsertCalls)[number] = {
        table,
        values,
        conflictMode: "none",
      }
      txInsertCalls.push(record)
      return {
        onConflictDoNothing: vi.fn(async () => {
          record.conflictMode = "doNothing"
          return []
        }),
        onConflictDoUpdate: vi.fn(async (arg: unknown) => {
          record.conflictMode = "doUpdate"
          record.conflictArg = arg
          return []
        }),
      }
    }),
  })),
  delete: vi.fn((table: unknown) => ({
    where: vi.fn(async () => {
      txDeleteCalls.push({ table })
      return []
    }),
  })),
}

const schemaTokens = {
  accounts: "accounts_table",
  bookmarks: {
    __table: "bookmarks_table",
    userId: "bookmarks.userId",
    problemId: "bookmarks.problemId",
  },
  examAttempts: {
    __table: "exam_attempts_table",
    userId: "exam_attempts.userId",
  },
  images: {
    __table: "images_table",
    id: "images.id",
    name: "images.name",
    uploadedBy: "images.uploadedBy",
  },
  lower: vi.fn((col: unknown) => col),
  sessions: "sessions_table",
  submissions: {
    __table: "submissions_table",
    userId: "submissions.userId",
  },
  // Added because auth.ts now records auth.signup / auth.guest_to_registered via server telemetry.
  telemetryEvents: "telemetry_events_table",
  terminalSessions: {
    __table: "terminal_sessions_table",
    userId: "terminal_sessions.userId",
  },
  userDailyActivity: {
    __table: "user_daily_activity_table",
    userId: "user_daily_activity.userId",
    activityDate: "user_daily_activity.activityDate",
    solvesCount: "user_daily_activity.solvesCount",
    updatedAt: "user_daily_activity.updatedAt",
  },
  userHintReveals: {
    __table: "user_hint_reveals_table",
    userId: "user_hint_reveals.userId",
    problemId: "user_hint_reveals.problemId",
    hintIndex: "user_hint_reveals.hintIndex",
    revealedAt: "user_hint_reveals.revealedAt",
  },
  users: {
    __table: "users_table",
    id: "users.id",
    username: "users.username",
    isAnonymous: "users.isAnonymous",
  },
  verification: "verification_table",
}

vi.mock("better-auth", () => ({
  betterAuth: vi.fn(() => ({ api: { getSession: vi.fn() } })),
}))

vi.mock("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: vi.fn(() => "mock-adapter"),
}))

vi.mock("better-auth/plugins", () => ({
  anonymous: vi.fn((opts) => {
    capturedAnonymousOptions.push(opts)
    return { id: "anonymous", options: opts }
  }),
  magicLink: vi.fn((opts) => ({ id: "magic-link", options: opts })),
}))

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock("@/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
    BETTER_AUTH_URL: "https://easyshell.sh",
    COORDINATOR_URL: "http://localhost:4100",
    WEBSITE_TOKEN: "tok",
    ADMIN_EMAILS: "admin@easyshell.sh",
    EMAIL_FROM: undefined,
    TRUSTED_PROXIES: "127.0.0.1",
  },
}))

vi.mock("@easyshell/db/schema", () => schemaTokens)

vi.mock("@/db", () => ({
  db: {
    select: vi.fn((cols?: Record<string, unknown>) => ({
      from: vi.fn(() => {
        if (cols && "count" in cols) {
          return dbSelectCountSpy()
        }
        return {
          where: vi.fn(() => ({
            limit: dbSelectLimitSpy,
          })),
        }
      }),
    })),
    update: vi.fn(() => ({
      set: vi.fn((vals: unknown) => {
        dbUpdateSetSpy(vals)
        return { where: dbUpdateWhereSpy }
      }),
    })),
    transaction: vi.fn(
      async <T>(fn: (tx: typeof mockTx) => Promise<T>): Promise<T> =>
        fn(mockTx),
    ),
  },
}))

vi.mock("@/lib/server/email", () => ({
  sendEmail: sendEmailMock,
}))

// Mock server telemetry recorder to verify auth.guest_to_registered hook & non-fatal error handling.
vi.mock("@/lib/server/telemetry", () => ({
  recordServerTelemetryEvent: recordServerTelemetryEventMock,
}))

vi.mock("@/lib/server/rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/rate-limit")>()
  return {
    ...actual,
    checkAndRecordAnonymousSignInIpRateLimit:
      checkAndRecordAnonymousSignInIpRateLimitMock,
    checkAndRecordMagicLinkRateLimit: checkAndRecordMagicLinkRateLimitMock,
  }
})

const { createAuthServer, fixUser, linkAnonymousAccountData } =
  await import("@/lib/server/auth")

beforeEach(() => {
  vi.clearAllMocks()
  capturedAnonymousOptions.length = 0
  txUpdateCalls.length = 0
  txInsertCalls.length = 0
  txDeleteCalls.length = 0
  txSelectResults.clear()
  dbSelectCountSpy.mockResolvedValue([{ count: 42 }])
  dbUpdateWhereSpy.mockResolvedValue([])
  checkAndRecordAnonymousSignInIpRateLimitMock.mockResolvedValue({
    allowed: true,
    remaining: 19,
    limit: 20,
    windowMs: 60 * 60 * 1000,
  })
})

describe("fixUser() for anonymous accounts", () => {
  it("gives anonymous accounts with synthetic temp email a clean 'Guest' name and guest-* username", async () => {
    const joinedAt = new Date("2026-12-10T10:00:00Z")
    // 1st select: load user by id; 2nd select: uniqueness check for guest-a1b2c3d4
    dbSelectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "a1b2c3d4-9999-4444-8888-000000000001",
          email: "temp-xyz987654321@easyshell.invalid",
          name: "Anonymous",
          username: null,
          image: null,
          joinedAt,
          isAnonymous: true,
        },
      ])
      .mockResolvedValueOnce([])

    const fixed = await fixUser("a1b2c3d4-9999-4444-8888-000000000001")

    expect(fixed).toEqual({
      id: "a1b2c3d4-9999-4444-8888-000000000001",
      email: "temp-xyz987654321@easyshell.invalid",
      name: "Guest",
      username: "guest-a1b2c3d4",
      image: undefined,
      joinedAt,
      isAnonymous: true,
    })
    expect(dbUpdateSetSpy).toHaveBeenCalledWith({
      name: "Guest",
      username: "guest-a1b2c3d4",
    })
  })

  it("handles anonymous accounts with empty email and null name without crashing", async () => {
    const joinedAt = new Date("2026-12-10T10:00:00Z")
    dbSelectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "f00d1234-aaaa-bbbb-cccc-000000000002",
          email: "",
          name: null,
          username: null,
          image: null,
          joinedAt,
          isAnonymous: true,
        },
      ])
      .mockResolvedValueOnce([])

    const fixed = await fixUser("f00d1234-aaaa-bbbb-cccc-000000000002")

    expect(fixed.name).toBe("Guest")
    expect(fixed.username).toBe("guest-f00d1234")
    expect(fixed.isAnonymous).toBe(true)
  })

  it("replaces synthetic temp-* display names on anonymous users and resolves username collisions", async () => {
    const joinedAt = new Date("2026-12-10T10:00:00Z")
    dbSelectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "abcd1234-0000-0000-0000-000000000003",
          email: "temp-abcdef@easyshell.invalid",
          name: "temp-abcdef",
          username: null,
          image: null,
          joinedAt,
          isAnonymous: true,
        },
      ])
      // guest-abcd1234 already taken -> guest-abcd1234-1 is free
      .mockResolvedValueOnce([{ userId: "other-user" }])
      .mockResolvedValueOnce([])

    const fixed = await fixUser("abcd1234-0000-0000-0000-000000000003")

    expect(fixed.name).toBe("Guest")
    expect(fixed.username).toBe("guest-abcd1234-1")
    expect(fixed.isAnonymous).toBe(true)
  })

  it("preserves registered user behavior and sets isAnonymous=false", async () => {
    const joinedAt = new Date("2026-12-10T10:00:00Z")
    dbSelectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "reg-user-1",
          email: "alice@example.com",
          name: "",
          username: null,
          image: null,
          joinedAt,
          isAnonymous: false,
        },
      ])
      .mockResolvedValueOnce([])

    const fixed = await fixUser("reg-user-1")

    expect(fixed.name).toBe("alice")
    expect(fixed.username).toBe("alice")
    expect(fixed.isAnonymous).toBe(false)
  })
})

describe("linkAnonymousAccountData() (onLinkAccount migration)", () => {
  it("transfers sessions & submissions, conflict-safely copies bookmarks & hints, and merges daily activity counts", async () => {
    const revealedAt = new Date("2026-12-10T11:00:00Z")
    const updatedAt = new Date("2026-12-10T11:30:00Z")

    txSelectResults.set(schemaTokens.bookmarks, [
      { problemId: 1 },
      { problemId: 2 },
    ])
    txSelectResults.set(schemaTokens.userHintReveals, [
      { problemId: 1, hintIndex: 0, revealedAt },
    ])
    txSelectResults.set(schemaTokens.userDailyActivity, [
      { activityDate: "2026-12-10", solvesCount: 2, updatedAt },
    ])

    await linkAnonymousAccountData({
      anonymousUserId: "anon-1",
      newUserId: "real-user-1",
    })

    // 1. terminalSessions, submissions & examAttempts reassigned via UPDATE
    expect(txUpdateCalls).toEqual([
      {
        table: schemaTokens.terminalSessions,
        values: { userId: "real-user-1" },
      },
      {
        table: schemaTokens.submissions,
        values: { userId: "real-user-1" },
      },
      {
        table: schemaTokens.examAttempts,
        values: { userId: "real-user-1" },
      },
    ])

    // 2. bookmarks & userHintReveals inserted with onConflictDoNothing,
    //    userDailyActivity inserted with onConflictDoUpdate (count merge)
    expect(txInsertCalls).toHaveLength(3)
    expect(txInsertCalls[0]).toMatchObject({
      table: schemaTokens.bookmarks,
      conflictMode: "doNothing",
      values: [
        { userId: "real-user-1", problemId: 1 },
        { userId: "real-user-1", problemId: 2 },
      ],
    })
    expect(txInsertCalls[1]).toMatchObject({
      table: schemaTokens.userHintReveals,
      conflictMode: "doNothing",
      values: [
        {
          userId: "real-user-1",
          problemId: 1,
          hintIndex: 0,
          revealedAt,
        },
      ],
    })
    expect(txInsertCalls[2]).toMatchObject({
      table: schemaTokens.userDailyActivity,
      conflictMode: "doUpdate",
      values: [
        {
          userId: "real-user-1",
          activityDate: "2026-12-10",
          solvesCount: 2,
          updatedAt,
        },
      ],
    })
    expect(txInsertCalls[2]?.conflictArg).toMatchObject({
      target: [
        schemaTokens.userDailyActivity.userId,
        schemaTokens.userDailyActivity.activityDate,
      ],
    })

    // 3. Remaining anonymous rows in composite-PK tables deleted so Better Auth
    //    can safely delete the anonymous user row without FK violations.
    expect(txDeleteCalls.map((c) => c.table)).toEqual([
      schemaTokens.bookmarks,
      schemaTokens.userHintReveals,
      schemaTokens.userDailyActivity,
    ])
  })

  it("skips composite-PK inserts/deletes when anonymous user has no bookmarks, hints, or activity", async () => {
    await linkAnonymousAccountData({
      anonymousUserId: "anon-empty",
      newUserId: "real-user-2",
    })

    expect(txUpdateCalls).toHaveLength(3)
    expect(txInsertCalls).toHaveLength(0)
    expect(txDeleteCalls).toHaveLength(0)
  })

  it("no-ops when anonymousUserId equals newUserId", async () => {
    await linkAnonymousAccountData({
      anonymousUserId: "same-id",
      newUserId: "same-id",
    })

    expect(txUpdateCalls).toHaveLength(0)
    expect(txInsertCalls).toHaveLength(0)
    expect(txDeleteCalls).toHaveLength(0)
  })
})

describe("createAuthServer() anonymous plugin wiring", () => {
  it("registers anonymous() with easyshell.invalid domain, rate-limited generateName, and onLinkAccount", async () => {
    createAuthServer()

    expect(capturedAnonymousOptions).toHaveLength(1)
    const opts = capturedAnonymousOptions[0]!
    expect(opts.emailDomainName).toBe("easyshell.invalid")

    const name = await opts.generateName?.({
      headers: new Headers({ "x-forwarded-for": "198.51.100.7, 127.0.0.1" }),
    })
    expect(name).toBe("Guest")
    expect(checkAndRecordAnonymousSignInIpRateLimitMock).toHaveBeenCalledWith(
      "198.51.100.7",
    )

    // Wiring onLinkAccount triggers migration transaction and records guest-to-registered telemetry
    await opts.onLinkAccount?.({
      anonymousUser: { user: { id: "anon-link" }, session: {} },
      newUser: { user: { id: "real-link" }, session: {} },
    })
    expect(txUpdateCalls).toHaveLength(3)
    expect(recordServerTelemetryEventMock).toHaveBeenCalledWith({
      userId: "real-link",
      eventName: "auth.guest_to_registered",
      route: "/login",
    })
  })

  it("keeps onLinkAccount non-fatal when telemetry recording fails", async () => {
    recordServerTelemetryEventMock.mockRejectedValueOnce(
      new Error("telemetry write failed"),
    )
    createAuthServer()
    const opts = capturedAnonymousOptions[0]!

    await expect(
      opts.onLinkAccount?.({
        anonymousUser: { user: { id: "anon-err" }, session: {} },
        newUser: { user: { id: "real-err" }, session: {} },
      }),
    ).resolves.toBeUndefined()
    expect(txUpdateCalls).toHaveLength(3)
    expect(recordServerTelemetryEventMock).toHaveBeenCalledTimes(1)
  })

  it("throws 429 APIError from generateName when per-IP anonymous sign-in limit is exceeded", async () => {
    checkAndRecordAnonymousSignInIpRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      limit: 20,
      windowMs: 60 * 60 * 1000,
      retryAfterSeconds: 600,
      message: "Too many guest sessions started from your network.",
    })
    createAuthServer()
    const opts = capturedAnonymousOptions[0]!

    await expect(
      opts.generateName?.({
        headers: new Headers({ "x-real-ip": "203.0.113.88" }),
      }),
    ).rejects.toMatchObject({
      statusCode: 429,
      status: "TOO_MANY_REQUESTS",
    })
  })
})
