import { createEnv } from "@t3-oss/env-core"
import { z } from "zod"

import { DEFAULT_MAX_ATTEMPTS } from "@easyshell/db/exam-grading"

const HEX_64_RE = /^[0-9a-fA-F]{64}$/

/** Environment variables for the **coordinator** app (`@easyshell/coordinator`). */
export const env = createEnv({
  server: {
    DATABASE_URL: z.url(),
    WEBSITE_TOKEN: z.string().min(1),
    COORDINATOR_PORT: z.coerce.number().int().positive().default(4100),
    COORDINATOR_DRAIN_DELAY_MS: z.coerce
      .number()
      .int()
      .nonnegative()
      .max(60_000)
      .default(2_000),
    MAX_ATTEMPTS: z.coerce
      .number()
      .int()
      .positive()
      .default(DEFAULT_MAX_ATTEMPTS),
    MAX_IN_FLIGHT_DISPATCHES: z.coerce.number().int().positive().default(16),
    WATCHDOG_PING_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .max(300_000)
      .default(3_000),
    WATCHDOG_PING_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .max(60_000)
      .default(2_000),
    WATCHDOG_MAX_MISSED_PINGS: z.coerce
      .number()
      .int()
      .nonnegative()
      .max(100)
      .default(3),
    PTY_UPSTREAM_PING_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .max(300_000)
      .default(3_000),
    PTY_UPSTREAM_MAX_MISSED_PONGS: z.coerce
      .number()
      .int()
      .nonnegative()
      .max(100)
      .default(3),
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
    // 32-byte hex (64 hex chars) for AES-256-GCM runner secret encryption.
    // Required when NODE_ENV === "production"; optional in dev/test.
    COORDINATOR_SECRET_KEY: z
      .string()
      .regex(
        HEX_64_RE,
        "COORDINATOR_SECRET_KEY must be a 64-character hex string (32 bytes)",
      )
      .optional(),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
})

if (env.NODE_ENV === "production" && !env.COORDINATOR_SECRET_KEY) {
  throw new Error(
    "COORDINATOR_SECRET_KEY is required when NODE_ENV=production (must be a 64-character hex string / 32 bytes; generate with `openssl rand -hex 32`)",
  )
}
