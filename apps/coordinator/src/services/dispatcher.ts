// ==========================================
// dispatcher.ts — Picks a runner, decrypts its secret, builds a typed
// runner client, calls jobs.accept, and reconciles the outcome with the
// `execution_job` row.
//
// Flow per dispatch(jobId):
//   1. Load the execution_job row.
//   2. pickRunner(mode) — returns the runner with most spare capacity.
//      If null → mark job failed, put the queue row back to pending.
//   3. Decrypt the runner's secret, build a tRPC client.
//   4. Call runner.jobs.accept.
//   5. On accepted   → UPDATE execution_job SET runnerId, status=accepted.
//      On duplicate  → idempotent ACK (treat like accepted, no revert).
//      On at_capacity or thrown err → mark job failed, put the queue row
//      back (so another tick picks again).
//      If saving the accept fails → keep the job: its runner has it.
//
// A dispatch can end late, after the watchdog declared its job lost and a newer
// job took the testcase over. So nothing here changes a job that has ended, or a
// queue row that another job holds.
//
// This is invoked from the queue-poller's processClaimedItem AFTER the
// execution_job row is inserted with the sentinel runnerId="unassigned".
// ==========================================

import { and, eq } from "drizzle-orm"

import { executionJobs } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"
import {
  DEFAULT_PROBLEM_RUNTIME,
  ProblemResourceLimitsSchema,
  ProblemRuntimeSchema,
  resolveProblemResourceLimits,
} from "@easyshell/problems/schema"
import { sleep } from "@easyshell/utils"

import { db } from "../db"
import { errorText } from "./db-error"
import { UNASSIGNED_RUNNER_ID } from "./jobs"
import {
  extractTestcaseIdFromImage,
  findProblemEntryByImage,
  getSidecarForTestcase,
} from "./problems"
import { releaseQueueRow } from "./queue-rows"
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
import { sanitizeTextForPostgres } from "./sanitize-pg"
import { decryptSecret } from "./secret"

const log = createLogger("coordinator:dispatcher")

const SAVE_ACCEPTED_ATTEMPTS = 3
const SAVE_ACCEPTED_DELAY_MS = 1_000

// ─── helpers ───────────────────────────────────────────────────────────────

/**
 * Ends a job that no runner took on, and puts its queue row back. `runnerId` is
 * the runner that was asked, if any: it may have the job even though its answer
 * was lost, and its late report is then acknowledged instead of refused.
 */
async function failDispatch(
  jobId: string,
  reason: string,
  runnerId?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const job = await tx
      .update(executionJobs)
      .set({
        status: "failed",
        errorMessage: sanitizeTextForPostgres(reason),
        finishedAt: new Date(),
        ...(runnerId !== undefined ? { runnerId } : {}),
      })
      .where(isStillDispatched(jobId))
      .returning({
        submissionId: executionJobs.submissionId,
        testcaseId: executionJobs.testcaseId,
      })
      .then((rows) => rows[0])
    if (job?.submissionId == null || job.testcaseId == null) return

    await releaseQueueRow(
      tx,
      { jobId, submissionId: job.submissionId, testcaseId: job.testcaseId },
      reason,
    )
  })
}

function isStillDispatched(jobId: string) {
  return and(
    eq(executionJobs.id, jobId),
    eq(executionJobs.status, "dispatched"),
  )
}

/**
 * Records which runner accepted the job. A job that ended in the meantime stays
 * ended, but still gets its runner, so that its late report is acknowledged.
 */
async function recordAccepted(jobId: string, runnerId: string): Promise<void> {
  const accepted = await db
    .update(executionJobs)
    .set({ runnerId, status: "accepted", acceptedAt: new Date() })
    .where(isStillDispatched(jobId))
    .returning({ id: executionJobs.id })
  if (accepted.length > 0) return

  const late = await db
    .update(executionJobs)
    .set({ runnerId })
    .where(
      and(
        eq(executionJobs.id, jobId),
        eq(executionJobs.runnerId, UNASSIGNED_RUNNER_ID),
      ),
    )
    .returning({ id: executionJobs.id })
  if (late.length > 0) {
    log.warn(
      { job_id: jobId, runner_id: runnerId },
      "dispatch.accepted-too-late",
    )
  }
}

/**
 * Like `recordAccepted`, but tries again if the database can't be reached, and
 * never throws. The runner has the job and may already have been recorded, so
 * the testcase must not be queued again from here. If nothing was saved, the
 * watchdog finds the job without a runner and does that.
 */
async function saveAccepted(jobId: string, runnerId: string): Promise<void> {
  for (let attempt = 1; attempt <= SAVE_ACCEPTED_ATTEMPTS; attempt++) {
    try {
      return await recordAccepted(jobId, runnerId)
    } catch (err: unknown) {
      log.error(
        {
          job_id: jobId,
          runner_id: runnerId,
          attempt,
          error: errorText(err),
        },
        "dispatch.save-accepted-failed",
      )
      if (attempt < SAVE_ACCEPTED_ATTEMPTS) await sleep(SAVE_ACCEPTED_DELAY_MS)
    }
  }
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
    const msg = errorText(err)
    log.error({ job_id: jobId, error: msg }, "dispatch.unhandled")
    try {
      await failDispatch(jobId, msg)
    } catch (markErr: unknown) {
      log.error(
        {
          job_id: jobId,
          error: errorText(markErr),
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
    await failDispatch(jobId, reason)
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
    const msg = errorText(err)
    await failDispatch(jobId, `decrypt runner secret: ${msg}`)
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

  let result: Awaited<ReturnType<typeof client.jobs.accept.mutate>>
  try {
    result = await client.jobs.accept.mutate(acceptInput)
  } catch (err: unknown) {
    releaseRunnerMemory(runner.id, jobId)
    const msg = errorText(err)
    await failDispatch(jobId, msg, runner.id)
    log.error(
      { job_id: jobId, runner_id: runner.id, error: msg },
      "dispatch.error",
    )
    return false
  }

  if (result.status === "at_capacity") {
    releaseRunnerMemory(runner.id, jobId)
    await failDispatch(jobId, "runner at capacity")
    log.warn({ job_id: jobId, runner_id: runner.id }, "dispatch.at-capacity")
    return false
  }

  if (result.status === "duplicate") {
    // Runner already accepted this job earlier and did not spawn a second
    // workload — release the newly created reservation immediately.
    releaseRunnerMemory(runner.id, jobId)
  } else {
    ackRunnerMemoryReservation(runner.id, jobId)
  }
  await saveAccepted(jobId, runner.id)
  log.info(
    { job_id: jobId, runner_id: runner.id },
    result.status === "duplicate"
      ? "dispatch.duplicate-ack"
      : "dispatch.accepted",
  )
  return true
}
