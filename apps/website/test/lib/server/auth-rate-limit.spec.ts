import { betterAuth } from "better-auth"
import { describe, expect, it } from "vitest"

import { AUTH_RATE_LIMIT } from "@/lib/server/auth-rate-limit"

// Exercises the real Better Auth request limiter (in-memory storage, keyed by
// `<client IP>|<path>`) with production-like proxy settings, rather than only
// asserting the options object passed to `betterAuth()`.
const TRUSTED_PROXIES = ["192.168.32.0/20"]

function createTestAuth() {
  return betterAuth({
    baseURL: "https://easyshell.sh",
    secret: "0123456789abcdef0123456789abcdef",
    logger: { disabled: true },
    rateLimit: { ...AUTH_RATE_LIMIT, enabled: true },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["x-forwarded-for", "x-real-ip", "cf-connecting-ip"],
        trustedProxies: TRUSTED_PROXIES,
      },
    },
  })
}

function request(
  path: string,
  clientIp: string,
  init: { method?: string; body?: unknown } = {},
): Request {
  const headers = new Headers({
    "x-forwarded-for": clientIp,
    origin: "https://easyshell.sh",
  })
  if (init.body !== undefined) headers.set("content-type", "application/json")
  return new Request(`https://easyshell.sh/api/auth${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

async function statuses(
  auth: ReturnType<typeof createTestAuth>,
  requests: () => Request,
  count: number,
): Promise<number[]> {
  const result: number[] = []
  for (let i = 0; i < count; i++) {
    result.push((await auth.handler(requests())).status)
  }
  return result
}

describe("Better Auth request rate limiting (AUTH_RATE_LIMIT)", () => {
  it("exempts the /ok health endpoint", () => {
    expect(AUTH_RATE_LIMIT.customRules["/ok"]).toBe(false)
  })

  it("never rate limits /api/auth/ok, however often one client polls it", async () => {
    const auth = createTestAuth()
    const result = await statuses(
      auth,
      () => request("/ok", "203.0.113.10"),
      150,
    )

    expect(result.filter((s) => s === 429)).toHaveLength(0)
    expect(new Set(result)).toEqual(new Set([200]))
  })

  it("keeps the default 100-request limit on other auth paths", async () => {
    const auth = createTestAuth()
    const result = await statuses(
      auth,
      () => request("/get-session", "203.0.113.11"),
      101,
    )

    expect(result.slice(0, 100).every((s) => s !== 429)).toBe(true)
    expect(result[100]).toBe(429)
  })

  it("keeps the strict built-in sign-in limit and keys it per client IP", async () => {
    const auth = createTestAuth()
    const signIn = (ip: string) => () =>
      request("/sign-in/social", ip, {
        method: "POST",
        body: { provider: "github" },
      })

    const first = await statuses(auth, signIn("203.0.113.12"), 4)
    expect(first.slice(0, 3).every((s) => s !== 429)).toBe(true)
    expect(first[3]).toBe(429)

    // A different client IP behind the same trusted proxy has its own bucket.
    const other = await statuses(auth, signIn("203.0.113.13"), 1)
    expect(other[0]).not.toBe(429)

    // Requests arriving through the trusted proxy hop resolve to the client.
    const viaProxy = await statuses(
      auth,
      signIn("203.0.113.12, 192.168.32.3"),
      1,
    )
    expect(viaProxy[0]).toBe(429)
  })

  it("does not let a client escape its bucket by spoofing a leftmost X-Forwarded-For hop", async () => {
    const auth = createTestAuth()
    const signIn = (xff: string) => () =>
      request("/sign-in/social", xff, {
        method: "POST",
        body: { provider: "github" },
      })

    await statuses(auth, signIn("203.0.113.14"), 3)
    const spoofed = await statuses(
      auth,
      signIn("198.51.100.1, 203.0.113.14"),
      1,
    )
    expect(spoofed[0]).toBe(429)
  })
})
