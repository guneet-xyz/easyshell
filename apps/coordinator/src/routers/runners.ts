import { initTRPC, TRPCError } from "@trpc/server"
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm"

import { runnerHeartbeats, runners } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"

import { type Context } from "../context"
import { db } from "../db"
import {
  DeregisterInputSchema,
  DeregisterOutputSchema,
  DrainInputSchema,
  DrainOutputSchema,
  HeartbeatInputSchema,
  HeartbeatOutputSchema,
} from "../schemas"
import {
  deleteRunnerMemoryState,
  updateRunnerHostMemory,
} from "../services/runner-memory-state"
import { resetRunnerMissedPings } from "../services/runner-ping-state"

const log = createLogger("coordinator:runners")

const t = initTRPC.context<Context>().create()
const router = t.router
const procedure = t.procedure

// Auth guard — per-runner secret (runnerId required)
const runnerProcedure = procedure.use(({ ctx, next }) => {
  if (ctx.actor !== "runner" || !ctx.runnerId) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Runner credentials required",
    })
  }
  return next({ ctx: { ...ctx, runnerId: ctx.runnerId } })
})

export const runnersRouter = router({
  heartbeat: runnerProcedure
    .input(HeartbeatInputSchema)
    .output(HeartbeatOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const now = new Date()
      const hasLabels =
        input.labels !== undefined && Object.keys(input.labels).length > 0
      await db
        .update(runners)
        .set(
          hasLabels
            ? {
                lastSeenAt: now,
                labels: sql`COALESCE(${runners.labels}, '{}'::jsonb) || ${JSON.stringify(input.labels)}::jsonb`,
              }
            : { lastSeenAt: now },
        )
        .where(eq(runners.id, ctx.runnerId))

      // The watchdog marks a silent runner stale; a heartbeat brings it back.
      // Without this a runner down for over 30s (or not started within 30s of
      // being created) never received work again.
      // A freshly booted runner sends `status: "active"` on its initial
      // heartbeat so a runner that gracefully drained before restart reliably
      // transitions `draining -> active`, while normal periodic heartbeats
      // (without `status`) leave `draining` and `deregistered` runners untouched.
      const reactivatableStatuses =
        input.status === "active"
          ? (["stale", "draining"] as const)
          : (["stale"] as const)
      await db
        .update(runners)
        .set({ status: "active" })
        .where(
          and(
            eq(runners.id, ctx.runnerId),
            inArray(runners.status, [...reactivatableStatuses]),
            isNull(runners.revokedAt),
          ),
        )

      await db
        .insert(runnerHeartbeats)
        .values({
          runnerId: ctx.runnerId,
          reportedAt: now,
          sessionConcurrencyUsed: input.capacity.session_used,
          sessionConcurrencyMax: input.capacity.session_max,
          submissionConcurrencyUsed: input.capacity.submission_used,
          submissionConcurrencyMax: input.capacity.submission_max,
        })
        .onConflictDoUpdate({
          target: runnerHeartbeats.runnerId,
          set: {
            reportedAt: now,
            sessionConcurrencyUsed: input.capacity.session_used,
            sessionConcurrencyMax: input.capacity.session_max,
            submissionConcurrencyUsed: input.capacity.submission_used,
            submissionConcurrencyMax: input.capacity.submission_max,
          },
        })

      resetRunnerMissedPings(ctx.runnerId)
      if (input.host_memory) {
        updateRunnerHostMemory(ctx.runnerId, input.host_memory)
      }

      log.debug({ runner_id: ctx.runnerId }, "runner.heartbeat")
      return { status: "ack" as const }
    }),

  drain: runnerProcedure
    .input(DrainInputSchema)
    .output(DrainOutputSchema)
    .mutation(async ({ ctx }) => {
      await db
        .update(runners)
        .set({ status: "draining" })
        .where(
          and(
            eq(runners.id, ctx.runnerId),
            isNull(runners.revokedAt),
            ne(runners.status, "deregistered"),
          ),
        )
      log.info({ runner_id: ctx.runnerId }, "runner.draining")
      return { ok: true as const }
    }),

  deregister: runnerProcedure
    .input(DeregisterInputSchema)
    .output(DeregisterOutputSchema)
    .mutation(async ({ ctx }) => {
      await db
        .update(runners)
        .set({ status: "deregistered", deregisteredAt: new Date() })
        .where(eq(runners.id, ctx.runnerId))
      deleteRunnerMemoryState(ctx.runnerId)
      log.info({ runner_id: ctx.runnerId }, "runner.deregistered")
      return { ok: true as const }
    }),
})
