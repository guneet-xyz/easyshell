// ==========================================
// push-retry worker
//
// Delivers finished jobs from the SQLite `accepted_job` table to the
// Coordinator (jobs.reportResult). There are two ways out, each with its own
// few sending slots, so a result that can't be delivered never holds up others:
//
//   - `pushGradedResult` sends a graded submission once, as soon as it is stored.
//   - Every 10s, the loop sends everything else that is still undelivered, each
//     row at most once per pass and least recently tried first.
//
// What happens to a row (`push_acked`):
//   0 → not delivered yet.
//   1 → the coordinator has it.
//   2 → given up, because the coordinator kept refusing it. The result is kept
//       for a week, and sent again if the coordinator asks about the job.
//   3 → given up more than a week ago, and its content deleted.
//
// Not being able to reach the coordinator says nothing about the result, so that
// is retried for as long as it takes. See `isRefusal` for what counts instead.
// A 401 is about this runner's token: see services/auth-state.
//
// The coordinator's tRPC AppRouter is NOT imported here. Cross-package type
// import causes a circular dep (coordinator depends on runner's AppRouter
// type via @easyshell/runner/client and vice versa). We follow the same
// pattern used by heartbeat.ts: typed inline cast on
// `createTRPCClient<any>`.
// ==========================================

import { createTRPCClient, httpBatchLink } from "@trpc/client"

import { createLogger } from "@easyshell/logger"
import type { LiveVerifyResult } from "@easyshell/problems/schema"

import { getDb } from "../db/sqlite"
import { env } from "../env"
import {
  AT_CAPACITY_EXIT_CODE,
  LiveVerifyResultSchema,
  OOM_EXIT_CODE,
  OOM_STDERR_MESSAGE,
} from "../schemas"
import {
  emitBlockedStillLog,
  getBackoffMs,
  isAuthBlocked,
  onAuthReject,
  onAuthSuccess,
  onNonAuthError,
} from "../services/auth-state"
import {
  describeSendFailure,
  rejectForeignAnswer,
  type SendFailure,
} from "../services/send-failure"

const log = createLogger("runner:push-retry")

const LOOP_INTERVAL_MS = 10_000
const MAX_FIRST_SENDS = 4
const MAX_RESENDS = 4

const SEND_TIMEOUT_MS = 10_000
/** Large results get longer, so a slow connection can't make one time out forever. */
const MIN_UPLOAD_BYTES_PER_MS = 100

/**
 * When a result counts as refused for good. FORBIDDEN can also mean "no runner
 * recorded yet": coordinators up to v0.26.1 record it only after `jobs.accept`
 * has answered. They wait 5s for that answer, and their watchdog gives up on a
 * job without a runner after 10s to 15s, so 2 minutes leaves a wide margin. It
 * isn't a guarantee, because saving the runner can wait for a database lock. See
 * `resumeGivenUp` for that.
 */
const REFUSED_FOR_GOOD_AFTER_MS = 2 * 60_000
const REFUSED_FOR_GOOD_AFTER_ANSWERS = 5

const STUCK_AFTER_MS = 2 * 60_000
const STUCK_WARNING_INTERVAL_MS = 5 * 60_000
const KEEP_GIVEN_UP_MS = 7 * 24 * 60 * 60_000

/** Sent instead of a result that is refused for good, so its job can end. */
const UNDELIVERABLE: ReportResultPayload = {
  status: "failed",
  error:
    "The result couldn't be delivered. This doesn't mean your answer is wrong.",
}

// ─── Result shape mirrors coordinator.schemas.ReportResultInput.outcome ──────

type ReportResultPayload =
  | {
      status: "succeeded"
      stdout: string
      stderr: string
      exit_code: number
      oom_killed?: boolean
      fs: Record<string, string>
      verify_result?: LiveVerifyResult
      started_at: string
      finished_at: string
    }
  | { status: "failed"; error: string; reason?: "at_capacity" }
  | { status: "cancelled" }

type ReportResultClient = {
  jobs: {
    reportResult: {
      mutate: (input: {
        job_id: string
        outcome: ReportResultPayload
      }) => Promise<{ acked: true }>
    }
  }
}

type PendingRow = {
  job_id: string
  status: string
  stdout: string | null
  stderr: string | null
  exit_code: number | null
  fs: string | null
  verify_result: string | null
  error_message: string | null
  started_at: number | null
  finished_at: number | null
  push_attempts: number
  last_push_at: number | null
}

let coordinatorClient: ReportResultClient | null = null

function getCoordinatorClient(): ReportResultClient {
  if (coordinatorClient) return coordinatorClient

  const runnerId = env.RUNNER_ID
  const runnerToken = env.RUNNER_TOKEN

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = createTRPCClient<any>({
    links: [
      httpBatchLink({
        url: env.COORDINATOR_URL,
        headers: {
          Authorization: `Bearer ${runnerToken}`,
          "x-runner-id": runnerId,
        },
        // One result per request, so that none waits for or fails with another.
        maxItems: 1,
        fetch: async (url, init) => {
          const bytes = typeof init?.body === "string" ? init.body.length : 0
          const res = await fetch(url, {
            ...init,
            signal: AbortSignal.timeout(
              SEND_TIMEOUT_MS + Math.ceil(bytes / MIN_UPLOAD_BYTES_PER_MS),
            ),
          })
          return rejectForeignAnswer(res)
        },
      }),
    ],
  })
  coordinatorClient = raw as unknown as ReportResultClient
  return coordinatorClient
}

function parseStoredVerifyResult(
  raw: string | null,
): LiveVerifyResult | undefined {
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    const validated = LiveVerifyResultSchema.safeParse(parsed)
    return validated.success ? validated.data : undefined
  } catch {
    return undefined
  }
}

function rowToPayload(row: PendingRow): ReportResultPayload {
  if (row.status === "succeeded") {
    const startedIso = row.started_at
      ? new Date(row.started_at).toISOString()
      : new Date().toISOString()
    const finishedIso = row.finished_at
      ? new Date(row.finished_at).toISOString()
      : new Date().toISOString()
    const fsMap = row.fs ? (JSON.parse(row.fs) as Record<string, string>) : {}
    const verifyResult = parseStoredVerifyResult(row.verify_result)
    const exitCode = row.exit_code ?? 0
    const stderr = row.stderr ?? ""
    const isOom = exitCode === OOM_EXIT_CODE && stderr === OOM_STDERR_MESSAGE
    return {
      status: "succeeded",
      stdout: row.stdout ?? "",
      stderr,
      exit_code: exitCode,
      ...(isOom ? { oom_killed: true } : {}),
      fs: fsMap,
      ...(verifyResult ? { verify_result: verifyResult } : {}),
      started_at: startedIso,
      finished_at: finishedIso,
    }
  }
  if (row.status === "cancelled") return { status: "cancelled" }
  // status === "failed" (or any other terminal we don't recognize → failed)
  return {
    status: "failed",
    error: row.error_message ?? "unknown error",
    ...(row.status === "failed" && row.exit_code === AT_CAPACITY_EXIT_CODE
      ? { reason: "at_capacity" }
      : {}),
  }
}

const sending = new Set<string>()
const refusals = new Map<string, { since: number; answers: number }>()
const undeliverable = new Set<string>()
let lastResultAcceptedAt = -Infinity

function sizesOf(row: PendingRow): Record<string, number> {
  return {
    stdout_length: row.stdout?.length ?? 0,
    stderr_length: row.stderr?.length ?? 0,
    fs_length: row.fs?.length ?? 0,
    verify_result_length: row.verify_result?.length ?? 0,
  }
}

function payloadFor(row: PendingRow): ReportResultPayload {
  if (undeliverable.has(row.job_id)) return UNDELIVERABLE
  try {
    return rowToPayload(row)
  } catch {
    undeliverable.add(row.job_id)
    log.error({ job_id: row.job_id, ...sizesOf(row) }, "push.unreadable-result")
    return UNDELIVERABLE
  }
}

function closeRow(jobId: string, state: 1 | 2): void {
  getDb(env.RUNNER_DB_PATH)
    .prepare("UPDATE accepted_job SET push_acked=? WHERE job_id=?")
    .run(state, jobId)
  refusals.delete(jobId)
  undeliverable.delete(jobId)
}

/**
 * Sends a given-up result again. Called when the coordinator asks about the job:
 * it only does that while it still expects the result from this runner, so the
 * refusals were about something that has changed since.
 */
export function resumeGivenUp(jobId: string): void {
  const { changes } = getDb(env.RUNNER_DB_PATH)
    .prepare(
      "UPDATE accepted_job SET push_acked=0 WHERE job_id=? AND push_acked=2",
    )
    .run(jobId)
  if (changes > 0) log.warn({ job_id: jobId }, "push.resumed")
}

/** Given-up results are kept for a while so they can be looked into. */
function clearOldGivenUp(): void {
  const { changes } = getDb(env.RUNNER_DB_PATH)
    .prepare(
      `UPDATE accepted_job
          SET input=NULL, stdout=NULL, stderr=NULL, fs=NULL, verify_result=NULL,
              error_message=NULL, push_acked=3
        WHERE status IN ('succeeded','failed','cancelled','lost')
          AND push_acked=2
          AND COALESCE(last_push_at, finished_at, accepted_at) <= ?`,
    )
    .run(Date.now() - KEEP_GIVEN_UP_MS)
  if (changes > 0) log.info({ count: changes }, "push.given-up-cleared")
}

/**
 * Whether the coordinator turned down this row in particular. A server error only
 * counts if another result got through since the row was last tried. Without
 * that, the coordinator or its database may be failing for every result.
 */
function isRefusal(row: PendingRow, failure: SendFailure): boolean {
  if (failure.kind === "refused") return true
  return (
    failure.kind === "error" &&
    row.last_push_at !== null &&
    lastResultAcceptedAt >= row.last_push_at
  )
}

/** Counts a refusal, and gives up on the row after enough of them. */
function recordRefusal(row: PendingRow, code: string): void {
  const now = Date.now()
  const refusal = refusals.get(row.job_id) ?? { since: now, answers: 0 }
  refusal.answers++
  refusals.set(row.job_id, refusal)
  if (
    refusal.answers < REFUSED_FOR_GOOD_AFTER_ANSWERS ||
    now - refusal.since < REFUSED_FOR_GOOD_AFTER_MS
  ) {
    return
  }

  const fields = {
    job_id: row.job_id,
    code,
    answers: refusal.answers,
    refused_for_ms: now - refusal.since,
    ...sizesOf(row),
  }
  if (code === "FORBIDDEN") {
    // The job isn't this runner's, or was given up before a runner was recorded.
    // Reporting it as failed would be refused too.
    closeRow(row.job_id, 2)
    log.warn(fields, "push.gave-up")
  } else if (!undeliverable.has(row.job_id)) {
    undeliverable.add(row.job_id)
    log.warn(fields, "push.result-refused")
  }
}

/** Sends one row and records the outcome. Returns false on an auth reject. */
async function pushRow(jobId: string): Promise<boolean> {
  const db = getDb(env.RUNNER_DB_PATH)
  const row = db
    .prepare(
      `SELECT job_id, status, stdout, stderr, exit_code, fs, verify_result,
              error_message, started_at, finished_at, push_attempts, last_push_at
         FROM accepted_job
        WHERE job_id=? AND push_acked=0`,
    )
    .get(jobId) as PendingRow | undefined
  if (!row || sending.has(jobId)) return true

  sending.add(jobId)
  try {
    const outcome = payloadFor(row)
    await getCoordinatorClient().jobs.reportResult.mutate({
      job_id: jobId,
      outcome,
    })
    if (outcome === UNDELIVERABLE) {
      closeRow(jobId, 2)
    } else {
      closeRow(jobId, 1)
      if (outcome.status === "succeeded") lastResultAcceptedAt = Date.now()
    }
    onAuthSuccess()
    log.info({ job_id: jobId }, "push.acked")
  } catch (err: unknown) {
    const failure = describeSendFailure(err)
    if (failure.kind === "auth") {
      // Do NOT bump push_attempts on this row: auth-backoff is a credential
      // concern, not a per-row concern.
      await onAuthReject()
      return false
    }
    onNonAuthError()
    db.prepare(
      "UPDATE accepted_job SET push_attempts=push_attempts+1, last_push_at=? WHERE job_id=?",
    ).run(Date.now(), jobId)
    const attempts = row.push_attempts + 1
    // Log attempts 1, 2, 4, 8, ... so a long outage doesn't flood the logs.
    if (Number.isInteger(Math.log2(attempts))) {
      log.warn(
        { job_id: jobId, attempts, ...failure, ...sizesOf(row) },
        "push.failed",
      )
    }
    if (isRefusal(row, failure)) recordRefusal(row, failure.code)
  } finally {
    sending.delete(jobId)
  }
  return true
}

let toResend: string[] = []
let resending = 0

async function resend(): Promise<void> {
  try {
    for (let id = toResend.shift(); id; id = toResend.shift()) {
      // A 401 ends the pass: the other rows would all 401 too.
      if (!(await pushRow(id))) toResend = []
    }
  } catch (err: unknown) {
    log.error(
      { error: err instanceof Error ? err.message : String(err) },
      "runner.push-retry.iteration-error",
    )
  }
}

/**
 * Starts a pass without waiting for it. A send that hangs from an earlier pass
 * keeps its slot, and the free slots take the other rows.
 */
function startPass(): void {
  // Never-tried rows have no `last_push_at`, so they come first.
  toResend = getDb(env.RUNNER_DB_PATH)
    .prepare(
      `SELECT job_id
         FROM accepted_job
        WHERE status IN ('succeeded','failed','cancelled','lost')
          AND push_acked=0
        ORDER BY last_push_at ASC, finished_at ASC`,
    )
    .pluck()
    .all() as string[]
  while (resending < MAX_RESENDS && toResend.length > 0) {
    resending++
    void resend().finally(() => {
      resending--
    })
  }
}

let lastStuckWarningAt = -Infinity

function warnAboutStuckResults(): void {
  const now = Date.now()
  if (now - lastStuckWarningAt < STUCK_WARNING_INTERVAL_MS) return
  const stuck = getDb(env.RUNNER_DB_PATH)
    .prepare(
      `SELECT job_id, push_attempts,
              COALESCE(finished_at, accepted_at) AS waiting_since,
              COUNT(*) OVER () AS total
         FROM accepted_job
        WHERE status IN ('succeeded','failed','cancelled','lost')
          AND push_acked=0
          AND waiting_since <= ?
        ORDER BY waiting_since ASC
        LIMIT 10`,
    )
    .all(now - STUCK_AFTER_MS) as Array<{
    job_id: string
    push_attempts: number
    waiting_since: number
    total: number
  }>
  if (!stuck[0]) return
  lastStuckWarningAt = now
  log.warn(
    {
      count: stuck[0].total,
      oldest_waiting_ms: now - stuck[0].waiting_since,
      oldest: stuck.map(({ job_id, push_attempts }) => ({
        job_id,
        push_attempts,
      })),
    },
    "push.stuck",
  )
}

let firstSends = 0
const waitingFirstSends: Array<() => void> = []

/**
 * Sends a graded submission right away so the learner does not wait for the
 * next loop tick. Never throws; a failed send is left for the loop.
 *
 * Only `succeeded` rows are sent. A `failed` row makes the coordinator requeue
 * the testcase, so it stays on the loop: sending it at once would burn every
 * attempt within seconds of a brief fault.
 */
export async function pushGradedResult(jobId: string): Promise<void> {
  if (firstSends < MAX_FIRST_SENDS) firstSends++
  else await new Promise<void>((resolve) => waitingFirstSends.push(resolve))

  try {
    if (isAuthBlocked()) return
    // The loop may have tried it while it waited for a slot.
    const untried = getDb(env.RUNNER_DB_PATH)
      .prepare(
        `SELECT 1 FROM accepted_job
          WHERE job_id=? AND status='succeeded' AND last_push_at IS NULL`,
      )
      .get(jobId)
    if (untried) await pushRow(jobId)
  } catch (err: unknown) {
    log.error(
      {
        job_id: jobId,
        error: err instanceof Error ? err.message : String(err),
      },
      "push.immediate-error",
    )
  } finally {
    const next = waitingFirstSends.shift()
    if (next) next()
    else firstSends--
  }
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/**
 * Long-running loop. Runs until `signal` aborts (or forever if omitted).
 *
 * Returns a promise so the caller can `.catch` on a fatal escape, but the
 * inner try/catch swallows per-iteration errors so a transient SQLite or
 * network failure never crashes the loop.
 */
export async function pushRetryLoop(signal?: AbortSignal): Promise<void> {
  log.info({ interval_ms: LOOP_INTERVAL_MS }, "runner.push-retry.loop-started")

  while (!signal?.aborted) {
    await sleepAbortable(getBackoffMs(LOOP_INTERVAL_MS), signal)
    if (signal?.aborted) break
    await emitBlockedStillLog()
    try {
      startPass()
      warnAboutStuckResults()
      clearOldGivenUp()
    } catch (err: unknown) {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "runner.push-retry.iteration-error",
      )
    }
  }
}
