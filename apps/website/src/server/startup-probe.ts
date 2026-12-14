import postgres from "postgres"

export const DEFAULT_STARTUP_PROBE_TIMEOUT_MS = 15_000
export const MAX_STARTUP_PROBE_TIMEOUT_MS = 300_000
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
 * Thrown when a required startup dependency cannot be reached within the
 * bounded startup window. Callers know the failure was already logged at
 * error/fatal level and can exit non-zero cleanly.
 */
export class StartupProbeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StartupProbeError"
  }
}

export function parseStartupProbeTimeoutMs(raw: string | undefined): number {
  if (!raw) return DEFAULT_STARTUP_PROBE_TIMEOUT_MS
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_STARTUP_PROBE_TIMEOUT_MS
  }
  return Math.min(parsed, MAX_STARTUP_PROBE_TIMEOUT_MS)
}

export function parseSkipStartupProbes(raw: string | undefined): boolean {
  if (!raw) return false
  const normalized = raw.trim().toLowerCase()
  return normalized === "true" || normalized === "1"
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
 * Error.cause chains) and redacts any embedded URL credentials.
 */
export function sanitizeErrorMessage(err: unknown): string {
  return extractErrorText(err).replace(
    /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/\s@]+)@/g,
    "$1[redacted]@",
  )
}

/**
 * Builds the Coordinator tRPC unauthenticated health endpoint URL
 * (`GET ${COORDINATOR_URL}/health.ping?input=%7B%7D`).
 */
export function buildCoordinatorHealthUrl(coordinatorUrl: string): string {
  const base = new URL(coordinatorUrl)
  if (base.protocol !== "http:" && base.protocol !== "https:") {
    throw new Error("COORDINATOR_URL must use http or https")
  }
  const normalizedPath = base.pathname.replace(/\/+$/, "")
  base.pathname = `${normalizedPath}/health.ping`
  base.search = "input=%7B%7D"
  return base.toString()
}

function isValidPostgresUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === "postgres:" || parsed.protocol === "postgresql:"
  } catch {
    return false
  }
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

type AttemptOutcome =
  { ok: true } | { ok: false; error: string; permanent?: boolean }

type RetryOutcome =
  | { ok: true; attempts: number; elapsedMs: number }
  | { ok: false; attempts: number; elapsedMs: number; error: string }

async function runWithBoundedRetry(args: {
  timeoutMs: number
  retryIntervalMs: number
  attemptTimeoutMs: number
  now: () => number
  sleep: (ms: number) => Promise<void>
  signal?: AbortSignal
  probe: (attemptTimeoutMs: number) => Promise<AttemptOutcome>
}): Promise<RetryOutcome> {
  const startedAt = args.now()
  const deadline = startedAt + Math.max(1, args.timeoutMs)
  let attempts = 0
  let lastError = "probe failed"

  while (true) {
    if (args.signal?.aborted) {
      return {
        ok: false,
        attempts,
        elapsedMs: Math.max(0, args.now() - startedAt),
        error: "startup probe aborted",
      }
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
      const result = await args.probe(perAttemptTimeout)
      if (result.ok) {
        return {
          ok: true,
          attempts,
          elapsedMs: Math.max(0, args.now() - startedAt),
        }
      }
      lastError = sanitizeErrorMessage(result.error)
      if (result.permanent) {
        return {
          ok: false,
          attempts,
          elapsedMs: Math.max(0, args.now() - startedAt),
          error: lastError,
        }
      }
    } catch (err: unknown) {
      lastError = sanitizeErrorMessage(err)
      const pgCode = extractPgErrorCode(err)
      if (pgCode && PERMANENT_PG_ERROR_CODES.has(pgCode)) {
        return {
          ok: false,
          attempts,
          elapsedMs: Math.max(0, args.now() - startedAt),
          error: lastError,
        }
      }
    }

    const timeLeft = deadline - args.now()
    if (timeLeft <= 0 || args.signal?.aborted) {
      return {
        ok: false,
        attempts,
        elapsedMs: Math.max(0, args.now() - startedAt),
        error: lastError,
      }
    }

    const delay = Math.min(args.retryIntervalMs, timeLeft)
    await args.sleep(delay)

    if (args.now() >= deadline || args.signal?.aborted) {
      return {
        ok: false,
        attempts,
        elapsedMs: Math.max(0, args.now() - startedAt),
        error: args.signal?.aborted ? "startup probe aborted" : lastError,
      }
    }
  }
}

async function defaultQueryPostgres(
  databaseUrl: string,
  attemptTimeoutMs: number,
): Promise<void> {
  const connectTimeoutSec = Math.max(1, Math.ceil(attemptTimeoutMs / 1000))
  const client = postgres(databaseUrl, {
    max: 1,
    connect_timeout: connectTimeoutSec,
    idle_timeout: 5,
  })
  try {
    await withTimeout(
      client`SELECT 1`,
      attemptTimeoutMs,
      `PostgreSQL probe timed out after ${attemptTimeoutMs}ms`,
    )
  } finally {
    await client.end({ timeout: 2 }).catch(() => undefined)
  }
}

async function fetchCoordinatorHealthOnce(args: {
  healthUrl: string
  attemptTimeoutMs: number
  fetchImpl: typeof fetch
  signal?: AbortSignal
}): Promise<AttemptOutcome> {
  const controller = new AbortController()
  const onParentAbort = () => controller.abort()
  args.signal?.addEventListener("abort", onParentAbort, { once: true })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, args.attemptTimeoutMs)

  try {
    const res = await args.fetchImpl(args.healthUrl, {
      method: "GET",
      signal: controller.signal,
    })
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` }
    }
    let body: unknown
    try {
      body = await res.json()
    } catch {
      return {
        ok: false,
        error: "coordinator health response was not valid JSON",
      }
    }
    const isOk =
      typeof body === "object" &&
      body !== null &&
      (body as { result?: { data?: { ok?: unknown } } }).result?.data?.ok ===
        true
    if (!isOk) {
      return {
        ok: false,
        error:
          "unexpected coordinator health response payload (expected result.data.ok === true)",
      }
    }
    return { ok: true }
  } catch (err: unknown) {
    if (timedOut) {
      return {
        ok: false,
        error: `request timed out after ${args.attemptTimeoutMs}ms`,
      }
    }
    return { ok: false, error: sanitizeErrorMessage(err) }
  } finally {
    clearTimeout(timer)
    args.signal?.removeEventListener("abort", onParentAbort)
  }
}

export interface WebsiteStartupProbeOptions {
  skip?: boolean
  timeoutMs?: number
  retryIntervalMs?: number
  attemptTimeoutMs?: number
  databaseUrl?: string
  coordinatorUrl?: string
  queryPostgres?: (
    databaseUrl: string,
    attemptTimeoutMs: number,
  ) => Promise<void>
  fetchImpl?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
  logInfo?: (message: string) => void
  logWarn?: (message: string) => void
  logError?: (message: string) => void
}

/**
 * Probes PostgreSQL (`SELECT 1`) and Coordinator health
 * (`GET ${COORDINATOR_URL}/health.ping?input=%7B%7D`) in parallel with bounded
 * retry before the standalone website server spawns Next.js or accepts traffic.
 *
 * Never logs raw `DATABASE_URL` passwords or URL credentials.
 */
export async function runWebsiteStartupProbes(
  options: WebsiteStartupProbeOptions = {},
): Promise<void> {
  const logInfo = options.logInfo ?? ((msg: string) => console.log(msg))
  const logWarn = options.logWarn ?? ((msg: string) => console.warn(msg))
  const logError = options.logError ?? ((msg: string) => console.error(msg))

  const skip =
    options.skip ?? parseSkipStartupProbes(process.env.SKIP_STARTUP_PROBES)
  if (skip) {
    logWarn(
      "[website-startup] SKIP_STARTUP_PROBES is enabled; skipping PostgreSQL and Coordinator startup probes",
    )
    return
  }

  const timeoutMs =
    options.timeoutMs ??
    parseStartupProbeTimeoutMs(process.env.STARTUP_PROBE_TIMEOUT_MS)
  const retryIntervalMs =
    options.retryIntervalMs ?? DEFAULT_PROBE_RETRY_INTERVAL_MS
  const attemptTimeoutMs =
    options.attemptTimeoutMs ?? DEFAULT_PROBE_ATTEMPT_TIMEOUT_MS
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL
  const coordinatorUrl = options.coordinatorUrl ?? process.env.COORDINATOR_URL
  const queryPostgres = options.queryPostgres ?? defaultQueryPostgres
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const now = options.now ?? (() => Date.now())
  const sleep =
    options.sleep ?? ((ms: number) => defaultSleep(ms, options.signal))

  const configFailures: string[] = []
  if (!databaseUrl) {
    logError(
      "[website-startup] FATAL: DATABASE_URL is not set; configure DATABASE_URL before starting the website",
    )
    configFailures.push("DATABASE_URL is missing")
  } else if (!isValidPostgresUrl(databaseUrl)) {
    logError(
      `[website-startup] FATAL: DATABASE_URL (${redactUrl(databaseUrl)}) is not a valid PostgreSQL URL; check DATABASE_URL before starting the website`,
    )
    configFailures.push("DATABASE_URL is invalid")
  }

  let healthUrl: string | null = null
  if (!coordinatorUrl) {
    logError(
      "[website-startup] FATAL: COORDINATOR_URL is not set; configure COORDINATOR_URL before starting the website",
    )
    configFailures.push("COORDINATOR_URL is missing")
  } else {
    try {
      healthUrl = buildCoordinatorHealthUrl(coordinatorUrl)
    } catch {
      logError(
        `[website-startup] FATAL: COORDINATOR_URL (${redactUrl(coordinatorUrl)}) is not a valid http(s) URL; check COORDINATOR_URL before starting the website`,
      )
      configFailures.push("COORDINATOR_URL is invalid")
    }
  }

  if (
    configFailures.length > 0 ||
    !databaseUrl ||
    !coordinatorUrl ||
    !healthUrl
  ) {
    throw new StartupProbeError(
      `Website startup configuration invalid: ${configFailures.join("; ")}`,
    )
  }

  const safeDatabaseUrl = redactUrl(databaseUrl)
  const safeCoordinatorUrl = redactUrl(coordinatorUrl)
  const resolvedHealthUrl = healthUrl

  const [dbResult, coordinatorResult] = await Promise.all([
    runWithBoundedRetry({
      timeoutMs,
      retryIntervalMs,
      attemptTimeoutMs,
      now,
      sleep,
      signal: options.signal,
      probe: async (perAttemptTimeout) => {
        await queryPostgres(databaseUrl, perAttemptTimeout)
        return { ok: true }
      },
    }),
    runWithBoundedRetry({
      timeoutMs,
      retryIntervalMs,
      attemptTimeoutMs,
      now,
      sleep,
      signal: options.signal,
      probe: (perAttemptTimeout) =>
        fetchCoordinatorHealthOnce({
          healthUrl: resolvedHealthUrl,
          attemptTimeoutMs: perAttemptTimeout,
          fetchImpl,
          signal: options.signal,
        }),
    }),
  ])

  const failures: string[] = []

  if (!dbResult.ok) {
    logError(
      `[website-startup] FATAL: PostgreSQL (${safeDatabaseUrl}) unreachable after ${dbResult.attempts} attempt(s) in ${dbResult.elapsedMs}ms (timeout ${timeoutMs}ms): ${dbResult.error} — check DATABASE_URL and DB reachability`,
    )
    failures.push(`postgres (${dbResult.error})`)
  } else {
    logInfo(
      `[website-startup] PostgreSQL probe OK (${safeDatabaseUrl}, attempts=${dbResult.attempts}, elapsed=${dbResult.elapsedMs}ms)`,
    )
  }

  if (!coordinatorResult.ok) {
    logError(
      `[website-startup] FATAL: Coordinator (${safeCoordinatorUrl}) unreachable after ${coordinatorResult.attempts} attempt(s) in ${coordinatorResult.elapsedMs}ms (timeout ${timeoutMs}ms): ${coordinatorResult.error} — check COORDINATOR_URL and network connectivity`,
    )
    failures.push(`coordinator (${coordinatorResult.error})`)
  } else {
    logInfo(
      `[website-startup] Coordinator probe OK (${safeCoordinatorUrl}, attempts=${coordinatorResult.attempts}, elapsed=${coordinatorResult.elapsedMs}ms)`,
    )
  }

  if (failures.length > 0) {
    throw new StartupProbeError(
      `Website startup probes failed: ${failures.join("; ")}`,
    )
  }
}
