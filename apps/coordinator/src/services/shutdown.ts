import type http from "node:http"
import type { WebSocketServer } from "ws"

import { closeCoordinatorPtyGateway } from "./pty-gateway"

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 15_000

export type ShutdownLogger = {
  info: (obj: Record<string, unknown>, msg?: string) => void
  warn: (obj: Record<string, unknown>, msg?: string) => void
  error: (obj: Record<string, unknown>, msg?: string) => void
}

export type GracefulShutdownOptions = {
  server: http.Server
  wss: WebSocketServer
  watchdog: { stop: () => void }
  pollerController: AbortController
  pollerDone: Promise<unknown>
  closeDb: () => Promise<void>
  log: ShutdownLogger
  timeoutMs?: number
  onExit?: (code: number) => void
}

/**
 * Builds an idempotent graceful shutdown handler for the Coordinator.
 *
 * Shutdown sequence:
 * 1. Guard against duplicate signals so teardown runs at most once.
 * 2. Stop background watchdog intervals and abort the queue poller.
 * 3. Close active PTY WebSocket connections with `1001 "Coordinator shutting down"`.
 * 4. Stop accepting new HTTP connections and close idle keep-alive sockets while
 *    awaiting both in-flight HTTP requests (`server.close()`) and `pollerDone`,
 *    bounded by an unref'd safety timeout (`DEFAULT_SHUTDOWN_TIMEOUT_MS`).
 * 5. Close the PostgreSQL connection pool cleanly after all in-flight work has
 *    drained (or timed out), then invoke `onExit(0)`.
 */
export function createGracefulShutdown(
  options: GracefulShutdownOptions,
): (signal: NodeJS.Signals) => Promise<void> {
  const {
    server,
    wss,
    watchdog,
    pollerController,
    pollerDone,
    closeDb,
    log,
    timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
    onExit,
  } = options

  let shutdownPromise: Promise<void> | null = null

  const runShutdown = async (signal: NodeJS.Signals): Promise<void> => {
    log.info({ signal }, "coordinator shutting down")

    watchdog.stop()
    pollerController.abort()

    const httpClosed = new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeIdleConnections()
    })

    const ptyClosed = closeCoordinatorPtyGateway(wss).catch((err: unknown) => {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "coordinator.shutdown.pty-close-error",
      )
    })

    const pollerSettled = pollerDone.catch((err: unknown) => {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "coordinator.shutdown.poller-error",
      )
    })

    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        Promise.all([pollerSettled, httpClosed, ptyClosed]),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            timedOut = true
            log.warn(
              { signal, timeout_ms: timeoutMs },
              "coordinator.shutdown.timeout",
            )
            server.closeAllConnections?.()
            resolve()
          }, timeoutMs)
          timer.unref()
        }),
      ])
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
    }

    try {
      await closeDb()
    } catch (err: unknown) {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "coordinator.shutdown.db-close-error",
      )
    }

    log.info({ signal, timed_out: timedOut }, "coordinator shutdown complete")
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
