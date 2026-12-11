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

/** Max anonymous guest accounts a single IP may create within a rolling 1-hour window. */
export const ANONYMOUS_SIGN_IN_IP_RATE_LIMIT: RateLimitConfig = {
  max: 20,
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

/** Max bug reports a single user or IP may submit within a rolling 1-hour window. */
export const BUG_REPORT_RATE_LIMIT: RateLimitConfig = {
  max: 10,
  windowMs: 60 * 60 * 1000,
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
export const BUG_REPORT_RATE_LIMIT_IDENTIFIER = "bug-report-rl:actor"

const MAGIC_LINK_LOCK_KEY = "magic-link-rate-limit"
const ANONYMOUS_SESSION_IP_LOCK_KEY = "anon-session-ip-rate-limit"
const ANONYMOUS_SIGN_IN_IP_LOCK_KEY = "anon-signin-ip-rate-limit"
const BUG_REPORT_LOCK_KEY = "bug-report-rate-limit"

/** Forwarded IP headers checked in order by Better Auth and magic-link limits. */
export const AUTH_IP_ADDRESS_HEADERS = ["x-forwarded-for", "x-real-ip"] as const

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

export function parseTrustedProxies(raw?: string): string[] {
  if (!raw) return []
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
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

/**
 * Resolves the client IP from forwarded request headers using the same
 * anti-spoofing rules as Better Auth's `advanced.ipAddress` config:
 * - When `trustedProxies` is non-empty, walks multi-hop chains right-to-left,
 *   skipping trusted proxy hops to pick the first untrusted client IP.
 * - When `trustedProxies` is empty, only accepts single-value IP headers
 *   (skipping multi-value `x-forwarded-for` chains and falling through to
 *   `x-real-ip`).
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

  for (const name of headerNames) {
    const raw =
      headers instanceof Headers
        ? headers.get(name)
        : (headers[name] ?? headers[name.toLowerCase()])
    if (!raw) continue

    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length === 0) continue

    if (parsedProxies.length > 0) {
      let resolved: string | null = null
      for (let i = parts.length - 1; i >= 0; i--) {
        const token = parts[i]!
        const bytes = ipToBytes(token)
        if (!bytes) {
          resolved = null
          break
        }
        if (parsedProxies.some((proxy) => matchesCidr(bytes, proxy))) continue
        resolved = normalizeIp(token)
        break
      }
      if (resolved) return resolved
      continue
    }

    if (parts.length !== 1) continue
    const single = normalizeIp(parts[0]!)
    if (single) return single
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
  const normalizedIp = ip ?? "unknown"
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
    messageBuilder,
    now,
    executor,
  }: {
    identifier: string
    lockKey: string
    config: RateLimitConfig
    messageBuilder: (retryAfterSeconds: number) => string
    now?: Date
    executor?: typeof db
  },
): Promise<RateLimitResult> {
  if (!ip) {
    return {
      allowed: true,
      remaining: config.max,
      limit: config.max,
      windowMs: config.windowMs,
    }
  }

  const normalizedIp = ip.trim()
  if (!normalizedIp) {
    return {
      allowed: true,
      remaining: config.max,
      limit: config.max,
      windowMs: config.windowMs,
    }
  }

  const currentNow = now ?? new Date()
  const nowMs = currentNow.getTime()
  const windowStart = new Date(nowMs - config.windowMs)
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

    if (ipCount >= config.max) {
      const retryAfterSeconds = computeRetryAfterSeconds(
        oldestIpMs !== null ? new Date(oldestIpMs) : null,
        config.windowMs,
        nowMs,
      )
      return {
        allowed: false,
        remaining: 0,
        limit: config.max,
        windowMs: config.windowMs,
        retryAfterSeconds,
        message: messageBuilder(retryAfterSeconds),
      }
    }

    await tx.insert(verification).values({
      id: crypto.randomUUID(),
      identifier,
      value: JSON.stringify({ ip: normalizedIp }),
      createdAt: currentNow,
      updatedAt: currentNow,
      expiresAt: new Date(nowMs + config.windowMs),
    })

    return {
      allowed: true,
      remaining: Math.max(0, config.max - ipCount - 1),
      limit: config.max,
      windowMs: config.windowMs,
    }
  })
}

/**
 * Limits anonymous terminal session creation per client IP so rotating guest
 * cookies cannot bypass per-user session limits.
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
    now: options?.now,
    executor: options?.executor,
    messageBuilder: (retryAfterSeconds) =>
      `Too many guest terminal sessions from your network recently. Please wait about ${formatWaitTime(retryAfterSeconds)} or sign in to continue.`,
  })
}

/**
 * Limits anonymous guest account creation per client IP to protect against
 * automated signup/session storms.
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
    now: options?.now,
    executor: options?.executor,
    messageBuilder: (retryAfterSeconds) =>
      `Too many guest sessions started from your network. Please wait about ${formatWaitTime(retryAfterSeconds)} or sign in to continue.`,
  })
}

/**
 * Limits bug report submissions per user or client IP (max 10/hour by default)
 * using PostgreSQL-backed sliding-window audit rows so both authenticated
 * accounts and signed-out visitors are protected across restarts.
 */
export async function checkAndRecordBugReportRateLimit(
  {
    userId,
    ip,
  }: {
    userId: string | null
    ip: string | null
  },
  options?: {
    config?: RateLimitConfig
    now?: Date
    executor?: typeof db
  },
): Promise<RateLimitResult> {
  const cfg = options?.config ?? BUG_REPORT_RATE_LIMIT
  const actorKey = userId
    ? `user:${userId}`
    : ip && ip.trim().length > 0
      ? `ip:${ip.trim()}`
      : null

  return checkAndRecordIpAuditRateLimit(actorKey, {
    identifier: BUG_REPORT_RATE_LIMIT_IDENTIFIER,
    lockKey: BUG_REPORT_LOCK_KEY,
    config: cfg,
    now: options?.now,
    executor: options?.executor,
    messageBuilder: (retryAfterSeconds) =>
      `You have submitted too many bug reports recently (limit ${cfg.max} per hour). Please wait about ${formatWaitTime(retryAfterSeconds)} and try again.`,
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
