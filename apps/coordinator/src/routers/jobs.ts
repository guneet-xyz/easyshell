// ==========================================
// routers/jobs.ts — runner → coordinator push surface
//
// Procedures (all auth'd as a registered runner via x-runner-id + secret):
//
//   reportResult   — terminal-status push for session execution jobs. Marks
//                    execution_job succeeded/failed/cancelled and soft-deletes
//                    the associated terminal_session row. Idempotent on the
//                    execution_job side: subsequent calls for an already-
//                    terminal job no-op with `acked: true`.
//
//   reportProgress — non-terminal status push (accepted/starting/running).
//                    Bumps lastPushAt and best-effort updates status if
//                    the job is still in flight.
// ==========================================

import { initTRPC, TRPCError } from "@trpc/server"
import { and, eq, inArray, isNull } from "drizzle-orm"

import { executionJobs, terminalSessions } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"

import { type Context } from "../context"
import { db } from "../db"
import {
  ReportProgressInputSchema,
  ReportProgressOutputSchema,
  ReportResultInputSchema,
  ReportResultOutputSchema,
} from "../schemas"

const log = createLogger("coordinator:jobs")

const t = initTRPC.context<Context>().create()
const router = t.router

const runnerProcedure = t.procedure.use(({ ctx, next }) => {
  if (ctx.actor !== "runner" || !ctx.runnerId) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Runner credentials required",
    })
  }
  return next({ ctx: { ...ctx, runnerId: ctx.runnerId } })
})

const IN_FLIGHT_STATUSES = ["dispatched", "accepted", "running"] as const

// ─── shared helpers ────────────────────────────────────────────────────────

type DbExecutor = Pick<typeof db, "select" | "insert" | "update">

async function handleZeroRowsUpdated(
  tx: DbExecutor,
  jobId: string,
  callerRunnerId: string,
): Promise<void> {
  const current = await tx
    .select({ runnerId: executionJobs.runnerId, status: executionJobs.status })
    .from(executionJobs)
    .where(eq(executionJobs.id, jobId))
    .limit(1)
    .then((r) => r[0])

  if (current && current.runnerId !== callerRunnerId) {
    log.warn(
      {
        job_id: jobId,
        caller_runner_id: callerRunnerId,
        owner_runner_id: current.runnerId,
      },
      "reportResult.runner-mismatch-midflight",
    )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Job does not belong to this runner",
    })
  }

  log.info(
    { job_id: jobId, current_status: current?.status ?? "missing" },
    "reportResult.concurrent-skip",
  )
}

async function markTerminalSessionEnded(
  tx: DbExecutor,
  job: { mode: string; terminalSessionId: number | null },
): Promise<void> {
  if (job.mode === "session" && job.terminalSessionId != null) {
    await tx
      .update(terminalSessions)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(terminalSessions.id, job.terminalSessionId),
          isNull(terminalSessions.deletedAt),
        ),
      )
  }
}

// ─── router ────────────────────────────────────────────────────────────────

export const jobsRouter = router({
  reportResult: runnerProcedure
    .input(ReportResultInputSchema)
    .output(ReportResultOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const job = await db
        .select()
        .from(executionJobs)
        .where(eq(executionJobs.id, input.job_id))
        .limit(1)
        .then((r) => r[0])

      if (!job) {
        log.warn({ job_id: input.job_id }, "reportResult.job-not-found")
        return { acked: true as const }
      }

      if (job.runnerId !== ctx.runnerId) {
        log.warn(
          {
            job_id: input.job_id,
            caller_runner_id: ctx.runnerId,
            owner_runner_id: job.runnerId,
          },
          "reportResult.runner-mismatch",
        )
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Job does not belong to this runner",
        })
      }

      // Idempotency: a terminal job is a no-op.
      if (!(IN_FLIGHT_STATUSES as readonly string[]).includes(job.status)) {
        log.info(
          { job_id: input.job_id, current_status: job.status },
          "reportResult.idempotent-skip",
        )
        return { acked: true as const }
      }

      const outcome = input.outcome

      if (outcome.status === "succeeded") {
        await db.transaction(async (tx) => {
          const updated = await tx
            .update(executionJobs)
            .set({
              status: "succeeded",
              result: outcome,
              lastPushAt: new Date(),
              finishedAt: new Date(outcome.finished_at),
            })
            .where(
              and(
                eq(executionJobs.id, input.job_id),
                eq(executionJobs.runnerId, ctx.runnerId),
                inArray(executionJobs.status, IN_FLIGHT_STATUSES),
              ),
            )
            .returning({ id: executionJobs.id })

          if (updated.length === 0) {
            await handleZeroRowsUpdated(tx, input.job_id, ctx.runnerId)
            return
          }

          await markTerminalSessionEnded(tx, job)
          log.info({ job_id: input.job_id }, "reportResult.succeeded")
        })
      } else if (outcome.status === "failed") {
        await db.transaction(async (tx) => {
          const updated = await tx
            .update(executionJobs)
            .set({
              status: "failed",
              errorMessage: outcome.error,
              lastPushAt: new Date(),
              finishedAt: new Date(),
            })
            .where(
              and(
                eq(executionJobs.id, input.job_id),
                eq(executionJobs.runnerId, ctx.runnerId),
                inArray(executionJobs.status, IN_FLIGHT_STATUSES),
              ),
            )
            .returning({ id: executionJobs.id })

          if (updated.length === 0) {
            await handleZeroRowsUpdated(tx, input.job_id, ctx.runnerId)
            return
          }

          await markTerminalSessionEnded(tx, job)
          log.warn(
            { job_id: input.job_id, error: outcome.error },
            "reportResult.failed",
          )
        })
      } else {
        // cancelled
        await db.transaction(async (tx) => {
          const updated = await tx
            .update(executionJobs)
            .set({
              status: "cancelled",
              lastPushAt: new Date(),
              finishedAt: new Date(),
            })
            .where(
              and(
                eq(executionJobs.id, input.job_id),
                eq(executionJobs.runnerId, ctx.runnerId),
                inArray(executionJobs.status, IN_FLIGHT_STATUSES),
              ),
            )
            .returning({ id: executionJobs.id })

          if (updated.length === 0) {
            await handleZeroRowsUpdated(tx, input.job_id, ctx.runnerId)
            return
          }

          await markTerminalSessionEnded(tx, job)
          log.info({ job_id: input.job_id }, "reportResult.cancelled")
        })
      }

      return { acked: true as const }
    }),

  reportProgress: runnerProcedure
    .input(ReportProgressInputSchema)
    .output(ReportProgressOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const job = await db
        .select({ runnerId: executionJobs.runnerId })
        .from(executionJobs)
        .where(eq(executionJobs.id, input.job_id))
        .limit(1)
        .then((r) => r[0])

      if (!job) {
        log.warn({ job_id: input.job_id }, "reportProgress.job-not-found")
        return { acked: true as const }
      }

      if (job.runnerId !== ctx.runnerId) {
        log.warn(
          {
            job_id: input.job_id,
            caller_runner_id: ctx.runnerId,
            owner_runner_id: job.runnerId,
          },
          "reportProgress.runner-mismatch",
        )
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Job does not belong to this runner",
        })
      }

      const statusMap = {
        accepted: "accepted",
        starting: "running",
        running: "running",
      } as const
      await db
        .update(executionJobs)
        .set({
          status: statusMap[input.state],
          lastPushAt: new Date(),
        })
        .where(
          and(
            eq(executionJobs.id, input.job_id),
            eq(executionJobs.runnerId, ctx.runnerId),
            inArray(executionJobs.status, IN_FLIGHT_STATUSES),
          ),
        )
      return { acked: true as const }
    }),
})
