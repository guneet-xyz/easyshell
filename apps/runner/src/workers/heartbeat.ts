import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client"

import { createLogger } from "@easyshell/logger"

import { env } from "../env"
import {
  emitBlockedStillLog,
  getBackoffMs,
  onAuthReject,
  onAuthSuccess,
  onNonAuthError,
} from "../services/auth-state"
import {
  isDraining as isCapacityDraining,
  setDraining,
} from "../services/capacity"
import {
  getHostMemoryStats,
  type HostMemoryStats,
} from "../services/host-memory"
import { getAdvertisedRunnerLabels } from "../services/resource-limits"

const log = createLogger("runner:heartbeat")

export const DEFAULT_DRAIN_RPC_TIMEOUT_MS = 2_000

export function isDraining(): boolean {
  return isCapacityDraining()
}

export type CapacitySnapshot = {
  session_used: number
  session_max: number
  submission_used: number
  submission_max: number
}

export type HeartbeatLoopOptions = {
  signal?: AbortSignal
  /**
   * When `true`, sends `status: "active"` on heartbeats until the first
   * successful ack so a freshly booted runner transitions `draining -> active`
   * after a graceful rolling update. Also fires the first heartbeat immediately
   * unless `immediate: false` is specified.
   */
  activateOnBoot?: boolean
  immediate?: boolean
}

function is401(err: unknown): boolean {
  if (!(err instanceof TRPCClientError)) return false
  const data = err.data as { httpStatus?: number; code?: string } | null
  return data?.httpStatus === 401 || data?.code === "UNAUTHORIZED"
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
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

/**
 * Best-effort notification to the Coordinator (`runners.drain`) so the
 * Coordinator immediately marks this runner `draining` and stops routing new
 * sessions/submissions to it during a rolling update.
 *
 * Bounded by `timeoutMs` (default `2000` ms) and never throws so an unreachable
 * Coordinator cannot stall runner shutdown.
 */
export async function notifyCoordinatorDrain(options?: {
  timeoutMs?: number
}): Promise<boolean> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_DRAIN_RPC_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref()

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = createTRPCClient<any>({
      links: [
        httpBatchLink({
          url: env.COORDINATOR_URL,
          headers: {
            Authorization: `Bearer ${env.RUNNER_TOKEN}`,
            "x-runner-id": env.RUNNER_ID,
          },
          fetch: (url, init) =>
            fetch(url, {
              ...init,
              signal: controller.signal,
            }),
        }),
      ],
    })

    const drainMutate = (
      client as unknown as {
        runners: {
          drain: {
            mutate: (input: Record<string, never>) => Promise<{ ok: true }>
          }
        }
      }
    ).runners.drain.mutate

    await drainMutate({})
    log.info({ runner_id: env.RUNNER_ID }, "runner.shutdown.drain-notified")
    return true
  } catch (err: unknown) {
    log.warn(
      {
        runner_id: env.RUNNER_ID,
        timeout_ms: timeoutMs,
        error: err instanceof Error ? err.message : String(err),
      },
      "runner.shutdown.drain-notify-failed",
    )
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Sends a heartbeat to the coordinator every 5 seconds until `options.signal`
 * aborts. The heartbeat includes the current capacity snapshot.
 *
 * Coordinator can respond with:
 * - "ack" → normal, continue
 * - "drain" → stop accepting new jobs but finish in-flight
 * - "deregister" → drain + exit 0
 */
export async function heartbeatLoop(
  getCapacity: () => CapacitySnapshot,
  getHostMemory: () => HostMemoryStats | null = getHostMemoryStats,
  options?: HeartbeatLoopOptions,
): Promise<void> {
  const runnerId = env.RUNNER_ID
  const runnerToken = env.RUNNER_TOKEN
  const signal = options?.signal
  let pendingBootActivation = options?.activateOnBoot === true
  let skipNextSleep = options?.immediate ?? pendingBootActivation

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = createTRPCClient<any>({
    links: [
      httpBatchLink({
        url: env.COORDINATOR_URL,
        headers: {
          Authorization: `Bearer ${runnerToken}`,
          "x-runner-id": runnerId,
        },
      }),
    ],
  })

  const heartbeatMutate = (
    client as unknown as {
      runners: {
        heartbeat: {
          mutate: (input: {
            capacity: CapacitySnapshot
            labels?: Record<string, string>
            host_memory?: HostMemoryStats
            status?: "active"
          }) => Promise<{ status: "ack" | "drain" | "deregister" }>
        }
      }
    }
  ).runners.heartbeat.mutate

  const advertisedLabels = getAdvertisedRunnerLabels()
  const hasAdvertisedLabels = Object.keys(advertisedLabels).length > 0

  log.info(
    { runner_id: runnerId, labels: advertisedLabels },
    "runner.heartbeat.loop-started",
  )

  while (!signal?.aborted) {
    if (skipNextSleep) {
      skipNextSleep = false
    } else {
      await sleepAbortable(getBackoffMs(5_000), signal)
    }
    if (signal?.aborted) break

    await emitBlockedStillLog()
    if (signal?.aborted) break

    try {
      const capacity = getCapacity()
      const hostMemory = getHostMemory()
      const sendBootActive = pendingBootActivation && !isCapacityDraining()
      const response = await heartbeatMutate({
        capacity: {
          session_used: capacity.session_used,
          session_max: capacity.session_max,
          submission_used: capacity.submission_used,
          submission_max: capacity.submission_max,
        },
        ...(hasAdvertisedLabels ? { labels: advertisedLabels } : {}),
        ...(hostMemory ? { host_memory: hostMemory } : {}),
        ...(sendBootActive ? { status: "active" as const } : {}),
      })

      onAuthSuccess()
      if (sendBootActive) {
        pendingBootActivation = false
      }

      if (response.status === "drain") {
        log.warn("runner.heartbeat.draining — coordinator requested drain")
        setDraining(true)
      } else if (response.status === "deregister") {
        log.warn(
          "runner.heartbeat.deregistering — coordinator requested deregister",
        )
        setDraining(true)
        // Wait for in-flight jobs to complete (simplified: just exit after a short drain window)
        setTimeout(() => process.exit(0), 30_000)
      } else {
        log.debug({ runner_id: runnerId }, "runner.heartbeat.ack")
      }
    } catch (err) {
      if (is401(err)) {
        await onAuthReject()
      } else {
        onNonAuthError()
        log.warn(
          { error: err instanceof Error ? err.message : String(err) },
          "runner.heartbeat.failed — will retry",
        )
      }
    }
  }
}
