// ==========================================
// push-retry worker
//
// `pushGradedResult` sends a graded submission as soon as it is stored. The
// loop below is the safety net for everything else and for failed pushes.
//
// Every 10s, scans the SQLite `accepted_job` table for terminal-status rows
// (succeeded|failed|cancelled) that have not yet been ack'd by the
// Coordinator (push_acked=0), and replays them via jobs.reportResult.
//
// On success: marks push_acked=1.
// On non-401 non-2xx failure: bumps push_attempts and stamps last_push_at;
//   the row will be retried on the next tick.
// On 401 (auth reject): stops the batch immediately, does NOT bump
//   push_attempts on any row (401 says "your credential is bad", not "this
//   row is broken"). Backoff cadence is driven by services/auth-state.
//
// The coordinator's tRPC AppRouter is NOT imported here. Cross-package type
// import causes a circular dep (coordinator depends on runner's AppRouter
// type via @easyshell/runner/client and vice versa). We follow the same
// pattern used by heartbeat.ts: typed inline cast on
// `createTRPCClient<any>`.
// ==========================================

import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client"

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

const log = createLogger("runner:push-retry")

const LOOP_INTERVAL_MS = 10_000
const BATCH_SIZE = 10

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
      }),
    ],
  })
  coordinatorClient = raw as unknown as ReportResultClient
  return coordinatorClient
}

function is401(err: unknown): boolean {
  if (!(err instanceof TRPCClientError)) return false
  const data = err.data as { httpStatus?: number; code?: string } | null
  return data?.httpStatus === 401 || data?.code === "UNAUTHORIZED"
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

const PENDING_ROW_COLUMNS = `job_id, status, stdout, stderr, exit_code, fs, verify_result,
              error_message, started_at, finished_at`

/** Pushes one row and records the outcome. Returns false on an auth reject. */
async function pushRow(row: PendingRow): Promise<boolean> {
  const db = getDb(env.RUNNER_DB_PATH)
  try {
    const payload = rowToPayload(row)
    await getCoordinatorClient().jobs.reportResult.mutate({
      job_id: row.job_id,
      outcome: payload,
    })
    db.prepare("UPDATE accepted_job SET push_acked=1 WHERE job_id=?").run(
      row.job_id,
    )
    onAuthSuccess()
    log.info({ job_id: row.job_id }, "push.acked")
  } catch (err: unknown) {
    if (is401(err)) {
      // Do NOT bump push_attempts on this row: auth-backoff is a credential
      // concern, not a per-row retry-exhaustion concern.
      await onAuthReject()
      return false
    }
    onNonAuthError()
    db.prepare(
      "UPDATE accepted_job SET push_attempts=push_attempts+1, last_push_at=? WHERE job_id=?",
    ).run(Date.now(), row.job_id)
    log.warn(
      {
        job_id: row.job_id,
        error: err instanceof Error ? err.message : String(err),
      },
      "push.failed",
    )
  }
  return true
}

async function pushOnce(): Promise<void> {
  const pending = getDb(env.RUNNER_DB_PATH)
    .prepare(
      `SELECT ${PENDING_ROW_COLUMNS}
         FROM accepted_job
        WHERE status IN ('succeeded','failed','cancelled','lost')
          AND push_acked=0
        ORDER BY finished_at ASC
        LIMIT ?`,
    )
    .all(BATCH_SIZE) as PendingRow[]

  for (const row of pending) {
    // A 401 aborts the batch: subsequent rows would all 401 too.
    if (!(await pushRow(row))) return
  }
}

/**
 * Pushes a graded submission right away so the learner does not wait for the
 * next loop tick. Never throws; a failed push is left for the loop.
 *
 * Only `succeeded` rows are sent. A `failed` row makes the coordinator requeue
 * the testcase, so it stays on the loop: pushing it at once would burn every
 * attempt within seconds of a brief fault.
 *
 * May overlap a loop tick for the same row. That is safe because
 * `jobs.reportResult` is idempotent.
 */
export async function pushGradedResult(jobId: string): Promise<void> {
  if (isAuthBlocked()) return
  try {
    const row = getDb(env.RUNNER_DB_PATH)
      .prepare(
        `SELECT ${PENDING_ROW_COLUMNS}
         FROM accepted_job
        WHERE job_id=? AND status='succeeded' AND push_acked=0`,
      )
      .get(jobId) as PendingRow | undefined
    if (row) await pushRow(row)
  } catch (err: unknown) {
    log.error(
      {
        job_id: jobId,
        error: err instanceof Error ? err.message : String(err),
      },
      "push.immediate-error",
    )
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
      await pushOnce()
    } catch (err: unknown) {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "runner.push-retry.iteration-error",
      )
    }
  }
}
