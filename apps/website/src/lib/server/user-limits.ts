import { sql } from "drizzle-orm"

import { db } from "@/db"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Live terminal containers one registered user may have at once. */
export const MAX_ACTIVE_SESSIONS = 5

/** Live terminal containers one anonymous guest may have at once. */
export const ANONYMOUS_MAX_ACTIVE_SESSIONS = 1

/** Terminal session lifetime for registered users (60 minutes). */
export const TERMINAL_SESSION_TTL_MS = 60 * 60 * 1000

/** Terminal session lifetime for anonymous guests (10 minutes). */
export const ANONYMOUS_TERMINAL_SESSION_TTL_MS = 10 * 60 * 1000

export function getMaxActiveSessions(isAnonymous = false): number {
  return isAnonymous ? ANONYMOUS_MAX_ACTIVE_SESSIONS : MAX_ACTIVE_SESSIONS
}

export function getTerminalSessionTtlMs(isAnonymous = false): number {
  return isAnonymous
    ? ANONYMOUS_TERMINAL_SESSION_TTL_MS
    : TERMINAL_SESSION_TTL_MS
}

/**
 * Runs `fn` in a transaction holding a per-user advisory lock, so a
 * count-then-insert limit holds when the same user sends requests in parallel.
 */
export async function withUserLock<T>(
  userId: string,
  scope: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${scope}:${userId}`}))`,
    )
    return fn(tx)
  })
}
