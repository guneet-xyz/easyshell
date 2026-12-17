import { createLogger } from "@easyshell/logger"

import { dockerPing } from "../docker/cli"
import { env } from "../env"
import type { RuntimeRegistry } from "../runtime/registry"

const log = createLogger("runner:startup-probe")

export const DEFAULT_STARTUP_PROBE_TIMEOUT_MS = 15_000
export const DEFAULT_PROBE_RETRY_INTERVAL_MS = 500
export const DEFAULT_PROBE_ATTEMPT_TIMEOUT_MS = 3_000

/**
 * Thrown when a required startup dependency cannot be reached within the
 * bounded startup window. Callers know the failure was already logged at
 * `fatal` level and can exit non-zero cleanly.
 */
export class StartupProbeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StartupProbeError"
  }
}

/**
 * Strips credentials, query strings, and fragments from a URL so it is safe to
 * emit in startup logs.
 */
export function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const hostPort = parsed.port
      ? `${parsed.hostname}:${parsed.port}`
      : parsed.hostname
    const pathname =
      parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : ""
    return `${parsed.protocol}//${hostPort}${pathname}`
  } catch {
    return "[redacted-url]"
  }
}

function extractErrorText(err: unknown, depth = 0): string {
  if (!(err instanceof Error)) return String(err)
  let base = err.message
  if (
    !base &&
    "errors" in err &&
    Array.isArray((err as { errors?: unknown[] }).errors) &&
    (err as { errors: unknown[] }).errors.length > 0
  ) {
    base = (err as { errors: unknown[] }).errors
      .map((e) => extractErrorText(e, depth + 1))
      .join("; ")
  }
  if (!base) base = err.name || String(err)

  if (depth < 4) {
    const cause = (err as { cause?: unknown }).cause
    if (cause !== undefined && cause !== null && cause !== err) {
      const causeText = extractErrorText(cause, depth + 1)
      if (causeText && !base.includes(causeText)) {
        return `${base}: ${causeText}`
      }
    }
  }
  return base
}

/**
 * Extracts a readable error string (including AggregateError children and
 * Error.cause chains) and redacts any embedded URL credentials.
 */
export function sanitizeErrorMessage(err: unknown): string {
  return extractErrorText(err).replace(
    /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/\s@]+)@/g,
    "$1[redacted]@",
  )
}

/**
 * Builds the Coordinator tRPC unauthenticated health endpoint URL
 * (`GET ${COORDINATOR_URL}/health.ping?input=%7B%7D`).
 */
export function buildCoordinatorHealthUrl(coordinatorUrl: string): string {
  const base = new URL(coordinatorUrl)
  const normalizedPath = base.pathname.replace(/\/+$/, "")
  base.pathname = `${normalizedPath}/health.ping`
  base.search = "input=%7B%7D"
  return base.toString()
}

export type ProbeResult =
  | { ok: true; attempts: number; elapsedMs: number }
  | { ok: false; attempts: number; elapsedMs: number; error: string }

async function runWithBoundedRetry(args: {
  timeoutMs: number
  retryIntervalMs: number
  attemptTimeoutMs: number
  now: () => number
  sleep: (ms: number) => Promise<void>
  signal?: AbortSignal
  probe: (attemptTimeoutMs: number) => Promise<{ ok: boolean; error?: string }>
}): Promise<ProbeResult> {
  const startedAt = args.now()
  const deadline = startedAt + Math.max(1, args.timeoutMs)
  let attempts = 0
  let lastError = "probe failed"

  while (true) {
    if (args.signal?.aborted) {
      return {
        ok: false,
        attempts,
        elapsedMs: Math.max(0, args.now() - startedAt),
        error: "startup probe aborted",
      }
    }

    attempts += 1
    const remaining = deadline - args.now()
    const perAttemptTimeout = Math.max(
      1,
      Math.min(
        args.attemptTimeoutMs,
        remaining > 0 ? remaining : args.attemptTimeoutMs,
      ),
    )

    try {
      const result = await args.probe(perAttemptTimeout)
      if (result.ok) {
        return {
          ok: true,
          attempts,
          elapsedMs: Math.max(0, args.now() - startedAt),
        }
      }
      lastError = sanitizeErrorMessage(result.error ?? "probe failed")
    } catch (err: unknown) {
      lastError = sanitizeErrorMessage(err)
    }

    const timeLeft = deadline - args.now()
    if (timeLeft <= 0 || args.signal?.aborted) {
      return {
        ok: false,
        attempts,
        elapsedMs: Math.max(0, args.now() - startedAt),
        error: lastError,
      }
    }

    const delay = Math.min(args.retryIntervalMs, timeLeft)
    await args.sleep(delay)

    if (args.now() >= deadline || args.signal?.aborted) {
      return {
        ok: false,
        attempts,
        elapsedMs: Math.max(0, args.now() - startedAt),
        error: args.signal?.aborted ? "startup probe aborted" : lastError,
      }
    }
  }
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

async function fetchCoordinatorHealthOnce(args: {
  healthUrl: string
  attemptTimeoutMs: number
  fetchImpl: typeof fetch
  signal?: AbortSignal
}): Promise<{ ok: boolean; error?: string }> {
  const controller = new AbortController()
  const onParentAbort = () => controller.abort()
  args.signal?.addEventListener("abort", onParentAbort, { once: true })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, args.attemptTimeoutMs)

  try {
    const res = await args.fetchImpl(args.healthUrl, {
      method: "GET",
      signal: controller.signal,
    })
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` }
    }
    let body: unknown
    try {
      body = await res.json()
    } catch {
      return {
        ok: false,
        error: "coordinator health response was not valid JSON",
      }
    }
    const isOk =
      typeof body === "object" &&
      body !== null &&
      (body as { result?: { data?: { ok?: unknown } } }).result?.data?.ok ===
        true
    if (!isOk) {
      return {
        ok: false,
        error:
          "unexpected coordinator health response payload (expected result.data.ok === true)",
      }
    }
    return { ok: true }
  } catch (err: unknown) {
    if (timedOut) {
      return {
        ok: false,
        error: `request timed out after ${args.attemptTimeoutMs}ms`,
      }
    }
    return { ok: false, error: sanitizeErrorMessage(err) }
  } finally {
    clearTimeout(timer)
    args.signal?.removeEventListener("abort", onParentAbort)
  }
}

export interface RunnerStartupProbeOptions {
  skip?: boolean
  timeoutMs?: number
  retryIntervalMs?: number
  attemptTimeoutMs?: number
  coordinatorUrl?: string
  dockerHost?: string
  pingDocker?: (timeoutMs: number) => Promise<{ ok: boolean; error?: string }>
  /**
   * When provided (and `pingDocker` is not explicitly overridden), probes the
   * health of every backend registered in `runtimeRegistry` instead of
   * hardcoding a Docker daemon probe — allowing non-Docker hosts (e.g.
   * KVM-only Firecracker runners) to boot without Docker installed.
   */
  runtimeRegistry?: RuntimeRegistry
  fetchImpl?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
}

/**
 * Probes registered runtime backends (Docker daemon by default) and
 * Coordinator health (`GET ${COORDINATOR_URL}/health.ping?input=%7B%7D`) in
 * parallel with bounded retry before the runner begins recovery, heartbeats,
 * or accepting traffic.
 *
 * Throws `StartupProbeError` (after emitting a structured `fatal` log) if
 * any dependency remains unreachable after `timeoutMs`.
 */
export async function runRunnerStartupProbes(
  options: RunnerStartupProbeOptions = {},
): Promise<void> {
  const skip = options.skip ?? env.SKIP_STARTUP_PROBES ?? false
  if (skip) {
    log.warn(
      "runner.boot.startup-probes-skipped — SKIP_STARTUP_PROBES is enabled; skipping runtime backend and Coordinator startup probes",
    )
    return
  }

  const timeoutMs =
    options.timeoutMs ??
    env.STARTUP_PROBE_TIMEOUT_MS ??
    DEFAULT_STARTUP_PROBE_TIMEOUT_MS
  const retryIntervalMs =
    options.retryIntervalMs ?? DEFAULT_PROBE_RETRY_INTERVAL_MS
  const attemptTimeoutMs =
    options.attemptTimeoutMs ?? DEFAULT_PROBE_ATTEMPT_TIMEOUT_MS
  const coordinatorUrl = options.coordinatorUrl ?? env.COORDINATOR_URL
  const dockerHost = options.dockerHost ?? process.env.DOCKER_HOST ?? "default"
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const now = options.now ?? (() => Date.now())
  const sleep =
    options.sleep ?? ((ms: number) => defaultSleep(ms, options.signal))

  let healthUrl: string
  try {
    healthUrl = buildCoordinatorHealthUrl(coordinatorUrl)
  } catch {
    log.fatal(
      { coordinator_url: redactUrl(coordinatorUrl) },
      "runner.boot.invalid-coordinator-url — COORDINATOR_URL is not a valid URL; fix COORDINATOR_URL before starting the runner",
    )
    throw new StartupProbeError("Invalid COORDINATOR_URL")
  }

  const safeCoordinatorUrl = redactUrl(coordinatorUrl)
  const safeDockerHost =
    dockerHost === "default"
      ? "default (/var/run/docker.sock)"
      : redactUrl(dockerHost)

  type RuntimeProbeTarget = {
    name: string
    probe: (
      perAttemptTimeout: number,
    ) => Promise<{ ok: boolean; error?: string }>
  }

  const runtimeTargets: RuntimeProbeTarget[] =
    options.runtimeRegistry && !options.pingDocker
      ? options.runtimeRegistry.getBackends().map((backend) => ({
          name: backend.name,
          probe: async (perAttemptTimeout) => {
            try {
              await backend.checkHealth({ timeoutMs: perAttemptTimeout })
              return { ok: true }
            } catch (err: unknown) {
              return { ok: false, error: sanitizeErrorMessage(err) }
            }
          },
        }))
      : [
          {
            name: "docker",
            probe: options.pingDocker ?? dockerPing,
          },
        ]

  const [runtimeResults, coordinatorResult] = await Promise.all([
    Promise.all(
      runtimeTargets.map(async (target) => ({
        name: target.name,
        result: await runWithBoundedRetry({
          timeoutMs,
          retryIntervalMs,
          attemptTimeoutMs,
          now,
          sleep,
          signal: options.signal,
          probe: target.probe,
        }),
      })),
    ),
    runWithBoundedRetry({
      timeoutMs,
      retryIntervalMs,
      attemptTimeoutMs,
      now,
      sleep,
      signal: options.signal,
      probe: (perAttemptTimeout) =>
        fetchCoordinatorHealthOnce({
          healthUrl,
          attemptTimeoutMs: perAttemptTimeout,
          fetchImpl,
          signal: options.signal,
        }),
    }),
  ])

  const failures: string[] = []

  for (const { name, result } of runtimeResults) {
    if (name === "docker") {
      if (!result.ok) {
        log.fatal(
          {
            dependency: "docker",
            docker_host: safeDockerHost,
            attempts: result.attempts,
            elapsed_ms: result.elapsedMs,
            timeout_ms: timeoutMs,
            error: result.error,
          },
          "runner.boot.docker-unreachable — Docker daemon did not respond to `docker version`; check DOCKER_HOST and that the Docker socket is mounted and healthy",
        )
        failures.push(`docker (${result.error})`)
      } else {
        log.info(
          {
            dependency: "docker",
            docker_host: safeDockerHost,
            attempts: result.attempts,
            elapsed_ms: result.elapsedMs,
          },
          "runner.boot.docker-ok",
        )
      }
    } else if (name === "firecracker") {
      if (!result.ok) {
        log.fatal(
          {
            dependency: "firecracker",
            attempts: result.attempts,
            elapsed_ms: result.elapsedMs,
            timeout_ms: timeoutMs,
            error: result.error,
          },
          "runner.boot.firecracker-unreachable — Firecracker backend health check failed; check /dev/kvm, /dev/vhost-vsock, firecracker/jailer binaries, kernel, agent.ext4, and pool directory before starting the runner",
        )
        failures.push(`firecracker (${result.error})`)
      } else {
        log.info(
          {
            dependency: "firecracker",
            attempts: result.attempts,
            elapsed_ms: result.elapsedMs,
          },
          "runner.boot.firecracker-ok",
        )
      }
    } else if (!result.ok) {
      log.fatal(
        {
          dependency: name,
          attempts: result.attempts,
          elapsed_ms: result.elapsedMs,
          timeout_ms: timeoutMs,
          error: result.error,
        },
        `runner.boot.runtime-unreachable — Runtime backend "${name}" health check failed; check host configuration before starting the runner`,
      )
      failures.push(`${name} (${result.error})`)
    } else {
      log.info(
        {
          dependency: name,
          attempts: result.attempts,
          elapsed_ms: result.elapsedMs,
        },
        "runner.boot.runtime-ok",
      )
    }
  }

  if (!coordinatorResult.ok) {
    log.fatal(
      {
        dependency: "coordinator",
        coordinator_url: safeCoordinatorUrl,
        attempts: coordinatorResult.attempts,
        elapsed_ms: coordinatorResult.elapsedMs,
        timeout_ms: timeoutMs,
        error: coordinatorResult.error,
      },
      "runner.boot.coordinator-unreachable — Coordinator health endpoint did not respond; check COORDINATOR_URL and network connectivity before starting the runner",
    )
    failures.push(`coordinator (${coordinatorResult.error})`)
  } else {
    log.info(
      {
        dependency: "coordinator",
        coordinator_url: safeCoordinatorUrl,
        attempts: coordinatorResult.attempts,
        elapsed_ms: coordinatorResult.elapsedMs,
      },
      "runner.boot.coordinator-ok",
    )
  }

  if (failures.length > 0) {
    throw new StartupProbeError(
      `Runner startup probes failed: ${failures.join("; ")}`,
    )
  }
}
