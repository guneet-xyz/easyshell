import crypto from "node:crypto"
import { and, asc, eq, sql } from "drizzle-orm"

import { submissions, submissionTestcaseQueue } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"
import { problemImageName } from "@easyshell/problems/image"
import { sleep } from "@easyshell/utils"

import { db } from "../db"
import { env } from "../env"
import { errorText } from "../services/db-error"
import { dispatch } from "../services/dispatcher"
import { generateContainerName } from "../services/job-name"
import { insertExecutionJob, UNASSIGNED_RUNNER_ID } from "../services/jobs"
import { getProblemInfo, getProblemSlugFromId } from "../services/problems"
import { sanitizeTextForPostgres } from "../services/sanitize-pg"

const log = createLogger("coordinator:queue-poller")

export type ClaimedQueueItem = {
  jobId: string
  submissionId: number
  testcaseId: number
}

/**
 * Atomically claims the next `pending` queue row.
 *
 * Ports the CTE-based SELECT-then-UPDATE pattern from
 * `apps/submission-manager/index.ts:17-50`, extended for the new audit
 * columns added in T2: `attempts++`, `claimed_at`, `claimed_by`,
 * `updated_at`.
 *
 * Run it in the transaction that creates the job: see `claimNextQueueItem`.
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

/**
 * Claims the next waiting testcase and creates its job. Returns `null` when
 * nothing is waiting.
 *
 * Both happen in one transaction, so a coordinator that stops at any moment
 * leaves either a row that is still `pending`, or a job the watchdog checks on.
 */
export async function claimNextQueueItem(): Promise<ClaimedQueueItem | null> {
  const jobId = crypto.randomUUID()
  let claimed: { submissionId: number; testcaseId: number } | undefined

  try {
    const item = await db.transaction(async (tx) => {
      const query = buildClaimNextQueueItemQuery(tx, { jobId, now: new Date() })
      claimed = (await query)[0]
      if (!claimed) return null
      const { submissionId, testcaseId } = claimed
      await createJob(tx, { jobId, submissionId, testcaseId })
      return { jobId, submissionId, testcaseId }
    })
    if (item) {
      log.info(
        {
          job_id: jobId,
          submission_id: item.submissionId,
          testcase_id: item.testcaseId,
        },
        "queue.claim.success",
      )
    }
    return item
  } catch (err: unknown) {
    if (claimed) {
      await setAside(claimed, errorText(err)).catch((setAsideErr: unknown) => {
        log.warn(
          { ...claimed, error: errorText(setAsideErr) },
          "queue.claim.set-aside-failed",
        )
      })
    }
    throw err
  }
}

/**
 * Handles a row whose claim was rolled back, so it doesn't stay first in line
 * and block the others. A missing submission or problem is permanent: fail the
 * row. Anything else (e.g. a dropped database connection) can be tried again.
 */
async function setAside(
  row: { submissionId: number; testcaseId: number },
  reason: string,
): Promise<void> {
  await db
    .update(submissionTestcaseQueue)
    .set({
      ...(/not found/i.test(reason) ? { status: "failed" } : {}),
      lastError: sanitizeTextForPostgres(reason),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(submissionTestcaseQueue.submissionId, row.submissionId),
        eq(submissionTestcaseQueue.testcaseId, row.testcaseId),
        eq(submissionTestcaseQueue.status, "pending"),
      ),
    )
}

/**
 * Creates the `execution_job` row for a claimed testcase.
 *
 * The `runner_id` column is set to the sentinel `"unassigned"` (a
 * deregistered runner row, see migration 0005); the
 * dispatcher updates it to the real runner id right before it calls
 * `runner.jobs.accept`. `execution_job.runner_id` is `varchar(64) NOT NULL` with a
 * FK to `runner.id`, so the sentinel keeps the column non-null without
 * forcing a schema change.
 *
 * The submission script is stashed in `execution_job.result.input` for
 * the dispatcher to read back — see `services/jobs.ts` for the
 * rationale.
 */
async function createJob(
  tx: Parameters<typeof insertExecutionJob>[0],
  { jobId, submissionId, testcaseId }: ClaimedQueueItem,
): Promise<void> {
  const submission = (
    await tx
      .select({
        input: submissions.input,
        problemId: submissions.problemId,
      })
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .limit(1)
  )[0]

  if (!submission) {
    throw new Error(`Submission ${submissionId} not found`)
  }

  const problemSlug = await getProblemSlugFromId(submission.problemId)
  const problemInfo = await getProblemInfo(problemSlug)

  await insertExecutionJob(tx, {
    id: jobId,
    containerName: generateContainerName(),
    runnerId: UNASSIGNED_RUNNER_ID,
    mode: "submission",
    image: problemImageName(problemSlug, testcaseId),
    submissionId,
    testcaseId,
    attempt: 1,
    result: {
      input: submission.input,
      ...(problemInfo.runtime ? { runtime: problemInfo.runtime } : {}),
      ...(problemInfo.resource_limits
        ? { resource_limits: problemInfo.resource_limits }
        : {}),
    },
  })
}

const RETRY_DELAY_MIN_MS = 1000
const RETRY_DELAY_MAX_MS = 5000

/** Default upper bound on concurrent in-flight dispatches. */
export const DEFAULT_MAX_IN_FLIGHT_DISPATCHES = 16

export type QueuePollerOptions = {
  /** Override `env.MAX_IN_FLIGHT_DISPATCHES` (clamped to >= 1). */
  maxInFlight?: number
  /** Abort signal to stop claiming new work and drain in-flight dispatches. */
  signal?: AbortSignal
}

/**
 * Pause before the next claim after `failures` consecutive items were not
 * accepted (no runner, runner at capacity, dispatch error). Those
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
      const task: Promise<void> = dispatch(item.jobId)
        .then(
          (accepted) => {
            consecutiveFailures = accepted ? 0 : consecutiveFailures + 1
          },
          (err: unknown) => {
            consecutiveFailures++
            log.error(
              {
                error: errorText(err),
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
      const message = errorText(err)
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
