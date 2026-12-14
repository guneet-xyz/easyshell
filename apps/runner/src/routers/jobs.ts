// ==========================================
// jobs.* — Coordinator → Runner job status surface
//
// Implements:
//   get → return the current SQLite-backed status row mapped onto the
//         jobs.get discriminated union (polled by the coordinator watchdog
//         for in-flight terminal session jobs).
// ==========================================

import { initTRPC, TRPCError } from "@trpc/server"
import type { z } from "zod"

import { type Context } from "../context"
import { getDb } from "../db/sqlite"
import { env } from "../env"
import {
  GetJobInputSchema,
  GetJobOutputSchema,
  OOM_EXIT_CODE,
  OOM_STDERR_MESSAGE,
} from "../schemas"

const t = initTRPC.context<Context>().create()
const router = t.router
const coordinatorProcedure = t.procedure.use(({ ctx, next }) => {
  if (ctx.actor !== "coordinator") {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Coordinator credentials required",
    })
  }
  return next({ ctx })
})

type AcceptedJobRow = {
  job_id: string
  status: string
  stdout?: string | null
  stderr?: string | null
  exit_code?: number | null
  fs?: string | null
  error_message?: string | null
  started_at?: number | null
  finished_at?: number | null
}

export const jobsRouter = router({
  get: coordinatorProcedure
    .input(GetJobInputSchema)
    .query(({ input }): z.infer<typeof GetJobOutputSchema> => {
      const db = getDb(env.RUNNER_DB_PATH)
      const row = db
        .prepare("SELECT * FROM accepted_job WHERE job_id=?")
        .get(input.job_id) as AcceptedJobRow | undefined

      if (!row) return { status: "unknown" }

      switch (row.status) {
        case "accepted":
          return { status: "accepted" }
        case "starting":
        case "running":
          return { status: "running" }
        case "succeeded": {
          const startedIso = row.started_at
            ? new Date(row.started_at).toISOString()
            : new Date().toISOString()
          const finishedIso = row.finished_at
            ? new Date(row.finished_at).toISOString()
            : new Date().toISOString()
          const fsMap = row.fs
            ? (JSON.parse(row.fs) as Record<string, string>)
            : {}
          const exitCode = row.exit_code ?? 0
          const stderr = row.stderr ?? ""
          const isOom =
            exitCode === OOM_EXIT_CODE && stderr === OOM_STDERR_MESSAGE
          return {
            status: "succeeded",
            stdout: row.stdout ?? "",
            stderr,
            exit_code: exitCode,
            ...(isOom ? { oom_killed: true } : {}),
            fs: fsMap,
            started_at: startedIso,
            finished_at: finishedIso,
          }
        }
        case "failed":
          return {
            status: "failed",
            error: row.error_message ?? "unknown error",
          }
        case "cancelled":
          return { status: "cancelled" }
        case "lost":
          return {
            status: "failed",
            error: row.error_message ?? "container lost",
          }
        default:
          return { status: "unknown" }
      }
    }),
})
