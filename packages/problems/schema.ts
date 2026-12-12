import { z } from "zod"

const FsSchema = z.record(z.string(), z.union([z.string(), z.null()]))
export type FsType = z.infer<typeof FsSchema>

export const PROBLEM_RUNTIMES = [
  "alpine-shell",
  "linux-container",
  "linux-systemd",
  "docker-dind",
  "k8s-cluster",
] as const

export const ProblemRuntimeSchema = z.enum(PROBLEM_RUNTIMES)
export type ProblemRuntime = z.infer<typeof ProblemRuntimeSchema>
export const DEFAULT_PROBLEM_RUNTIME: ProblemRuntime = "alpine-shell"

export const NETWORK_MODES = ["none", "bridge"] as const
export const NetworkModeSchema = z.enum(NETWORK_MODES)
export type NetworkMode = z.infer<typeof NetworkModeSchema>

export const TERMINAL_MODES = ["line", "pty"] as const
export const TerminalModeSchema = z.enum(TERMINAL_MODES)
export type TerminalMode = z.infer<typeof TerminalModeSchema>
export const DEFAULT_TERMINAL_MODE: TerminalMode = "pty"

export const GRADING_MODES = ["script", "live_verify"] as const
export const GradingModeSchema = z.enum(GRADING_MODES)
export type GradingMode = z.infer<typeof GradingModeSchema>
export const DEFAULT_GRADING_MODE: GradingMode = "script"

export const DEFAULT_VERIFY_COMMAND = "/verify.sh"

export const LiveVerifyCheckSchema = z.object({
  name: z.string().min(1),
  passed: z.boolean(),
  message: z.string().optional(),
  weight: z.number().positive().optional(),
})
export type LiveVerifyCheck = z.infer<typeof LiveVerifyCheckSchema>

export const LiveVerifyResultSchema = z.object({
  passed: z.boolean(),
  score: z.number().nonnegative(),
  max_score: z.number().nonnegative(),
  checks: z.array(LiveVerifyCheckSchema),
})
export type LiveVerifyResult = z.infer<typeof LiveVerifyResultSchema>

export function resolveVerifyCommand(command: string | undefined): string {
  return command ?? DEFAULT_VERIFY_COMMAND
}

export const DEFAULT_RESOURCE_LIMITS = {
  memory_mb: 64,
  cpus: 0.1,
  network_mode: "none" as NetworkMode,
  submission_timeout_ms: 30_000,
  exec_timeout_ms: 5_000,
} as const

export const ProblemResourceLimitsSchema = z
  .object({
    memory_mb: z.number().int().min(32).max(16_384).optional(),
    cpus: z.number().min(0.05).max(16).optional(),
    network_mode: NetworkModeSchema.optional(),
    timeout_ms: z.number().int().min(1_000).max(600_000).optional(),
  })
  .strict()

export type ProblemResourceLimits = z.infer<typeof ProblemResourceLimitsSchema>

export type ResolvedResourceLimits = {
  memory_mb: number
  cpus: number
  network_mode: NetworkMode
  timeout_ms: number
}

export function resolveProblemResourceLimits(
  limits: ProblemResourceLimits | undefined,
  mode: "submission" | "session" = "submission",
): ResolvedResourceLimits {
  return {
    memory_mb: limits?.memory_mb ?? DEFAULT_RESOURCE_LIMITS.memory_mb,
    cpus: limits?.cpus ?? DEFAULT_RESOURCE_LIMITS.cpus,
    network_mode: limits?.network_mode ?? DEFAULT_RESOURCE_LIMITS.network_mode,
    timeout_ms:
      limits?.timeout_ms ??
      (mode === "session"
        ? DEFAULT_RESOURCE_LIMITS.exec_timeout_ms
        : DEFAULT_RESOURCE_LIMITS.submission_timeout_ms),
  }
}

export const PROBLEM_TAGS = [
  "shell-basics",
  "scripting",
  "files",
  "text-processing",
  "regex",
  "json",
  "csv",
  "logs",
  "archives",
  "encoding",
  "http",
  "networking",
  "storage",
  "permissions",
  "users",
  "processes",
  "services",
  "scheduling",
  "operations",
  "security",
  "troubleshooting",
  "git",
  "lfcs",
] as const

export const ProblemTagSchema = z.enum(PROBLEM_TAGS)
export type ProblemTag = z.infer<typeof ProblemTagSchema>

export const MIN_PROBLEM_TAGS = 1
export const MAX_PROBLEM_TAGS = 4

export const ProblemTagsSchema = z
  .array(ProblemTagSchema)
  .min(MIN_PROBLEM_TAGS, `A problem must have at least ${MIN_PROBLEM_TAGS} tag`)
  .max(MAX_PROBLEM_TAGS, `A problem can have at most ${MAX_PROBLEM_TAGS} tags`)
  .refine((tags) => new Set(tags).size === tags.length, {
    message: "Problem tags must not contain duplicates",
  })

export const ProblemConfigSchema = z
  .object({
    id: z.number(),
    slug: z.string().refine((val) => RegExp(/^[a-z0-9\-]*[a-z0-9]$/).test(val)),
    title: z
      .string()
      .nonempty()
      .refine((val) => !val.startsWith(" "))
      .refine((val) => !val.endsWith(" ")),
    description: z.string().nonempty(),
    difficulty: z.enum(["easy", "medium", "hard"]),
    tags: ProblemTagsSchema,
    runtime: ProblemRuntimeSchema.default(DEFAULT_PROBLEM_RUNTIME),
    resource_limits: ProblemResourceLimitsSchema.optional(),
    terminal_mode: TerminalModeSchema.default(DEFAULT_TERMINAL_MODE),
    grading_mode: GradingModeSchema.default(DEFAULT_GRADING_MODE),
    verify_command: z.string().min(1).optional(),
    testcases: z.array(
      z.object({
        id: z.number().positive(),
        public: z.boolean().default(false),
        expected_stdout: z.string().optional(),
        expected_stderr: z.string().optional(),
        expected_exit_code: z.number().optional(),
        expected_fs: FsSchema.optional(),
        daemonSetup: z
          .function({
            input: [
              z.object({
                image_dir: z.string(),
                testcase_dir: z.string(),
                problem_dir: z.string(),
              }),
            ],
            output: z.promise(z.string()),
          })
          .optional(),
      }),
    ),
    tests: z
      .array(
        z.object({
          testcase: z.union([
            z.number().positive(),
            z.literal("all"),
            z.array(z.number().positive()),
          ]),
          input: z.string(),
          pass: z.boolean(),
        }),
      )
      .optional(),
  })
  .strict()

// Author-facing config input type: optional fields with defaults (such as
// `runtime` and `resource_limits`) remain optional so existing problem configs
// do not need to declare them.
export type ProblemConfig = z.input<typeof ProblemConfigSchema>
export type ParsedProblemConfig = z.output<typeof ProblemConfigSchema>

export const ProblemInfoSchema = z.object({
  id: z.number(),
  slug: z.string().refine((val) => RegExp(/^[a-z0-9\-]*[a-z0-9]$/).test(val)),
  title: z
    .string()
    .nonempty()
    .refine((val) => !val.startsWith(" "))
    .refine((val) => !val.endsWith(" ")),
  description: z.string().nonempty(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  tags: ProblemTagsSchema,
  runtime: ProblemRuntimeSchema.default(DEFAULT_PROBLEM_RUNTIME),
  resource_limits: ProblemResourceLimitsSchema.optional(),
  terminal_mode: TerminalModeSchema.default(DEFAULT_TERMINAL_MODE),
  grading_mode: GradingModeSchema.default(DEFAULT_GRADING_MODE),
  verify_command: z.string().min(1).optional(),
  testcases: z.array(
    z.object({
      id: z.number().positive(),
      public: z.boolean().default(false),
      expected_stdout: z.string().optional(),
      expected_stderr: z.string().optional(),
      expected_exit_code: z.number().optional(),
      expected_fs: FsSchema.optional(),
    }),
  ),
})

export type ProblemInfo = z.infer<typeof ProblemInfoSchema>
