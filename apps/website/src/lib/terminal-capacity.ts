export const CAPACITY_REACHED_ERROR = "capacity_reached" as const

export const DEFAULT_CAPACITY_REACHED_MESSAGE =
  "All live sandboxes are currently busy. Slots free up automatically as learners finish."

/**
 * Exponential auto-retry backoff schedule (in seconds) when all runner sandbox
 * slots are full. Caps at 3 automatic retries (10s -> 15s -> 25s) before
 * handing over cleanly to manual retry to prevent retry storms.
 */
export const CAPACITY_RETRY_BACKOFF_SECONDS = [10, 15, 25] as const

export const CAPACITY_MAX_AUTO_RETRIES = CAPACITY_RETRY_BACKOFF_SECONDS.length

export interface CapacityReachedErrorResult {
  error: typeof CAPACITY_REACHED_ERROR
  message: string
}

export interface CapacityRetryState {
  /** Number of automatic retries already completed. */
  autoRetriesUsed: number
  /** Maximum number of automatic retries allowed. */
  maxAutoRetries: number
  /** Seconds remaining until the next automatic retry, or null when auto-retries are exhausted. */
  secondsRemaining: number | null
  /** Whether the user has paused automatic retries. */
  paused: boolean
  /** Whether a retry attempt (auto or manual) is currently in flight. */
  retrying: boolean
}

const CAPACITY_ERROR_CODES = new Set([
  "TOO_MANY_REQUESTS",
  "NO_CAPACITY",
  "CAPACITY_REACHED",
])

const CAPACITY_MESSAGE_PATTERNS: readonly RegExp[] = [
  /runner at session capacity/i,
  /runners are at capacity/i,
  /\bNO_CAPACITY\b/i,
  /\bTOO_MANY_REQUESTS\b/i,
  /\bcapacity_reached\b/i,
]

function isCapacityCode(value: unknown): boolean {
  return (
    typeof value === "string" &&
    CAPACITY_ERROR_CODES.has(value.trim().toUpperCase())
  )
}

function matchesCapacityMessage(value: unknown): boolean {
  if (typeof value !== "string" || value.length === 0) return false
  return CAPACITY_MESSAGE_PATTERNS.some((pattern) => pattern.test(value))
}

function inspectErrorNode(node: unknown): boolean {
  if (!node) return false
  if (typeof node === "string") {
    return isCapacityCode(node) || matchesCapacityMessage(node)
  }
  if (typeof node !== "object") return false

  const record = node as {
    code?: unknown
    error?: unknown
    status?: unknown
    statusCode?: unknown
    message?: unknown
    data?: { code?: unknown; httpStatus?: unknown }
    shape?: { data?: { code?: unknown; httpStatus?: unknown } }
  }

  if (
    isCapacityCode(record.code) ||
    isCapacityCode(record.error) ||
    isCapacityCode(record.data?.code) ||
    isCapacityCode(record.shape?.data?.code)
  ) {
    return true
  }

  if (
    record.status === 429 ||
    record.statusCode === 429 ||
    record.data?.httpStatus === 429 ||
    record.shape?.data?.httpStatus === 429
  ) {
    return true
  }

  return matchesCapacityMessage(record.message)
}

/**
 * Classifies whether a thrown coordinator/runner error represents global
 * sandbox concurrency exhaustion (`TOO_MANY_REQUESTS` / `NO_CAPACITY` /
 * `capacity_reached`) rather than a generic service outage or per-user limit.
 */
export function isTerminalCapacityError(err: unknown): boolean {
  const seen = new Set<unknown>()
  let current: unknown = err
  let depth = 0

  while (current !== null && current !== undefined && depth < 5) {
    if (seen.has(current)) break
    seen.add(current)

    if (inspectErrorNode(current)) {
      return true
    }

    if (typeof current === "object" && "cause" in current) {
      current = (current as { cause?: unknown }).cause
      depth += 1
      continue
    }
    break
  }

  return false
}

/**
 * Maps a thrown terminal session creation error into a structured
 * `capacity_reached` response, or returns `null` for non-capacity errors so
 * callers can let genuine outages propagate normally.
 */
export function classifyTerminalSessionError(
  err: unknown,
): CapacityReachedErrorResult | null {
  if (!isTerminalCapacityError(err)) return null
  return {
    error: CAPACITY_REACHED_ERROR,
    message: DEFAULT_CAPACITY_REACHED_MESSAGE,
  }
}

/**
 * Returns the backoff delay (in seconds) for a 0-based automatic retry index,
 * or `null` when the auto-retry cap has been reached.
 */
export function getCapacityRetryDelaySeconds(
  autoAttemptIndex: number,
  schedule: readonly number[] = CAPACITY_RETRY_BACKOFF_SECONDS,
): number | null {
  if (!Number.isInteger(autoAttemptIndex) || autoAttemptIndex < 0) {
    return null
  }
  const delay = schedule[autoAttemptIndex]
  if (typeof delay !== "number" || !Number.isFinite(delay) || delay <= 0) {
    return null
  }
  return Math.floor(delay)
}

export function createCapacityRetryState(
  schedule: readonly number[] = CAPACITY_RETRY_BACKOFF_SECONDS,
): CapacityRetryState {
  const firstDelay = getCapacityRetryDelaySeconds(0, schedule)
  return {
    autoRetriesUsed: 0,
    maxAutoRetries: schedule.length,
    secondsRemaining: firstDelay,
    paused: false,
    retrying: false,
  }
}

export function isAutoRetryExhausted(state: CapacityRetryState): boolean {
  return (
    state.autoRetriesUsed >= state.maxAutoRetries ||
    state.secondsRemaining === null
  )
}

/**
 * Advances the auto-retry countdown by 1 second. When the countdown reaches 0,
 * transitions into `retrying: true` and signals `shouldRetryNow: true`.
 */
export function tickCapacityRetryState(state: CapacityRetryState): {
  nextState: CapacityRetryState
  shouldRetryNow: boolean
} {
  if (state.paused || state.retrying || state.secondsRemaining === null) {
    return { nextState: state, shouldRetryNow: false }
  }
  if (state.secondsRemaining <= 1) {
    return {
      nextState: {
        ...state,
        secondsRemaining: 0,
        retrying: true,
      },
      shouldRetryNow: true,
    }
  }
  return {
    nextState: {
      ...state,
      secondsRemaining: state.secondsRemaining - 1,
    },
    shouldRetryNow: false,
  }
}

/**
 * Toggles pause/resume for automatic retries. No-op once auto-retries are
 * exhausted so the UI never enters a contradictory paused+exhausted state.
 */
export function toggleCapacityRetryPaused(
  state: CapacityRetryState,
): CapacityRetryState {
  if (isAutoRetryExhausted(state)) {
    return { ...state, paused: false }
  }
  return {
    ...state,
    paused: !state.paused,
  }
}

export function startManualCapacityRetry(
  state: CapacityRetryState,
): CapacityRetryState {
  if (state.retrying) return state
  return {
    ...state,
    retrying: true,
  }
}

/**
 * Updates retry state after a retry attempt still encounters `capacity_reached`.
 * - Automatic retries advance along the backoff schedule until capped.
 * - Manual retries do not consume an automatic retry slot; if automatic retries
 *   remain, the current step's countdown resets cleanly.
 */
export function recordCapacityRetryFailed(
  state: CapacityRetryState,
  kind: "auto" | "manual",
  schedule: readonly number[] = CAPACITY_RETRY_BACKOFF_SECONDS,
): CapacityRetryState {
  if (kind === "auto") {
    const nextUsed = Math.min(state.maxAutoRetries, state.autoRetriesUsed + 1)
    const nextDelay = getCapacityRetryDelaySeconds(nextUsed, schedule)
    return {
      ...state,
      autoRetriesUsed: nextUsed,
      secondsRemaining: nextDelay,
      paused: nextDelay === null ? false : state.paused,
      retrying: false,
    }
  }

  const resetDelay = getCapacityRetryDelaySeconds(
    state.autoRetriesUsed,
    schedule,
  )
  return {
    ...state,
    secondsRemaining: resetDelay,
    paused: resetDelay === null ? false : state.paused,
    retrying: false,
  }
}
