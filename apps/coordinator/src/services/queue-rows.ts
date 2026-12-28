import {
  and,
  eq,
  exists,
  gte,
  inArray,
  like,
  lt,
  not,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm"

import {
  executionJobs,
  queueItemStatus,
  submissionTestcaseQueue,
  submissionTestcases,
} from "@easyshell/db/schema"

import type { db } from "../db"
import { env } from "../env"
import { sanitizeTextForPostgres } from "./sanitize-pg"

const SYNTHETIC_MAX_ATTEMPTS_STDERR_PREFIX =
  "coordinator: max attempts exceeded"

type DbExecutor = Pick<typeof db, "select" | "insert" | "update">

export type QueueRowClaim = {
  jobId: string
  submissionId: number
  testcaseId: number
}

/**
 * Matches the queue row only while this job still holds it. Anything that ends
 * a job can run late, after the row was requeued and even finished by a newer
 * job, and must leave the row alone then.
 */
export function heldBy(claim: QueueRowClaim): SQL | undefined {
  return and(
    eq(submissionTestcaseQueue.submissionId, claim.submissionId),
    eq(submissionTestcaseQueue.testcaseId, claim.testcaseId),
    eq(submissionTestcaseQueue.status, "running"),
    eq(submissionTestcaseQueue.claimedBy, claim.jobId),
  )
}

/** Matches a result the coordinator wrote itself after the last attempt. */
export function isSyntheticFailure(): SQL | undefined {
  return and(
    eq(submissionTestcases.exitCode, -1),
    eq(submissionTestcases.passed, false),
    like(
      submissionTestcases.stderr,
      `${SYNTHETIC_MAX_ATTEMPTS_STDERR_PREFIX}%`,
    ),
  )
}

/**
 * Puts the job's queue row back to `pending` and gives the attempt back,
 * because the learner's script never ran.
 */
export async function releaseQueueRow(
  exec: DbExecutor,
  claim: QueueRowClaim,
  reason: string,
): Promise<void> {
  await exec
    .update(submissionTestcaseQueue)
    .set({
      status: "pending",
      claimedAt: null,
      claimedBy: null,
      lastError: sanitizeTextForPostgres(reason),
      attempts: sql`GREATEST(${submissionTestcaseQueue.attempts} - 1, 0)`,
      updatedAt: new Date(),
    })
    .where(heldBy(claim))
}

/**
 * Handles a failed attempt: puts the job's queue row back to `pending`, or
 * after the last attempt fails it with a synthetic result the learner can see.
 * A real result is never replaced or hidden. Run it in the transaction that
 * ends the job, so the row can't be left without a job working on it.
 */
export async function requeueOrFailQueueRow(
  exec: DbExecutor,
  claim: QueueRowClaim,
  reason: string,
): Promise<{
  outcome: "requeued" | "failed" | "finished" | "not-held"
  attempts: number
}> {
  const row = await exec
    .select({ attempts: submissionTestcaseQueue.attempts })
    .from(submissionTestcaseQueue)
    .where(heldBy(claim))
    .limit(1)
    .for("update")
    .then((rows) => rows[0])
  if (!row) return { outcome: "not-held", attempts: 0 }

  const { attempts } = row
  const lastError = sanitizeTextForPostgres(reason)

  if (attempts < env.MAX_ATTEMPTS) {
    await exec
      .update(submissionTestcaseQueue)
      .set({
        status: "pending",
        claimedAt: null,
        claimedBy: null,
        lastError,
        updatedAt: new Date(),
      })
      .where(heldBy(claim))
    return { outcome: "requeued", attempts }
  }

  const now = new Date()
  const synthetic = {
    stdout: "",
    stderr: `${SYNTHETIC_MAX_ATTEMPTS_STDERR_PREFIX} (${attempts}): ${lastError}`,
    exitCode: -1,
    startedAt: now,
    finishedAt: now,
    passed: false,
  }
  const written = await exec
    .insert(submissionTestcases)
    .values({
      submissionId: claim.submissionId,
      testcaseId: claim.testcaseId,
      ...synthetic,
    })
    .onConflictDoUpdate({
      target: [
        submissionTestcases.submissionId,
        submissionTestcases.testcaseId,
      ],
      set: synthetic,
      setWhere: isSyntheticFailure(),
    })
    .returning({ submissionId: submissionTestcases.submissionId })

  // Nothing written means a real result is already stored, so show that.
  const outcome = written.length > 0 ? "failed" : "finished"
  await exec
    .update(submissionTestcaseQueue)
    .set({ status: outcome, lastError, updatedAt: now })
    .where(heldBy(claim))
  return { outcome, attempts }
}

/**
 * Puts back rows that are `running` although no job is working on them: the job
 * doesn't exist, or it ended without updating the row. Coordinators up to v0.26.1
 * leave these behind when they stop at the wrong moment. `before` gives one that
 * is still running time to finish what it is doing.
 *
 * The attempt is given back, because a missing job never ran. If the row has a
 * real result after all, that is shown instead.
 */
export async function releaseAbandonedQueueRows(
  exec: DbExecutor,
  before: Date,
): Promise<Array<{ submissionId: number; testcaseId: number }>> {
  const hasResult = exists(
    exec
      .select({ one: sql`1` })
      .from(submissionTestcases)
      .where(
        and(
          eq(
            submissionTestcases.submissionId,
            submissionTestcaseQueue.submissionId,
          ),
          eq(
            submissionTestcases.testcaseId,
            submissionTestcaseQueue.testcaseId,
          ),
          not(isSyntheticFailure()!),
        ),
      ),
  )
  const jobInCharge = exec
    .select({ one: sql`1` })
    .from(executionJobs)
    .where(
      and(
        eq(executionJobs.id, submissionTestcaseQueue.claimedBy),
        or(
          // The watchdog takes care of these.
          inArray(executionJobs.status, [
            "dispatched",
            "accepted",
            "running",
            "lost",
          ]),
          gte(executionJobs.finishedAt, before),
        ),
      ),
    )

  return exec
    .update(submissionTestcaseQueue)
    .set({
      status: sql`case when ${hasResult} then 'finished' else 'pending' end::${sql.raw(queueItemStatus.enumName)}`,
      attempts: sql`GREATEST(${submissionTestcaseQueue.attempts} - 1, 0)`,
      claimedAt: null,
      claimedBy: null,
      lastError: "coordinator stopped before the job started",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(submissionTestcaseQueue.status, "running"),
        lt(
          sql`coalesce(${submissionTestcaseQueue.claimedAt}, ${submissionTestcaseQueue.updatedAt})`,
          sql`${before.toISOString()}::timestamptz`,
        ),
        notExists(jobInCharge),
      ),
    )
    .returning({
      submissionId: submissionTestcaseQueue.submissionId,
      testcaseId: submissionTestcaseQueue.testcaseId,
    })
}
