// ==========================================
// In-memory capacity service.
//
// Single source of truth for the runner's live session capacity. Both the
// heartbeat loop (workers/heartbeat.ts) and the health.capacity tRPC
// procedure (router.ts) read from `getCapacity()`. Session create/end
// paths mutate the counter via the increment/decrement helpers — never by
// touching the module-level state directly.
//
// Counters reset to 0 on process restart. The boot recovery worker
// re-counts surviving session containers via `incrementSession()`.
// ==========================================

import { env } from "../env"

let sessionUsed = 0

export function incrementSession(): void {
  sessionUsed++
}

/**
 * Atomically checks and reserves one session slot against
 * `env.SESSION_MAX_CONCURRENCY`. Returns `true` if a slot was reserved
 * (caller must release it via `decrementSession()` on failure or when the
 * session ends), or `false` if the runner is already at capacity.
 */
export function tryReserveSession(): boolean {
  if (sessionUsed >= env.SESSION_MAX_CONCURRENCY) {
    return false
  }
  sessionUsed++
  return true
}

export function decrementSession(): void {
  sessionUsed = Math.max(0, sessionUsed - 1)
}

export interface CapacitySnapshot {
  session_used: number
  session_max: number
  submission_used: number
  submission_max: number
}

export function getCapacity(): CapacitySnapshot {
  return {
    session_used: sessionUsed,
    session_max: env.SESSION_MAX_CONCURRENCY,
    submission_used: 0,
    submission_max: 0,
  }
}
