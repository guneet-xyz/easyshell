import { z } from "zod"

import {
  LiveVerifyCheckSchema,
  LiveVerifyResultSchema,
  ProblemResourceLimitsSchema,
  ProblemRuntimeSchema,
} from "@easyshell/problems/schema"

// ─── Shared primitives ───────────────────────────────────────────────────────

export {
  LiveVerifyCheckSchema,
  LiveVerifyResultSchema,
  ProblemResourceLimitsSchema,
  ProblemRuntimeSchema,
}

export const ExecutionModeSchema = z.enum(["session", "submission"])
export const RunnerStatusSchema = z.enum([
  "active",
  "draining",
  "stale",
  "deregistered",
])
export const JobStatusSchema = z.enum([
  "dispatched",
  "accepted",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "lost",
])

// ─── runners.* ───────────────────────────────────────────────────────────────

export const HeartbeatInputSchema = z.object({
  capacity: z.object({
    session_used: z.number().int().nonnegative(),
    session_max: z.number().int().nonnegative(),
    submission_used: z.number().int().nonnegative().default(0),
    submission_max: z.number().int().nonnegative().default(0),
  }),
  labels: z.record(z.string(), z.string()).optional(),
})
export const HeartbeatOutputSchema = z.object({
  status: z.enum(["ack", "drain", "deregister"]),
})

export const DeregisterInputSchema = z.object({})
export const DeregisterOutputSchema = z.object({ ok: z.literal(true) })

// ─── jobs.* (Runner → Coordinator push) ──────────────────────────────────────

export const ReportResultInputSchema = z.object({
  job_id: z.string(),
  outcome: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("succeeded"),
      stdout: z.string(),
      stderr: z.string(),
      exit_code: z.number().int(),
      oom_killed: z.boolean().optional(),
      fs: z.record(z.string(), z.string()).default({}),
      started_at: z.string(),
      finished_at: z.string(),
    }),
    z.object({ status: z.literal("failed"), error: z.string() }),
    z.object({ status: z.literal("cancelled") }),
  ]),
})
export const ReportResultOutputSchema = z.object({ acked: z.literal(true) })

export const ReportProgressInputSchema = z.object({
  job_id: z.string(),
  state: z.enum(["accepted", "starting", "running"]),
  detail: z.string().optional(),
})
export const ReportProgressOutputSchema = z.object({ acked: z.literal(true) })

// ─── terminalSessions.* (Website → Coordinator) ───────────────────────────────

export const CreateTerminalSessionInputSchema = z.object({
  terminal_session_id: z.number().int().positive(),
  image: z.string().min(1),
  problem_id: z.number().int().positive().optional(),
  runtime: ProblemRuntimeSchema.optional(),
  resource_limits: ProblemResourceLimitsSchema.optional(),
})
export const CreateTerminalSessionOutputSchema = z.object({
  container_name: z.string(),
  runner_id: z.string(),
})

export const ExecTerminalSessionInputSchema = z.object({
  terminal_session_id: z.number().int().positive(),
  command: z.string(),
  timeout_ms: z.number().int().min(1_000).max(300_000).optional(),
})
export const ExecTerminalSessionOutputSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("success"),
    stdout: z.string(),
    stderr: z.string(),
  }),
  z.object({
    status: z.literal("error"),
    type: z.enum([
      "took_too_long",
      "session_not_running",
      "session_error",
      "critical_server_error",
      "runner_unreachable",
    ]),
    message: z.string(),
  }),
])

export const IsAliveInputSchema = z.object({
  terminal_session_id: z.number().int().positive(),
})
export const IsAliveOutputSchema = z.object({ is_running: z.boolean() })

export const KillTerminalSessionInputSchema = z.object({
  terminal_session_id: z.number().int().positive(),
})
export const KillTerminalSessionOutputSchema = z.object({ ok: z.literal(true) })

export const GetRouteInputSchema = z.object({
  terminal_session_id: z.number().int().positive(),
})
export const GetRouteOutputSchema = z
  .object({
    runner_id: z.string(),
    container_name: z.string(),
  })
  .nullable()

export const IssuePtyTicketInputSchema = z.object({
  terminal_session_id: z.number().int().positive(),
  user_id: z.string().min(1),
})
export const IssuePtyTicketOutputSchema = z.object({
  ticket: z.string(),
  expires_at: z.string(),
})

export const EvaluateTerminalSessionInputSchema = z.object({
  terminal_session_id: z.number().int().positive(),
  user_id: z.string().min(1),
})
export const EvaluateTerminalSessionOutputSchema = z.discriminatedUnion(
  "status",
  [
    z.object({
      status: z.literal("success"),
      submission_id: z.number().int().positive(),
      testcase_id: z.number().int().positive(),
      result: LiveVerifyResultSchema,
    }),
    z.object({
      status: z.literal("error"),
      type: z.enum([
        "not_found",
        "forbidden",
        "session_not_running",
        "runner_unreachable",
        "took_too_long",
        "session_error",
        "critical_server_error",
      ]),
      message: z.string(),
    }),
  ],
)

// ─── health.* ────────────────────────────────────────────────────────────────

export const HealthPingInputSchema = z.object({})
export const HealthPingOutputSchema = z.object({
  ok: z.literal(true),
  version: z.string(),
})
