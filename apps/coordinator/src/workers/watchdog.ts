// ==========================================
// watchdog.ts — coordinator-side periodic sweepers.
//
// 8 sweepers per the protocol contract:
//   0. pingActiveRunners    — every  3s — actively probe active runners'
//                            `/health.ping` endpoint; mark `stale` once
//                            consecutive failures exceed WATCHDOG_MAX_MISSED_PINGS
//                            (default 3 → 4th consecutive failure) and
//                            immediately trigger `watchdogJobs`.
//   1. markStaleRunners     — every 10s — fallback: flip runners with no
//                            heartbeat in 30s+ from "active" → "stale".
//   2. watchdogJobs         — every  5s — for in-flight jobs with no
//                            recent push/poll, query the runner with
//                            jobs.get and either reconcile or mark lost.
//   3. requeueLostJobs      — every 15s — scan for execution_job rows
//                            already marked "lost" whose queue rows did
//                            NOT make it back to "pending" (or "failed"
//                            if attempts exhausted). Defensive layer
//                            for crashes mid-markJobLost.
//   4. requeueAbandonedRows — every 15s — put back queue rows that are
//                            "running" although no job is working on them.
//   5. regradeExamAnswers   — every 30s — queue exam answers that couldn't be
//                            graded again, until the exam's score is final.
//   6. expireTerminalSessions — every 60s — soft-delete terminal_session
//                              rows past their expiresAt.
//   7. cleanupAbandonedAnonymousUsers — every 1h — purge abandoned anonymous
//                                       user rows older than 48h once their
//                                       sessions have expired/deleted.
//
// All sweeper bodies are wrapped in try/catch at the setInterval call
// site so a single iteration's failure never tears down the loop.
// ==========================================

import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm"

import {
  ANONYMOUS_CLEANUP_BATCH_SIZE,
  ANONYMOUS_USER_RETENTION_MS,
  purgeAbandonedAnonymousUsers,
} from "@easyshell/db/anonymous-cleanup"
import {
  EXAM_ANSWER_LINK_PREFIX,
  EXAM_GRADING_LIMIT_MS,
} from "@easyshell/db/exam-grading"
import {
  examAttemptQuestions,
  examAttempts,
  executionJobs,
  runners,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  terminalSessions,
  verification,
} from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"

import { db } from "../db"
import { env } from "../env"
import { errorText } from "../services/db-error"
import { UNASSIGNED_RUNNER_ID } from "../services/jobs"
import {
  isSyntheticFailure,
  releaseAbandonedQueueRows,
  releaseQueueRow,
} from "../services/queue-rows"
import {
  createRunnerClientFromDb,
  pingRunnerHealth,
} from "../services/runner-client"
import {
  deleteRunnerMemoryState,
  pruneRunnerMemoryState,
} from "../services/runner-memory-state"
import {
  clearAllRunnerPingState,
  getRunnerMissedPings,
  pruneRunnerPingState,
  recordRunnerPingFailure,
  recordRunnerPingSuccess,
  resetRunnerMissedPings,
} from "../services/runner-ping-state"

export { clearAllRunnerPingState, getRunnerMissedPings, resetRunnerMissedPings }

const log = createLogger("coordinator:watchdog")

export const DEFAULT_WATCHDOG_PING_INTERVAL_MS = 3_000
export const DEFAULT_WATCHDOG_PING_TIMEOUT_MS = 2_000
export const DEFAULT_WATCHDOG_MAX_MISSED_PINGS = 3

const STALE_INTERVAL_MS = 10_000
const WATCHDOG_INTERVAL_MS = 5_000
const REQUEUE_INTERVAL_MS = 15_000
const TERMINAL_EXPIRY_INTERVAL_MS = 60_000
const ANONYMOUS_CLEANUP_INTERVAL_MS = 60 * 60 * 1000
const EXAM_REGRADE_INTERVAL_MS = 30_000

const RUNNER_STALE_AFTER_MS = 30_000
/** Longer than a runner takes to finish its submissions and stop. */
const STOPPED_RUNNER_AFTER_MS = 60_000
export const JOB_STALE_AFTER_MS = 10_000
const JOB_BATCH_SIZE = 20
const TERMINAL_BATCH_SIZE = 20
const ABANDONED_ROW_AFTER_MS = 30_000
const EXAM_REGRADE_AFTER_MS = 2 * 60_000
const EXAM_REGRADE_BATCH_SIZE = 10
/** During the exam. After it, `EXAM_GRADING_LIMIT_MS` limits the attempts. */
const EXAM_MAX_ATTEMPTS = 12
const RUNNER_REPORTED_UNKNOWN = "runner reported unknown"
const IN_FLIGHT_STATUSES = ["dispatched", "accepted", "running"] as const

// ─── 0. Active runner health-ping sweeper ───────────────────────────────────

export type PingActiveRunnersOptions = {
  timeoutMs?: number
  maxMissedPings?: number
  pingFn?: (publicUrl: string, timeoutMs: number) => Promise<boolean>
  triggerJobSweep?: boolean
}

export async function pingActiveRunners(
  options?: PingActiveRunnersOptions,
): Promise<string[]> {
  const timeoutMs =
    options?.timeoutMs ??
    env.WATCHDOG_PING_TIMEOUT_MS ??
    DEFAULT_WATCHDOG_PING_TIMEOUT_MS
  const maxMissedPings =
    options?.maxMissedPings ??
    env.WATCHDOG_MAX_MISSED_PINGS ??
    DEFAULT_WATCHDOG_MAX_MISSED_PINGS
  const pingFn = options?.pingFn ?? pingRunnerHealth
  const triggerJobSweep = options?.triggerJobSweep ?? true

  const activeRunners = await db
    .select({ id: runners.id, publicUrl: runners.publicUrl })
    .from(runners)
    .where(and(eq(runners.status, "active"), isNull(runners.revokedAt)))

  const activeRunnerIdSet = new Set(activeRunners.map((r) => r.id))
  pruneRunnerPingState(activeRunnerIdSet)
  pruneRunnerMemoryState(activeRunnerIdSet)

  if (activeRunners.length === 0) return []

  const staleRunnerIds: string[] = []

  await Promise.all(
    activeRunners.map(async (runner) => {
      let ok = false
      try {
        ok = await pingFn(runner.publicUrl, timeoutMs)
      } catch {
        ok = false
      }

      if (ok) {
        recordRunnerPingSuccess(runner.id)
        return
      }

      const missed = recordRunnerPingFailure(runner.id)
      if (missed > maxMissedPings) {
        const updated = await db
          .update(runners)
          .set({ status: "stale" })
          .where(and(eq(runners.id, runner.id), eq(runners.status, "active")))
          .returning({ id: runners.id })

        resetRunnerMissedPings(runner.id)
        deleteRunnerMemoryState(runner.id)

        if (updated.length > 0) {
          staleRunnerIds.push(runner.id)
          log.warn(
            {
              runner_id: runner.id,
              consecutive_missed_pings: missed,
              max_missed_pings: maxMissedPings,
            },
            "watchdog.runner-stale-pings",
          )
        }
      } else {
        log.warn(
          {
            runner_id: runner.id,
            consecutive_missed_pings: missed,
            max_missed_pings: maxMissedPings,
          },
          "watchdog.runner-ping-failed",
        )
      }
    }),
  )

  if (staleRunnerIds.length > 0 && triggerJobSweep) {
    await watchdogJobs({ runnerIds: staleRunnerIds })
  }

  return staleRunnerIds
}

// ─── 1. Runner staleness sweeper (last_seen_at fallback) ────────────────────

export async function markStaleRunners(): Promise<void> {
  const cutoff = new Date(Date.now() - RUNNER_STALE_AFTER_MS)
  const result = await db
    .update(runners)
    .set({ status: "stale" })
    .where(and(eq(runners.status, "active"), lt(runners.lastSeenAt, cutoff)))
    .returning({ id: runners.id })
  if (result.length > 0) {
    for (const r of result) {
      resetRunnerMissedPings(r.id)
      deleteRunnerMemoryState(r.id)
    }
    log.warn(
      { count: result.length, runner_ids: result.map((r) => r.id) },
      "watchdog.runners-marked-stale",
    )
  }
  pruneRunnerMemoryState()
}

// ─── 2. Job watchdog (poll runner for jobs without recent push) ─────────────

export async function watchdogJobs(options?: {
  runnerIds?: string[]
}): Promise<void> {
  const runnerIds = options?.runnerIds
  const inFlightFilter = inArray(executionJobs.status, IN_FLIGHT_STATUSES)

  const staleJobs =
    runnerIds && runnerIds.length > 0
      ? await db
          .select()
          .from(executionJobs)
          .where(
            and(inFlightFilter, inArray(executionJobs.runnerId, runnerIds)),
          )
          .limit(JOB_BATCH_SIZE)
      : await db
          .select()
          .from(executionJobs)
          .where(
            and(
              inFlightFilter,
              // Bind the cutoff explicitly: with a raw SQL left operand drizzle cannot
              // infer the column type and would send Date.toString(), which
              // PostgreSQL rejects (the sweeper failed on every tick).
              sql`GREATEST(COALESCE(${executionJobs.lastPushAt}, ${executionJobs.dispatchedAt}), COALESCE(${executionJobs.lastPollAt}, ${executionJobs.dispatchedAt})) < ${new Date(Date.now() - JOB_STALE_AFTER_MS).toISOString()}::timestamptz`,
            ),
          )
          .limit(JOB_BATCH_SIZE)

  for (const job of staleJobs) {
    try {
      const runner = await db
        .select({
          status: runners.status,
          revokedAt: runners.revokedAt,
          lastSeenAt: runners.lastSeenAt,
        })
        .from(runners)
        .where(eq(runners.id, job.runnerId))
        .limit(1)
        .then((r) => r[0])

      // A runner that was stopped stays `draining` until it is back. It never
      // continues a submission then, but its terminal sessions can go on.
      if (
        job.mode === "submission" &&
        runner?.status === "draining" &&
        runner.lastSeenAt.getTime() < Date.now() - STOPPED_RUNNER_AFTER_MS
      ) {
        await markJobLost(job.id, `runner ${job.runnerId} was stopped`)
        continue
      }

      if (
        !runner ||
        runner.status === "stale" ||
        runner.status === "deregistered"
      ) {
        await markJobLost(
          job.id,
          `runner ${job.runnerId} is ${runner?.status ?? "not found"}`,
        )
        continue
      }

      if (runner.revokedAt) {
        await markJobLost(job.id, `runner ${job.runnerId} is revoked`)
        continue
      }

      // Runner looks healthy — ask it directly.
      const client = await createRunnerClientFromDb(job.runnerId)
      const status = await client.jobs.get.query({ job_id: job.id })

      await db
        .update(executionJobs)
        .set({ lastPollAt: new Date() })
        .where(eq(executionJobs.id, job.id))

      if (status.status === "unknown") {
        await markJobLost(job.id, RUNNER_REPORTED_UNKNOWN)
      } else if (
        status.status === "succeeded" ||
        status.status === "failed" ||
        status.status === "cancelled"
      ) {
        // The runner has terminal state but we never received the push.
        // The runner's push-retry loop will eventually retry; we just
        // record that we observed the discrepancy.
        log.info(
          { job_id: job.id, runner_status: status.status },
          "watchdog.runner-has-terminal-state",
        )
      }
    } catch (err: unknown) {
      log.warn(
        {
          job_id: job.id,
          error: errorText(err),
        },
        "watchdog.poll-failed",
      )
    }
  }
}

async function markJobLost(jobId: string, reason: string): Promise<void> {
  const job = await db
    .select()
    .from(executionJobs)
    .where(eq(executionJobs.id, jobId))
    .limit(1)
    .then((r) => r[0])
  if (!job) return

  // Sweeps can overlap, and a slow one can get here after the job finished, or
  // after it was declared lost and a newer job took over. Leave it alone then.
  const lost = await db
    .update(executionJobs)
    .set({
      status: "lost",
      errorMessage: reason,
      finishedAt: new Date(),
    })
    .where(
      and(
        eq(executionJobs.id, jobId),
        inArray(executionJobs.status, IN_FLIGHT_STATUSES),
      ),
    )
    .returning({ id: executionJobs.id })
  if (lost.length === 0) return

  if (job.mode === "session" && job.terminalSessionId != null) {
    await db
      .update(terminalSessions)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(terminalSessions.id, job.terminalSessionId),
          isNull(terminalSessions.deletedAt),
        ),
      )
    log.info(
      {
        job_id: jobId,
        terminal_session_id: job.terminalSessionId,
        reason,
      },
      "watchdog.dropped-terminal-session-cleaned",
    )
  }

  if (job.submissionId == null || job.testcaseId == null) return

  await requeueOrFailQueueRow(
    { ...job, submissionId: job.submissionId, testcaseId: job.testcaseId },
    reason,
  )
}

// ─── 3. Lost-job requeue sweeper (defensive: catch orphans) ─────────────────

export async function requeueLostJobs(): Promise<void> {
  // Any execution_job in "lost" whose queue row is still in "running" is
  // an orphan from a markJobLost that died mid-flight (e.g., process
  // crash after UPDATE execution_job but before UPDATE queue row).
  const orphans = await db
    .select({
      id: executionJobs.id,
      submissionId: executionJobs.submissionId,
      testcaseId: executionJobs.testcaseId,
      runnerId: executionJobs.runnerId,
      acceptedAt: executionJobs.acceptedAt,
      errorMessage: executionJobs.errorMessage,
    })
    .from(executionJobs)
    .innerJoin(
      submissionTestcaseQueue,
      and(
        eq(submissionTestcaseQueue.submissionId, executionJobs.submissionId),
        eq(submissionTestcaseQueue.testcaseId, executionJobs.testcaseId),
        eq(submissionTestcaseQueue.claimedBy, executionJobs.id),
      ),
    )
    .where(
      and(
        eq(executionJobs.status, "lost"),
        eq(submissionTestcaseQueue.status, "running"),
      ),
    )
    .limit(JOB_BATCH_SIZE)

  for (const orphan of orphans) {
    if (orphan.submissionId == null || orphan.testcaseId == null) continue
    try {
      await requeueOrFailQueueRow(
        {
          ...orphan,
          submissionId: orphan.submissionId,
          testcaseId: orphan.testcaseId,
        },
        orphan.errorMessage ?? "lost — orphaned",
      )
      log.info({ job_id: orphan.id }, "watchdog.orphan-requeued")
    } catch (err: unknown) {
      log.error(
        {
          job_id: orphan.id,
          error: errorText(err),
        },
        "watchdog.requeue-failed",
      )
    }
  }
}

type LostJob = Pick<
  typeof executionJobs.$inferSelect,
  "id" | "runnerId" | "acceptedAt"
> & { submissionId: number; testcaseId: number }

/**
 * Whether the coordinator stopped before a runner got the job: none was chosen
 * yet, or the chosen one has never heard of it.
 */
function neverStarted(job: LostJob, reason: string): boolean {
  return (
    job.acceptedAt === null &&
    (job.runnerId === UNASSIGNED_RUNNER_ID ||
      reason === RUNNER_REPORTED_UNKNOWN)
  )
}

async function requeueOrFailQueueRow(
  job: LostJob,
  reason: string,
): Promise<void> {
  const { id: jobId, submissionId, testcaseId } = job
  if (neverStarted(job, reason)) {
    await releaseQueueRow(db, { jobId, submissionId, testcaseId }, reason)
    log.info(
      { job_id: jobId, submission_id: submissionId, testcase_id: testcaseId },
      "watchdog.unstarted-job-requeued",
    )
    return
  }

  const heldByJob = and(
    eq(submissionTestcaseQueue.submissionId, submissionId),
    eq(submissionTestcaseQueue.testcaseId, testcaseId),
    eq(submissionTestcaseQueue.status, "running"),
    eq(submissionTestcaseQueue.claimedBy, jobId),
  )
  const current = await db
    .select({ attempts: submissionTestcaseQueue.attempts })
    .from(submissionTestcaseQueue)
    .where(heldByJob)
    .limit(1)
    .then((r) => r[0])
  if (!current) return
  const { attempts } = current

  if (attempts >= env.MAX_ATTEMPTS) {
    // Synthetic fail row so the user sees the failure in the submission.
    await db
      .insert(submissionTestcases)
      .values({
        submissionId,
        testcaseId,
        stdout: "",
        stderr: `coordinator: max attempts exceeded (${attempts}): ${reason}`,
        exitCode: -1,
        startedAt: new Date(),
        finishedAt: new Date(),
        passed: false,
      })
      .onConflictDoNothing()
    await db
      .update(submissionTestcaseQueue)
      .set({
        status: "failed",
        lastError: reason,
        updatedAt: new Date(),
      })
      .where(heldByJob)
    log.warn(
      { submission_id: submissionId, testcase_id: testcaseId, attempts },
      "watchdog.max-attempts-synthetic-fail",
    )
  } else {
    await db
      .update(submissionTestcaseQueue)
      .set({
        status: "pending",
        claimedAt: null,
        claimedBy: null,
        lastError: reason,
        updatedAt: new Date(),
      })
      .where(heldByJob)
    log.info(
      { submission_id: submissionId, testcase_id: testcaseId, attempts },
      "watchdog.queue-row-requeued",
    )
  }
}

// ─── 4. Queue rows that no job is working on ────────────────────────────────

export async function requeueAbandonedRows(): Promise<void> {
  const released = await releaseAbandonedQueueRows(
    db,
    new Date(Date.now() - ABANDONED_ROW_AFTER_MS),
  )
  for (const row of released) {
    log.warn(
      { submission_id: row.submissionId, testcase_id: row.testcaseId },
      "watchdog.abandoned-row-requeued",
    )
  }
}

// ─── 5. Exam answers that couldn't be graded ─────────────────────────────────

/**
 * Queues the ungraded testcases of exam answers again until the exam's score is
 * final. `attempts` isn't reset, so each time is one more attempt, and the batch
 * size limits how many runs this adds however many answers are waiting.
 */
export async function regradeExamAnswers(): Promise<void> {
  const now = Date.now()
  const examEnd = sql`coalesce(${examAttempts.submittedAt}, ${examAttempts.expiresAt})`
  const before = (ms: number) =>
    sql`${new Date(now - ms).toISOString()}::timestamptz`

  const regraded = await db.transaction(async (tx) => {
    const due = await tx
      .select({
        submissionId: submissionTestcaseQueue.submissionId,
        testcaseId: submissionTestcaseQueue.testcaseId,
      })
      .from(examAttempts)
      .innerJoin(
        examAttemptQuestions,
        eq(examAttemptQuestions.attemptId, examAttempts.id),
      )
      .innerJoin(
        submissions,
        and(
          eq(submissions.userId, examAttempts.userId),
          eq(submissions.problemId, examAttemptQuestions.problemId),
          gte(submissions.submittedAt, examAttempts.startedAt),
          lte(submissions.submittedAt, examEnd),
        ),
      )
      .innerJoin(
        verification,
        and(
          eq(
            verification.identifier,
            sql`${EXAM_ANSWER_LINK_PREFIX}::text || ${submissions.id}`,
          ),
          eq(verification.value, sql`${examAttemptQuestions.id}::text`),
        ),
      )
      .innerJoin(
        submissionTestcaseQueue,
        eq(submissionTestcaseQueue.submissionId, submissions.id),
      )
      .where(
        and(
          // The website sets the domain scores when the score is final.
          isNull(examAttempts.domainScores),
          // Leaves time for the last run to finish.
          gt(
            examEnd,
            before(EXAM_GRADING_LIMIT_MS - EXAM_REGRADE_AFTER_MS / 2),
          ),
          eq(submissionTestcaseQueue.status, "failed"),
          lt(submissionTestcaseQueue.updatedAt, before(EXAM_REGRADE_AFTER_MS)),
          or(
            lt(submissionTestcaseQueue.attempts, EXAM_MAX_ATTEMPTS),
            lt(examEnd, before(0)),
          ),
        ),
      )
      .orderBy(asc(submissionTestcaseQueue.updatedAt))
      .limit(EXAM_REGRADE_BATCH_SIZE)
      .for("update", { of: submissionTestcaseQueue, skipLocked: true })

    for (const { submissionId, testcaseId } of due) {
      await tx
        .update(submissionTestcaseQueue)
        .set({
          status: "pending",
          claimedAt: null,
          claimedBy: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(submissionTestcaseQueue.submissionId, submissionId),
            eq(submissionTestcaseQueue.testcaseId, testcaseId),
          ),
        )
      await tx
        .delete(submissionTestcases)
        .where(
          and(
            eq(submissionTestcases.submissionId, submissionId),
            eq(submissionTestcases.testcaseId, testcaseId),
            isSyntheticFailure(),
          ),
        )
    }
    return due
  })

  for (const row of regraded) {
    log.info(
      { submission_id: row.submissionId, testcase_id: row.testcaseId },
      "watchdog.exam-answer-requeued",
    )
  }
}

// ─── 6. Terminal session expiry sweeper ─────────────────────────────────────

export async function expireTerminalSessions(): Promise<void> {
  const now = new Date()
  const expired = await db
    .select({ id: terminalSessions.id })
    .from(terminalSessions)
    .where(
      and(
        lt(terminalSessions.expiresAt, now),
        isNull(terminalSessions.deletedAt),
      ),
    )
    .limit(TERMINAL_BATCH_SIZE)

  for (const s of expired) {
    await db
      .update(terminalSessions)
      .set({ deletedAt: now })
      .where(eq(terminalSessions.id, s.id))
    log.info({ terminal_session_id: s.id }, "watchdog.terminal-session-expired")
  }
}

// ─── 7. Abandoned anonymous user cleanup sweeper ────────────────────────────

export async function cleanupAbandonedAnonymousUsers(options?: {
  now?: Date
  retentionMs?: number
  batchSize?: number
}): Promise<number> {
  const { purgedIds } = await purgeAbandonedAnonymousUsers(db, {
    now: options?.now,
    retentionMs: options?.retentionMs ?? ANONYMOUS_USER_RETENTION_MS,
    batchSize: options?.batchSize ?? ANONYMOUS_CLEANUP_BATCH_SIZE,
  })
  if (purgedIds.length > 0) {
    log.info(
      { count: purgedIds.length, user_ids: purgedIds },
      "watchdog.anonymous-users-purged",
    )
  }
  return purgedIds.length
}

// ─── boot ────────────────────────────────────────────────────────────────────

function runSafely(name: string, fn: () => Promise<void>): () => void {
  return () => {
    fn().catch((err: unknown) => {
      log.error(
        {
          sweeper: name,
          error: errorText(err),
        },
        "watchdog.sweeper-error",
      )
    })
  }
}

function runNonOverlappingSafely(
  name: string,
  fn: () => Promise<void>,
): () => void {
  let inFlight = false
  return () => {
    if (inFlight) return
    inFlight = true
    fn()
      .catch((err: unknown) => {
        log.error(
          {
            sweeper: name,
            error: errorText(err),
          },
          "watchdog.sweeper-error",
        )
      })
      .finally(() => {
        inFlight = false
      })
  }
}

export type WatchdogHandle = {
  stop: () => void
}

export function startWatchdog(): WatchdogHandle {
  const pingIntervalMs =
    env.WATCHDOG_PING_INTERVAL_MS ?? DEFAULT_WATCHDOG_PING_INTERVAL_MS
  const pingTimeoutMs =
    env.WATCHDOG_PING_TIMEOUT_MS ?? DEFAULT_WATCHDOG_PING_TIMEOUT_MS
  const maxMissedPings =
    env.WATCHDOG_MAX_MISSED_PINGS ?? DEFAULT_WATCHDOG_MAX_MISSED_PINGS

  const timers: Array<ReturnType<typeof setInterval>> = [
    setInterval(
      runNonOverlappingSafely("runner-ping", async () => {
        await pingActiveRunners()
      }),
      pingIntervalMs,
    ),
    setInterval(runSafely("staleness", markStaleRunners), STALE_INTERVAL_MS),
    setInterval(runSafely("watchdog-jobs", watchdogJobs), WATCHDOG_INTERVAL_MS),
    setInterval(
      runSafely("requeue-lost", requeueLostJobs),
      REQUEUE_INTERVAL_MS,
    ),
    setInterval(
      runSafely("abandoned-rows", requeueAbandonedRows),
      REQUEUE_INTERVAL_MS,
    ),
    setInterval(
      runNonOverlappingSafely("exam-regrade", regradeExamAnswers),
      EXAM_REGRADE_INTERVAL_MS,
    ),
    setInterval(
      runSafely("terminal-expiry", expireTerminalSessions),
      TERMINAL_EXPIRY_INTERVAL_MS,
    ),
    setInterval(
      runSafely("anonymous-cleanup", async () => {
        await cleanupAbandonedAnonymousUsers()
      }),
      ANONYMOUS_CLEANUP_INTERVAL_MS,
    ),
  ]

  let stopped = false
  const stop = (): void => {
    if (stopped) return
    stopped = true
    for (const timer of timers) {
      clearInterval(timer)
    }
    log.info("watchdog.stopped")
  }

  log.info(
    {
      ping_interval_ms: pingIntervalMs,
      ping_timeout_ms: pingTimeoutMs,
      max_missed_pings: maxMissedPings,
      staleness_ms: STALE_INTERVAL_MS,
      watchdog_ms: WATCHDOG_INTERVAL_MS,
      requeue_ms: REQUEUE_INTERVAL_MS,
      exam_regrade_ms: EXAM_REGRADE_INTERVAL_MS,
      terminal_expiry_ms: TERMINAL_EXPIRY_INTERVAL_MS,
      anonymous_cleanup_ms: ANONYMOUS_CLEANUP_INTERVAL_MS,
    },
    "watchdog.started",
  )

  return { stop }
}
