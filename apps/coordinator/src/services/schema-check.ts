import { sql, type SQL } from "drizzle-orm"

import { createLogger } from "@easyshell/logger"

import { db } from "../db"
import { env } from "../env"

const log = createLogger("coordinator:schema-check")

export const DEFAULT_STARTUP_PROBE_TIMEOUT_MS = 15_000
export const DEFAULT_PROBE_RETRY_INTERVAL_MS = 500
export const DEFAULT_PROBE_ATTEMPT_TIMEOUT_MS = 3_000

/**
 * PostgreSQL SQLSTATE codes that indicate permanent credential or database-name
 * misconfiguration rather than a transient startup race.
 */
const PERMANENT_PG_ERROR_CODES = new Set([
  "28000", // invalid_authorization_specification
  "28P01", // invalid_password
  "3D000", // invalid_catalog_name
])

/**
 * Thrown when the startup database reachability or migration probe fails.
 * Callers know the failure was already logged at `fatal` level and can exit
 * non-zero cleanly without emitting a duplicate unhandled-error log.
 */
export class StartupProbeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StartupProbeError"
  }
}

/**
 * Strips credentials, query strings, and fragments from a URL so it is safe to
 * emit in startup logs.
 */
export function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const hostPort = parsed.port
      ? `${parsed.hostname}:${parsed.port}`
      : parsed.hostname
    const pathname =
      parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : ""
    return `${parsed.protocol}//${hostPort}${pathname}`
  } catch {
    return "[redacted-url]"
  }
}

function extractErrorText(err: unknown, depth = 0): string {
  if (!(err instanceof Error)) return String(err)
  let base = err.message
  if (
    !base &&
    "errors" in err &&
    Array.isArray((err as { errors?: unknown[] }).errors) &&
    (err as { errors: unknown[] }).errors.length > 0
  ) {
    base = (err as { errors: unknown[] }).errors
      .map((e) => extractErrorText(e, depth + 1))
      .join("; ")
  }
  if (!base) base = err.name || String(err)

  if (depth < 4) {
    const cause = (err as { cause?: unknown }).cause
    if (cause !== undefined && cause !== null && cause !== err) {
      const causeText = extractErrorText(cause, depth + 1)
      if (causeText && !base.includes(causeText)) {
        if (base.startsWith("Failed query:")) {
          return causeText
        }
        return `${base}: ${causeText}`
      }
    }
  }
  return base
}

function extractPgErrorCode(err: unknown): string | undefined {
  let current: unknown = err
  for (
    let depth = 0;
    depth < 4 && current && typeof current === "object";
    depth++
  ) {
    const code = (current as { code?: unknown }).code
    if (typeof code === "string") return code
    current = (current as { cause?: unknown }).cause
  }
  return undefined
}

/**
 * Extracts a readable error string (including AggregateError children and
 * Drizzle/Error.cause chains) and redacts any embedded URL credentials.
 */
export function sanitizeErrorMessage(err: unknown): string {
  return extractErrorText(err).replace(
    /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/\s@]+)@/g,
    "$1[redacted]@",
  )
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage))
    }, timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err: unknown) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export interface SchemaCheckOptions {
  skip?: boolean
  timeoutMs?: number
  retryIntervalMs?: number
  attemptTimeoutMs?: number
  databaseUrl?: string
  execute?: (query: SQL) => Promise<unknown>
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
}

async function waitForDatabaseReachable(args: {
  timeoutMs: number
  retryIntervalMs: number
  attemptTimeoutMs: number
  safeDatabaseUrl: string
  execute: (query: SQL) => Promise<unknown>
  now: () => number
  sleep: (ms: number) => Promise<void>
  signal?: AbortSignal
}): Promise<{ attempts: number; elapsedMs: number }> {
  const startedAt = args.now()
  const deadline = startedAt + Math.max(1, args.timeoutMs)
  let attempts = 0
  let lastError = "database probe failed"

  while (true) {
    if (args.signal?.aborted) {
      throw new StartupProbeError("Coordinator startup probe aborted")
    }

    attempts += 1
    const remaining = deadline - args.now()
    const perAttemptTimeout = Math.max(
      1,
      Math.min(
        args.attemptTimeoutMs,
        remaining > 0 ? remaining : args.attemptTimeoutMs,
      ),
    )

    try {
      await withTimeout(
        args.execute(sql`SELECT 1`),
        perAttemptTimeout,
        `PostgreSQL probe timed out after ${perAttemptTimeout}ms`,
      )
      return {
        attempts,
        elapsedMs: Math.max(0, args.now() - startedAt),
      }
    } catch (err: unknown) {
      lastError = sanitizeErrorMessage(err)
      const pgCode = extractPgErrorCode(err)
      if (pgCode && PERMANENT_PG_ERROR_CODES.has(pgCode)) {
        log.fatal(
          {
            dependency: "postgres",
            database_url: args.safeDatabaseUrl,
            attempts,
            elapsed_ms: Math.max(0, args.now() - startedAt),
            error: lastError,
          },
          "coordinator.boot.db-unreachable — PostgreSQL rejected connection credentials or database name; check DATABASE_URL before starting the coordinator",
        )
        throw new StartupProbeError(
          `PostgreSQL authentication or catalog error: ${lastError}`,
        )
      }
    }

    const timeLeft = deadline - args.now()
    if (timeLeft <= 0 || args.signal?.aborted) {
      break
    }

    const delay = Math.min(args.retryIntervalMs, timeLeft)
    await args.sleep(delay)

    if (args.now() >= deadline || args.signal?.aborted) {
      break
    }
  }

  const elapsedMs = Math.max(0, args.now() - startedAt)
  log.fatal(
    {
      dependency: "postgres",
      database_url: args.safeDatabaseUrl,
      attempts,
      elapsed_ms: elapsedMs,
      timeout_ms: args.timeoutMs,
      error: lastError,
    },
    "coordinator.boot.db-unreachable — could not connect to PostgreSQL within startup probe timeout; check DATABASE_URL and DB reachability before starting the coordinator",
  )
  throw new StartupProbeError(`PostgreSQL unreachable: ${lastError}`)
}

export async function assertMigrationsApplied(
  options: SchemaCheckOptions = {},
): Promise<void> {
  const skip = options.skip ?? env.SKIP_STARTUP_PROBES ?? false
  if (skip) {
    log.warn(
      "coordinator.boot.startup-probes-skipped — SKIP_STARTUP_PROBES is enabled; skipping PostgreSQL reachability and migration probes",
    )
    return
  }

  const timeoutMs =
    options.timeoutMs ??
    env.STARTUP_PROBE_TIMEOUT_MS ??
    DEFAULT_STARTUP_PROBE_TIMEOUT_MS
  const retryIntervalMs =
    options.retryIntervalMs ?? DEFAULT_PROBE_RETRY_INTERVAL_MS
  const attemptTimeoutMs =
    options.attemptTimeoutMs ?? DEFAULT_PROBE_ATTEMPT_TIMEOUT_MS
  const safeDatabaseUrl = redactUrl(options.databaseUrl ?? env.DATABASE_URL)
  const execute = options.execute ?? ((query: SQL) => db.execute(query))
  const now = options.now ?? (() => Date.now())
  const sleep =
    options.sleep ?? ((ms: number) => defaultSleep(ms, options.signal))

  const reachability = await waitForDatabaseReachable({
    timeoutMs,
    retryIntervalMs,
    attemptTimeoutMs,
    safeDatabaseUrl,
    execute,
    now,
    sleep,
    signal: options.signal,
  })

  let tableOid: unknown
  try {
    const tableResult = await withTimeout(
      execute(sql`SELECT to_regclass('easyshell_runner') AS oid`),
      attemptTimeoutMs,
      `PostgreSQL schema probe timed out after ${attemptTimeoutMs}ms`,
    )
    // postgres-js returns array directly; first row's oid field
    tableOid =
      (tableResult as unknown as Array<Record<string, unknown>>)[0]?.oid ?? null
  } catch (err: unknown) {
    const msg = sanitizeErrorMessage(err)
    log.fatal(
      { database_url: safeDatabaseUrl, error: msg },
      "coordinator.boot.schema-probe-failed — could not query Postgres object catalog; check DATABASE_URL, DB reachability, and DB user permissions before starting the coordinator",
    )
    throw new StartupProbeError(`Schema catalog probe failed: ${msg}`)
  }
  if (tableOid === null || tableOid === undefined) {
    log.fatal(
      { database_url: safeDatabaseUrl },
      "coordinator.boot.table-missing — easyshell_runner table not resolvable via search_path; check DATABASE_URL points at the correct database and that migrations have been applied (run pnpm db:migrate or docker:migrate)",
    )
    throw new StartupProbeError(
      "easyshell_runner table missing — run database migrations before starting the coordinator",
    )
  }

  let columnRows: unknown[]
  try {
    const result = await withTimeout(
      execute(sql`
        SELECT 1 FROM pg_attribute
        WHERE attrelid = ${tableOid}::regclass
          AND attname = 'revoked_at'
          AND atttypid = 'pg_catalog.timestamptz'::regtype
          AND NOT attisdropped
      `),
      attemptTimeoutMs,
      `PostgreSQL column probe timed out after ${attemptTimeoutMs}ms`,
    )
    columnRows = result as unknown as unknown[]
  } catch (err: unknown) {
    const msg = sanitizeErrorMessage(err)
    log.fatal(
      { database_url: safeDatabaseUrl, error: msg },
      "coordinator.boot.schema-probe-failed — could not query pg_attribute; check DB user permissions",
    )
    throw new StartupProbeError(`pg_attribute probe failed: ${msg}`)
  }
  if (columnRows.length === 0) {
    log.fatal(
      { database_url: safeDatabaseUrl },
      "coordinator.boot.migration-missing — easyshell_runner.revoked_at column not found OR has unexpected type (expected timestamptz); run pnpm db:migrate (or docker:migrate) before starting the coordinator",
    )
    throw new StartupProbeError(
      "easyshell_runner.revoked_at migration missing — run database migrations before starting the coordinator",
    )
  }

  try {
    await withTimeout(
      execute(sql`SELECT * FROM easyshell_runner LIMIT 0`),
      attemptTimeoutMs,
      `PostgreSQL SELECT grant probe timed out after ${attemptTimeoutMs}ms`,
    )
  } catch (err: unknown) {
    const msg = sanitizeErrorMessage(err)
    log.fatal(
      { database_url: safeDatabaseUrl, error: msg },
      "coordinator.boot.schema-probe-failed — coordinator DB user cannot SELECT from easyshell_runner; check GRANT policy before starting the coordinator",
    )
    throw new StartupProbeError(`SELECT grant probe failed: ${msg}`)
  }

  log.info(
    {
      dependency: "postgres",
      database_url: safeDatabaseUrl,
      attempts: reachability.attempts,
      elapsed_ms: reachability.elapsedMs,
    },
    "coordinator.boot.schema-ok",
  )
}
