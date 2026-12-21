import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks MUST be registered before importing the SUT ──────────────────────

type HookCtx = {
  path?: string
  context?: {
    session?: {
      user?: {
        id?: string
        email?: string | null
        emailVerified?: boolean | null
      }
    } | null
  }
} | null

type DatabaseHooksShape = {
  account?: {
    delete?: {
      before?: (
        account: { id: string; userId: string; providerId?: string },
        ctx: HookCtx,
      ) => Promise<unknown>
    }
  }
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

type CapturedBetterAuthOptions = {
  onAPIError?: { errorURL?: string }
  account?: {
    accountLinking?: {
      enabled?: boolean
      trustedProviders?: string[]
      allowDifferentEmails?: boolean
      requireLocalEmailVerified?: boolean
      allowUnlinkingAll?: boolean
    }
  }
  socialProviders?: Record<string, { clientId: string; clientSecret: string }>
  databaseHooks?: DatabaseHooksShape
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
    GITHUB_CLIENT_ID: undefined as string | undefined,
    GITHUB_CLIENT_SECRET: undefined as string | undefined,
    DISCORD_CLIENT_ID: undefined as string | undefined,
    DISCORD_CLIENT_SECRET: undefined as string | undefined,
    GOOGLE_CLIENT_ID: undefined as string | undefined,
    GOOGLE_CLIENT_SECRET: undefined as string | undefined,
    TRUSTED_PROXIES: "127.0.0.1",
  },
  capturedBetterAuthOptions: [] as CapturedBetterAuthOptions[],
  dbSelectLimitSpy: vi.fn(),
  recordServerTelemetryEventMock: vi.fn().mockResolvedValue(undefined),
}))

const dbSelectFromSpy = vi.fn()
const dbSelectWhereSpy = vi.fn()

vi.mock("better-auth", () => ({
  betterAuth: vi.fn((opts: CapturedBetterAuthOptions) => {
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
  accounts: {
    __table: "accounts_table",
    id: "accounts.id",
    providerId: "accounts.providerId",
    userId: "accounts.userId",
  },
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
    email: "users.email",
    emailVerified: "users.emailVerified",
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

const {
  buildSocialProviders,
  createAuthServer,
  extractSafeLocalAvatarImageName,
  resolveLoginMethods,
  validateAccountUnlink,
} = await import("@/lib/server/auth")

function getCapturedHooks() {
  createAuthServer()
  const hooks = capturedBetterAuthOptions.at(-1)?.databaseHooks
  expect(hooks?.user?.update?.before).toBeTypeOf("function")
  expect(hooks?.user?.create?.before).toBeTypeOf("function")
  expect(hooks?.user?.create?.after).toBeTypeOf("function")
  expect(hooks?.account?.delete?.before).toBeTypeOf("function")
  return {
    updateBefore: hooks!.user!.update!.before!,
    createBefore: hooks!.user!.create!.before!,
    createAfter: hooks!.user!.create!.after!,
    accountDeleteBefore: hooks!.account!.delete!.before!,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  capturedBetterAuthOptions.length = 0
  dbSelectLimitSpy.mockResolvedValue([])
  envState.EMAIL_FROM = undefined
  envState.GITHUB_CLIENT_ID = undefined
  envState.GITHUB_CLIENT_SECRET = undefined
  envState.DISCORD_CLIENT_ID = undefined
  envState.DISCORD_CLIENT_SECRET = undefined
  envState.GOOGLE_CLIENT_ID = undefined
  envState.GOOGLE_CLIENT_SECRET = undefined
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

describe("OAuth provider env gating (buildSocialProviders & resolveLoginMethods)", () => {
  it("enables all three providers and email when every credential pair and EMAIL_FROM are configured", () => {
    const fullEnv = {
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
      GITHUB_CLIENT_ID: "github-id",
      GITHUB_CLIENT_SECRET: "github-secret",
      DISCORD_CLIENT_ID: "discord-id",
      DISCORD_CLIENT_SECRET: "discord-secret",
      EMAIL_FROM: "easyshell <auth@easyshell.sh>",
    }

    expect(buildSocialProviders(fullEnv)).toEqual({
      google: { clientId: "google-id", clientSecret: "google-secret" },
      github: { clientId: "github-id", clientSecret: "github-secret" },
      discord: { clientId: "discord-id", clientSecret: "discord-secret" },
    })
    expect(resolveLoginMethods(fullEnv)).toEqual({
      social: ["google", "github", "discord"],
      email: true,
    })
  })

  it("keeps providers disabled when only CLIENT_ID, only CLIENT_SECRET, or whitespace is set", () => {
    const partialEnv = {
      GOOGLE_CLIENT_ID: "google-id-only",
      GOOGLE_CLIENT_SECRET: undefined,
      GITHUB_CLIENT_ID: undefined,
      GITHUB_CLIENT_SECRET: "github-secret-only",
      DISCORD_CLIENT_ID: "discord-id",
      DISCORD_CLIENT_SECRET: "   ",
      EMAIL_FROM: "   ",
    }

    expect(buildSocialProviders(partialEnv)).toEqual({})
    expect(resolveLoginMethods(partialEnv)).toEqual({
      social: [],
      email: false,
    })
  })

  it("returns empty social providers and email=false when nothing is configured", () => {
    expect(buildSocialProviders({})).toEqual({})
    expect(resolveLoginMethods({})).toEqual({
      social: [],
      email: false,
    })
  })
})

describe("Better Auth accountLinking & OAuth error redirect configuration", () => {
  it("enforces verified-email account linking with trustedProviders=[], allowDifferentEmails=false, and onAPIError=/login", () => {
    envState.GOOGLE_CLIENT_ID = "g-id"
    envState.GOOGLE_CLIENT_SECRET = "g-sec"
    envState.GITHUB_CLIENT_ID = "gh-id"
    envState.GITHUB_CLIENT_SECRET = "gh-sec"
    envState.DISCORD_CLIENT_ID = "d-id"
    envState.DISCORD_CLIENT_SECRET = "d-sec"

    createAuthServer()
    const opts = capturedBetterAuthOptions.at(-1)

    expect(opts?.onAPIError).toEqual({ errorURL: "/login" })
    expect(opts?.account?.accountLinking).toEqual({
      enabled: true,
      trustedProviders: [],
      allowDifferentEmails: false,
      requireLocalEmailVerified: true,
      allowUnlinkingAll: false,
    })
    expect(Object.keys(opts?.socialProviders ?? {})).toEqual([
      "google",
      "github",
      "discord",
    ])
  })

  it("enables allowUnlinkingAll only when EMAIL_FROM is set so verified magic-link users can unlink their last OAuth row", () => {
    envState.EMAIL_FROM = "easyshell <auth@easyshell.sh>"

    createAuthServer()
    const opts = capturedBetterAuthOptions.at(-1)

    expect(opts?.account?.accountLinking?.allowUnlinkingAll).toBe(true)
  })
})

describe("Better Auth /unlink-account server-side lockout protection", () => {
  const oauthEnv = {
    GOOGLE_CLIENT_ID: "g-id",
    GOOGLE_CLIENT_SECRET: "g-sec",
    GITHUB_CLIENT_ID: "gh-id",
    GITHUB_CLIENT_SECRET: "gh-sec",
  }

  it("allows unlinking when another enabled OAuth provider remains linked", async () => {
    dbSelectLimitSpy.mockResolvedValueOnce([
      { id: "acc-google", providerId: "google" },
      { id: "acc-github", providerId: "github" },
    ])

    await expect(
      validateAccountUnlink({
        accountId: "acc-google",
        userId: "user-1",
        sessionUser: { email: "alice@example.com", emailVerified: false },
        source: oauthEnv,
      }),
    ).resolves.toBeUndefined()
  })

  it("blocks unlinking the last enabled OAuth provider when email sign-in is disabled", async () => {
    dbSelectLimitSpy.mockResolvedValueOnce([
      { id: "acc-github", providerId: "github" },
    ])

    await expect(
      validateAccountUnlink({
        accountId: "acc-github",
        userId: "user-1",
        sessionUser: { email: "alice@example.com", emailVerified: true },
        source: oauthEnv,
      }),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: expect.objectContaining({ code: "FAILED_TO_UNLINK_LAST_ACCOUNT" }),
    })
  })

  it("blocks unlinking the last enabled OAuth provider when email is enabled but user email is unverified", async () => {
    dbSelectLimitSpy.mockResolvedValueOnce([
      { id: "acc-github", providerId: "github" },
    ])

    await expect(
      validateAccountUnlink({
        accountId: "acc-github",
        userId: "user-1",
        sessionUser: { email: "alice@example.com", emailVerified: false },
        source: { ...oauthEnv, EMAIL_FROM: "easyshell <auth@easyshell.sh>" },
      }),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: expect.objectContaining({ code: "FAILED_TO_UNLINK_LAST_ACCOUNT" }),
    })
  })

  it("allows unlinking the last OAuth provider when email sign-in is enabled and user email is verified", async () => {
    dbSelectLimitSpy.mockResolvedValueOnce([
      { id: "acc-github", providerId: "github" },
    ])

    await expect(
      validateAccountUnlink({
        accountId: "acc-github",
        userId: "user-1",
        sessionUser: { email: "alice@example.com", emailVerified: true },
        source: { ...oauthEnv, EMAIL_FROM: "easyshell <auth@easyshell.sh>" },
      }),
    ).resolves.toBeUndefined()
  })

  it("runs lockout validation from databaseHooks.account.delete.before on /unlink-account", async () => {
    envState.GITHUB_CLIENT_ID = "gh-id"
    envState.GITHUB_CLIENT_SECRET = "gh-sec"
    const { accountDeleteBefore } = getCapturedHooks()

    dbSelectLimitSpy.mockResolvedValueOnce([
      { id: "acc-github", providerId: "github" },
    ])

    await expect(
      accountDeleteBefore(
        { id: "acc-github", userId: "user-1", providerId: "github" },
        {
          path: "/unlink-account",
          context: {
            session: {
              user: {
                id: "user-1",
                email: "alice@example.com",
                emailVerified: true,
              },
            },
          },
        },
      ),
    ).rejects.toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
    })
  })
})
