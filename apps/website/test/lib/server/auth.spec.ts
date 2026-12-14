import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks MUST be registered before importing the SUT ──────────────────────

type HookCtx = {
  path?: string
  context?: {
    session?: {
      user?: {
        id?: string
      }
    } | null
  }
} | null

type DatabaseHooksShape = {
  user?: {
    create?: {
      before?: (user: Record<string, unknown>, ctx: HookCtx) => Promise<unknown>
      after?: (user: { id: string }) => Promise<void>
    }
    update?: {
      before?: (user: Record<string, unknown>, ctx: HookCtx) => Promise<unknown>
    }
  }
}

const {
  envState,
  capturedBetterAuthOptions,
  dbSelectLimitSpy,
  recordServerTelemetryEventMock,
} = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
    BETTER_AUTH_URL: "https://easyshell.sh",
    COORDINATOR_URL: "http://localhost:4100",
    WEBSITE_TOKEN: "tok",
    ADMIN_EMAILS: "admin@easyshell.sh",
    EMAIL_FROM: undefined as string | undefined,
    TRUSTED_PROXIES: "127.0.0.1",
  },
  capturedBetterAuthOptions: [] as Array<{
    databaseHooks?: DatabaseHooksShape
  }>,
  dbSelectLimitSpy: vi.fn(),
  recordServerTelemetryEventMock: vi.fn().mockResolvedValue(undefined),
}))

const dbSelectFromSpy = vi.fn()
const dbSelectWhereSpy = vi.fn()

vi.mock("better-auth", () => ({
  betterAuth: vi.fn((opts: { databaseHooks?: DatabaseHooksShape }) => {
    capturedBetterAuthOptions.push(opts)
    return { api: { getSession: vi.fn() } }
  }),
}))

vi.mock("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: vi.fn(() => "mock-adapter"),
}))

vi.mock("better-auth/plugins", () => ({
  anonymous: vi.fn((opts) => ({ id: "anonymous", options: opts })),
  magicLink: vi.fn((opts) => ({ id: "magic-link", options: opts })),
}))

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock("@/env", () => ({
  env: envState,
}))

vi.mock("@easyshell/db/schema", () => ({
  accounts: "accounts_table",
  bookmarks: "bookmarks_table",
  examAttempts: "exam_attempts_table",
  images: {
    __table: "images_table",
    id: "images.id",
    name: "images.name",
    uploadedBy: "images.uploadedBy",
  },
  lower: vi.fn((col: unknown) => col),
  sessions: "sessions_table",
  submissions: "submissions_table",
  // Added because auth.ts now records auth.signup / auth.guest_to_registered via server telemetry.
  telemetryEvents: "telemetry_events_table",
  terminalSessions: "terminal_sessions_table",
  userDailyActivity: "user_daily_activity_table",
  userHintReveals: "user_hint_reveals_table",
  users: {
    __table: "users_table",
    id: "users.id",
    username: "users.username",
  },
  verification: "verification_table",
}))

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => {
        dbSelectFromSpy(table)
        return {
          where: vi.fn((cond: unknown) => {
            dbSelectWhereSpy(cond)
            return {
              limit: dbSelectLimitSpy,
            }
          }),
        }
      }),
    })),
  },
}))

vi.mock("@/lib/server/email", () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
}))

// Mock server telemetry recorder to verify auth.signup hook behavior & non-fatal failure handling.
vi.mock("@/lib/server/telemetry", () => ({
  recordServerTelemetryEvent: recordServerTelemetryEventMock,
}))

vi.mock("@/lib/server/rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/rate-limit")>()
  return {
    ...actual,
    checkAndRecordAnonymousSignInIpRateLimit: vi.fn(),
    checkAndRecordMagicLinkRateLimit: vi.fn(),
  }
})

const { createAuthServer, extractSafeLocalAvatarImageName } =
  await import("@/lib/server/auth")

function getCapturedHooks() {
  createAuthServer()
  const hooks = capturedBetterAuthOptions.at(-1)?.databaseHooks
  expect(hooks?.user?.update?.before).toBeTypeOf("function")
  expect(hooks?.user?.create?.before).toBeTypeOf("function")
  expect(hooks?.user?.create?.after).toBeTypeOf("function")
  return {
    updateBefore: hooks!.user!.update!.before!,
    createBefore: hooks!.user!.create!.before!,
    createAfter: hooks!.user!.create!.after!,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  capturedBetterAuthOptions.length = 0
  dbSelectLimitSpy.mockResolvedValue([])
})

describe("extractSafeLocalAvatarImageName", () => {
  it("extracts valid local raster avatar filenames under /images/", () => {
    expect(
      extractSafeLocalAvatarImageName(
        "/images/550e8400-e29b-41d4-a716-446655440000.png",
      ),
    ).toBe("550e8400-e29b-41d4-a716-446655440000.png")
    expect(extractSafeLocalAvatarImageName("/images/1234.webp")).toBe(
      "1234.webp",
    )
    expect(extractSafeLocalAvatarImageName("/images/avatar_1.JPG")).toBe(
      "avatar_1.JPG",
    )
  })

  it("rejects external URLs, dangerous schemes, traversal, query strings, and non-raster extensions", () => {
    const invalidValues = [
      "https://evil.test/x.png",
      "http://evil.test/x.png",
      "//evil.test/x.png",
      "javascript:alert(1)",
      "data:image/png;base64,iVBORw0KGgo=",
      "/images/../secret.png",
      "/images/nested/file.png",
      "/images/550e8400-e29b-41d4-a716-446655440000.svg",
      "/images/550e8400-e29b-41d4-a716-446655440000.png?track=1",
      "/images/550e8400-e29b-41d4-a716-446655440000.png#frag",
      "/images/foo%2fbar.png",
      " /images/550e8400-e29b-41d4-a716-446655440000.png",
    ]
    for (const value of invalidValues) {
      expect(extractSafeLocalAvatarImageName(value)).toBeNull()
    }
  })
})

describe("Better Auth /update-user avatar URL validation (#345)", () => {
  const updateCtx: HookCtx = {
    path: "/update-user",
    context: {
      session: {
        user: { id: "user-1" },
      },
    },
  }

  it.each([
    "https://evil.test/x.png",
    "http://evil.test/track.gif",
    "//evil.test/pixel.png",
    "javascript:alert(1)",
    "data:image/svg+xml,<svg/>",
    "/images/../etc/passwd.png",
    "/images/sub/avatar.png",
    "/images/550e8400-e29b-41d4-a716-446655440000.svg",
    "/images/550e8400-e29b-41d4-a716-446655440000.png?ip=1",
  ])("rejects disallowed image value %s with 400 APIError", async (image) => {
    const { updateBefore } = getCapturedHooks()

    await expect(updateBefore({ image }, updateCtx)).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })
    expect(dbSelectLimitSpy).not.toHaveBeenCalled()
  })

  it("rejects non-string image payloads on /update-user with 400 APIError", async () => {
    const { updateBefore } = getCapturedHooks()

    await expect(
      updateBefore({ image: 12345 }, updateCtx),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })
    await expect(
      updateBefore({ image: { url: "https://evil.test/x.png" } }, updateCtx),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })
  })

  it("rejects /images/<other> when the image is not owned by the authenticated user", async () => {
    const { updateBefore } = getCapturedHooks()
    dbSelectLimitSpy.mockResolvedValueOnce([])

    await expect(
      updateBefore(
        { image: "/images/550e8400-e29b-41d4-a716-446655440099.png" },
        updateCtx,
      ),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })
    expect(dbSelectLimitSpy).toHaveBeenCalledTimes(1)
  })

  it("fails closed when /update-user context has no authenticated session user ID", async () => {
    const { updateBefore } = getCapturedHooks()

    await expect(
      updateBefore(
        { image: "/images/550e8400-e29b-41d4-a716-446655440000.png" },
        { path: "/update-user", context: { session: null } },
      ),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })
    expect(dbSelectLimitSpy).not.toHaveBeenCalled()
  })

  it("allows valid owned /images/<uuid>.png on /update-user", async () => {
    const { updateBefore } = getCapturedHooks()
    dbSelectLimitSpy.mockResolvedValueOnce([{ id: 7 }])

    const result = await updateBefore(
      { image: "/images/550e8400-e29b-41d4-a716-446655440000.png" },
      updateCtx,
    )

    expect(result).toBeUndefined()
    expect(dbSelectLimitSpy).toHaveBeenCalledTimes(1)
  })

  it("allows clearing image with null or empty string and ignores updates without image", async () => {
    const { updateBefore } = getCapturedHooks()

    await expect(
      updateBefore({ name: "Alice" }, updateCtx),
    ).resolves.toBeUndefined()
    await expect(
      updateBefore({ image: null }, updateCtx),
    ).resolves.toBeUndefined()
    await expect(
      updateBefore({ name: "Alice", image: "" }, updateCtx),
    ).resolves.toEqual({
      data: { name: "Alice", image: null },
    })
    expect(dbSelectLimitSpy).not.toHaveBeenCalled()
  })

  it("preserves external OAuth provider avatar URLs during OAuth sign-in and account linking", async () => {
    const { createBefore, updateBefore } = getCapturedHooks()
    const oauthCallbackCtx: HookCtx = {
      path: "/callback/:id",
      context: { session: null },
    }

    await expect(
      createBefore(
        {
          email: "alice@example.com",
          name: "Alice",
          image: "https://avatars.githubusercontent.com/u/123456?v=4",
        },
        oauthCallbackCtx,
      ),
    ).resolves.toBeUndefined()

    await expect(
      updateBefore(
        {
          name: "Alice",
          image: "https://lh3.googleusercontent.com/a/avatar-id",
        },
        oauthCallbackCtx,
      ),
    ).resolves.toBeUndefined()

    expect(dbSelectLimitSpy).not.toHaveBeenCalled()
  })

  it("blocks user-supplied image URLs on /sign-up/email while allowing null or empty string", async () => {
    const { createBefore } = getCapturedHooks()
    const signUpCtx: HookCtx = {
      path: "/sign-up/email",
      context: { session: null },
    }

    await expect(
      createBefore(
        {
          email: "alice@example.com",
          name: "Alice",
          image: "https://evil.test/track.png",
        },
        signUpCtx,
      ),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })

    await expect(
      createBefore(
        {
          email: "alice@example.com",
          name: "Alice",
          image: "/images/550e8400-e29b-41d4-a716-446655440000.png",
        },
        signUpCtx,
      ),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })

    await expect(
      createBefore(
        { email: "alice@example.com", name: "Alice", image: null },
        signUpCtx,
      ),
    ).resolves.toBeUndefined()

    await expect(
      createBefore(
        { email: "alice@example.com", name: "Alice", image: "" },
        signUpCtx,
      ),
    ).resolves.toEqual({
      data: { email: "alice@example.com", name: "Alice", image: null },
    })
  })
})

describe("Better Auth user.create.after signup telemetry", () => {
  it("records auth.signup for newly created non-anonymous users", async () => {
    const { createAfter } = getCapturedHooks()
    dbSelectLimitSpy.mockResolvedValueOnce([
      {
        id: "reg-user-99",
        email: "newuser@example.com",
        name: "NewUser",
        username: "newuser",
        image: null,
        joinedAt: new Date("2026-12-14T00:00:00Z"),
        isAnonymous: false,
      },
    ])

    await createAfter({ id: "reg-user-99" })

    expect(recordServerTelemetryEventMock).toHaveBeenCalledTimes(1)
    expect(recordServerTelemetryEventMock).toHaveBeenCalledWith({
      userId: "reg-user-99",
      eventName: "auth.signup",
      route: "/login",
    })
  })

  it("does not record auth.signup when an anonymous guest user is created", async () => {
    const { createAfter } = getCapturedHooks()
    dbSelectLimitSpy.mockResolvedValueOnce([
      {
        id: "anon-user-1",
        email: "temp-xyz@easyshell.invalid",
        name: "Guest",
        username: "guest-anonuser",
        image: null,
        joinedAt: new Date("2026-12-14T00:00:00Z"),
        isAnonymous: true,
      },
    ])

    await createAfter({ id: "anon-user-1" })

    expect(recordServerTelemetryEventMock).not.toHaveBeenCalled()
  })

  it("never breaks signup if telemetry recording throws", async () => {
    const { createAfter } = getCapturedHooks()
    dbSelectLimitSpy.mockResolvedValueOnce([
      {
        id: "reg-user-err",
        email: "resilient@example.com",
        name: "Resilient",
        username: "resilient",
        image: null,
        joinedAt: new Date("2026-12-14T00:00:00Z"),
        isAnonymous: false,
      },
    ])
    recordServerTelemetryEventMock.mockRejectedValueOnce(
      new Error("telemetry DB outage"),
    )

    await expect(createAfter({ id: "reg-user-err" })).resolves.toBeUndefined()
    expect(recordServerTelemetryEventMock).toHaveBeenCalledTimes(1)
  })
})
