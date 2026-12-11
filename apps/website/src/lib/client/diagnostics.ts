import {
  MAX_BUG_BREADCRUMB_MESSAGE_LENGTH,
  MAX_BUG_REPLAY_BYTES,
  utf8ByteLength,
  type BreadcrumbCategory,
  type DiagnosticBreadcrumb,
} from "@/lib/bug-reports"

export const DEFAULT_MAX_BREADCRUMBS = 40
export const RRWEB_CHECKOUT_INTERVAL_MS = 30_000
export const RRWEB_MAX_WINDOWS = 2

// rrweb EventType numeric constants (avoids static runtime import of rrweb).
const RRWEB_EVENT_FULL_SNAPSHOT = 2
const RRWEB_EVENT_META = 4

export interface DiagnosticContext {
  problemSlug?: string | null
  terminalSessionId?: number | null
  terminalStatus?: string | null
  lastEvaluation?: {
    passed: boolean
    score: number
    maxScore: number
    submissionId?: number
  } | null
}

/**
 * Redacts common secret patterns (bearer tokens, JWTs, credentials in URLs,
 * and sensitive query parameter values) and truncates to `maxLength`.
 */
export function redactSensitiveText(
  input: string,
  maxLength = MAX_BUG_BREADCRUMB_MESSAGE_LENGTH,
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

function sanitizeBreadcrumbData(
  raw?: Record<string, unknown>,
): Record<string, string | number | boolean | null> | undefined {
  if (!raw) return undefined
  const out: Record<string, string | number | boolean | null> = {}
  let count = 0
  for (const [key, value] of Object.entries(raw)) {
    if (count >= 12) break
    const cleanKey = key.trim().slice(0, 64)
    if (!cleanKey) continue
    if (value === null || typeof value === "boolean") {
      out[cleanKey] = value
      count += 1
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[cleanKey] = value
      count += 1
    } else if (typeof value === "string") {
      out[cleanKey] = redactSensitiveText(value, 200)
      count += 1
    }
  }
  return count > 0 ? out : undefined
}

/**
 * Pure fixed-capacity ring buffer for client diagnostic breadcrumbs.
 */
export class BreadcrumbCollector {
  private readonly maxEntries: number
  private entries: DiagnosticBreadcrumb[] = []

  constructor(maxEntries = DEFAULT_MAX_BREADCRUMBS) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries))
  }

  push(entry: {
    category: BreadcrumbCategory
    message: string
    data?: Record<string, unknown>
    timestamp?: string
  }): DiagnosticBreadcrumb | null {
    const message = redactSensitiveText(
      entry.message,
      MAX_BUG_BREADCRUMB_MESSAGE_LENGTH,
    )
    if (!message) return null

    const record: DiagnosticBreadcrumb = {
      timestamp: entry.timestamp ?? new Date().toISOString(),
      category: entry.category,
      message,
      ...(entry.data ? { data: sanitizeBreadcrumbData(entry.data) } : {}),
    }

    this.entries.push(record)
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries)
    }
    return record
  }

  getAll(): DiagnosticBreadcrumb[] {
    return this.entries.slice()
  }

  clear(): void {
    this.entries = []
  }

  get size(): number {
    return this.entries.length
  }
}

function getRrwebEventType(event: unknown): number | null {
  if (!event || typeof event !== "object") return null
  const type = (event as { type?: unknown }).type
  return typeof type === "number" ? type : null
}

/**
 * Serializes `events` into a JSON string guaranteed to fit within `maxBytes`
 * (UTF-8 byte length). Drops older windows before the latest full snapshot
 * first, and trims the oldest post-snapshot events if the latest window still
 * exceeds `maxBytes`, while always preserving the latest FullSnapshot (and its
 * immediately preceding Meta event when present).
 *
 * Returns `null` if `events` is empty or even the latest full snapshot alone
 * cannot fit inside `maxBytes`.
 */
export function clampReplayEvents(
  events: readonly unknown[],
  maxBytes = MAX_BUG_REPLAY_BYTES,
): string | null {
  if (events.length === 0 || maxBytes <= 2) return null

  const fullSerialized = JSON.stringify(events)
  if (utf8ByteLength(fullSerialized) <= maxBytes) {
    return fullSerialized
  }

  // Locate the latest FullSnapshot event so playback can still initialize.
  let latestFullSnapshotIdx = -1
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (getRrwebEventType(events[i]) === RRWEB_EVENT_FULL_SNAPSHOT) {
      latestFullSnapshotIdx = i
      break
    }
  }

  // If no FullSnapshot exists in the buffer, trim oldest events cleanly.
  if (latestFullSnapshotIdx === -1) {
    return trimOldestPrefixToFit(events, maxBytes)
  }

  const hasPrecedingMeta =
    latestFullSnapshotIdx > 0 &&
    getRrwebEventType(events[latestFullSnapshotIdx - 1]) === RRWEB_EVENT_META

  const windowStart = hasPrecedingMeta
    ? latestFullSnapshotIdx - 1
    : latestFullSnapshotIdx
  const latestWindow = events.slice(windowStart)
  const latestWindowSerialized = JSON.stringify(latestWindow)
  if (utf8ByteLength(latestWindowSerialized) <= maxBytes) {
    return latestWindowSerialized
  }

  // Latest window alone exceeds maxBytes: keep the base [meta?, fullSnapshot]
  // and trim oldest incremental events after it until the payload fits.
  const baseEvents = hasPrecedingMeta
    ? [events[latestFullSnapshotIdx - 1], events[latestFullSnapshotIdx]]
    : [events[latestFullSnapshotIdx]]

  const baseSerialized = JSON.stringify(baseEvents)
  if (utf8ByteLength(baseSerialized) > maxBytes) {
    // Try FullSnapshot alone without Meta if Meta pushed it over.
    if (hasPrecedingMeta) {
      const snapshotOnly = JSON.stringify([events[latestFullSnapshotIdx]])
      if (utf8ByteLength(snapshotOnly) <= maxBytes) {
        return snapshotOnly
      }
    }
    return null
  }

  const trailing = events.slice(latestFullSnapshotIdx + 1)
  if (trailing.length === 0) {
    return baseSerialized
  }

  // Binary search for the smallest dropCount in `trailing` such that
  // [...baseEvents, ...trailing.slice(dropCount)] fits within maxBytes.
  let low = 1
  let high = trailing.length
  let bestSerialized = baseSerialized

  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const candidate = JSON.stringify([...baseEvents, ...trailing.slice(mid)])
    if (utf8ByteLength(candidate) <= maxBytes) {
      bestSerialized = candidate
      high = mid - 1
    } else {
      low = mid + 1
    }
  }

  return bestSerialized
}

function trimOldestPrefixToFit(
  events: readonly unknown[],
  maxBytes: number,
): string | null {
  let low = 1
  let high = events.length
  let best: string | null = null

  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const slice = events.slice(mid)
    if (slice.length === 0) break
    const candidate = JSON.stringify(slice)
    if (utf8ByteLength(candidate) <= maxBytes) {
      best = candidate
      high = mid - 1
    } else {
      low = mid + 1
    }
  }

  return best
}

/**
 * Pure rolling checkout-window ring buffer for rrweb events.
 * Keeps at most `maxWindows` (default 2 => ~30–60s with 30s checkouts) in RAM.
 */
export class ReplayRingBuffer {
  private readonly maxWindows: number
  private windows: unknown[][] = [[]]

  constructor(maxWindows = RRWEB_MAX_WINDOWS) {
    this.maxWindows = Math.max(1, Math.floor(maxWindows))
  }

  push(event: unknown, isCheckout = false): void {
    const current = this.windows[this.windows.length - 1]!
    if (isCheckout && current.length > 0) {
      // rrweb v2 emits Meta (4) and FullSnapshot (2) back-to-back with
      // isCheckout = true. Keep that Meta+FullSnapshot pair in the same window.
      const onlyMetaInCurrent =
        current.length === 1 &&
        getRrwebEventType(current[0]) === RRWEB_EVENT_META &&
        getRrwebEventType(event) === RRWEB_EVENT_FULL_SNAPSHOT

      if (!onlyMetaInCurrent) {
        this.windows.push([event])
        while (this.windows.length > this.maxWindows) {
          this.windows.shift()
        }
        return
      }
    }

    current.push(event)
  }

  getEvents(): unknown[] {
    return this.windows.flat()
  }

  getSnapshot(maxBytes = MAX_BUG_REPLAY_BYTES): string | null {
    return clampReplayEvents(this.getEvents(), maxBytes)
  }

  clear(): void {
    this.windows = [[]]
  }

  get eventCount(): number {
    let total = 0
    for (const w of this.windows) {
      total += w.length
    }
    return total
  }
}

// ─── Module-level browser singleton ──────────────────────────────────────────

const breadcrumbCollector = new BreadcrumbCollector(DEFAULT_MAX_BREADCRUMBS)
const replayBuffer = new ReplayRingBuffer(RRWEB_MAX_WINDOWS)
let diagnosticContext: DiagnosticContext = {}

let recorderStarted = false
let stopRrweb: (() => void) | null = null
let restoreConsoleError: (() => void) | null = null
let removeWindowListeners: (() => void) | null = null

export function pushDiagnosticBreadcrumb(entry: {
  category: BreadcrumbCategory
  message: string
  data?: Record<string, unknown>
}): void {
  breadcrumbCollector.push(entry)
}

export function getDiagnosticBreadcrumbs(): DiagnosticBreadcrumb[] {
  return breadcrumbCollector.getAll()
}

export function setDiagnosticContext(partial: DiagnosticContext): void {
  diagnosticContext = {
    ...diagnosticContext,
    ...partial,
  }
}

export function clearDiagnosticContext(
  keys?: Array<keyof DiagnosticContext>,
): void {
  if (!keys) {
    diagnosticContext = {}
    return
  }
  const next = { ...diagnosticContext }
  for (const key of keys) {
    delete next[key]
  }
  diagnosticContext = next
}

export function getDiagnosticContext(): DiagnosticContext {
  return { ...diagnosticContext }
}

export function getReplaySnapshot(
  maxBytes = MAX_BUG_REPLAY_BYTES,
): string | null {
  return replayBuffer.getSnapshot(maxBytes)
}

export function getReplaySnapshotMeta(maxBytes = MAX_BUG_REPLAY_BYTES): {
  snapshot: string | null
  eventCount: number
  byteSize: number
} {
  const snapshot = replayBuffer.getSnapshot(maxBytes)
  if (!snapshot) {
    return { snapshot: null, eventCount: 0, byteSize: 0 }
  }
  let eventCount = replayBuffer.eventCount
  try {
    const parsed: unknown = JSON.parse(snapshot)
    if (Array.isArray(parsed)) {
      eventCount = parsed.length
    }
  } catch {
    // Fallback to buffered count
  }
  return {
    snapshot,
    eventCount,
    byteSize: utf8ByteLength(snapshot),
  }
}

export function collectClientMetadata(): Record<string, unknown> {
  const ctx = getDiagnosticContext()
  const metadata: Record<string, unknown> = {}

  if (typeof navigator !== "undefined") {
    metadata.userAgent = navigator.userAgent
    metadata.language = navigator.language
  }
  if (typeof window !== "undefined") {
    metadata.viewport = {
      width: window.innerWidth,
      height: window.innerHeight,
    }
  }
  if (ctx.terminalStatus) {
    metadata.terminalStatus = ctx.terminalStatus
  }
  if (ctx.lastEvaluation) {
    metadata.lastEvaluation = ctx.lastEvaluation
  }

  return metadata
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
 * Starts the passive in-memory breadcrumb collector and rolling 60s rrweb
 * buffer in the browser. Nothing is ever uploaded automatically; data stays in
 * RAM until the user explicitly submits a bug report.
 */
export function startDiagnosticsRecorder(): () => void {
  if (typeof window === "undefined") {
    return () => {}
  }
  if (recorderStarted) {
    return () => {}
  }
  recorderStarted = true

  let stopped = false

  // 1. Capture console.error breadcrumbs
  const originalConsoleError = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    try {
      const text = args.map(formatConsoleArg).join(" ")
      if (text) {
        breadcrumbCollector.push({
          category: "console",
          message: text,
        })
      }
    } catch {
      // Never interfere with console output
    }
    originalConsoleError(...args)
  }
  restoreConsoleError = () => {
    console.error = originalConsoleError
  }

  // 2. Capture window error & unhandledrejection events
  const onError = (event: ErrorEvent) => {
    const location = event.filename
      ? ` (${event.filename}:${event.lineno ?? 0})`
      : ""
    breadcrumbCollector.push({
      category: "error",
      message: `${event.message || "Unhandled error"}${location}`,
    })
  }

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason
    const message =
      reason instanceof Error
        ? `${reason.name}: ${reason.message}`
        : formatConsoleArg(reason)
    breadcrumbCollector.push({
      category: "error",
      message: `Unhandled promise rejection: ${message}`,
    })
  }

  window.addEventListener("error", onError)
  window.addEventListener("unhandledrejection", onUnhandledRejection)
  removeWindowListeners = () => {
    window.removeEventListener("error", onError)
    window.removeEventListener("unhandledrejection", onUnhandledRejection)
  }

  // 3. Dynamically import rrweb and start rolling 60s in-memory buffer
  void import("rrweb")
    .then((mod) => {
      if (stopped) return
      const stop = mod.record({
        emit(event, isCheckout) {
          replayBuffer.push(event, Boolean(isCheckout))
        },
        checkoutEveryNms: RRWEB_CHECKOUT_INTERVAL_MS,
        maskAllInputs: true,
        blockClass: "rr-block",
        sampling: {
          mousemove: 100,
          scroll: 150,
        },
      })
      if (typeof stop === "function") {
        if (stopped) {
          stop()
        } else {
          stopRrweb = stop
        }
      }
    })
    .catch(() => {
      // Non-fatal: replay recording is best-effort.
    })

  return () => {
    if (stopped) return
    stopped = true
    recorderStarted = false
    stopRrweb?.()
    stopRrweb = null
    restoreConsoleError?.()
    restoreConsoleError = null
    removeWindowListeners?.()
    removeWindowListeners = null
  }
}
