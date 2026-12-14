import { and, count, eq, inArray, sql } from "drizzle-orm"

import { submissions, submissionTestcaseQueue } from "@easyshell/db/schema"

import { db } from "@/db"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Queued or running testcases one registered user may have at once. */
export const MAX_PENDING_TESTCASES = 20

/** Queued or running testcases one anonymous guest may have at once. */
export const ANONYMOUS_MAX_PENDING_TESTCASES = 5

/** Live terminal containers one registered user may have at once. */
export const MAX_ACTIVE_SESSIONS = 5

/** Live terminal containers one anonymous guest may have at once. */
export const ANONYMOUS_MAX_ACTIVE_SESSIONS = 1

/** Terminal session lifetime for registered users (60 minutes). */
export const TERMINAL_SESSION_TTL_MS = 60 * 60 * 1000

/** Terminal session lifetime for anonymous guests (10 minutes). */
export const ANONYMOUS_TERMINAL_SESSION_TTL_MS = 10 * 60 * 1000

export function getMaxPendingTestcases(isAnonymous = false): number {
  return isAnonymous ? ANONYMOUS_MAX_PENDING_TESTCASES : MAX_PENDING_TESTCASES
}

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

/**
 * Non-blocking variant of `withUserLock` backed by `pg_try_advisory_xact_lock`.
 * Returns `{ acquired: false }` immediately if another request for the same
 * `(scope, userId)` is already in progress, avoiding connection-pool exhaustion
 * under concurrent floods on long-running actions (e.g. live evaluation).
 */
export async function tryWithUserLock<T>(
  userId: string,
  scope: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  return db.transaction(async (tx) => {
    const result = await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock(hashtext(${`${scope}:${userId}`})) AS acquired`,
    )
    const rows = Array.isArray(result)
      ? result
      : ((result as { rows?: Array<Record<string, unknown>> } | null)?.rows ??
        [])
    const acquired = Boolean(
      (rows[0] as { acquired?: unknown } | undefined)?.acquired,
    )
    if (!acquired) {
      return { acquired: false as const }
    }
    const value = await fn(tx)
    return { acquired: true as const, value }
  })
}

export async function countPendingTestcases(
  userId: string,
  tx: Tx | typeof db = db,
): Promise<number> {
  return (
    await tx
      .select({ pending: count() })
      .from(submissionTestcaseQueue)
      .innerJoin(
        submissions,
        eq(submissions.id, submissionTestcaseQueue.submissionId),
      )
      .where(
        and(
          eq(submissions.userId, userId),
          inArray(submissionTestcaseQueue.status, ["pending", "running"]),
        ),
      )
  )[0]!.pending
}
