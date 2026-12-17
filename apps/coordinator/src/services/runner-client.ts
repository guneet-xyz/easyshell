// ==========================================
// runner-client.ts — typed wrapper around @trpc/client for talking to a
// runner from the coordinator side.
//
// The runner's full AppRouter type is NOT imported here. coordinator and
// runner have a mutual type dependency (runner imports coordinator's
// AppRouter for jobs.reportResult, coordinator imports runner's
// AppRouter for jobs.accept/get/cancel). Importing both would create a
// circular type graph that breaks `tsc --noEmit` for both packages.
//
// We follow the same pattern used by `apps/runner/src/workers/push-retry.ts`:
// cast `createTRPCClient<any>` to a hand-rolled minimal procedure shape
// that mirrors the runner's `jobs.*` router. Keep this in sync with
// `apps/runner/src/schemas.ts`.
// ==========================================

import { createTRPCClient, httpBatchLink } from "@trpc/client"
import { eq } from "drizzle-orm"

import { runners } from "@easyshell/db/schema"
import type {
  ExtraDiskSpec,
  LiveVerifyResult,
  NetworkMode,
  ProblemRuntime,
  SidecarSpec,
} from "@easyshell/problems/schema"

import { db } from "../db"
import { decryptSecret } from "./secret"

// ─── Procedure shapes (mirrors apps/runner/src/schemas.ts) ─────────────────

export type RunnerResourceLimitsPayload = {
  memory?: string
  memory_mb?: number
  cpus?: string | number
  network_mode?: NetworkMode
  timeout_ms?: number
  extra_disks?: ExtraDiskSpec[]
  rootfs_size_mb?: number
}

export type AcceptJobInput = {
  job_id: string
  container_name: string
  mode: "session" | "submission"
  image: string
  input?: string
  verify_script?: string
  runtime?: ProblemRuntime
  resource_limits?: RunnerResourceLimitsPayload
  sidecar?: SidecarSpec
}

export type AcceptJobOutput =
  { status: "accepted" } | { status: "at_capacity" } | { status: "duplicate" }

export type GetJobOutput =
  | { status: "unknown" }
  | { status: "accepted" }
  | { status: "running" }
  | {
      status: "succeeded"
      stdout: string
      stderr: string
      exit_code: number
      oom_killed?: boolean
      fs: Record<string, string>
      verify_result?: LiveVerifyResult
      started_at: string
      finished_at: string
    }
  | { status: "failed"; error: string }
  | { status: "cancelled" }

// Mirrors apps/runner/src/schemas.ts for terminalSessions.*. The runner's
// exec error union includes `container_locked` which the coordinator must
// map onto its own `session_error` discriminant before returning to the
// website (the coordinator schema intentionally omits it).
export type CreateSessionInput = {
  container_name: string
  image: string
  job_id?: string
  runtime?: ProblemRuntime
  resource_limits?: RunnerResourceLimitsPayload
  sidecar?: SidecarSpec
}
export type CreateSessionOutput = { ok: true }

export type ExecSessionInput = {
  container_name: string
  command: string
  timeout_ms?: number
}
export type ExecSessionOutput =
  | { status: "success"; stdout: string; stderr: string }
  | {
      status: "error"
      type:
        | "took_too_long"
        | "session_not_running"
        | "session_error"
        | "container_locked"
      message: string
    }

export type IsRunningInput = { container_name: string }
export type IsRunningOutput = { is_running: boolean }

export type KillSessionInput = { container_name: string }
export type KillSessionOutput = { ok: true }

export type VerifySessionInput = {
  container_name: string
  verify_command?: string
  verifyScript?: string
  verify_via_admin_sock?: boolean
  timeout_ms?: number
}
export type VerifySessionOutput =
  | {
      status: "success"
      result: LiveVerifyResult
      stdout: string
      stderr: string
      exit_code: number
      started_at: string
      finished_at: string
    }
  | {
      status: "error"
      type: "took_too_long" | "session_not_running" | "session_error"
      message: string
    }

export type RunnerJobsClient = {
  jobs: {
    accept: { mutate: (input: AcceptJobInput) => Promise<AcceptJobOutput> }
    get: { query: (input: { job_id: string }) => Promise<GetJobOutput> }
    cancel: {
      mutate: (input: {
        job_id: string
      }) => Promise<{ ok: true; was_running: boolean }>
    }
  }
  terminalSessions: {
    create: {
      mutate: (input: CreateSessionInput) => Promise<CreateSessionOutput>
    }
    exec: { mutate: (input: ExecSessionInput) => Promise<ExecSessionOutput> }
    isRunning: { query: (input: IsRunningInput) => Promise<IsRunningOutput> }
    kill: { mutate: (input: KillSessionInput) => Promise<KillSessionOutput> }
    verify: {
      mutate: (input: VerifySessionInput) => Promise<VerifySessionOutput>
    }
  }
}

// ─── HTTP timeouts ──────────────────────────────────────────────────────────

/**
 * Default HTTP timeout for fast control-plane calls (`jobs.accept`, `jobs.get`,
 * `jobs.cancel`, `terminalSessions.isRunning`, `terminalSessions.kill`).
 *
 * Strictly shorter than watchdog's `JOB_STALE_AFTER_MS` (10_000 ms) so a slow
 * or hung `jobs.accept` aborts and reverts before the watchdog can requeue the
 * job and risk executing it twice.
 */
export const RUNNER_CONTROL_TIMEOUT_MS = 5_000

/**
 * Minimum HTTP timeout for synchronous exec / live-verify calls
 * (`terminalSessions.exec`, `terminalSessions.verify`), leaving headroom above
 * the runner's default 30_000 ms exec ceiling.
 */
export const RUNNER_EXEC_TIMEOUT_MS = 35_000

/**
 * HTTP timeout for `terminalSessions.create`, leaving headroom above the
 * runner's 120_000 ms image-pull + container-start ceiling.
 */
export const RUNNER_CREATE_TIMEOUT_MS = 130_000

const EXEC_TIMEOUT_HEADROOM_MS = 5_000
const DEFAULT_RUNNER_EXEC_CEILING_MS = 30_000

/**
 * Computes a bounded HTTP timeout for synchronous runner exec / live-verify
 * calls so the transport never aborts before the runner's own exec timeout.
 */
export function runnerExecTimeoutMs(execTimeoutMs?: number): number {
  return Math.max(
    RUNNER_EXEC_TIMEOUT_MS,
    (execTimeoutMs ?? DEFAULT_RUNNER_EXEC_CEILING_MS) +
      EXEC_TIMEOUT_HEADROOM_MS,
  )
}

export type RunnerClientOptions = {
  /** Override the per-request HTTP timeout (defaults to `RUNNER_CONTROL_TIMEOUT_MS`). */
  timeoutMs?: number
}

type TRPCFetch = NonNullable<Parameters<typeof httpBatchLink>[0]["fetch"]>

/**
 * Wraps `fetch` with a bounded `AbortSignal.timeout(timeoutMs)`. If the caller
 * already supplied an `AbortSignal` on `init.signal`, both signals are combined
 * via `AbortSignal.any` so either cancellation or timeout aborts the request.
 */
export function createTimeoutFetch(
  timeoutMs: number,
  baseFetch?: typeof fetch,
): TRPCFetch {
  return (input, init) => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    const signal = init?.signal
      ? AbortSignal.any([init.signal, timeoutSignal])
      : timeoutSignal
    const fetchFn = baseFetch ?? globalThis.fetch
    return fetchFn(input as Parameters<typeof fetch>[0], {
      ...(init as RequestInit | undefined),
      signal,
    })
  }
}

/**
 * Builds the unauthenticated tRPC `health.ping` URL for a runner's `publicUrl`,
 * preserving any base path prefix while normalizing trailing slashes.
 */
export function buildRunnerHealthPingUrl(publicUrl: string): string {
  const base = new URL(publicUrl)
  const normalizedPath = base.pathname.replace(/\/+$/, "")
  base.pathname = `${normalizedPath}/health.ping`
  base.search = "?input=%7B%7D"
  base.hash = ""
  return base.toString()
}

/**
 * Performs a bounded HTTP `GET <runner>/health.ping?input=%7B%7D` probe.
 * Returns `true` strictly on HTTP 200 OK; any non-200 status, timeout, or
 * transport error returns `false` without throwing.
 */
export async function pingRunnerHealth(
  publicUrl: string,
  timeoutMs: number,
  baseFetch?: typeof fetch,
): Promise<boolean> {
  let url: string
  try {
    url = buildRunnerHealthPingUrl(publicUrl)
  } catch {
    return false
  }

  const fetchFn = baseFetch ?? globalThis.fetch
  try {
    const response = await fetchFn(url, {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs),
    })
    await response.body?.cancel().catch(() => {})
    return response.status === 200
  } catch {
    return false
  }
}

// ─── Factory ────────────────────────────────────────────────────────────────

export function createRunnerClientFromCreds(
  publicUrl: string,
  secret: string,
  runnerId: string,
  options?: RunnerClientOptions,
): RunnerJobsClient {
  const timeoutMs = options?.timeoutMs ?? RUNNER_CONTROL_TIMEOUT_MS
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = createTRPCClient<any>({
    links: [
      httpBatchLink({
        url: publicUrl,
        headers: {
          Authorization: `Bearer ${secret}`,
          "x-coordinator-runner-id": runnerId,
        },
        fetch: createTimeoutFetch(timeoutMs),
      }),
    ],
  })
  return raw as unknown as RunnerJobsClient
}

/**
 * Loads the runner row from DB, decrypts its secret with COORDINATOR_SECRET_KEY,
 * and returns a typed tRPC client bound to that runner.
 */
export async function createRunnerClientFromDb(
  runnerId: string,
  options?: RunnerClientOptions,
): Promise<RunnerJobsClient> {
  const row = await db
    .select({
      publicUrl: runners.publicUrl,
      secretCiphertext: runners.secretCiphertext,
      secretNonce: runners.secretNonce,
      revokedAt: runners.revokedAt,
    })
    .from(runners)
    .where(eq(runners.id, runnerId))
    .limit(1)
  const runner = row[0]
  if (!runner) throw new Error(`Runner ${runnerId} not found`)
  if (runner.revokedAt) throw new Error(`Runner ${runnerId} is revoked`)
  const secret = decryptSecret(runner.secretCiphertext, runner.secretNonce)
  return createRunnerClientFromCreds(
    runner.publicUrl,
    secret,
    runnerId,
    options,
  )
}
