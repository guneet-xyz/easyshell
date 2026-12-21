import type http from "node:http"
import type { WebSocketServer } from "ws"

import { closeCoordinatorPtyGateway } from "./pty-gateway"

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 15_000
export const DEFAULT_DRAIN_DELAY_MS = 0
export const HEALTHZ_PATH = "/healthz"

export type CoordinatorRequestHandlerOptions = {
  trpcHandler: http.RequestListener
  isDraining: () => boolean
  isReady?: () => boolean
}

/**
 * Wraps the Coordinator tRPC HTTP handler to answer `GET`/`HEAD /healthz`
 * directly with zero tRPC overhead:
 * - `200 {"ok":true}` when ready and not draining.
 * - `503 {"ok":false,"status":"draining"}` immediately once shutdown starts.
 * - `503 {"ok":false,"status":"starting"}` if readiness has not been reached.
 */
export function createCoordinatorRequestHandler(
  options: CoordinatorRequestHandlerOptions,
): http.RequestListener {
  return (req, res) => {
    const rawUrl = req.url ?? "/"
    const pathname = rawUrl.split("?", 1)[0]
    if (pathname === HEALTHZ_PATH) {
      const method = (req.method ?? "GET").toUpperCase()
      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, {
          "Content-Type": "text/plain; charset=utf-8",
          Allow: "GET, HEAD",
        })
        res.end("Method Not Allowed\n")
        return
      }

      const draining = options.isDraining()
      const ready = !draining && (options.isReady ? options.isReady() : true)
      const statusCode = ready ? 200 : 503
      const body = ready
        ? '{"ok":true}'
        : draining
          ? '{"ok":false,"status":"draining"}'
          : '{"ok":false,"status":"starting"}'

      res.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Length": String(Buffer.byteLength(body)),
      })
      if (method === "HEAD") {
        res.end()
      } else {
        res.end(body)
      }
      return
    }

    options.trpcHandler(req, res)
  }
}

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
  drainDelayMs?: number
  onDrainStart?: () => void
  timeoutMs?: number
  onExit?: (code: number) => void
}

/**
 * Builds an idempotent graceful shutdown handler for the Coordinator.
 *
 * Shutdown sequence:
 * 1. Guard against duplicate signals so teardown runs at most once.
 * 2. Synchronously invoke `onDrainStart()` so `/healthz` immediately returns
 *    `503 {"ok":false,"status":"draining"}` for upstream load balancers.
 * 3. Immediately stop background watchdog intervals and abort the queue poller
 *    so no new jobs are claimed.
 * 4. Wait `drainDelayMs` (default `0` ms in unit tests; `COORDINATOR_DRAIN_DELAY_MS`,
 *    default `2000` ms, in production) while keeping HTTP open for requests
 *    already in flight or routed during the load balancer's health-poll window.
 * 5. Close active PTY WebSocket connections with `1001 "Coordinator shutting down"`,
 *    stop accepting new HTTP connections and close idle keep-alive sockets while
 *    awaiting both in-flight HTTP requests (`server.close()`) and `pollerDone`,
 *    bounded by an unref'd safety timeout (`DEFAULT_SHUTDOWN_TIMEOUT_MS`).
 * 6. Close the PostgreSQL connection pool cleanly after all in-flight work has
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
    drainDelayMs = DEFAULT_DRAIN_DELAY_MS,
    onDrainStart,
    timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
    onExit,
  } = options

  let shutdownPromise: Promise<void> | null = null

  const runShutdown = async (signal: NodeJS.Signals): Promise<void> => {
    onDrainStart?.()
    log.info(
      { signal, drain_delay_ms: drainDelayMs },
      "coordinator shutting down",
    )

    watchdog.stop()
    pollerController.abort()

    // Attach catch handler immediately so a poller rejection during drainDelayMs
    // never surfaces as an unhandled rejection.
    const pollerSettled = pollerDone.catch((err: unknown) => {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "coordinator.shutdown.poller-error",
      )
    })

    if (drainDelayMs > 0) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, drainDelayMs)
      })
    }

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
