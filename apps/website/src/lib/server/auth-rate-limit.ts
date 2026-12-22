import type { BetterAuthOptions } from "better-auth"

/**
 * Better Auth's built-in request rate limiter: on in production, in memory per
 * process, keyed by `<client IP>|<path>`. Defaults (1.7.x): 100 requests per
 * 10s window, with stricter built-in rules for `/sign-in/*` and `/sign-up/*`
 * (3 per 10s) and the magic-link plugin (5 per 60s).
 *
 * A key's count only resets after a full window with no allowed request, so a
 * client polling one path more than once every 10s is blocked on request 101.
 * `/ok` is Better Auth's stateless health endpoint, polled by rollout and
 * uptime probes, so it is exempt. Every other auth path keeps its limit.
 */
export const AUTH_RATE_LIMIT = {
  customRules: {
    "/ok": false,
  },
} satisfies BetterAuthOptions["rateLimit"]
