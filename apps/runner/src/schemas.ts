import { z } from "zod"

import {
  LiveVerifyCheckSchema,
  LiveVerifyResultSchema,
  NetworkModeSchema,
  ProblemRuntimeSchema,
  SidecarSpecSchema,
} from "@easyshell/problems/schema"

export {
  LiveVerifyCheckSchema,
  LiveVerifyResultSchema,
  NetworkModeSchema,
  SidecarSpecSchema,
}

// ─── Shared runtime & resource-limit primitives ──────────────────────────────

export const RuntimeSchema = ProblemRuntimeSchema

export const RunnerResourceLimitsInputSchema = z.object({
  memory_mb: z.number().int().positive().optional(),
  memory: z.string().optional(),
  cpus: z.union([z.number().positive(), z.string()]).optional(),
  network_mode: NetworkModeSchema.optional(),
  timeout_ms: z.number().int().positive().optional(),
  extra_disks: z
    .array(
      z.object({
        size_mb: z.number().int().positive(),
      }),
    )
    .optional(),
  rootfs_size_mb: z.number().int().positive().optional(),
})

/** Exit code for SIGKILL / Linux OOM killer (128 + 9). */
export const OOM_EXIT_CODE = 137
/** Clear stderr note recorded when a submission container is OOM-killed. */
export const OOM_STDERR_MESSAGE = "Process killed: out of memory (exit 137)"
/**
 * `accepted_job.exit_code` of a `failed` row whose workload never ran because
 * the runner was out of capacity; pushed as `reason: "at_capacity"`. Failed rows
 * have no guest exit code, so only host admission code can write this. Never
 * infer it from `error_message`, which can contain text chosen by the guest.
 */
export const AT_CAPACITY_EXIT_CODE = 75
/** Maximum UTF-8 byte length for a host-piped verification script. */
export const MAX_VERIFY_SCRIPT_BYTES = 65_536

export const VerifyScriptSchema = z
  .string()
  .min(1)
  .max(MAX_VERIFY_SCRIPT_BYTES)
  .refine((s) => Buffer.byteLength(s, "utf8") <= MAX_VERIFY_SCRIPT_BYTES, {
    message: `verify_script must not exceed ${MAX_VERIFY_SCRIPT_BYTES} bytes`,
  })

// ─── jobs.* (Coordinator → Runner dispatch) ───────────────────────────────────

export const AcceptJobInputSchema = z.object({
  job_id: z.string(),
  container_name: z.string(),
  mode: z.enum(["session", "submission"]),
  image: z.string().min(1),
  input: z.string().optional(),
  verify_script: VerifyScriptSchema.optional(),
  runtime: RuntimeSchema.optional(),
  resource_limits: RunnerResourceLimitsInputSchema.optional(),
  sidecar: SidecarSpecSchema.optional(),
})
export const AcceptJobOutputSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("accepted") }),
  z.object({ status: z.literal("at_capacity") }),
  z.object({ status: z.literal("duplicate") }),
])

export const GetJobInputSchema = z.object({ job_id: z.string() })
export const GetJobOutputSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unknown") }),
  z.object({ status: z.literal("accepted") }),
  z.object({ status: z.literal("running") }),
  z.object({
    status: z.literal("succeeded"),
    stdout: z.string(),
    stderr: z.string(),
    exit_code: z.number().int(),
    oom_killed: z.boolean().optional(),
    fs: z.record(z.string(), z.string()).default({}),
    verify_result: LiveVerifyResultSchema.optional(),
    started_at: z.string(),
    finished_at: z.string(),
  }),
  z.object({ status: z.literal("failed"), error: z.string() }),
  z.object({ status: z.literal("cancelled") }),
])

export const CancelJobInputSchema = z.object({ job_id: z.string() })
export const CancelJobOutputSchema = z.object({
  ok: z.literal(true),
  was_running: z.boolean(),
})

// ─── terminalSessions.* (Coordinator → Runner) ───────────────────────────────

export const CreateSessionInputSchema = z.object({
  container_name: z.string(),
  image: z.string().min(1),
  // The coordinator's execution_job id, so job status polls and the final
  // result push refer to the same job on both sides.
  job_id: z.string().min(1).max(64).optional(),
  runtime: RuntimeSchema.optional(),
  resource_limits: RunnerResourceLimitsInputSchema.optional(),
  sidecar: SidecarSpecSchema.optional(),
})
export const CreateSessionOutputSchema = z.object({ ok: z.literal(true) })

export const ExecSessionInputSchema = z.object({
  container_name: z.string(),
  command: z.string(),
  timeout_ms: z.number().int().positive().optional(),
})
export const ExecSessionOutputSchema = z.discriminatedUnion("status", [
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
      "container_locked",
    ]),
    message: z.string(),
  }),
])

export const IsRunningInputSchema = z.object({ container_name: z.string() })
export const IsRunningOutputSchema = z.object({ is_running: z.boolean() })

export const KillSessionInputSchema = z.object({ container_name: z.string() })
export const KillSessionOutputSchema = z.object({ ok: z.literal(true) })

export const VerifySessionInputSchema = z.object({
  container_name: z.string(),
  verify_command: z.string().min(1).optional(),
  verifyScript: z
    .string()
    .min(1)
    .max(MAX_VERIFY_SCRIPT_BYTES)
    .refine((s) => Buffer.byteLength(s, "utf8") <= MAX_VERIFY_SCRIPT_BYTES, {
      message: `verifyScript must not exceed ${MAX_VERIFY_SCRIPT_BYTES} bytes`,
    })
    .optional(),
  verify_via_admin_sock: z.boolean().optional(),
  timeout_ms: z.number().int().positive().optional(),
})
export const VerifySessionOutputSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("success"),
    result: LiveVerifyResultSchema,
    stdout: z.string(),
    stderr: z.string(),
    exit_code: z.number().int(),
    started_at: z.string(),
    finished_at: z.string(),
  }),
  z.object({
    status: z.literal("error"),
    type: z.enum(["took_too_long", "session_not_running", "session_error"]),
    message: z.string(),
  }),
])

// ─── health.* ────────────────────────────────────────────────────────────────

export const HealthPingInputSchema = z.object({})
export const HealthPingOutputSchema = z.object({
  ok: z.literal(true),
  version: z.string(),
})

export const HealthCapacityInputSchema = z.object({})
export const HostMemoryStatsSchema = z.object({
  mem_total_mb: z.number().int().nonnegative(),
  mem_available_mb: z.number().int().nonnegative(),
  min_free_mem_mb: z.number().int().nonnegative(),
  pending_warmup_mem_mb: z.number().int().nonnegative(),
  effective_free_mem_mb: z.number().int().nonnegative(),
  snapshot_runtimes: z.array(z.string()).optional(),
})
export const HealthCapacityOutputSchema = z.object({
  session_used: z.number().int().nonnegative(),
  session_max: z.number().int().nonnegative(),
  submission_used: z.number().int().nonnegative(),
  submission_max: z.number().int().nonnegative(),
  host_memory: HostMemoryStatsSchema.optional(),
})
