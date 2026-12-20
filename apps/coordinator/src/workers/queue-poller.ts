import crypto from "node:crypto"
import { and, asc, eq, sql } from "drizzle-orm"

import { submissions, submissionTestcaseQueue } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"
import { problemImageName } from "@easyshell/problems/image"
import type {
  ProblemResourceLimits,
  ProblemRuntime,
} from "@easyshell/problems/schema"
import { sleep } from "@easyshell/utils"

import { db } from "../db"
import { env } from "../env"
import { dispatch } from "../services/dispatcher"
import { generateContainerName } from "../services/job-name"
import { insertExecutionJob, UNASSIGNED_RUNNER_ID } from "../services/jobs"
import { getProblemInfo, getProblemSlugFromId } from "../services/problems"

const log = createLogger("coordinator:queue-poller")

export type ClaimedQueueItem = {
  jobId: string
  containerName: string
  submissionId: number
  testcaseId: number
  input: string
  image: string
  runtime?: ProblemRuntime
  resourceLimits?: ProblemResourceLimits
}

/**
 * Atomically claims the next `pending` queue row.
 *
 * Ports the CTE-based SELECT-then-UPDATE pattern from
 * `apps/submission-manager/index.ts:17-50`, extended for the new audit
 * columns added in T2: `attempts++`, `claimed_at`, `claimed_by`,
 * `updated_at`.
 *
 * Returns `null` when no `pending` row exists. On success returns the
 * details needed to dispatch a job to a runner (T14 will wire the real
 * dispatch — for now we only insert an `execution_job` row with a
 * placeholder `runner_id`).
 */
export function buildClaimNextQueueItemQuery(
  database: Pick<typeof db, "$with" | "select" | "with">,
  params: { jobId: string; now: Date },
) {
  // CTE: pick a single unlocked `pending` row (LIMIT 1 FOR UPDATE SKIP LOCKED)
  // and atomically flip it to `running` in the same statement with a `pending`
  // guard on the outer UPDATE so overlapping Coordinator instances during a
  // rolling cutover can never double-claim the same testcase.
  const item = database.$with("item").as(
    database
      .select({
        submissionId: submissionTestcaseQueue.submissionId,
        testcaseId: submissionTestcaseQueue.testcaseId,
      })
      .from(submissionTestcaseQueue)
      .where(eq(submissionTestcaseQueue.status, "pending"))
      // Least recently touched first: a row put back after a failed dispatch
      // goes behind the others instead of being reclaimed immediately.
      .orderBy(asc(submissionTestcaseQueue.updatedAt))
      .limit(1)
      .for("update", { skipLocked: true }),
  )

  return database
    .with(item)
    .update(submissionTestcaseQueue)
    .set({
      status: "running",
      attempts: sql`${submissionTestcaseQueue.attempts} + 1`,
      claimedAt: params.now,
      claimedBy: params.jobId,
      updatedAt: params.now,
    })
    .where(
      and(
        eq(submissionTestcaseQueue.status, "pending"),
        eq(
          submissionTestcaseQueue.submissionId,
          sql`(select ${item.submissionId} from ${item})`,
        ),
        eq(
          submissionTestcaseQueue.testcaseId,
          sql`(select ${item.testcaseId} from ${item})`,
        ),
      ),
    )
    .returning({
      submissionId: submissionTestcaseQueue.submissionId,
      testcaseId: submissionTestcaseQueue.testcaseId,
      attempts: submissionTestcaseQueue.attempts,
    })
}

export async function claimNextQueueItem(): Promise<ClaimedQueueItem | null> {
  const jobId = crypto.randomUUID()
  const containerName = generateContainerName()
  const now = new Date()

  const updated = (await buildClaimNextQueueItemQuery(db, { jobId, now }))[0]

  if (!updated) return null

  try {
    return await resolveClaim(jobId, containerName, updated)
  } catch (err: unknown) {
    // Never leave the row `running` with no job, where no sweeper finds it.
    // A missing submission or problem is permanent: fail the row. Anything
    // else (e.g. a dropped database connection) puts it back in the queue.
    const message = err instanceof Error ? err.message : String(err)
    if (!/not found/i.test(message)) {
      await revertQueueItem(updated.submissionId, updated.testcaseId, message)
      throw err
    }
    await db
      .update(submissionTestcaseQueue)
      .set({
        status: "failed",
        lastError: message,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(submissionTestcaseQueue.submissionId, updated.submissionId),
          eq(submissionTestcaseQueue.testcaseId, updated.testcaseId),
        ),
      )
    throw err
  }
}

async function resolveClaim(
  jobId: string,
  containerName: string,
  updated: { submissionId: number; testcaseId: number },
): Promise<ClaimedQueueItem> {
  const submission = (
    await db
      .select({
        input: submissions.input,
        problemId: submissions.problemId,
      })
      .from(submissions)
      .where(eq(submissions.id, updated.submissionId))
      .limit(1)
  )[0]

  if (!submission) {
    throw new Error(`Submission ${updated.submissionId} not found`)
  }

  const problemSlug = await getProblemSlugFromId(submission.problemId)
  const problemInfo = await getProblemInfo(problemSlug)
  const image = problemImageName(problemSlug, updated.testcaseId)

  return {
    jobId,
    containerName,
    submissionId: updated.submissionId,
    testcaseId: updated.testcaseId,
    input: submission.input,
    image,
    runtime: problemInfo.runtime,
    resourceLimits: problemInfo.resource_limits,
  }
}

/**
 * Reverts a claimed queue row back to `pending` so another poller can pick
 * it up. Called when post-claim processing (job insert / dispatch) throws.
 *
 * Also rolls back the `attempts` counter that `claimNextQueueItem`
 * incremented — clamped at 0 via `GREATEST(...)` — and records the
 * triggering error in `last_error`.
 */
export async function revertQueueItem(
  submissionId: number,
  testcaseId: number,
  errorMessage: string,
): Promise<void> {
  await db
    .update(submissionTestcaseQueue)
    .set({
      status: "pending",
      lastError: errorMessage,
      updatedAt: new Date(),
      claimedAt: null,
      claimedBy: null,
      attempts: sql`GREATEST(${submissionTestcaseQueue.attempts} - 1, 0)`,
    })
    .where(
      and(
        eq(submissionTestcaseQueue.submissionId, submissionId),
        eq(submissionTestcaseQueue.testcaseId, testcaseId),
      ),
    )
}

/**
 * Records an `execution_job` row for the claimed item and logs success.
 *
 * The `runner_id` column is set to the sentinel `"unassigned"` (a
 * deregistered runner row, see migration 0005); the
 * dispatcher updates it to the real runner id once `runner.jobs.accept`
 * succeeds. `execution_job.runner_id` is `varchar(64) NOT NULL` with a
 * FK to `runner.id`, so the sentinel keeps the column non-null without
 * forcing a schema change.
 *
 * The submission script is stashed in `execution_job.result.input` for
 * the dispatcher to read back — see `services/jobs.ts` for the
 * rationale.
 *
 * On failure we revert the queue row so another poller (or the same one
 * on its next tick) can try again.
 */
export async function processClaimedItem(
  item: ClaimedQueueItem,
): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      await insertExecutionJob(tx, {
        id: item.jobId,
        containerName: item.containerName,
        runnerId: UNASSIGNED_RUNNER_ID,
        mode: "submission",
        image: item.image,
        submissionId: item.submissionId,
        testcaseId: item.testcaseId,
        attempt: 1,
        result: {
          input: item.input,
          ...(item.runtime ? { runtime: item.runtime } : {}),
          ...(item.resourceLimits
            ? { resource_limits: item.resourceLimits }
            : {}),
        },
      })
    })

    log.info(
      {
        job_id: item.jobId,
        submission_id: item.submissionId,
        testcase_id: item.testcaseId,
        image: item.image,
        container_name: item.containerName,
      },
      "queue.claim.success",
    )

    return await dispatch(item.jobId)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    log.error(
      {
        submission_id: item.submissionId,
        testcase_id: item.testcaseId,
        job_id: item.jobId,
        error: message,
      },
      "queue.claim.process-failed",
    )
    await revertQueueItem(item.submissionId, item.testcaseId, message)
    return false
  }
}

const RETRY_DELAY_MIN_MS = 1000
const RETRY_DELAY_MAX_MS = 5000

/** Default upper bound on concurrent in-flight `processClaimedItem` dispatches. */
export const DEFAULT_MAX_IN_FLIGHT_DISPATCHES = 16

export type QueuePollerOptions = {
  /** Override `env.MAX_IN_FLIGHT_DISPATCHES` (clamped to >= 1). */
  maxInFlight?: number
  /** Abort signal to stop claiming new work and drain in-flight dispatches. */
  signal?: AbortSignal
}

/**
 * Pause before the next claim after `failures` consecutive items were not
 * accepted (no runner, runner at capacity, insert or dispatch error). Those
 * rows go straight back to `pending`, so without a pause the poller would
 * reclaim them in a tight loop.
 */
export function retryDelayMs(failures: number): number {
  if (failures <= 0) return 0
  return Math.min(RETRY_DELAY_MAX_MS, RETRY_DELAY_MIN_MS * 2 ** (failures - 1))
}

async function sleepOrAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) {
    await sleep(ms)
    return
  }
  if (signal.aborted) return
  let onAbort: (() => void) | undefined
  try {
    await Promise.race([
      sleep(ms),
      new Promise<void>((resolve) => {
        onAbort = () => resolve()
        signal.addEventListener("abort", onAbort, { once: true })
      }),
    ])
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort)
  }
}

async function waitForSlotOrAbort(
  inFlight: ReadonlySet<Promise<void>>,
  signal?: AbortSignal,
): Promise<void> {
  if (!signal) {
    await Promise.race(inFlight)
    return
  }
  if (signal.aborted) return
  let onAbort: (() => void) | undefined
  try {
    await Promise.race([
      ...inFlight,
      new Promise<void>((resolve) => {
        onAbort = () => resolve()
        signal.addEventListener("abort", onAbort, { once: true })
      }),
    ])
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort)
  }
}

/**
 * Main poll loop. Mirrors `submission-manager/index.ts:116-140`: claim →
 * dispatch (async, bounded by `maxInFlight`) → immediately re-poll while
 * dispatch slots remain free. Sleeps 1s when the queue was empty or the claim
 * itself threw, backs off (see `retryDelayMs`) while claimed items are not
 * being accepted, pauses claiming when `inFlight.size >= maxInFlight`, and
 * drains all in-flight dispatches before resolving when `signal` aborts.
 */
export async function startQueuePoller(
  options?: QueuePollerOptions,
): Promise<void> {
  const configuredMax =
    options?.maxInFlight ??
    env.MAX_IN_FLIGHT_DISPATCHES ??
    DEFAULT_MAX_IN_FLIGHT_DISPATCHES
  const maxInFlight = Math.max(1, configuredMax)
  const signal = options?.signal
  const inFlight = new Set<Promise<void>>()

  log.info({ max_in_flight: maxInFlight }, "queue-poller starting")
  let consecutiveFailures = 0

  while (!signal?.aborted) {
    // Pause claiming when at cap until at least one in-flight dispatch settles
    // (or shutdown is signalled).
    if (inFlight.size >= maxInFlight) {
      await waitForSlotOrAbort(inFlight, signal)
      if (signal?.aborted) break
      continue
    }

    const delay = retryDelayMs(consecutiveFailures)
    if (delay > 0) {
      await sleepOrAbort(delay, signal)
      if (signal?.aborted) break
    }

    try {
      const item = await claimNextQueueItem()
      if (!item) {
        await sleepOrAbort(1000, signal)
        continue
      }
      // Bounded concurrent dispatch: re-poll immediately while slots remain
      // free so a single slow job does not stall queue throughput.
      const task: Promise<void> = processClaimedItem(item)
        .then(
          (accepted) => {
            consecutiveFailures = accepted ? 0 : consecutiveFailures + 1
          },
          (err: unknown) => {
            consecutiveFailures++
            log.error(
              {
                error: err instanceof Error ? err.message : String(err),
                job_id: item.jobId,
              },
              "queue.poller.unexpected-error",
            )
          },
        )
        .finally(() => {
          inFlight.delete(task)
        })
      inFlight.add(task)
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      log.error({ error: message }, "queue.poller.claim-error")
      await sleepOrAbort(1000, signal)
    }
  }

  if (inFlight.size > 0) {
    log.info({ in_flight: inFlight.size }, "queue-poller draining")
    await Promise.allSettled(inFlight)
  }
  log.info("queue-poller stopped")
}
