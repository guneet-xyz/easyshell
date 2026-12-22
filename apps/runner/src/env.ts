import { createEnv } from "@t3-oss/env-core"
import { z } from "zod"

import {
  PROBLEM_RUNTIMES,
  ProblemRuntimeSchema,
  type ProblemRuntime,
} from "@easyshell/problems/schema"

export type RuntimeConcurrencyCaps = Partial<Record<ProblemRuntime, number>>

/**
 * Parses `RUNNER_RUNTIME_SESSION_CAPS` / `RUNNER_RUNTIME_SUBMISSION_CAPS` into
 * a strict per-runtime positive-integer concurrency cap map.
 *
 * Accepts:
 * - JSON object mapping valid `ProblemRuntime` keys to positive integers:
 *   `'{"k8s-cluster": 6, "linux-systemd": 12}'`
 * - Empty / whitespace-only string → `{}`
 *
 * Rejects invalid JSON, non-object values, unknown runtime keys, and
 * non-positive or non-integer cap values.
 */
export function parseRuntimeCapsEnv(
  raw: string,
  envName = "RUNNER_RUNTIME_SESSION_CAPS",
): RuntimeConcurrencyCaps {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return {}

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new Error(`${envName} must be valid JSON object: ${detail}`)
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${envName} JSON must be a plain object`)
  }

  const caps: RuntimeConcurrencyCaps = {}
  for (const [key, value] of Object.entries(
    parsed as Record<string, unknown>,
  )) {
    const runtimeKey = key.trim()
    const runtimeResult = ProblemRuntimeSchema.safeParse(runtimeKey)
    if (!runtimeResult.success) {
      throw new Error(
        `${envName} has unknown runtime "${key}" (expected one of: ${PROBLEM_RUNTIMES.join(", ")})`,
      )
    }
    if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
      throw new Error(
        `${envName} cap for "${runtimeResult.data}" must be a positive integer`,
      )
    }
    caps[runtimeResult.data] = value
  }
  return caps
}

/**
 * Parses `RUNNER_LABELS` into a flat `Record<string, string>`.
 *
 * Accepts either:
 * - JSON object: `'{"priority":100,"tier":"dedicated"}'` (finite numbers and
 *   booleans are coerced to strings to match the coordinator heartbeat schema)
 * - Comma-separated `key=value` pairs: `'priority=100,tier=dedicated'`
 * - Empty / whitespace-only string → `{}`
 */
export function parseRunnerLabelsEnv(raw: string): Record<string, string> {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return {}

  if (trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("RUNNER_LABELS JSON must be a plain object")
    }
    const labels: Record<string, string> = {}
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      const k = key.trim()
      if (!k) throw new Error("RUNNER_LABELS keys must be non-empty")
      if (
        typeof value === "string" ||
        (typeof value === "number" && Number.isFinite(value)) ||
        typeof value === "boolean"
      ) {
        labels[k] = String(value)
      } else {
        throw new Error(
          `RUNNER_LABELS value for "${k}" must be a string, finite number, or boolean`,
        )
      }
    }
    return labels
  }

  const labels: Record<string, string> = {}
  for (const part of trimmed.split(",")) {
    const entry = part.trim()
    if (!entry) continue
    const eqIdx = entry.indexOf("=")
    if (eqIdx <= 0) {
      throw new Error(
        `RUNNER_LABELS entry "${entry}" must be in key=value format`,
      )
    }
    const key = entry.slice(0, eqIdx).trim()
    const value = entry.slice(eqIdx + 1).trim()
    if (!key) {
      throw new Error(
        `RUNNER_LABELS entry "${entry}" must have a non-empty key`,
      )
    }
    labels[key] = value
  }
  return labels
}

export const FIRECRACKER_SNAPSHOT_SUPPORTED_RUNTIMES = [
  "k8s-cluster",
  "linux-systemd",
] as const

export type FirecrackerSnapshotRuntime =
  (typeof FIRECRACKER_SNAPSHOT_SUPPORTED_RUNTIMES)[number]

/**
 * Parses `FIRECRACKER_SNAPSHOT_RUNTIMES` (comma-separated, default
 * `"k8s-cluster"`) into a deduplicated list of validated Firecracker runtimes.
 */
export function parseSnapshotRuntimesEnv(
  raw: string,
): FirecrackerSnapshotRuntime[] {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return []

  const seen = new Set<FirecrackerSnapshotRuntime>()
  const result: FirecrackerSnapshotRuntime[] = []

  for (const part of trimmed.split(",")) {
    const token = part.trim()
    if (!token) continue
    if (token !== "k8s-cluster" && token !== "linux-systemd") {
      throw new Error(
        `Invalid FIRECRACKER_SNAPSHOT_RUNTIMES entry "${token}": expected one of ${FIRECRACKER_SNAPSHOT_SUPPORTED_RUNTIMES.join(", ")}`,
      )
    }
    if (!seen.has(token)) {
      seen.add(token)
      result.push(token)
    }
  }

  return result
}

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
      .transform((s, ctx) => {
        try {
          return parseRunnerLabelsEnv(s)
        } catch (err) {
          ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : String(err),
          })
          return z.NEVER
        }
      }),
    RUNNER_PRIORITY: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.coerce.number().int().min(-1_000_000).max(1_000_000).optional(),
    ),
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
    RUNNER_MIN_FREE_MEM_MB: z.coerce.number().int().nonnegative().default(512),
    RUNNER_MEM_WARMUP_TTL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15_000),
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
    FIRECRACKER_K8S_BOOT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1_000)
      .max(300_000)
      .default(45_000),
    FIRECRACKER_ROOTFS_SIZE_MB: z.coerce
      .number()
      .int()
      .min(512)
      .max(8_192)
      .default(2_048),
    FIRECRACKER_K8S_ROOTFS_SIZE_MB: z.coerce
      .number()
      .int()
      .min(512)
      .max(8_192)
      .default(4_096),
    FIRECRACKER_MAX_EXTRA_DISKS: z.coerce
      .number()
      .int()
      .min(0)
      .max(8)
      .default(4),
    FIRECRACKER_MAX_EXTRA_DISK_MB: z.coerce
      .number()
      .int()
      .min(16)
      .max(4_096)
      .default(1_024),
    FIRECRACKER_MAX_ROOTFS_SIZE_MB: z.coerce
      .number()
      .int()
      .min(512)
      .max(16_384)
      .default(8_192),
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
    FIRECRACKER_SNAPSHOT_ENABLED: z
      .enum(["true", "false", "1", "0"])
      .default("false")
      .transform((v) => v === "true" || v === "1"),
    FIRECRACKER_SNAPSHOT_RUNTIMES: z
      .string()
      .default("k8s-cluster")
      .transform((s, ctx) => {
        try {
          return parseSnapshotRuntimesEnv(s)
        } catch (err) {
          ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : String(err),
          })
          return z.NEVER
        }
      }),
    FIRECRACKER_SNAPSHOT_MAX_ENTRIES: z.coerce
      .number()
      .int()
      .positive()
      .max(1_000)
      .default(12),
    FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS: z.coerce
      .number()
      .int()
      .positive()
      .max(16)
      .default(1),
    FIRECRACKER_SNAPSHOT_DIR: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().trim().min(1).optional(),
    ),
    TRUSTED_SHELL_PATH: z.string().optional(),
    WORKING_DIR: z.string().default("/tmp/easyshell"),
    SUBMISSION_MAX_CONCURRENCY: z.coerce.number().int().positive().default(4),
    SESSION_MAX_CONCURRENCY: z.coerce.number().int().positive().default(64),
    RUNNER_RUNTIME_SESSION_CAPS: z
      .string()
      .default("{}")
      .transform((s, ctx) => {
        try {
          return parseRuntimeCapsEnv(s, "RUNNER_RUNTIME_SESSION_CAPS")
        } catch (err) {
          ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : String(err),
          })
          return z.NEVER
        }
      }),
    RUNNER_RUNTIME_SUBMISSION_CAPS: z
      .string()
      .default("{}")
      .transform((s, ctx) => {
        try {
          return parseRuntimeCapsEnv(s, "RUNNER_RUNTIME_SUBMISSION_CAPS")
        } catch (err) {
          ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : String(err),
          })
          return z.NEVER
        }
      }),
    SESSION_IDLE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
    RUNNER_SHUTDOWN_DRAIN_MS: z.coerce
      .number()
      .int()
      .nonnegative()
      .max(300_000)
      .default(20_000),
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
