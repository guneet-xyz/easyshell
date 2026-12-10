import { and, eq, inArray, lt, sql } from "drizzle-orm"

import type { Database } from "./index"
import {
  bookmarks,
  images,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  terminalSessionLogs,
  terminalSessionRunners,
  terminalSessions,
  users,
} from "./schema"

/** Default retention window before abandoned anonymous users are purged (48h). */
export const ANONYMOUS_USER_RETENTION_MS = 48 * 60 * 60 * 1000

/** Default batch size per cleanup sweep. */
export const ANONYMOUS_CLEANUP_BATCH_SIZE = 50

export function computeAnonymousCleanupCutoff(
  now: Date = new Date(),
  retentionMs: number = ANONYMOUS_USER_RETENTION_MS,
): Date {
  return new Date(now.getTime() - retentionMs)
}

/**
 * Purges abandoned anonymous `easyshell_user` rows older than `retentionMs`
 * (default 48h) that have no active terminal sessions and no in-flight
 * submission queue items.
 *
 * Deletes child rows in non-cascading tables (`terminal_session_log`,
 * `terminal_session_runner`, `terminal_session`, `submission_testcase_queue`,
 * `submission_testcase`, `submissions`, `bookmark`, `images`) inside the same
 * transaction before removing the `easyshell_user` rows (which cascade to
 * `session`, `account`, `user_hint_reveal`, and `user_daily_activity`).
 */
export async function purgeAbandonedAnonymousUsers(
  db: Pick<Database, "select" | "transaction">,
  options?: {
    now?: Date
    retentionMs?: number
    batchSize?: number
  },
): Promise<{ purgedIds: string[] }> {
  const now = options?.now ?? new Date()
  const cutoff = computeAnonymousCleanupCutoff(now, options?.retentionMs)
  const batchSize = options?.batchSize ?? ANONYMOUS_CLEANUP_BATCH_SIZE

  const candidates = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.isAnonymous, true),
        lt(users.joinedAt, cutoff),
        sql`NOT EXISTS (
          SELECT 1 FROM ${terminalSessions}
          WHERE ${terminalSessions.userId} = ${users.id}
            AND ${terminalSessions.deletedAt} IS NULL
            AND ${terminalSessions.expiresAt} > ${now.toISOString()}::timestamptz
        )`,
        sql`NOT EXISTS (
          SELECT 1 FROM ${submissions}
          INNER JOIN ${submissionTestcaseQueue}
            ON ${submissionTestcaseQueue.submissionId} = ${submissions.id}
          WHERE ${submissions.userId} = ${users.id}
            AND ${submissionTestcaseQueue.status} IN ('pending', 'running')
        )`,
      ),
    )
    .limit(batchSize)

  if (candidates.length === 0) {
    return { purgedIds: [] }
  }

  const userIds = candidates.map((u) => u.id)

  const purgedIds = await db.transaction(async (tx) => {
    const userTerminalSessions = await tx
      .select({ id: terminalSessions.id })
      .from(terminalSessions)
      .where(inArray(terminalSessions.userId, userIds))
    const sessionIds = userTerminalSessions.map((s) => s.id)
    if (sessionIds.length > 0) {
      await tx
        .delete(terminalSessionLogs)
        .where(inArray(terminalSessionLogs.sessionId, sessionIds))
      await tx
        .delete(terminalSessionRunners)
        .where(inArray(terminalSessionRunners.terminalSessionId, sessionIds))
      await tx
        .delete(terminalSessions)
        .where(inArray(terminalSessions.id, sessionIds))
    }

    const userSubmissions = await tx
      .select({ id: submissions.id })
      .from(submissions)
      .where(inArray(submissions.userId, userIds))
    const submissionIds = userSubmissions.map((s) => s.id)
    if (submissionIds.length > 0) {
      await tx
        .delete(submissionTestcaseQueue)
        .where(inArray(submissionTestcaseQueue.submissionId, submissionIds))
      await tx
        .delete(submissionTestcases)
        .where(inArray(submissionTestcases.submissionId, submissionIds))
      await tx.delete(submissions).where(inArray(submissions.id, submissionIds))
    }

    await tx.delete(bookmarks).where(inArray(bookmarks.userId, userIds))
    await tx.delete(images).where(inArray(images.uploadedBy, userIds))

    const deleted = await tx
      .delete(users)
      .where(and(inArray(users.id, userIds), eq(users.isAnonymous, true)))
      .returning({ id: users.id })

    return deleted.map((row) => row.id)
  })

  return { purgedIds }
}
