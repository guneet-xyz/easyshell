import type http from "node:http"
import { WebSocket, type WebSocketServer } from "ws"

import type { CapacitySnapshot } from "./services/capacity"

export const DEFAULT_RUNNER_SHUTDOWN_DRAIN_MS = 20_000
export const DEFAULT_RUNNER_DRAIN_POLL_MS = 100
export const DEFAULT_RUNNER_HTTP_CLOSE_TIMEOUT_MS = 5_000
export const RUNNER_PTY_SHUTDOWN_CLOSE_CODE = 1001
export const RUNNER_PTY_SHUTDOWN_CLOSE_REASON = "Runner shutting down"

export function listenRunnerServer(
  server: http.Server,
  port: number,
  host: string | undefined,
  onListening: () => void,
): http.Server {
  return host
    ? server.listen(port, host, onListening)
    : server.listen(port, onListening)
}

export type RunnerShutdownLogger = {
  info: (obj: Record<string, unknown>, msg?: string) => void
  warn: (obj: Record<string, unknown>, msg?: string) => void
  error: (obj: Record<string, unknown>, msg?: string) => void
}

export type RunnerGracefulShutdownOptions = {
  server: http.Server
  wss?: WebSocketServer
  setDraining: (value: boolean) => void
  getCapacity: () => CapacitySnapshot
  heartbeatController: AbortController
  notifyDrain: () => Promise<boolean>
  reconciliation: { stop: () => void }
  pushRetryController: AbortController
  log: RunnerShutdownLogger
  drainTimeoutMs?: number
  drainPollMs?: number
  httpCloseTimeoutMs?: number
  onExit?: (code: number) => void
}

function closeRunnerPtyWss(wss: WebSocketServer): Promise<void> {
  for (const client of wss.clients) {
    if (
      client.readyState === WebSocket.OPEN ||
      client.readyState === WebSocket.CONNECTING
    ) {
      try {
        client.close(
          RUNNER_PTY_SHUTDOWN_CLOSE_CODE,
          RUNNER_PTY_SHUTDOWN_CLOSE_REASON,
        )
      } catch {
        client.terminate()
      }
    }
  }
  return new Promise<void>((resolve) => {
    wss.close(() => resolve())
  })
}

/**
 * Builds an idempotent graceful `SIGTERM`/`SIGINT` shutdown handler for the Runner:
 * 1. Synchronously calls `setDraining(true)` (flipping `/healthz` to `503` and
 *    rejecting any new `tryReserveSession` / `tryReserveSubmission` calls) and
 *    aborts the periodic heartbeat loop so it cannot overwrite `draining`.
 * 2. Best-effort calls Coordinator `runners.drain` (bounded timeout) so the
 *    Coordinator immediately stops routing new work to this runner.
 * 3. Polls `getCapacity().submission_used === 0` up to `drainTimeoutMs`
 *    (`RUNNER_SHUTDOWN_DRAIN_MS`, default `20_000` ms) so in-flight grading
 *    submissions finish cleanly and push their results.
 * 4. Closes active PTY WebSockets (`1001`), drains in-flight HTTP via
 *    `server.close()` + `server.closeIdleConnections()`, stops reconciliation &
 *    push-retry timers, and invokes `onExit(0)`.
 */
export function createRunnerShutdown(
  options: RunnerGracefulShutdownOptions,
): (signal: NodeJS.Signals) => Promise<void> {
  const {
    server,
    wss,
    setDraining,
    getCapacity,
    heartbeatController,
    notifyDrain,
    reconciliation,
    pushRetryController,
    log,
    drainTimeoutMs = DEFAULT_RUNNER_SHUTDOWN_DRAIN_MS,
    drainPollMs = DEFAULT_RUNNER_DRAIN_POLL_MS,
    httpCloseTimeoutMs = DEFAULT_RUNNER_HTTP_CLOSE_TIMEOUT_MS,
    onExit,
  } = options

  let shutdownPromise: Promise<void> | null = null

  const runShutdown = async (signal: NodeJS.Signals): Promise<void> => {
    setDraining(true)
    heartbeatController.abort()

    const initialCap = getCapacity()
    log.info(
      {
        signal,
        drain_timeout_ms: drainTimeoutMs,
        submission_used: initialCap.submission_used,
        session_used: initialCap.session_used,
      },
      "runner.shutdown.started",
    )

    try {
      await notifyDrain()
    } catch (err: unknown) {
      log.warn(
        { error: err instanceof Error ? err.message : String(err) },
        "runner.shutdown.drain-notify-error",
      )
    }

    let drainTimedOut = false
    if (getCapacity().submission_used > 0) {
      const deadline = Date.now() + drainTimeoutMs
      while (getCapacity().submission_used > 0) {
        const remainingMs = deadline - Date.now()
        if (remainingMs <= 0) {
          drainTimedOut = true
          break
        }
        await new Promise<void>((resolve) => {
          setTimeout(resolve, Math.min(drainPollMs, remainingMs))
        })
      }
    }

    if (drainTimedOut) {
      log.warn(
        {
          signal,
          drain_timeout_ms: drainTimeoutMs,
          remaining_submissions: getCapacity().submission_used,
        },
        "runner.shutdown.drain-timeout",
      )
    }

    const ptyClosed = wss
      ? closeRunnerPtyWss(wss).catch((err: unknown) => {
          log.error(
            { error: err instanceof Error ? err.message : String(err) },
            "runner.shutdown.pty-close-error",
          )
        })
      : Promise.resolve()

    const httpClosed = new Promise<void>((resolve) => {
      if (!server.listening) {
        resolve()
        return
      }
      server.close(() => resolve())
      server.closeIdleConnections()
    })

    let httpCloseTimer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        Promise.all([httpClosed, ptyClosed]),
        new Promise<void>((resolve) => {
          httpCloseTimer = setTimeout(() => {
            log.warn(
              { signal, timeout_ms: httpCloseTimeoutMs },
              "runner.shutdown.http-close-timeout",
            )
            server.closeAllConnections?.()
            resolve()
          }, httpCloseTimeoutMs)
          httpCloseTimer.unref()
        }),
      ])
    } finally {
      if (httpCloseTimer !== undefined) {
        clearTimeout(httpCloseTimer)
      }
    }

    reconciliation.stop()
    pushRetryController.abort()

    log.info(
      { signal, drain_timed_out: drainTimedOut },
      "runner.shutdown.complete",
    )
    onExit?.(0)
  }

  return (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise !== null) {
      return shutdownPromise
    }
    shutdownPromise = runShutdown(signal)
    return shutdownPromise
  }
}
