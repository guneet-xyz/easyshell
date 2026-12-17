import { createEnv } from "@t3-oss/env-core"
import { z } from "zod"

export const env = createEnv({
  server: {
    RUNNER_HOST: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().trim().min(1).optional(),
    ),
    RUNNER_PORT: z.coerce.number().int().positive().default(4200),
    RUNNER_NAME: z.string().min(1),
    RUNNER_PUBLIC_URL: z.url(),
    RUNNER_REGION: z.string().optional(),
    RUNNER_LABELS: z
      .string()
      .default("{}")
      .transform((s) => JSON.parse(s) as Record<string, string>),
    RUNNER_RUNTIME_LABELS: z
      .string()
      .optional()
      .transform((s) =>
        s
          ? s
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean)
          : [],
      ),
    RUNNER_MAX_MEMORY_MB: z.coerce
      .number()
      .int()
      .min(32)
      .max(65_536)
      .default(256),
    RUNNER_MAX_CPUS: z.coerce.number().min(0.05).max(64).default(0.5),
    RUNNER_MAX_SUBMISSION_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1_000)
      .max(600_000)
      .default(120_000),
    RUNNER_MAX_EXEC_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1_000)
      .max(300_000)
      .default(30_000),
    RUNNER_ALLOW_BRIDGE_NETWORK: z
      .enum(["true", "false", "1", "0"])
      .default("false")
      .transform((v) => v === "true" || v === "1"),
    RUNNER_ID: z.string().min(1),
    RUNNER_TOKEN: z.string().min(1),
    COORDINATOR_URL: z.url(),
    DOCKER_REGISTRY: z.string().optional(),
    RUNNER_BACKENDS: z.string().default("docker"),
    FIRECRACKER_BIN: z.string().default("/usr/local/bin/firecracker"),
    FIRECRACKER_JAILER_BIN: z.string().default("/usr/local/bin/jailer"),
    FIRECRACKER_KERNEL_PATH: z
      .string()
      .default("/var/lib/easyshell-runner/firecracker/vmlinux"),
    FIRECRACKER_AGENT_DISK_PATH: z
      .string()
      .default("/var/lib/easyshell-runner/firecracker/agent.ext4"),
    FIRECRACKER_POOL_DIR: z
      .string()
      .default("/var/lib/easyshell-runner/firecracker/pool"),
    FIRECRACKER_CHROOT_BASE_DIR: z.string().default("/srv/jailer"),
    FIRECRACKER_JAILER_UID: z.coerce.number().int().min(0).default(1000),
    FIRECRACKER_JAILER_GID: z.coerce.number().int().min(0).default(1000),
    FIRECRACKER_VSOCK_PORT: z.coerce
      .number()
      .int()
      .min(1)
      .max(65_535)
      .default(10789),
    FIRECRACKER_BOOT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1_000)
      .max(120_000)
      .default(15_000),
    FIRECRACKER_DEFAULT_VCPUS: z.coerce
      .number()
      .int()
      .min(1)
      .max(16)
      .default(2),
    FIRECRACKER_DEFAULT_MEM_MIB: z.coerce
      .number()
      .int()
      .min(128)
      .max(16_384)
      .default(512),
    FIRECRACKER_REFLINK_MODE: z.enum(["always", "auto"]).default("always"),
    TRUSTED_SHELL_PATH: z.string().optional(),
    WORKING_DIR: z.string().default("/tmp/easyshell"),
    SUBMISSION_MAX_CONCURRENCY: z.coerce.number().int().positive().default(4),
    SESSION_MAX_CONCURRENCY: z.coerce.number().int().positive().default(64),
    SESSION_IDLE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
    RUNNER_DB_PATH: z.string().default("/var/lib/easyshell-runner/runner.db"),
    STARTUP_PROBE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .max(300_000)
      .default(15_000),
    SKIP_STARTUP_PROBES: z
      .enum(["true", "false", "1", "0"])
      .default("false")
      .transform((v) => v === "true" || v === "1"),
    LOG_LEVEL: z
      .enum(["trace", "debug", "info", "warn", "error", "fatal"])
      .default("info"),
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
})
