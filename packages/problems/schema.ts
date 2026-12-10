import { z } from "zod"

const FsSchema = z.record(z.string(), z.union([z.string(), z.null()]))
export type FsType = z.infer<typeof FsSchema>

export const PROBLEM_RUNTIMES = [
  "alpine-shell",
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
    tags: z
      .array(
        z
          .string()
          .nonempty()
          .refine((val) => !val.startsWith(" "))
          .refine((val) => !val.endsWith(" ")),
      )
      .default([]),
    runtime: ProblemRuntimeSchema.default(DEFAULT_PROBLEM_RUNTIME),
    resource_limits: ProblemResourceLimitsSchema.optional(),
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
  tags: z
    .array(
      z
        .string()
        .nonempty()
        .refine((val) => !val.startsWith(" "))
        .refine((val) => !val.endsWith(" ")),
    )
    .default([]),
  runtime: ProblemRuntimeSchema.default(DEFAULT_PROBLEM_RUNTIME),
  resource_limits: ProblemResourceLimitsSchema.optional(),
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
