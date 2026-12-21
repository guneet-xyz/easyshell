// ==========================================
// dispatcher.ts — Picks a runner, decrypts its secret, builds a typed
// runner client, calls jobs.accept, and reconciles the outcome with the
// `execution_job` row.
//
// Flow per dispatch(jobId):
//   1. Load the execution_job row.
//   2. pickRunner(mode) — returns the runner with most spare capacity.
//      If null → mark job failed, revert the queue row to pending.
//   3. Decrypt the runner's secret, build a tRPC client.
//   4. Call runner.jobs.accept.
//   5. On accepted   → UPDATE execution_job SET runnerId, status=accepted.
//      On duplicate  → idempotent ACK (treat like accepted, no revert).
//      On at_capacity → revert queue row (so another tick picks again).
//      On thrown err → revert queue row, mark job failed.
//
// This is invoked from the queue-poller's processClaimedItem AFTER the
// execution_job row is inserted with the sentinel runnerId="unassigned".
// ==========================================

import { and, eq, sql } from "drizzle-orm"

import { executionJobs, submissionTestcaseQueue } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"
import {
  DEFAULT_PROBLEM_RUNTIME,
  ProblemResourceLimitsSchema,
  ProblemRuntimeSchema,
  resolveProblemResourceLimits,
} from "@easyshell/problems/schema"

import { db } from "../db"
import {
  extractTestcaseIdFromImage,
  findProblemEntryByImage,
  getSidecarForTestcase,
} from "./problems"
import {
  createRunnerClientFromCreds,
  type AcceptJobInput,
} from "./runner-client"
import {
  ackRunnerMemoryReservation,
  estimateRuntimeMemoryMb,
  releaseRunnerMemory,
  reserveRunnerMemory,
  runnerHasSnapshotFor,
} from "./runner-memory-state"
import { pickRunner } from "./runner-picker"
import { stripPostgresNulBytes } from "./sanitize-pg"
import { decryptSecret } from "./secret"

const log = createLogger("coordinator:dispatcher")

// ─── helpers ───────────────────────────────────────────────────────────────

async function revertQueueRow(
  submissionId: number,
  testcaseId: number,
  reason: string,
): Promise<void> {
  await db
    .update(submissionTestcaseQueue)
    .set({
      status: "pending",
      claimedAt: null,
      claimedBy: null,
      lastError: stripPostgresNulBytes(reason),
      // Roll back the optimistic attempts++ done by the queue-poller.
      attempts: sql`GREATEST(${submissionTestcaseQueue.attempts} - 1, 0)`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(submissionTestcaseQueue.submissionId, submissionId),
        eq(submissionTestcaseQueue.testcaseId, testcaseId),
      ),
    )
}

async function markJobFailed(jobId: string, message: string): Promise<void> {
  await db
    .update(executionJobs)
    .set({
      status: "failed",
      errorMessage: stripPostgresNulBytes(message),
      finishedAt: new Date(),
    })
    .where(eq(executionJobs.id, jobId))
}

// ─── entrypoint ────────────────────────────────────────────────────────────

/**
 * Dispatch a freshly-inserted `execution_job` to its runner.
 *
 * NEVER THROWS. All errors are reconciled internally (mark job failed,
 * revert the queue row to `pending`) so the queue-poller can safely
 * `await dispatch(...)` without risk of double-reverting.
 *
 * Resolves true when a runner accepted the job, false otherwise.
 */
export async function dispatch(jobId: string): Promise<boolean> {
  try {
    return await dispatchInner(jobId)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    log.error({ job_id: jobId, error: msg }, "dispatch.unhandled")
    try {
      await markJobFailed(jobId, msg)
    } catch (markErr: unknown) {
      log.error(
        {
          job_id: jobId,
          error: markErr instanceof Error ? markErr.message : String(markErr),
        },
        "dispatch.markFailed-failed",
      )
    }
    return false
  }
}

async function dispatchInner(jobId: string): Promise<boolean> {
  const row = await db
    .select()
    .from(executionJobs)
    .where(eq(executionJobs.id, jobId))
    .limit(1)
  const job = row[0]
  if (!job) {
    log.warn({ job_id: jobId }, "dispatch.job-not-found")
    return false
  }

  // queue-poller stashes submission input, runtime, and resource_limits in
  // execution_job.result. Older in-flight rows may carry only `input`.
  const jobMeta =
    job.result && typeof job.result === "object"
      ? (job.result as Record<string, unknown>)
      : undefined
  const payload =
    jobMeta && typeof jobMeta.input === "string" ? jobMeta.input : undefined
  const parsedRuntime = ProblemRuntimeSchema.safeParse(jobMeta?.runtime)
  const runtime = parsedRuntime.success
    ? parsedRuntime.data
    : DEFAULT_PROBLEM_RUNTIME
  const parsedLimits = ProblemResourceLimitsSchema.safeParse(
    jobMeta?.resource_limits,
  )
  const resolvedLimits = resolveProblemResourceLimits(
    parsedLimits.success ? parsedLimits.data : undefined,
    job.mode,
  )

  const problemEntry =
    job.mode === "submission" ? await findProblemEntryByImage(job.image) : null
  const verifyScript = problemEntry?.verify_script
  const testcaseId = job.testcaseId ?? extractTestcaseIdFromImage(job.image)
  const sidecar = getSidecarForTestcase(problemEntry, testcaseId)
  const sidecarMemoryMb = sidecar?.memory_mb ?? 0

  const runner =
    sidecarMemoryMb > 0
      ? await pickRunner(
          job.mode,
          runtime,
          resolvedLimits.memory_mb,
          sidecarMemoryMb,
        )
      : await pickRunner(job.mode, runtime, resolvedLimits.memory_mb)
  if (!runner) {
    const reason = `no runner available for runtime "${runtime}"`
    if (job.submissionId != null && job.testcaseId != null) {
      await revertQueueRow(job.submissionId, job.testcaseId, reason)
    }
    await markJobFailed(jobId, reason)
    log.warn({ job_id: jobId, mode: job.mode, runtime }, "dispatch.no-runner")
    return false
  }

  // Reserve the runner's exact estimated memory footprint immediately upon
  // selection so concurrent dispatches in the same 5s heartbeat window deduct
  // this workload's RAM footprint without double-booking.
  const reservedMemoryMb =
    estimateRuntimeMemoryMb(runtime, resolvedLimits.memory_mb, {
      snapshotEnabled: runnerHasSnapshotFor(runner.id, runtime),
    }) + sidecarMemoryMb
  reserveRunnerMemory(runner.id, jobId, reservedMemoryMb)

  let secret: string
  try {
    secret = decryptSecret(runner.secretCiphertext, runner.secretNonce)
  } catch (err: unknown) {
    releaseRunnerMemory(runner.id, jobId)
    const msg = err instanceof Error ? err.message : String(err)
    if (job.submissionId != null && job.testcaseId != null) {
      await revertQueueRow(job.submissionId, job.testcaseId, `decrypt: ${msg}`)
    }
    await markJobFailed(jobId, `decrypt runner secret: ${msg}`)
    log.error(
      { job_id: jobId, runner_id: runner.id, error: msg },
      "dispatch.decrypt-failed",
    )
    return false
  }

  const client = createRunnerClientFromCreds(
    runner.publicUrl,
    secret,
    runner.id,
  )

  const acceptInput: AcceptJobInput = {
    job_id: job.id,
    container_name: job.containerName,
    mode: job.mode,
    image: job.image,
    input: job.mode === "submission" ? payload : undefined,
    ...(verifyScript !== undefined ? { verify_script: verifyScript } : {}),
    ...(sidecar !== undefined ? { sidecar } : {}),
    runtime,
    resource_limits: {
      memory: `${resolvedLimits.memory_mb}m`,
      memory_mb: resolvedLimits.memory_mb,
      cpus: String(resolvedLimits.cpus),
      network_mode: resolvedLimits.network_mode,
      timeout_ms: resolvedLimits.timeout_ms,
      ...(resolvedLimits.extra_disks !== undefined
        ? { extra_disks: resolvedLimits.extra_disks }
        : {}),
      ...(resolvedLimits.rootfs_size_mb !== undefined
        ? { rootfs_size_mb: resolvedLimits.rootfs_size_mb }
        : {}),
    },
  }

  try {
    const result = await client.jobs.accept.mutate(acceptInput)

    if (result.status === "duplicate") {
      // Runner already accepted this job earlier and did not spawn a second
      // workload — release the newly created reservation immediately.
      releaseRunnerMemory(runner.id, jobId)
      await db
        .update(executionJobs)
        .set({
          runnerId: runner.id,
          status: "accepted",
          acceptedAt: new Date(),
        })
        .where(eq(executionJobs.id, jobId))
      log.info(
        { job_id: jobId, runner_id: runner.id },
        "dispatch.duplicate-ack",
      )
      return true
    }

    if (result.status === "at_capacity") {
      releaseRunnerMemory(runner.id, jobId)
      if (job.submissionId != null && job.testcaseId != null) {
        await revertQueueRow(
          job.submissionId,
          job.testcaseId,
          "runner at capacity",
        )
      }
      await markJobFailed(jobId, "runner at capacity")
      log.warn({ job_id: jobId, runner_id: runner.id }, "dispatch.at-capacity")
      return false
    }

    ackRunnerMemoryReservation(runner.id, jobId)

    await db
      .update(executionJobs)
      .set({
        runnerId: runner.id,
        status: "accepted",
        acceptedAt: new Date(),
      })
      .where(eq(executionJobs.id, jobId))
    log.info({ job_id: jobId, runner_id: runner.id }, "dispatch.accepted")
    return true
  } catch (err: unknown) {
    releaseRunnerMemory(runner.id, jobId)
    const msg = err instanceof Error ? err.message : String(err)
    if (job.submissionId != null && job.testcaseId != null) {
      await revertQueueRow(job.submissionId, job.testcaseId, msg)
    }
    await markJobFailed(jobId, msg)
    log.error(
      { job_id: jobId, runner_id: runner.id, error: msg },
      "dispatch.error",
    )
    return false
  }
}
