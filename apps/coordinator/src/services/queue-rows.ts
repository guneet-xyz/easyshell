import { and, eq, like, sql, type SQL } from "drizzle-orm"

import {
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
