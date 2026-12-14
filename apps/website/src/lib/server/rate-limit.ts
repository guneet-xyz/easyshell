import crypto from "node:crypto"
import net from "node:net"
import { and, count, eq, gte, lt, min, sql } from "drizzle-orm"

import {
  submissions,
  terminalSessionLogs,
  terminalSessions,
  verification,
} from "@easyshell/db/schema"

import { db } from "@/db"

type SelectExecutor = Pick<typeof db, "select">

export interface RateLimitConfig {
  max: number
  windowMs: number
}

export type RateLimitResult =
  | {
      allowed: true
      remaining: number
      limit: number
      windowMs: number
      /** Inserted audit row id when the limiter persisted a per-IP row. */
      auditId?: string
    }
  | {
      allowed: false
      remaining: 0
      limit: number
      windowMs: number
      retryAfterSeconds: number
      message: string
    }

/** Max terminal sessions a registered user may create within a rolling 10-minute window. */
export const SESSION_CREATION_RATE_LIMIT: RateLimitConfig = {
  max: 15,
  windowMs: 10 * 60 * 1000,
}

/** Max terminal sessions an anonymous guest may create within a rolling 10-minute window. */
export const ANONYMOUS_SESSION_CREATION_RATE_LIMIT: RateLimitConfig = {
  max: 3,
  windowMs: 10 * 60 * 1000,
}

/** Max anonymous terminal sessions a single IP may create within a rolling 10-minute window. */
export const ANONYMOUS_SESSION_IP_RATE_LIMIT: RateLimitConfig = {
  max: 10,
  windowMs: 10 * 60 * 1000,
}

/**
 * Conservative shared fallback cap for anonymous terminal sessions when no
 * trustworthy client IP can be resolved (e.g. `TRUSTED_PROXIES` is unset).
 */
export const ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT: RateLimitConfig = {
  max: 5,
  windowMs: 10 * 60 * 1000,
}

/** Max anonymous guest accounts a single IP may create within a rolling 1-hour window. */
export const ANONYMOUS_SIGN_IN_IP_RATE_LIMIT: RateLimitConfig = {
  max: 20,
  windowMs: 60 * 60 * 1000,
}

/**
 * Conservative shared fallback cap for anonymous guest account creation when no
 * trustworthy client IP can be resolved (e.g. `TRUSTED_PROXIES` is unset).
 */
export const ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT: RateLimitConfig = {
  max: 10,
  windowMs: 60 * 60 * 1000,
}

/** Max submissions a registered user may create within a rolling 1-hour window. */
export const SUBMISSION_RATE_LIMIT: RateLimitConfig = {
  max: 60,
  windowMs: 60 * 60 * 1000,
}

/** Max submissions an anonymous guest may create within a rolling 1-hour window. */
export const ANONYMOUS_SUBMISSION_RATE_LIMIT: RateLimitConfig = {
  max: 5,
  windowMs: 60 * 60 * 1000,
}

export function getSessionCreationRateLimitConfig(
  isAnonymous = false,
): RateLimitConfig {
  return isAnonymous
    ? ANONYMOUS_SESSION_CREATION_RATE_LIMIT
    : SESSION_CREATION_RATE_LIMIT
}

export function getSubmissionRateLimitConfig(
  isAnonymous = false,
): RateLimitConfig {
  return isAnonymous ? ANONYMOUS_SUBMISSION_RATE_LIMIT : SUBMISSION_RATE_LIMIT
}

/** Max terminal commands a single user may execute within a rolling 1-minute window. */
export const TERMINAL_COMMAND_RATE_LIMIT: RateLimitConfig = {
  max: 60,
  windowMs: 60 * 1000,
}

/** Max telemetry ingestion requests a single user or IP may send within a rolling 1-minute window. */
export const TELEMETRY_RATE_LIMIT: RateLimitConfig = {
  max: 120,
  windowMs: 60 * 1000,
}

export interface MagicLinkRateLimitConfig {
  /** Minimum delay between sign-in emails sent to the same email address. */
  cooldownMs: number
  /** Rolling window for per-IP and global daily caps. */
  dailyWindowMs: number
  /** Max sign-in emails a single IP may trigger within `dailyWindowMs`. */
  perIpDailyMax: number
  /** Max sign-in emails sent across all users within `dailyWindowMs`. */
  globalDailyMax: number
}

export const MAGIC_LINK_RATE_LIMITS: MagicLinkRateLimitConfig = {
  cooldownMs: 60_000,
  dailyWindowMs: 24 * 60 * 60 * 1000,
  perIpDailyMax: 20,
  globalDailyMax: 500,
}

export type MagicLinkRateLimitResult =
  | { allowed: true }
  | {
      allowed: false
      reason: "email_cooldown" | "ip_daily_limit" | "global_daily_limit"
      retryAfterSeconds: number
      message: string
    }

/**
 * Identifier stored in `easyshell_verification` for magic-link rate-limit
 * audit entries. Kept distinct from Better Auth's `magic-link:<hashedToken>`
 * rows so token verification/consumption never deletes rate-limit history.
 */
export const MAGIC_LINK_RATE_LIMIT_IDENTIFIER = "magic-link-rl:send"

/**
 * Identifiers stored in `easyshell_verification` for per-IP anonymous guest
 * rate-limit audit entries.
 */
export const ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER = "anon-session-rl:ip"
export const ANONYMOUS_SIGN_IN_IP_RATE_LIMIT_IDENTIFIER = "anon-signin-rl:ip"

const MAGIC_LINK_LOCK_KEY = "magic-link-rate-limit"
const ANONYMOUS_SESSION_IP_LOCK_KEY = "anon-session-ip-rate-limit"
const ANONYMOUS_SIGN_IN_IP_LOCK_KEY = "anon-signin-ip-rate-limit"

/**
 * Shared fallback bucket key used when no trustworthy client IP can be
 * resolved (e.g. `TRUSTED_PROXIES` is unset or headers are absent/malformed).
 * Rate limits fail closed into this shared bucket rather than failing open.
 */
export const UNKNOWN_CLIENT_IP = "unknown"

/**
 * Forwarded IP headers checked in order when `TRUSTED_PROXIES` is configured.
 * `x-forwarded-for` is checked first so right-to-left trusted-proxy stripping
 * takes precedence over single-value headers like `x-real-ip` / `cf-connecting-ip`.
 */
export const AUTH_IP_ADDRESS_HEADERS = [
  "x-forwarded-for",
  "x-real-ip",
  "cf-connecting-ip",
] as const

// ─── Sliding-window helpers ──────────────────────────────────────────────────

function computeRetryAfterSeconds(
  oldest: Date | string | null | undefined,
  windowMs: number,
  nowMs: number,
): number {
  if (oldest != null) {
    const oldestMs =
      oldest instanceof Date ? oldest.getTime() : new Date(oldest).getTime()
    if (Number.isFinite(oldestMs)) {
      const remainingMs = oldestMs + windowMs - nowMs
      if (remainingMs > 0) {
        return Math.max(1, Math.ceil(remainingMs / 1000))
      }
    }
  }
  return Math.max(1, Math.ceil(windowMs / 1000))
}

function formatWaitTime(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? "" : "s"}`
  }
  const minutes = Math.ceil(seconds / 60)
  return `${minutes} minute${minutes === 1 ? "" : "s"}`
}

// ─── Server Action rate-limit checks (PostgreSQL-backed) ─────────────────────

/**
 * Limits terminal session creation churn per user by counting rows in
 * `easyshell_terminal_session` created within the rolling window (including
 * soft-deleted sessions so rapid create/kill loops cannot bypass the cap).
 */
export async function checkSessionCreationRateLimit(
  userId: string,
  options?: {
    isAnonymous?: boolean
    config?: RateLimitConfig
    now?: Date
    executor?: SelectExecutor
  },
): Promise<RateLimitResult> {
  const cfg =
    options?.config ?? getSessionCreationRateLimitConfig(options?.isAnonymous)
  const now = options?.now ?? new Date()
  const nowMs = now.getTime()
  const windowStart = new Date(nowMs - cfg.windowMs)
  const executor = options?.executor ?? db

  const row = (
    await executor
      .select({
        total: count(),
        oldest: min(terminalSessions.createdAt),
      })
      .from(terminalSessions)
      .where(
        and(
          eq(terminalSessions.userId, userId),
          gte(terminalSessions.createdAt, windowStart),
        ),
      )
  )[0]

  const total = Number(row?.total ?? 0)
  if (total >= cfg.max) {
    const retryAfterSeconds = computeRetryAfterSeconds(
      row?.oldest,
      cfg.windowMs,
      nowMs,
    )
    const guestHint = options?.isAnonymous ? " Sign in for higher limits." : ""
    return {
      allowed: false,
      remaining: 0,
      limit: cfg.max,
      windowMs: cfg.windowMs,
      retryAfterSeconds,
      message: `You have created too many terminal sessions recently. Please wait about ${formatWaitTime(retryAfterSeconds)} and try again.${guestHint}`,
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, cfg.max - total),
    limit: cfg.max,
    windowMs: cfg.windowMs,
  }
}

/**
 * Limits submission bursts per user by counting rows in `easyshell_submissions`
 * within the rolling window. Call inside `withUserLock(userId, "queue", ...)`
 * to keep the check atomic with insertion.
 */
export async function checkSubmissionRateLimit(
  userId: string,
  options?: {
    isAnonymous?: boolean
    config?: RateLimitConfig
    now?: Date
    executor?: SelectExecutor
  },
): Promise<RateLimitResult> {
  const cfg =
    options?.config ?? getSubmissionRateLimitConfig(options?.isAnonymous)
  const now = options?.now ?? new Date()
  const nowMs = now.getTime()
  const windowStart = new Date(nowMs - cfg.windowMs)
  const executor = options?.executor ?? db

  const row = (
    await executor
      .select({
        total: count(),
        oldest: min(submissions.submittedAt),
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          gte(submissions.submittedAt, windowStart),
        ),
      )
  )[0]

  const total = Number(row?.total ?? 0)
  if (total >= cfg.max) {
    const retryAfterSeconds = computeRetryAfterSeconds(
      row?.oldest,
      cfg.windowMs,
      nowMs,
    )
    const guestHint = options?.isAnonymous ? " Sign in for higher limits." : ""
    return {
      allowed: false,
      remaining: 0,
      limit: cfg.max,
      windowMs: cfg.windowMs,
      retryAfterSeconds,
      message: `You have reached the submission rate limit (${cfg.max} per hour). Please wait about ${formatWaitTime(retryAfterSeconds)} and try again.${guestHint}`,
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, cfg.max - total),
    limit: cfg.max,
    windowMs: cfg.windowMs,
  }
}

/**
 * Limits terminal command bursts per user across all of their terminal
 * sessions by counting rows in `easyshell_terminal_session_log` within the
 * rolling window.
 */
export async function checkTerminalCommandRateLimit(
  userId: string,
  options?: {
    config?: RateLimitConfig
    now?: Date
    executor?: SelectExecutor
  },
): Promise<RateLimitResult> {
  const cfg = options?.config ?? TERMINAL_COMMAND_RATE_LIMIT
  const now = options?.now ?? new Date()
  const nowMs = now.getTime()
  const windowStart = new Date(nowMs - cfg.windowMs)
  const executor = options?.executor ?? db

  const row = (
    await executor
      .select({
        total: count(),
        oldest: min(terminalSessionLogs.startedAt),
      })
      .from(terminalSessionLogs)
      .innerJoin(
        terminalSessions,
        eq(terminalSessions.id, terminalSessionLogs.sessionId),
      )
      .where(
        and(
          eq(terminalSessions.userId, userId),
          gte(terminalSessionLogs.startedAt, windowStart),
        ),
      )
  )[0]

  const total = Number(row?.total ?? 0)
  if (total >= cfg.max) {
    const retryAfterSeconds = computeRetryAfterSeconds(
      row?.oldest,
      cfg.windowMs,
      nowMs,
    )
    return {
      allowed: false,
      remaining: 0,
      limit: cfg.max,
      windowMs: cfg.windowMs,
      retryAfterSeconds,
      message: `You are sending commands too quickly. Please wait ${formatWaitTime(retryAfterSeconds)} and try again.`,
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, cfg.max - total),
    limit: cfg.max,
    windowMs: cfg.windowMs,
  }
}

// ─── Proxy-aware client IP resolution ────────────────────────────────────────

/**
 * Parses a comma-separated list of trusted proxy IPs or CIDR ranges, dropping
 * empty and malformed entries so callers (including Better Auth) fail closed
 * when `TRUSTED_PROXIES` contains only invalid values.
 */
export function parseTrustedProxies(raw?: string): string[] {
  if (!raw) return []
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && parseCidr(entry) !== null)
}

function expandIpv6Groups(ipv6: string): string[] {
  if (ipv6.includes("::")) {
    const [leftRaw, rightRaw] = ipv6.split("::")
    const left = leftRaw ? leftRaw.split(":") : []
    const right = rightRaw ? rightRaw.split(":") : []
    const missing = Math.max(0, 8 - left.length - right.length)
    return [
      ...left.map((g) => g.padStart(4, "0")),
      ...Array<string>(missing).fill("0000"),
      ...right.map((g) => g.padStart(4, "0")),
    ]
  }
  return ipv6.split(":").map((g) => g.padStart(4, "0"))
}

function extractMappedIpv4(ipv6: string): string | null {
  const lower = ipv6.toLowerCase()
  if (lower.startsWith("::ffff:")) {
    const candidate = lower.slice(7)
    if (net.isIP(candidate) === 4) return candidate
  }
  const lastColon = lower.lastIndexOf(":")
  if (lastColon !== -1) {
    const tail = lower.slice(lastColon + 1)
    if (net.isIP(tail) === 4) {
      // Handle uncompressed and compressed dotted-quad IPv4-mapped IPv6 forms
      // such as `0:0:0:0:0:ffff:1.2.3.4` and `0::ffff:1.2.3.4`.
      const expanded = expandIpv6Groups(
        `${lower.slice(0, lastColon)}:0000:0000`,
      )
      if (
        expanded.length === 8 &&
        expanded[0] === "0000" &&
        expanded[1] === "0000" &&
        expanded[2] === "0000" &&
        expanded[3] === "0000" &&
        expanded[4] === "0000" &&
        expanded[5] === "ffff"
      ) {
        return tail
      }
      return null
    }
  }
  const groups = expandIpv6Groups(lower)
  if (
    groups.length === 8 &&
    groups[0] === "0000" &&
    groups[1] === "0000" &&
    groups[2] === "0000" &&
    groups[3] === "0000" &&
    groups[4] === "0000" &&
    groups[5] === "ffff"
  ) {
    const hi = Number.parseInt(groups[6]!, 16)
    const lo = Number.parseInt(groups[7]!, 16)
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`
  }
  return null
}

function normalizeIp(raw: string): string | null {
  const ip = raw.trim()
  const family = net.isIP(ip)
  if (family === 4) return ip
  if (family === 6) {
    const mapped = extractMappedIpv4(ip)
    if (mapped) return mapped
    return expandIpv6Groups(ip.toLowerCase()).join(":")
  }
  return null
}

function ipToBytes(raw: string): Uint8Array | null {
  const normalized = normalizeIp(raw)
  if (!normalized) return null
  if (net.isIP(normalized) === 4) {
    return Uint8Array.from(normalized.split(".").map(Number))
  }
  const groups = expandIpv6Groups(normalized)
  const bytes = new Uint8Array(16)
  for (let i = 0; i < 8; i++) {
    const val = Number.parseInt(groups[i]!, 16)
    bytes[i * 2] = (val >> 8) & 255
    bytes[i * 2 + 1] = val & 255
  }
  return bytes
}

interface ParsedCidr {
  bytes: Uint8Array
  prefix: number
}

function parseCidr(entry: string): ParsedCidr | null {
  const slash = entry.lastIndexOf("/")
  const ipPart = slash === -1 ? entry : entry.slice(0, slash)
  const bytes = ipToBytes(ipPart)
  if (!bytes) return null
  const maxBits = bytes.length * 8
  if (slash === -1) return { bytes, prefix: maxBits }
  const prefixPart = entry.slice(slash + 1)
  if (!/^\d+$/.test(prefixPart)) return null
  const prefix = Number(prefixPart)
  return prefix <= maxBits ? { bytes, prefix } : null
}

function matchesCidr(ipBytes: Uint8Array, cidr: ParsedCidr): boolean {
  if (ipBytes.length !== cidr.bytes.length) return false
  let remaining = cidr.prefix
  for (let i = 0; i < ipBytes.length && remaining > 0; i++) {
    const take = remaining >= 8 ? 8 : remaining
    const mask = take === 8 ? 255 : (255 << (8 - take)) & 255
    if ((ipBytes[i]! & mask) !== (cidr.bytes[i]! & mask)) return false
    remaining -= 8
  }
  return true
}

function getHeaderValue(
  headers: Headers | Record<string, string | undefined>,
  name: string,
): string | null {
  if (headers instanceof Headers) {
    return headers.get(name)
  }
  const direct = headers[name] ?? headers[name.toLowerCase()]
  if (direct !== undefined) return direct
  const target = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && value !== undefined) {
      return value
    }
  }
  return null
}

/**
 * Resolves the client IP from forwarded request headers only when at least one
 * valid trusted proxy IP/CIDR is explicitly configured via `trustedProxies`:
 * - When `trustedProxies` is empty (or contains no valid IPs/CIDRs), returns
 *   `null` so untrusted clients cannot spoof `X-Forwarded-For`, `X-Real-IP`,
 *   or `CF-Connecting-IP` headers.
 * - When `trustedProxies` is non-empty, checks `ipAddressHeaders` in order:
 *   - For `x-forwarded-for`, walks multi-hop chains right-to-left, stripping
 *     trusted proxy hops to pick the first untrusted client IP. If the header
 *     is present but malformed or consists solely of trusted proxies, returns
 *     `null` rather than falling through to another header.
 *   - For single-value proxy headers (`x-real-ip`, `cf-connecting-ip`, etc.),
 *     accepts only a single valid non-proxy IP; returns `null` if present but
 *     malformed, multi-valued, or a trusted proxy IP.
 */
export function resolveClientIp(
  headers: Headers | Record<string, string | undefined> | null | undefined,
  options?: {
    ipAddressHeaders?: readonly string[]
    trustedProxies?: readonly string[]
  },
): string | null {
  if (!headers) return null
  const headerNames = options?.ipAddressHeaders ?? AUTH_IP_ADDRESS_HEADERS
  const parsedProxies = (options?.trustedProxies ?? [])
    .map(parseCidr)
    .filter((cidr): cidr is ParsedCidr => cidr !== null)

  // Fail closed when no valid TRUSTED_PROXIES are configured so attackers
  // cannot spoof forwarded headers to rotate IP rate-limit buckets.
  if (parsedProxies.length === 0) {
    return null
  }

  for (const name of headerNames) {
    const raw = getHeaderValue(headers, name)
    if (!raw || raw.trim().length === 0) continue

    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length === 0) continue

    if (name.toLowerCase() === "x-forwarded-for") {
      for (let i = parts.length - 1; i >= 0; i--) {
        const token = parts[i]!
        const bytes = ipToBytes(token)
        if (!bytes) {
          // Malformed hop in a present X-Forwarded-For chain: fail closed and
          // do NOT fall through to an unvalidated X-Real-IP / CF-Connecting-IP.
          return null
        }
        if (parsedProxies.some((proxy) => matchesCidr(bytes, proxy))) continue
        return normalizeIp(token)
      }
      // Every hop in X-Forwarded-For was a trusted proxy: fail closed rather
      // than falling through to another header.
      return null
    }

    // Single-value proxy headers (x-real-ip, cf-connecting-ip, etc.)
    if (parts.length !== 1) return null
    const token = parts[0]!
    const bytes = ipToBytes(token)
    if (!bytes) return null
    if (parsedProxies.some((proxy) => matchesCidr(bytes, proxy))) return null
    return normalizeIp(token)
  }

  return null
}

// ─── Magic-link rate limiting (PostgreSQL-backed via easyshell_verification) ─

/**
 * Atomically enforces magic-link abuse limits in PostgreSQL (replacing
 * process-local in-memory counters):
 *   1. Per-email cooldown (`cooldownMs`, default 60s)
 *   2. Per-IP daily cap (`perIpDailyMax`, default 20/24h — #345)
 *   3. Global daily cap (`globalDailyMax`, default 500/24h)
 *
 * Allowed requests record an audit row in `easyshell_verification` under
 * `MAGIC_LINK_RATE_LIMIT_IDENTIFIER` and prune expired audit rows.
 */
export async function checkAndRecordMagicLinkRateLimit(
  {
    email,
    ip,
  }: {
    email: string
    ip: string | null
  },
  options?: {
    config?: Partial<MagicLinkRateLimitConfig>
    now?: Date
    executor?: typeof db
  },
): Promise<MagicLinkRateLimitResult> {
  const cfg: MagicLinkRateLimitConfig = {
    ...MAGIC_LINK_RATE_LIMITS,
    ...options?.config,
  }
  const now = options?.now ?? new Date()
  const nowMs = now.getTime()
  const normalizedEmail = email.trim().toLowerCase()
  const normalizedIp = ip?.trim() || UNKNOWN_CLIENT_IP
  const dayCutoff = new Date(nowMs - cfg.dailyWindowMs)
  const cooldownCutoffMs = nowMs - cfg.cooldownMs
  const executor = options?.executor ?? db

  return executor.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${MAGIC_LINK_LOCK_KEY}))`,
    )

    await tx
      .delete(verification)
      .where(
        and(
          eq(verification.identifier, MAGIC_LINK_RATE_LIMIT_IDENTIFIER),
          lt(verification.expiresAt, now),
        ),
      )

    const recentRows = await tx
      .select({
        value: verification.value,
        createdAt: verification.createdAt,
      })
      .from(verification)
      .where(
        and(
          eq(verification.identifier, MAGIC_LINK_RATE_LIMIT_IDENTIFIER),
          gte(verification.createdAt, dayCutoff),
        ),
      )

    let globalCount = 0
    let ipCount = 0
    let oldestGlobalMs: number | null = null
    let oldestIpMs: number | null = null
    let newestEmailMs: number | null = null

    for (const row of recentRows) {
      const createdMs =
        row.createdAt instanceof Date
          ? row.createdAt.getTime()
          : new Date(row.createdAt).getTime()
      if (!Number.isFinite(createdMs)) continue

      globalCount++
      if (oldestGlobalMs === null || createdMs < oldestGlobalMs) {
        oldestGlobalMs = createdMs
      }

      let parsed: { email?: unknown; ip?: unknown } | null = null
      try {
        parsed = JSON.parse(row.value) as { email?: unknown; ip?: unknown }
      } catch {
        continue
      }

      if (parsed.email === normalizedEmail) {
        if (newestEmailMs === null || createdMs > newestEmailMs) {
          newestEmailMs = createdMs
        }
      }
      if (parsed.ip === normalizedIp) {
        ipCount++
        if (oldestIpMs === null || createdMs < oldestIpMs) {
          oldestIpMs = createdMs
        }
      }
    }

    if (newestEmailMs !== null && newestEmailMs > cooldownCutoffMs) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((newestEmailMs + cfg.cooldownMs - nowMs) / 1000),
      )
      return {
        allowed: false as const,
        reason: "email_cooldown" as const,
        retryAfterSeconds,
        message:
          "Please wait before requesting another sign-in email for this address.",
      }
    }

    if (ipCount >= cfg.perIpDailyMax) {
      const retryAfterSeconds = computeRetryAfterSeconds(
        oldestIpMs !== null ? new Date(oldestIpMs) : null,
        cfg.dailyWindowMs,
        nowMs,
      )
      return {
        allowed: false as const,
        reason: "ip_daily_limit" as const,
        retryAfterSeconds,
        message:
          "Too many sign-in emails requested from your network today. Try again later.",
      }
    }

    if (globalCount >= cfg.globalDailyMax) {
      const retryAfterSeconds = computeRetryAfterSeconds(
        oldestGlobalMs !== null ? new Date(oldestGlobalMs) : null,
        cfg.dailyWindowMs,
        nowMs,
      )
      return {
        allowed: false as const,
        reason: "global_daily_limit" as const,
        retryAfterSeconds,
        message: "Too many sign-in emails; try again later.",
      }
    }

    await tx.insert(verification).values({
      id: crypto.randomUUID(),
      identifier: MAGIC_LINK_RATE_LIMIT_IDENTIFIER,
      value: JSON.stringify({
        email: normalizedEmail,
        ip: normalizedIp,
      }),
      createdAt: now,
      updatedAt: now,
      expiresAt: new Date(nowMs + cfg.dailyWindowMs),
    })

    return { allowed: true as const }
  })
}

// ─── Per-IP anonymous abuse rate limiting (PostgreSQL-backed) ────────────────

async function checkAndRecordIpAuditRateLimit(
  ip: string | null,
  {
    identifier,
    lockKey,
    config,
    unknownIpConfig,
    messageBuilder,
    now,
    executor,
  }: {
    identifier: string
    lockKey: string
    config: RateLimitConfig
    unknownIpConfig?: RateLimitConfig
    messageBuilder: (retryAfterSeconds: number) => string
    now?: Date
    executor?: typeof db
  },
): Promise<RateLimitResult> {
  // Never fail open when client IP is missing/unresolvable: bucket into a
  // shared fallback key with a conservative cap so spoofing or omitting
  // headers can never bypass per-IP abuse limits.
  const trimmedIp = ip?.trim() ?? ""
  const isUnknownIp = trimmedIp.length === 0
  const normalizedIp = isUnknownIp ? UNKNOWN_CLIENT_IP : trimmedIp
  const effectiveConfig =
    isUnknownIp && unknownIpConfig ? unknownIpConfig : config

  const currentNow = now ?? new Date()
  const nowMs = currentNow.getTime()
  const windowStart = new Date(nowMs - effectiveConfig.windowMs)
  const dbExecutor = executor ?? db

  return dbExecutor.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${lockKey}:${normalizedIp}`}))`,
    )

    await tx
      .delete(verification)
      .where(
        and(
          eq(verification.identifier, identifier),
          lt(verification.expiresAt, currentNow),
        ),
      )

    const recentRows = await tx
      .select({
        value: verification.value,
        createdAt: verification.createdAt,
      })
      .from(verification)
      .where(
        and(
          eq(verification.identifier, identifier),
          gte(verification.createdAt, windowStart),
        ),
      )

    let ipCount = 0
    let oldestIpMs: number | null = null

    for (const row of recentRows) {
      const createdMs =
        row.createdAt instanceof Date
          ? row.createdAt.getTime()
          : new Date(row.createdAt).getTime()
      if (!Number.isFinite(createdMs)) continue

      let parsed: { ip?: unknown } | null = null
      try {
        parsed = JSON.parse(row.value) as { ip?: unknown }
      } catch {
        continue
      }

      if (parsed.ip === normalizedIp) {
        ipCount++
        if (oldestIpMs === null || createdMs < oldestIpMs) {
          oldestIpMs = createdMs
        }
      }
    }

    if (ipCount >= effectiveConfig.max) {
      const retryAfterSeconds = computeRetryAfterSeconds(
        oldestIpMs !== null ? new Date(oldestIpMs) : null,
        effectiveConfig.windowMs,
        nowMs,
      )
      return {
        allowed: false,
        remaining: 0,
        limit: effectiveConfig.max,
        windowMs: effectiveConfig.windowMs,
        retryAfterSeconds,
        message: messageBuilder(retryAfterSeconds),
      }
    }

    const auditId = crypto.randomUUID()
    await tx.insert(verification).values({
      id: auditId,
      identifier,
      value: JSON.stringify({ ip: normalizedIp }),
      createdAt: currentNow,
      updatedAt: currentNow,
      expiresAt: new Date(nowMs + effectiveConfig.windowMs),
    })

    return {
      allowed: true,
      remaining: Math.max(0, effectiveConfig.max - ipCount - 1),
      limit: effectiveConfig.max,
      windowMs: effectiveConfig.windowMs,
      auditId,
    }
  })
}

/**
 * Limits anonymous terminal session creation per client IP so rotating guest
 * cookies cannot bypass per-user session limits. When `ip` is `null`, fails
 * closed into the shared `UNKNOWN_CLIENT_IP` fallback bucket.
 */
export async function checkAndRecordAnonymousSessionIpRateLimit(
  ip: string | null,
  options?: {
    config?: RateLimitConfig
    now?: Date
    executor?: typeof db
  },
): Promise<RateLimitResult> {
  const cfg = options?.config ?? ANONYMOUS_SESSION_IP_RATE_LIMIT
  return checkAndRecordIpAuditRateLimit(ip, {
    identifier: ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER,
    lockKey: ANONYMOUS_SESSION_IP_LOCK_KEY,
    config: cfg,
    unknownIpConfig: options?.config
      ? undefined
      : ANONYMOUS_SESSION_UNKNOWN_IP_RATE_LIMIT,
    now: options?.now,
    executor: options?.executor,
    messageBuilder: (retryAfterSeconds) =>
      `Too many guest terminal sessions from your network recently. Please wait about ${formatWaitTime(retryAfterSeconds)} or sign in to continue.`,
  })
}

/**
 * Releases a previously recorded anonymous session per-IP rate-limit audit row
 * when sandbox creation fails due to global runner capacity exhaustion so
 * auto-retries do not consume a guest's per-IP quota.
 */
export async function releaseAnonymousSessionIpRateLimitAudit(
  auditId: string,
  options?: {
    executor?: Pick<typeof db, "delete">
  },
): Promise<void> {
  const trimmedId = auditId.trim()
  if (!trimmedId) return
  const dbExecutor = options?.executor ?? db
  await dbExecutor
    .delete(verification)
    .where(
      and(
        eq(verification.id, trimmedId),
        eq(verification.identifier, ANONYMOUS_SESSION_IP_RATE_LIMIT_IDENTIFIER),
      ),
    )
}

/**
 * Limits anonymous guest account creation per client IP to protect against
 * automated signup/session storms. When `ip` is `null`, fails closed into the
 * shared `UNKNOWN_CLIENT_IP` fallback bucket.
 */
export async function checkAndRecordAnonymousSignInIpRateLimit(
  ip: string | null,
  options?: {
    config?: RateLimitConfig
    now?: Date
    executor?: typeof db
  },
): Promise<RateLimitResult> {
  const cfg = options?.config ?? ANONYMOUS_SIGN_IN_IP_RATE_LIMIT
  return checkAndRecordIpAuditRateLimit(ip, {
    identifier: ANONYMOUS_SIGN_IN_IP_RATE_LIMIT_IDENTIFIER,
    lockKey: ANONYMOUS_SIGN_IN_IP_LOCK_KEY,
    config: cfg,
    unknownIpConfig: options?.config
      ? undefined
      : ANONYMOUS_SIGN_IN_UNKNOWN_IP_RATE_LIMIT,
    now: options?.now,
    executor: options?.executor,
    messageBuilder: (retryAfterSeconds) =>
      `Too many guest sessions started from your network. Please wait about ${formatWaitTime(retryAfterSeconds)} or sign in to continue.`,
  })
}

// ─── Lightweight in-memory sliding-window limiter (for high-frequency beacons) ─

export class SlidingWindowRateLimiter {
  private readonly max: number
  private readonly windowMs: number
  private readonly maxKeys: number
  private readonly buckets = new Map<string, number[]>()

  constructor(options: { max: number; windowMs: number; maxKeys?: number }) {
    this.max = Math.max(1, options.max)
    this.windowMs = Math.max(1000, options.windowMs)
    this.maxKeys = Math.max(100, options.maxKeys ?? 10_000)
  }

  check(key: string, nowMs = Date.now()): RateLimitResult {
    const cutoff = nowMs - this.windowMs
    const existing = this.buckets.get(key)
    const active = existing ? existing.filter((ts) => ts > cutoff) : []

    if (active.length >= this.max) {
      this.buckets.set(key, active)
      const oldest = active[0]
      const retryAfterSeconds = computeRetryAfterSeconds(
        oldest !== undefined ? new Date(oldest) : null,
        this.windowMs,
        nowMs,
      )
      return {
        allowed: false,
        remaining: 0,
        limit: this.max,
        windowMs: this.windowMs,
        retryAfterSeconds,
        message: `Rate limit exceeded. Retry in ${retryAfterSeconds}s.`,
      }
    }

    active.push(nowMs)
    // Refresh insertion order for simple bounded-memory eviction.
    if (this.buckets.has(key)) {
      this.buckets.delete(key)
    } else if (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey)
      }
    }
    this.buckets.set(key, active)

    return {
      allowed: true,
      remaining: Math.max(0, this.max - active.length),
      limit: this.max,
      windowMs: this.windowMs,
    }
  }

  reset(): void {
    this.buckets.clear()
  }
}
