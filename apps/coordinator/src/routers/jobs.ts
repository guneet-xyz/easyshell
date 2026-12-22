// ==========================================
// routers/jobs.ts — runner → coordinator push surface
//
// Procedures (all auth'd as a registered runner via x-runner-id + secret):
//
//   reportResult   — terminal-status push. For submissions, runs the
//                    passed-check, writes submission_testcase, flips the
//                    queue row to finished/failed, marks execution_job
//                    succeeded/failed/cancelled. Idempotent on the
//                    execution_job side: subsequent calls for an already-
//                    terminal job no-op with `acked: true`.
//
//   reportProgress — non-terminal status push (accepted/starting/running).
//                    Bumps lastPushAt and best-effort updates status if
//                    the job is still in flight.
// ==========================================

import { initTRPC, TRPCError } from "@trpc/server"
import { and, eq, inArray, isNull, like, sql } from "drizzle-orm"

import { recordSubmissionDailySolveIfPassed } from "@easyshell/db/daily-activity"
import {
  executionJobs,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  terminalSessions,
} from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"

import { type Context } from "../context"
import { db } from "../db"
import { env } from "../env"
import { computePassed } from "../grading/passed-check"
import {
  ReportProgressInputSchema,
  ReportProgressOutputSchema,
  ReportResultInputSchema,
  ReportResultOutputSchema,
} from "../schemas"
import {
  findProblemEntryById,
  getSidecarForTestcase,
} from "../services/problems"
import {
  sanitizeJsonForPostgres,
  stripPostgresNulBytes,
} from "../services/sanitize-pg"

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
const SYNTHETIC_MAX_ATTEMPTS_STDERR_PREFIX =
  "coordinator: max attempts exceeded"

// ─── shared helpers ────────────────────────────────────────────────────────

type DbExecutor = Pick<typeof db, "select" | "insert" | "update">

async function fetchAttempts(
  exec: DbExecutor,
  submissionId: number,
  testcaseId: number,
): Promise<number> {
  const row = await exec
    .select({ attempts: submissionTestcaseQueue.attempts })
    .from(submissionTestcaseQueue)
    .where(
      and(
        eq(submissionTestcaseQueue.submissionId, submissionId),
        eq(submissionTestcaseQueue.testcaseId, testcaseId),
      ),
    )
    .limit(1)
    .then((r) => r[0])
  return row?.attempts ?? 0
}

async function writeSyntheticFail(
  exec: DbExecutor,
  submissionId: number,
  testcaseId: number,
  message: string,
): Promise<void> {
  const now = new Date()
  await exec
    .insert(submissionTestcases)
    .values({
      submissionId,
      testcaseId,
      stdout: "",
      stderr: stripPostgresNulBytes(message),
      exitCode: -1,
      startedAt: now,
      finishedAt: now,
      passed: false,
    })
    .onConflictDoNothing()
}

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

      // Idempotency: a terminal job is a no-op, EXCEPT when an already-lost
      // session job later receives a failed/cancelled recovery push — ensure
      // the linked terminal_sessions row is soft-deleted if still open.
      if (!(IN_FLIGHT_STATUSES as readonly string[]).includes(job.status)) {
        if (
          job.status === "lost" &&
          job.mode === "session" &&
          job.terminalSessionId != null &&
          (input.outcome.status === "failed" ||
            input.outcome.status === "cancelled")
        ) {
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
              job_id: input.job_id,
              terminal_session_id: job.terminalSessionId,
              current_status: job.status,
            },
            "reportResult.idempotent-session-cleanup",
          )
        }
        log.info(
          { job_id: input.job_id, current_status: job.status },
          "reportResult.idempotent-skip",
        )
        return { acked: true as const }
      }

      const outcome = input.outcome

      if (outcome.status === "succeeded") {
        // Perform read-only grading preparation before opening the transaction
        // so problem lookups never hold a DB transaction open.
        const isSubmissionJob =
          job.mode === "submission" &&
          job.submissionId != null &&
          job.testcaseId != null
        let passed = false
        let submissionMeta: {
          problemId: number
          userId: string
          submittedAt: Date
        } | null = null
        if (isSubmissionJob) {
          const submissionRow = await db
            .select({
              problemId: submissions.problemId,
              userId: submissions.userId,
              submittedAt: submissions.submittedAt,
            })
            .from(submissions)
            .where(eq(submissions.id, job.submissionId!))
            .limit(1)
            .then((r) => r[0])

          if (submissionRow) {
            submissionMeta = submissionRow
            const problemEntry = await findProblemEntryById(
              submissionRow.problemId,
            )
            if (!problemEntry) {
              log.warn(
                {
                  job_id: input.job_id,
                  submission_id: job.submissionId,
                  testcase_id: job.testcaseId,
                  problem_id: submissionRow.problemId,
                },
                "reportResult.problem-not-found",
              )
            } else {
              const testcase = problemEntry.info.testcases.find(
                (tc) => tc.id === job.testcaseId,
              )
              const sidecar = getSidecarForTestcase(
                problemEntry,
                job.testcaseId,
              )
              const requiresVerify =
                Boolean(problemEntry.verify_script) ||
                sidecar?.verify_via_admin_sock === true ||
                problemEntry.info.grading_mode === "live_verify"
              // A negative exit code means the run timed out or was killed by
              // a signal; exit 137 / oom_killed means the container was killed
              // by the OOM killer. Neither ever passes, whatever the expectations.
              const oomKilled =
                outcome.oom_killed === true || outcome.exit_code === 137
              if (testcase && outcome.exit_code >= 0 && !oomKilled) {
                if (requiresVerify && outcome.verify_result == null) {
                  log.warn(
                    {
                      job_id: input.job_id,
                      runner_id: ctx.runnerId,
                      submission_id: job.submissionId,
                      testcase_id: job.testcaseId,
                      problem_id: submissionRow.problemId,
                      problem_slug: problemEntry.info.slug,
                      requires_verify_script: Boolean(
                        problemEntry.verify_script,
                      ),
                      requires_admin_sock:
                        sidecar?.verify_via_admin_sock === true,
                    },
                    "reportResult.missing-required-verify-result",
                  )
                  passed = false
                } else {
                  const staticPassed = computePassed(
                    {
                      stdout: outcome.stdout,
                      stderr: outcome.stderr,
                      exit_code: outcome.exit_code,
                      fs: outcome.fs,
                    },
                    {
                      expected_stdout: testcase.expected_stdout,
                      expected_stderr: testcase.expected_stderr,
                      expected_exit_code: testcase.expected_exit_code,
                      expected_fs: testcase.expected_fs,
                    },
                  )
                  passed = outcome.verify_result
                    ? staticPassed && outcome.verify_result.passed
                    : staticPassed
                }
              }
            }
          }
        }

        // Sanitize all strings and JSONB payloads after grading so Postgres
        // never rejects U+0000 in `text` (22021) or `jsonb` (22P05), while
        // preserving every `fs` key (e.g. `present.tar.gz`) and keeping
        // computePassed accurate against the raw runner output.
        const sanitizedOutcome = sanitizeJsonForPostgres(outcome)
        const sanitizedStdout = sanitizedOutcome.stdout
        const sanitizedStderr = sanitizedOutcome.stderr
        const sanitizedFs = sanitizedOutcome.fs
        const sanitizedVerifyResult = sanitizedOutcome.verify_result

        let transitioned = false
        await db.transaction(async (tx) => {
          const updated = await tx
            .update(executionJobs)
            .set({
              status: "succeeded",
              result: sanitizedOutcome,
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

          transitioned = true

          if (
            job.mode === "submission" &&
            job.submissionId != null &&
            job.testcaseId != null
          ) {
            const startedAt = new Date(outcome.started_at)
            const finishedAt = new Date(outcome.finished_at)
            await tx
              .insert(submissionTestcases)
              .values({
                submissionId: job.submissionId,
                testcaseId: job.testcaseId,
                stdout: sanitizedStdout,
                stderr: sanitizedStderr,
                exitCode: outcome.exit_code,
                fs: sanitizedFs,
                startedAt,
                finishedAt,
                passed,
                ...(sanitizedVerifyResult !== undefined
                  ? { verificationResult: sanitizedVerifyResult }
                  : {}),
              })
              .onConflictDoUpdate({
                target: [
                  submissionTestcases.submissionId,
                  submissionTestcases.testcaseId,
                ],
                set: {
                  stdout: sanitizedStdout,
                  stderr: sanitizedStderr,
                  exitCode: outcome.exit_code,
                  fs: sanitizedFs,
                  startedAt,
                  finishedAt,
                  passed,
                  verificationResult: sanitizedVerifyResult ?? null,
                },
                // Only overwrite a synthetic coordinator MAX_ATTEMPTS failure
                // row (exitCode = -1, passed = false, coordinator stderr
                // prefix) when a manual retry succeeds; real prior runner
                // results remain immutable.
                setWhere: and(
                  eq(submissionTestcases.exitCode, -1),
                  eq(submissionTestcases.passed, false),
                  like(
                    submissionTestcases.stderr,
                    `${SYNTHETIC_MAX_ATTEMPTS_STDERR_PREFIX}%`,
                  ),
                ),
              })

            await tx
              .update(submissionTestcaseQueue)
              .set({ status: "finished", updatedAt: new Date() })
              .where(
                and(
                  eq(submissionTestcaseQueue.submissionId, job.submissionId),
                  eq(submissionTestcaseQueue.testcaseId, job.testcaseId),
                ),
              )

            log.info(
              {
                job_id: input.job_id,
                submission_id: job.submissionId,
                testcase_id: job.testcaseId,
                passed,
              },
              "reportResult.succeeded",
            )
          }
        })

        // Post-commit daily-activity upsert: running outside the transaction
        // keeps grading atomic/short and ensures concurrent multi-testcase
        // completions see each other's committed queue/testcase rows under
        // READ COMMITTED isolation.
        if (
          transitioned &&
          passed &&
          isSubmissionJob &&
          submissionMeta?.userId &&
          submissionMeta.submittedAt
        ) {
          try {
            await recordSubmissionDailySolveIfPassed(
              db,
              job.submissionId!,
              submissionMeta.userId,
              submissionMeta.submittedAt,
            )
          } catch (err) {
            log.warn(
              {
                job_id: input.job_id,
                submission_id: job.submissionId,
                user_id: submissionMeta.userId,
                err: err instanceof Error ? err.message : String(err),
              },
              "reportResult.daily-activity-failed",
            )
          }
        }
      } else if (outcome.status === "failed") {
        const sanitizedError = stripPostgresNulBytes(outcome.error)
        const atCapacity = outcome.reason === "at_capacity"
        await db.transaction(async (tx) => {
          const updated = await tx
            .update(executionJobs)
            .set({
              status: "failed",
              errorMessage: sanitizedError,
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

          if (job.submissionId != null && job.testcaseId != null) {
            const attempts = await fetchAttempts(
              tx,
              job.submissionId,
              job.testcaseId,
            )

            if (!atCapacity && attempts >= env.MAX_ATTEMPTS) {
              await writeSyntheticFail(
                tx,
                job.submissionId,
                job.testcaseId,
                `coordinator: max attempts exceeded (${attempts}): ${sanitizedError}`,
              )
              await tx
                .update(submissionTestcaseQueue)
                .set({
                  status: "failed",
                  lastError: sanitizedError,
                  updatedAt: new Date(),
                })
                .where(
                  and(
                    eq(submissionTestcaseQueue.submissionId, job.submissionId),
                    eq(submissionTestcaseQueue.testcaseId, job.testcaseId),
                  ),
                )
              log.warn(
                {
                  job_id: input.job_id,
                  submission_id: job.submissionId,
                  testcase_id: job.testcaseId,
                  attempts,
                },
                "reportResult.failed.max-attempts",
              )
            } else {
              await tx
                .update(submissionTestcaseQueue)
                .set({
                  status: "pending",
                  claimedAt: null,
                  claimedBy: null,
                  lastError: sanitizedError,
                  // The learner's script never ran, so give the attempt back
                  // as the dispatcher does for an `at_capacity` accept.
                  ...(atCapacity
                    ? {
                        attempts: sql`GREATEST(${submissionTestcaseQueue.attempts} - 1, 0)`,
                      }
                    : {}),
                  updatedAt: new Date(),
                })
                .where(
                  and(
                    eq(submissionTestcaseQueue.submissionId, job.submissionId),
                    eq(submissionTestcaseQueue.testcaseId, job.testcaseId),
                  ),
                )
              log.info(
                {
                  job_id: input.job_id,
                  submission_id: job.submissionId,
                  testcase_id: job.testcaseId,
                  attempts,
                  at_capacity: atCapacity,
                },
                "reportResult.failed.requeued",
              )
            }
          }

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
