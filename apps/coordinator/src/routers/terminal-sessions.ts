import crypto from "node:crypto"
import { initTRPC, TRPCError } from "@trpc/server"
import { eq } from "drizzle-orm"
import type { z } from "zod"

import {
  getUtcDateString,
  recordUserDailySolve,
} from "@easyshell/db/daily-activity"
import {
  executionJobs,
  runners,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  terminalSessionRunners,
  terminalSessions,
} from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"
import {
  DEFAULT_PROBLEM_RUNTIME,
  DEFAULT_VERIFY_COMMAND,
  resolveProblemResourceLimits,
} from "@easyshell/problems/schema"

import { type Context } from "../context"
import { db } from "../db"
import {
  CreateTerminalSessionInputSchema,
  CreateTerminalSessionOutputSchema,
  EvaluateTerminalSessionInputSchema,
  EvaluateTerminalSessionOutputSchema,
  ExecTerminalSessionInputSchema,
  ExecTerminalSessionOutputSchema,
  GetRouteInputSchema,
  GetRouteOutputSchema,
  IsAliveInputSchema,
  IsAliveOutputSchema,
  IssuePtyTicketInputSchema,
  IssuePtyTicketOutputSchema,
  KillTerminalSessionInputSchema,
  KillTerminalSessionOutputSchema,
  LiveVerifyResultSchema,
} from "../schemas"
import { generateContainerName } from "../services/job-name"
import { insertExecutionJob } from "../services/jobs"
import {
  extractTestcaseIdFromImage,
  findProblemEntryById,
  findProblemEntryByImage,
  getSidecarForTestcase,
} from "../services/problems"
import { signClientPtyTicket } from "../services/pty-ticket"
import {
  createRunnerClientFromDb,
  RUNNER_CREATE_TIMEOUT_MS,
  runnerExecTimeoutMs,
  type ExecSessionOutput,
} from "../services/runner-client"
import {
  ackRunnerMemoryReservation,
  estimateRuntimeMemoryMb,
  releaseRunnerMemory,
  reserveRunnerMemory,
  runnerHasSnapshotFor,
} from "../services/runner-memory-state"
import { pickRunnerWithReason } from "../services/runner-picker"
import {
  sanitizeJsonForPostgres,
  stripPostgresNulBytes,
} from "../services/sanitize-pg"

const log = createLogger("coordinator:terminal-sessions")

const t = initTRPC.context<Context>().create()
const router = t.router

const websiteProcedure = t.procedure.use(({ ctx, next }) => {
  if (ctx.actor !== "website") {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Website token required",
    })
  }
  return next({ ctx })
})

type ExecOutput = z.infer<typeof ExecTerminalSessionOutputSchema>

// The runner schema includes `container_locked` (session busy) which the
// coordinator's public union does not. Collapse it onto `session_error` so
// the website-facing discriminator stays stable.
function mapRunnerExecToCoordinator(
  runnerResult: ExecSessionOutput,
): ExecOutput {
  if (runnerResult.status === "success") {
    return {
      status: "success",
      stdout: runnerResult.stdout,
      stderr: runnerResult.stderr,
    }
  }
  if (runnerResult.type === "container_locked") {
    return {
      status: "error",
      type: "session_error",
      message: runnerResult.message,
    }
  }
  return {
    status: "error",
    type: runnerResult.type,
    message: runnerResult.message,
  }
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function isRunnerCapacityError(err: unknown): boolean {
  if (err instanceof TRPCError && err.code === "TOO_MANY_REQUESTS") {
    return true
  }
  if (err && typeof err === "object") {
    const record = err as {
      code?: unknown
      data?: { code?: unknown; httpStatus?: unknown }
      shape?: { data?: { code?: unknown; httpStatus?: unknown } }
    }
    if (
      record.code === "TOO_MANY_REQUESTS" ||
      record.data?.code === "TOO_MANY_REQUESTS" ||
      record.data?.httpStatus === 429 ||
      record.shape?.data?.code === "TOO_MANY_REQUESTS" ||
      record.shape?.data?.httpStatus === 429
    ) {
      return true
    }
  }
  return /\b(runner at session capacity|runner insufficient free memory|too_many_requests|no_capacity)\b/i.test(
    errMessage(err),
  )
}

export const terminalSessionsRouter = router({
  create: websiteProcedure
    .input(CreateTerminalSessionInputSchema)
    .output(CreateTerminalSessionOutputSchema)
    .mutation(async ({ input }) => {
      const problemEntry = input.problem_id
        ? await findProblemEntryById(input.problem_id)
        : await findProblemEntryByImage(input.image)
      const problemInfo = problemEntry?.info ?? null
      const testcaseId = extractTestcaseIdFromImage(input.image)
      const sidecar = getSidecarForTestcase(problemEntry, testcaseId)
      const runtime =
        input.runtime ?? problemInfo?.runtime ?? DEFAULT_PROBLEM_RUNTIME
      const resolvedLimits = resolveProblemResourceLimits(
        input.resource_limits ?? problemInfo?.resource_limits,
        "session",
      )

      const sidecarMemoryMb = sidecar?.memory_mb ?? 0
      const picked =
        sidecarMemoryMb > 0
          ? await pickRunnerWithReason(
              "session",
              runtime,
              resolvedLimits.memory_mb,
              sidecarMemoryMb,
            )
          : await pickRunnerWithReason(
              "session",
              runtime,
              resolvedLimits.memory_mb,
            )
      if (picked.status === "no_capacity") {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: `all session-capable runners are at capacity for runtime "${runtime}"`,
        })
      }
      if (picked.status === "no_matching_runtime") {
        throw new TRPCError({
          code: "SERVICE_UNAVAILABLE",
          message: `NO_MATCHING_RUNTIME:${runtime}: No active runner available for runtime "${runtime}"`,
        })
      }
      const runner = picked.runner

      const jobId = crypto.randomUUID()
      const containerName = generateContainerName()

      // Reserve the runner's exact estimated memory footprint synchronously
      // right after selection so concurrent session creates in the same 5s
      // heartbeat window deduct this workload's RAM footprint immediately.
      const reservedMemoryMb =
        estimateRuntimeMemoryMb(runtime, resolvedLimits.memory_mb, {
          snapshotEnabled: runnerHasSnapshotFor(runner.id, runtime),
        }) + sidecarMemoryMb
      reserveRunnerMemory(runner.id, jobId, reservedMemoryMb)

      try {
        await db.transaction(async (tx) => {
          await insertExecutionJob(tx, {
            id: jobId,
            containerName,
            runnerId: runner.id,
            mode: "session",
            image: input.image,
            terminalSessionId: input.terminal_session_id,
            attempt: 1,
          })
        })
      } catch (err) {
        releaseRunnerMemory(runner.id, jobId)
        throw err
      }

      try {
        const runnerClient = await createRunnerClientFromDb(runner.id, {
          timeoutMs: RUNNER_CREATE_TIMEOUT_MS,
        })
        await runnerClient.terminalSessions.create.mutate({
          container_name: containerName,
          image: input.image,
          job_id: jobId,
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
          ...(sidecar !== undefined ? { sidecar } : {}),
        })
        ackRunnerMemoryReservation(runner.id, jobId)
      } catch (err) {
        releaseRunnerMemory(runner.id, jobId)
        const msg = errMessage(err)
        await db
          .update(executionJobs)
          .set({
            status: "failed",
            errorMessage: stripPostgresNulBytes(msg),
            finishedAt: new Date(),
          })
          .where(eq(executionJobs.id, jobId))
        if (isRunnerCapacityError(err)) {
          log.warn(
            {
              terminal_session_id: input.terminal_session_id,
              runner_id: runner.id,
              container_name: containerName,
              err: msg,
            },
            "terminal-session.create.runner-at-capacity",
          )
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `runner at session capacity: ${msg}`,
          })
        }
        log.error(
          {
            terminal_session_id: input.terminal_session_id,
            runner_id: runner.id,
            container_name: containerName,
            err: msg,
          },
          "terminal-session.create.runner-error",
        )
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `runner create failed: ${msg}`,
        })
      }

      await db.insert(terminalSessionRunners).values({
        terminalSessionId: input.terminal_session_id,
        runnerId: runner.id,
        containerName,
        executionJobId: jobId,
      })

      await db
        .update(executionJobs)
        .set({ status: "running", acceptedAt: new Date() })
        .where(eq(executionJobs.id, jobId))

      log.info(
        {
          terminal_session_id: input.terminal_session_id,
          container_name: containerName,
          runner_id: runner.id,
        },
        "terminal-session.created",
      )

      return { container_name: containerName, runner_id: runner.id }
    }),

  exec: websiteProcedure
    .input(ExecTerminalSessionInputSchema)
    .output(ExecTerminalSessionOutputSchema)
    .mutation(async ({ input }): Promise<ExecOutput> => {
      const routeRows = await db
        .select()
        .from(terminalSessionRunners)
        .where(
          eq(
            terminalSessionRunners.terminalSessionId,
            input.terminal_session_id,
          ),
        )
        .limit(1)
      const route = routeRows[0]

      if (!route) {
        return {
          status: "error",
          type: "session_not_running",
          message: "session not found",
        }
      }

      const runnerRows = await db
        .select({
          status: runners.status,
          revokedAt: runners.revokedAt,
        })
        .from(runners)
        .where(eq(runners.id, route.runnerId))
        .limit(1)
      const runner = runnerRows[0]

      if (
        !runner ||
        runner.status === "stale" ||
        runner.status === "deregistered"
      ) {
        return {
          status: "error",
          type: "runner_unreachable",
          message: `runner ${route.runnerId} is ${runner?.status ?? "not found"}`,
        }
      }

      if (runner.revokedAt) {
        return {
          status: "error",
          type: "runner_unreachable",
          message: `runner ${route.runnerId} is revoked`,
        }
      }

      try {
        const runnerClient = await createRunnerClientFromDb(route.runnerId, {
          timeoutMs: runnerExecTimeoutMs(input.timeout_ms),
        })
        const runnerResult = await runnerClient.terminalSessions.exec.mutate({
          container_name: route.containerName,
          command: input.command,
          ...(input.timeout_ms !== undefined
            ? { timeout_ms: input.timeout_ms }
            : {}),
        })
        return mapRunnerExecToCoordinator(runnerResult)
      } catch (err) {
        return {
          status: "error",
          type: "critical_server_error",
          message: errMessage(err),
        }
      }
    }),

  isAlive: websiteProcedure
    .input(IsAliveInputSchema)
    .output(IsAliveOutputSchema)
    .query(async ({ input }) => {
      const routeRows = await db
        .select()
        .from(terminalSessionRunners)
        .where(
          eq(
            terminalSessionRunners.terminalSessionId,
            input.terminal_session_id,
          ),
        )
        .limit(1)
      const route = routeRows[0]

      if (!route) return { is_running: false }

      // A runner that is gone, stale, deregistered or revoked cannot be
      // serving the session (exec refuses it too).
      const runner = (
        await db
          .select({ status: runners.status, revokedAt: runners.revokedAt })
          .from(runners)
          .where(eq(runners.id, route.runnerId))
          .limit(1)
      )[0]
      if (!runner || runner.status !== "active" || runner.revokedAt)
        return { is_running: false }

      let runnerClient: Awaited<ReturnType<typeof createRunnerClientFromDb>>
      try {
        runnerClient = await createRunnerClientFromDb(route.runnerId)
      } catch {
        return { is_running: false }
      }
      // An active runner that cannot be reached is an error, not a dead
      // session: reporting it dead would make the website discard a live one.
      const result = await runnerClient.terminalSessions.isRunning.query({
        container_name: route.containerName,
      })
      return { is_running: result.is_running }
    }),

  kill: websiteProcedure
    .input(KillTerminalSessionInputSchema)
    .output(KillTerminalSessionOutputSchema)
    .mutation(async ({ input }) => {
      const routeRows = await db
        .select()
        .from(terminalSessionRunners)
        .where(
          eq(
            terminalSessionRunners.terminalSessionId,
            input.terminal_session_id,
          ),
        )
        .limit(1)
      const route = routeRows[0]

      if (!route) {
        log.warn(
          { terminal_session_id: input.terminal_session_id },
          "terminal-session.kill.not-found",
        )
        return { ok: true }
      }

      try {
        const runnerClient = await createRunnerClientFromDb(route.runnerId)
        await runnerClient.terminalSessions.kill.mutate({
          container_name: route.containerName,
        })
      } catch (err) {
        log.warn(
          {
            terminal_session_id: input.terminal_session_id,
            error: errMessage(err),
          },
          "terminal-session.kill.runner-error",
        )
      }

      await db
        .update(executionJobs)
        .set({ status: "cancelled", finishedAt: new Date() })
        .where(eq(executionJobs.id, route.executionJobId))

      log.info(
        { terminal_session_id: input.terminal_session_id },
        "terminal-session.killed",
      )

      return { ok: true }
    }),

  getRoute: websiteProcedure
    .input(GetRouteInputSchema)
    .output(GetRouteOutputSchema)
    .query(async ({ input }) => {
      const routeRows = await db
        .select()
        .from(terminalSessionRunners)
        .where(
          eq(
            terminalSessionRunners.terminalSessionId,
            input.terminal_session_id,
          ),
        )
        .limit(1)
      const route = routeRows[0]

      if (!route) return null
      return {
        runner_id: route.runnerId,
        container_name: route.containerName,
      }
    }),

  issuePtyTicket: websiteProcedure
    .input(IssuePtyTicketInputSchema)
    .output(IssuePtyTicketOutputSchema)
    .mutation(async ({ input }) => {
      const session = (
        await db
          .select({
            id: terminalSessions.id,
            userId: terminalSessions.userId,
            deletedAt: terminalSessions.deletedAt,
            expiresAt: terminalSessions.expiresAt,
          })
          .from(terminalSessions)
          .where(eq(terminalSessions.id, input.terminal_session_id))
          .limit(1)
      )[0]

      if (!session || session.deletedAt !== null) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Active terminal session not found",
        })
      }
      if (session.userId !== input.user_id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Terminal session does not belong to user",
        })
      }
      if (session.expiresAt.getTime() <= Date.now()) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Terminal session has expired",
        })
      }

      const route = (
        await db
          .select()
          .from(terminalSessionRunners)
          .where(
            eq(
              terminalSessionRunners.terminalSessionId,
              input.terminal_session_id,
            ),
          )
          .limit(1)
      )[0]

      if (!route) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Terminal session route not found",
        })
      }

      const runner = (
        await db
          .select({ status: runners.status, revokedAt: runners.revokedAt })
          .from(runners)
          .where(eq(runners.id, route.runnerId))
          .limit(1)
      )[0]

      if (!runner || runner.status !== "active" || runner.revokedAt) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `runner ${route.runnerId} is unavailable`,
        })
      }

      const { ticket, expiresAt } = signClientPtyTicket({
        sessionId: session.id,
        userId: session.userId,
        runnerId: route.runnerId,
        containerName: route.containerName,
      })

      log.info(
        {
          terminal_session_id: session.id,
          runner_id: route.runnerId,
          container_name: route.containerName,
        },
        "terminal-session.pty-ticket-issued",
      )

      return {
        ticket,
        expires_at: new Date(expiresAt).toISOString(),
      }
    }),

  evaluate: websiteProcedure
    .input(EvaluateTerminalSessionInputSchema)
    .output(EvaluateTerminalSessionOutputSchema)
    .mutation(async ({ input }) => {
      const session = (
        await db
          .select({
            id: terminalSessions.id,
            userId: terminalSessions.userId,
            problemId: terminalSessions.problemId,
            testcaseId: terminalSessions.testcaseId,
            deletedAt: terminalSessions.deletedAt,
            expiresAt: terminalSessions.expiresAt,
          })
          .from(terminalSessions)
          .where(eq(terminalSessions.id, input.terminal_session_id))
          .limit(1)
      )[0]

      if (
        !session ||
        session.deletedAt !== null ||
        session.expiresAt.getTime() <= Date.now()
      ) {
        return {
          status: "error" as const,
          type: "not_found" as const,
          message: "Active terminal session not found",
        }
      }

      if (session.userId !== input.user_id) {
        return {
          status: "error" as const,
          type: "forbidden" as const,
          message: "Terminal session does not belong to user",
        }
      }

      const route = (
        await db
          .select()
          .from(terminalSessionRunners)
          .where(
            eq(
              terminalSessionRunners.terminalSessionId,
              input.terminal_session_id,
            ),
          )
          .limit(1)
      )[0]

      if (!route) {
        return {
          status: "error" as const,
          type: "session_not_running" as const,
          message: "session not found",
        }
      }

      const runner = (
        await db
          .select({ status: runners.status, revokedAt: runners.revokedAt })
          .from(runners)
          .where(eq(runners.id, route.runnerId))
          .limit(1)
      )[0]

      if (
        !runner ||
        runner.status === "stale" ||
        runner.status === "deregistered" ||
        runner.revokedAt
      ) {
        return {
          status: "error" as const,
          type: "runner_unreachable" as const,
          message: `runner ${route.runnerId} is unavailable`,
        }
      }

      const problemEntry = await findProblemEntryById(session.problemId)
      const problemInfo = problemEntry?.info ?? null
      const verifyScript = problemEntry?.verify_script
      const verifyCommand =
        problemInfo?.verify_command ?? DEFAULT_VERIFY_COMMAND
      const sidecar = getSidecarForTestcase(problemEntry, session.testcaseId)
      const verifyViaAdminSock = sidecar?.verify_via_admin_sock === true
      const timeoutMs = problemInfo?.resource_limits?.timeout_ms

      let verifyResp
      try {
        const runnerClient = await createRunnerClientFromDb(route.runnerId, {
          timeoutMs: runnerExecTimeoutMs(timeoutMs),
        })
        verifyResp = await runnerClient.terminalSessions.verify.mutate({
          container_name: route.containerName,
          ...(verifyViaAdminSock
            ? {
                verify_via_admin_sock: true,
                ...(verifyScript
                  ? { verifyScript }
                  : problemInfo?.verify_command
                    ? { verify_command: problemInfo.verify_command }
                    : {}),
              }
            : verifyScript
              ? { verifyScript }
              : { verify_command: verifyCommand }),
          ...(timeoutMs !== undefined ? { timeout_ms: timeoutMs } : {}),
        })
      } catch (err) {
        return {
          status: "error" as const,
          type: "critical_server_error" as const,
          message: errMessage(err),
        }
      }

      if (verifyResp.status === "error") {
        return {
          status: "error" as const,
          type: verifyResp.type,
          message: verifyResp.message,
        }
      }

      const parsedVerifyResult = LiveVerifyResultSchema.safeParse(
        verifyResp.result,
      )
      if (!parsedVerifyResult.success) {
        log.warn(
          {
            terminal_session_id: session.id,
            runner_id: route.runnerId,
            problem_id: session.problemId,
            testcase_id: session.testcaseId,
          },
          "terminal-session.evaluate.invalid-verify-result",
        )
        return {
          status: "error" as const,
          type: "critical_server_error" as const,
          message: "Runner returned missing or invalid verification result",
        }
      }
      const verifyResult = sanitizeJsonForPostgres(parsedVerifyResult.data)

      const inserted = (
        await db
          .insert(submissions)
          .values({
            userId: session.userId,
            problemId: session.problemId,
            input: `[live verification — session #${session.id}]`,
          })
          .returning({
            id: submissions.id,
            submittedAt: submissions.submittedAt,
          })
      )[0]

      if (!inserted) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to record live verification submission",
        })
      }

      await db.insert(submissionTestcaseQueue).values({
        submissionId: inserted.id,
        testcaseId: session.testcaseId,
        status: "finished",
        attempts: 1,
      })

      await db.insert(submissionTestcases).values({
        submissionId: inserted.id,
        testcaseId: session.testcaseId,
        stdout: stripPostgresNulBytes(verifyResp.stdout),
        stderr: stripPostgresNulBytes(verifyResp.stderr),
        exitCode: verifyResp.exit_code,
        startedAt: new Date(verifyResp.started_at),
        finishedAt: new Date(verifyResp.finished_at),
        passed: verifyResult.passed,
        verificationResult: verifyResult,
      })

      if (verifyResult.passed) {
        try {
          await recordUserDailySolve(
            db,
            session.userId,
            getUtcDateString(inserted.submittedAt ?? new Date()),
          )
        } catch (err) {
          log.warn(
            {
              terminal_session_id: session.id,
              submission_id: inserted.id,
              user_id: session.userId,
              err: errMessage(err),
            },
            "terminal-session.evaluate.daily-activity-failed",
          )
        }
      }

      log.info(
        {
          terminal_session_id: session.id,
          submission_id: inserted.id,
          testcase_id: session.testcaseId,
          passed: verifyResult.passed,
          score: verifyResult.score,
          max_score: verifyResult.max_score,
        },
        "terminal-session.evaluated",
      )

      return {
        status: "success" as const,
        submission_id: inserted.id,
        testcase_id: session.testcaseId,
        result: verifyResult,
      }
    }),
})
