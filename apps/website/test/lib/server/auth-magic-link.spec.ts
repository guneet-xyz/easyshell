import { beforeEach, describe, expect, it, vi } from "vitest"

const capturedBetterAuthOptions: Array<Record<string, unknown>> = []
const capturedMagicLinkOptions: Array<{
  sendMagicLink: (
    data: { email: string; url: string; token: string },
    ctx?: { headers?: Headers; request?: Request },
  ) => Promise<void>
}> = []

const sendEmailMock = vi.fn().mockResolvedValue(undefined)
const checkAndRecordMagicLinkRateLimitMock = vi.fn()
const envState: Record<string, string | undefined> = {
  DATABASE_URL: "postgres://test",
  BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  BETTER_AUTH_URL: "https://easyshell.sh",
  COORDINATOR_URL: "http://localhost:4100",
  WEBSITE_TOKEN: "tok",
  ADMIN_EMAILS: "admin@easyshell.sh",
  EMAIL_FROM: "easyshell <auth@easyshell.sh>",
  AWS_REGION: "us-east-1",
  TRUSTED_PROXIES: "127.0.0.1,10.0.0.0/8",
}

vi.mock("better-auth", () => ({
  betterAuth: vi.fn((opts: Record<string, unknown>) => {
    capturedBetterAuthOptions.push(opts)
    return { api: { getSession: vi.fn() } }
  }),
}))

vi.mock("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: vi.fn(() => "mock-adapter"),
}))

vi.mock("better-auth/plugins", () => ({
  anonymous: vi.fn((opts) => ({ id: "anonymous", options: opts })),
  magicLink: vi.fn((opts) => {
    capturedMagicLinkOptions.push(opts)
    return { id: "magic-link", options: opts }
  }),
}))

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock("@/env", () => ({
  env: envState,
}))

vi.mock("@/db", () => ({
  db: {},
}))

vi.mock("@easyshell/db/schema", () => ({
  accounts: {},
  bookmarks: {},
  examAttempts: {},
  images: {},
  lower: vi.fn(),
  sessions: {},
  submissions: {},
  // Added because auth.ts now records auth.signup / auth.guest_to_registered via server telemetry.
  telemetryEvents: {},
  terminalSessions: {},
  userDailyActivity: {},
  userHintReveals: {},
  users: {},
  verification: {},
}))

vi.mock("@/lib/server/email", () => ({
  sendEmail: sendEmailMock,
}))

vi.mock("@/lib/server/rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/rate-limit")>()
  return {
    ...actual,
    checkAndRecordMagicLinkRateLimit: checkAndRecordMagicLinkRateLimitMock,
  }
})

const { createAuthServer } = await import("@/lib/server/auth")

beforeEach(() => {
  vi.clearAllMocks()
  capturedBetterAuthOptions.length = 0
  capturedMagicLinkOptions.length = 0
  envState.TRUSTED_PROXIES = "127.0.0.1,10.0.0.0/8"
  checkAndRecordMagicLinkRateLimitMock.mockResolvedValue({ allowed: true })
})

describe("auth magic-link configuration and rate limiting", () => {
  it("configures Better Auth advanced.ipAddress headers and trustedProxies", () => {
    createAuthServer()

    expect(capturedBetterAuthOptions).toHaveLength(1)
    expect(capturedBetterAuthOptions[0]?.advanced).toEqual({
      ipAddress: {
        ipAddressHeaders: ["x-forwarded-for", "x-real-ip", "cf-connecting-ip"],
        trustedProxies: ["127.0.0.1", "10.0.0.0/8"],
      },
    })
  })

  // #701: the stateless /ok health endpoint is exempt from Better Auth's
  // in-memory request limiter so rollout and uptime probes never see 429s.
  it("passes AUTH_RATE_LIMIT to Better Auth, exempting /ok", () => {
    createAuthServer()

    expect(capturedBetterAuthOptions[0]?.rateLimit).toEqual({
      customRules: { "/ok": false },
    })
  })

  // #524: When TRUSTED_PROXIES is unset or contains only malformed IP/CIDR
  // entries, disable forwarded IP headers so Better Auth cannot fail open and
  // trust spoofed X-Forwarded-For / X-Real-IP values.
  it("disables forwarded ipAddressHeaders in Better Auth when TRUSTED_PROXIES is unset", () => {
    envState.TRUSTED_PROXIES = undefined
    createAuthServer()

    expect(capturedBetterAuthOptions[0]?.advanced).toEqual({
      ipAddress: {
        ipAddressHeaders: [],
      },
    })
  })

  it("disables forwarded ipAddressHeaders in Better Auth when TRUSTED_PROXIES contains only malformed entries (#524)", () => {
    envState.TRUSTED_PROXIES = "not-a-valid-cidr, 172.18.0.0/33"
    createAuthServer()

    expect(capturedBetterAuthOptions[0]?.advanced).toEqual({
      ipAddress: {
        ipAddressHeaders: [],
      },
    })
  })

  it("resolves the client IP from trusted proxy headers and sends email when allowed", async () => {
    createAuthServer()
    const plugin = capturedMagicLinkOptions[0]!

    await plugin.sendMagicLink(
      {
        email: "user@example.com",
        url: "https://easyshell.sh/verify?token=abc",
        token: "abc",
      },
      {
        headers: new Headers({
          "x-forwarded-for": "198.51.100.12, 10.0.0.5, 127.0.0.1",
        }),
      },
    )

    expect(checkAndRecordMagicLinkRateLimitMock).toHaveBeenCalledWith({
      email: "user@example.com",
      ip: "198.51.100.12",
    })
    expect(sendEmailMock).toHaveBeenCalledTimes(1)
  })

  it("throws a 429 APIError and skips sendEmail when magic-link rate limit rejects", async () => {
    checkAndRecordMagicLinkRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      reason: "ip_daily_limit",
      retryAfterSeconds: 3600,
      message:
        "Too many sign-in emails requested from your network today. Try again later.",
    })
    createAuthServer()
    const plugin = capturedMagicLinkOptions[0]!

    await expect(
      plugin.sendMagicLink(
        {
          email: "user@example.com",
          url: "https://easyshell.sh/verify?token=abc",
          token: "abc",
        },
        {
          headers: new Headers({ "x-real-ip": "203.0.113.44" }),
        },
      ),
    ).rejects.toMatchObject({
      statusCode: 429,
      status: "TOO_MANY_REQUESTS",
      message:
        "Too many sign-in emails requested from your network today. Try again later.",
    })

    expect(sendEmailMock).not.toHaveBeenCalled()
  })
})
