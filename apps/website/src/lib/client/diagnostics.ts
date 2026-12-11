export const CORRELATION_ID_STORAGE_KEY = "easyshell_correlation_id"
export const CROCKFORD_BASE32_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
export const CORRELATION_ID_PATTERN = /^ES-[0-9A-HJKMNP-TV-Z]{6}$/

export const DEFAULT_MAX_RECENT_ERRORS = 10
export const MAX_DIAGNOSTIC_ERROR_LENGTH = 200

export interface DiagnosticContext {
  problemSlug?: string | null
  terminalSessionId?: number | null
  lastSubmissionId?: number | null
}

export type DiagnosticErrorSource =
  "console" | "window" | "rejection" | "terminal" | "evaluation"

export interface DiagnosticErrorEntry {
  timestamp: string
  source: DiagnosticErrorSource
  message: string
}

/**
 * Generates a readable correlation ID (`ES-XXXXXX`) using 6 Crockford Base32
 * characters (excluding ambiguous I, L, O, U).
 */
export function generateCorrelationId(): string {
  const bytes = new Uint8Array(6)
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }

  let suffix = ""
  for (let i = 0; i < bytes.length; i += 1) {
    suffix += CROCKFORD_BASE32_ALPHABET[bytes[i]! & 31]!
  }
  return `ES-${suffix}`
}

let inMemoryCorrelationId: string | null = null

/**
 * Returns the per-tab Correlation ID (`ES-XXXXXX`), persisted in
 * `window.sessionStorage` under `easyshell_correlation_id` so every telemetry
 * event and bug report in the same browser tab shares one readable ID.
 */
export function getOrCreateCorrelationId(
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
): string {
  const resolvedStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? safeGetSessionStorage()
        : null

  if (resolvedStorage) {
    try {
      const existing = resolvedStorage.getItem(CORRELATION_ID_STORAGE_KEY)
      if (existing && CORRELATION_ID_PATTERN.test(existing)) {
        inMemoryCorrelationId = existing
        return existing
      }
    } catch {
      // Ignore storage read errors in restricted browsing modes.
    }
  }

  const nextId =
    inMemoryCorrelationId && CORRELATION_ID_PATTERN.test(inMemoryCorrelationId)
      ? inMemoryCorrelationId
      : generateCorrelationId()

  inMemoryCorrelationId = nextId

  if (resolvedStorage) {
    try {
      resolvedStorage.setItem(CORRELATION_ID_STORAGE_KEY, nextId)
    } catch {
      // Ignore storage write errors in restricted browsing modes.
    }
  }

  return nextId
}

export function resetCorrelationIdForTest(): void {
  inMemoryCorrelationId = null
}

function safeGetSessionStorage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Redacts common secret patterns (bearer tokens, JWTs, credentials in URLs,
 * and sensitive query parameter values) and truncates to `maxLength`.
 */
export function redactSensitiveText(
  input: string,
  maxLength = MAX_DIAGNOSTIC_ERROR_LENGTH,
): string {
  let out = input
    // Bearer / Basic auth tokens
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, "$1 [REDACTED]")
    // JWTs (header.payload.signature)
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
      "[REDACTED_JWT]",
    )
    // Basic-auth credentials embedded in URLs (scheme://user:pass@host)
    .replace(
      /(https?:\/\/|wss?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
      "$1[REDACTED]@",
    )
    // Sensitive query parameters (token, ticket, secret, password, api_key, key)
    .replace(
      /([?&](?:token|ticket|secret|password|passwd|api_?key|access_token|refresh_token|key)=)([^&#\s]+)/gi,
      "$1[REDACTED]",
    )
    .replace(/\s+/g, " ")
    .trim()

  if (out.length > maxLength) {
    out = `${out.slice(0, Math.max(0, maxLength - 1))}…`
  }

  return out
}

export function inferProblemSlugFromPath(pathname: string): string | null {
  const match = /^\/problems\/([^/?#]+)/.exec(pathname)
  if (!match?.[1]) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

export function parseSubmissionIdFromSearch(search: string): number | null {
  if (!search) return null
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  )
  const raw = params.get("submission")
  if (!raw || !/^\d+$/.test(raw.trim())) return null
  const parsed = Number.parseInt(raw.trim(), 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

/**
 * Tiny fixed-capacity ring buffer for recent redacted client errors.
 */
export class ErrorRingBuffer {
  private readonly maxEntries: number
  private entries: DiagnosticErrorEntry[] = []

  constructor(maxEntries = DEFAULT_MAX_RECENT_ERRORS) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries))
  }

  push(entry: {
    source: DiagnosticErrorSource
    message: string
    timestamp?: string
  }): DiagnosticErrorEntry | null {
    const message = redactSensitiveText(
      entry.message,
      MAX_DIAGNOSTIC_ERROR_LENGTH,
    )
    if (!message) return null

    const record: DiagnosticErrorEntry = {
      timestamp: entry.timestamp ?? new Date().toISOString(),
      source: entry.source,
      message,
    }

    this.entries.push(record)
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries)
    }
    return record
  }

  getAll(): DiagnosticErrorEntry[] {
    return this.entries.slice()
  }

  getLatest(): DiagnosticErrorEntry | null {
    return this.entries[this.entries.length - 1] ?? null
  }

  clear(): void {
    this.entries = []
  }

  get size(): number {
    return this.entries.length
  }
}

// ─── Module-level browser singleton ──────────────────────────────────────────

const errorRingBuffer = new ErrorRingBuffer(DEFAULT_MAX_RECENT_ERRORS)
let diagnosticContext: DiagnosticContext = {}

let recorderStarted = false
let restoreConsoleError: (() => void) | null = null
let removeWindowListeners: (() => void) | null = null

export function recordDiagnosticError(
  source: DiagnosticErrorSource,
  message: string,
): void {
  errorRingBuffer.push({ source, message })
}

export function getRecentDiagnosticErrors(): DiagnosticErrorEntry[] {
  return errorRingBuffer.getAll()
}

export function clearRecentDiagnosticErrors(): void {
  errorRingBuffer.clear()
}

/**
 * Updates the lightweight client diagnostic context.
 * Preserves `terminalSessionId` and `lastSubmissionId` while remaining on the
 * same `problemSlug` (e.g., when unmounting `<PtyTerminal />` to view the
 * Submissions tab), and clears them automatically when navigating to a
 * different problem.
 */
export function setDiagnosticContext(partial: DiagnosticContext): void {
  const prevSlug = diagnosticContext.problemSlug ?? null
  const hasProblemSlug = "problemSlug" in partial
  const nextSlug = hasProblemSlug ? (partial.problemSlug ?? null) : prevSlug
  const problemChanged = hasProblemSlug && nextSlug !== prevSlug

  const next: DiagnosticContext = problemChanged
    ? { problemSlug: nextSlug }
    : { ...diagnosticContext }

  if (hasProblemSlug) {
    next.problemSlug = nextSlug
  }
  if ("terminalSessionId" in partial) {
    next.terminalSessionId = partial.terminalSessionId ?? null
  }
  if ("lastSubmissionId" in partial) {
    next.lastSubmissionId = partial.lastSubmissionId ?? null
  }

  diagnosticContext = next
}

export function clearDiagnosticContext(): void {
  diagnosticContext = {}
}

export function getDiagnosticContext(): DiagnosticContext {
  return { ...diagnosticContext }
}

function formatConsoleArg(arg: unknown): string {
  if (typeof arg === "string") return arg
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`
  try {
    return JSON.stringify(arg)
  } catch {
    return String(arg)
  }
}

/**
 * Initializes the per-tab Correlation ID and captures recent client errors
 * (`console.error`, `window.error`, `unhandledrejection`) into a small
 * in-memory ring buffer.
 */
export function startDiagnosticsRecorder(): () => void {
  if (typeof window === "undefined") {
    return () => {}
  }
  if (recorderStarted) {
    return () => {}
  }
  recorderStarted = true

  getOrCreateCorrelationId()

  let stopped = false

  const originalConsoleError = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    try {
      const text = args.map(formatConsoleArg).join(" ")
      if (text) {
        errorRingBuffer.push({ source: "console", message: text })
      }
    } catch {
      // Never interfere with console output.
    }
    originalConsoleError(...args)
  }
  restoreConsoleError = () => {
    console.error = originalConsoleError
  }

  const onError = (event: ErrorEvent) => {
    const location = event.filename
      ? ` (${event.filename}:${event.lineno ?? 0})`
      : ""
    errorRingBuffer.push({
      source: "window",
      message: `${event.message || "Unhandled error"}${location}`,
    })
  }

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason
    const message =
      reason instanceof Error
        ? `${reason.name}: ${reason.message}`
        : formatConsoleArg(reason)
    errorRingBuffer.push({
      source: "rejection",
      message: `Unhandled promise rejection: ${message}`,
    })
  }

  window.addEventListener("error", onError)
  window.addEventListener("unhandledrejection", onUnhandledRejection)
  removeWindowListeners = () => {
    window.removeEventListener("error", onError)
    window.removeEventListener("unhandledrejection", onUnhandledRejection)
  }

  return () => {
    if (stopped) return
    stopped = true
    recorderStarted = false
    restoreConsoleError?.()
    restoreConsoleError = null
    removeWindowListeners?.()
    removeWindowListeners = null
  }
}
