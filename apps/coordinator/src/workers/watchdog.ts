// ==========================================
// watchdog.ts — coordinator-side periodic sweepers.
//
// 4 sweepers per the protocol contract:
//   1. markStaleRunners     — every 10s — flip runners with no heartbeat
//                            in 30s+ from "active" → "stale".
//   2. watchdogJobs         — every  5s — for in-flight session jobs with no
//                            recent push/poll, query the runner with
//                            jobs.get and either reconcile or mark lost.
//   3. expireTerminalSessions — every 60s — soft-delete terminal_session
//                              rows past their expiresAt.
//   4. cleanupAbandonedAnonymousUsers — every 1h — purge abandoned anonymous
//                                       user rows older than 48h once their
//                                       sessions have expired/deleted.
//
// All sweeper bodies are wrapped in try/catch at the setInterval call
// site so a single iteration's failure never tears down the loop.
// ==========================================

import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm"

import {
  ANONYMOUS_CLEANUP_BATCH_SIZE,
  ANONYMOUS_USER_RETENTION_MS,
  purgeAbandonedAnonymousUsers,
} from "@easyshell/db/anonymous-cleanup"
import { executionJobs, runners, terminalSessions } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"

import { db } from "../db"
import { createRunnerClientFromDb } from "../services/runner-client"

const log = createLogger("coordinator:watchdog")

const STALE_INTERVAL_MS = 10_000
const WATCHDOG_INTERVAL_MS = 5_000
const TERMINAL_EXPIRY_INTERVAL_MS = 60_000
const ANONYMOUS_CLEANUP_INTERVAL_MS = 60 * 60 * 1000

const RUNNER_STALE_AFTER_MS = 30_000
export const JOB_STALE_AFTER_MS = 10_000
const JOB_BATCH_SIZE = 20
const TERMINAL_BATCH_SIZE = 20

// ─── 1. Runner staleness sweeper ────────────────────────────────────────────

export async function markStaleRunners(): Promise<void> {
  const cutoff = new Date(Date.now() - RUNNER_STALE_AFTER_MS)
  const result = await db
    .update(runners)
    .set({ status: "stale" })
    .where(and(eq(runners.status, "active"), lt(runners.lastSeenAt, cutoff)))
    .returning({ id: runners.id })
  if (result.length > 0) {
    log.warn(
      { count: result.length, runner_ids: result.map((r) => r.id) },
      "watchdog.runners-marked-stale",
    )
  }
}

// ─── 2. Job watchdog (poll runner for jobs without recent push) ─────────────

export async function watchdogJobs(): Promise<void> {
  const staleCutoff = new Date(Date.now() - JOB_STALE_AFTER_MS)
  const staleJobs = await db
    .select()
    .from(executionJobs)
    .where(
      and(
        inArray(executionJobs.status, [
          "dispatched",
          "accepted",
          "running",
        ] as const),
        // Bind the cutoff explicitly: with a raw SQL left operand drizzle cannot
        // infer the column type and would send Date.toString(), which
        // PostgreSQL rejects (the sweeper failed on every tick).
        sql`GREATEST(COALESCE(${executionJobs.lastPushAt}, ${executionJobs.dispatchedAt}), COALESCE(${executionJobs.lastPollAt}, ${executionJobs.dispatchedAt})) < ${staleCutoff.toISOString()}::timestamptz`,
      ),
    )
    .limit(JOB_BATCH_SIZE)

  for (const job of staleJobs) {
    try {
      const runner = await db
        .select({
          status: runners.status,
          revokedAt: runners.revokedAt,
        })
        .from(runners)
        .where(eq(runners.id, job.runnerId))
        .limit(1)
        .then((r) => r[0])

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
        await markJobLost(job.id, "runner reported unknown")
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
          error: err instanceof Error ? err.message : String(err),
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

  const now = new Date()
  await db
    .update(executionJobs)
    .set({
      status: "lost",
      errorMessage: reason,
      finishedAt: now,
    })
    .where(eq(executionJobs.id, jobId))

  if (job.mode === "session" && job.terminalSessionId != null) {
    await db
      .update(terminalSessions)
      .set({ deletedAt: now })
      .where(
        and(
          eq(terminalSessions.id, job.terminalSessionId),
          isNull(terminalSessions.deletedAt),
        ),
      )
  }
}

// ─── 3. Terminal session expiry sweeper ─────────────────────────────────────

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

// ─── 4. Abandoned anonymous user cleanup sweeper ────────────────────────────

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
          error: err instanceof Error ? err.message : String(err),
        },
        "watchdog.sweeper-error",
      )
    })
  }
}

export function startWatchdog(): void {
  setInterval(runSafely("staleness", markStaleRunners), STALE_INTERVAL_MS)
  setInterval(runSafely("watchdog-jobs", watchdogJobs), WATCHDOG_INTERVAL_MS)
  setInterval(
    runSafely("terminal-expiry", expireTerminalSessions),
    TERMINAL_EXPIRY_INTERVAL_MS,
  )
  setInterval(
    runSafely("anonymous-cleanup", async () => {
      await cleanupAbandonedAnonymousUsers()
    }),
    ANONYMOUS_CLEANUP_INTERVAL_MS,
  )
  log.info(
    {
      staleness_ms: STALE_INTERVAL_MS,
      watchdog_ms: WATCHDOG_INTERVAL_MS,
      terminal_expiry_ms: TERMINAL_EXPIRY_INTERVAL_MS,
      anonymous_cleanup_ms: ANONYMOUS_CLEANUP_INTERVAL_MS,
    },
    "watchdog.started",
  )
}
