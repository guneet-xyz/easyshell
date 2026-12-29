import { and, count, eq, lt, lte, or, sql } from "drizzle-orm"

import { DEFAULT_MAX_ATTEMPTS } from "@easyshell/db/exam-grading"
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
 * Leaves out testcases that the coordinator queued again after their last
 * attempt, as the learner didn't ask for those. A retry by the learner starts at
 * 0 attempts. An attempt is counted when it starts.
 */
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
          or(
            and(
              eq(submissionTestcaseQueue.status, "pending"),
              lt(submissionTestcaseQueue.attempts, DEFAULT_MAX_ATTEMPTS),
            ),
            and(
              eq(submissionTestcaseQueue.status, "running"),
              lte(submissionTestcaseQueue.attempts, DEFAULT_MAX_ATTEMPTS),
            ),
          ),
        ),
      )
  )[0]!.pending
}
