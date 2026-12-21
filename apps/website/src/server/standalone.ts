import { spawn, type ChildProcess } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
  createMetricsCollector,
  createMetricsRequestHandler,
  type MetricsCollector,
} from "./metrics"
import { runWebsiteStartupProbes, StartupProbeError } from "./startup-probe"
import { attachTerminalWsProxy, createHttpProxyHandler } from "./ws-proxy"

const currentDir = fileURLToPath(new URL(".", import.meta.url))
const nextServerScript = path.join(currentDir, "server.js")

const PUBLIC_HOSTNAME = process.env.HOSTNAME || "0.0.0.0"
const PUBLIC_PORT = Number.parseInt(process.env.PORT || "3000", 10) || 3000
const INTERNAL_HOST = "127.0.0.1"
const STARTUP_TIMEOUT_MS = 30_000
const SHUTDOWN_TIMEOUT_MS = 10_000

export const DEFAULT_WEBSITE_DRAIN_DELAY_MS = 2_000
export const MAX_WEBSITE_DRAIN_DELAY_MS = 60_000

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined
  return parsed
}

export function resolveWebsiteDrainDelayMs(
  rawEnv: Record<string, string | undefined> = process.env,
): number {
  const raw = rawEnv.WEBSITE_DRAIN_DELAY_MS?.trim()
  if (raw !== undefined && raw.length > 0) {
    const parsed = Number(raw)
    if (
      Number.isInteger(parsed) &&
      parsed >= 0 &&
      parsed <= MAX_WEBSITE_DRAIN_DELAY_MS
    ) {
      return parsed
    }
  }
  return rawEnv.NODE_ENV === "production" ? DEFAULT_WEBSITE_DRAIN_DELAY_MS : 0
}

function findFreePort(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on("error", reject)
    srv.listen(0, host, () => {
      const addr = srv.address()
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Failed to resolve ephemeral port")))
        return
      }
      const { port } = addr
      srv.close((err) => {
        if (err) reject(err)
        else resolve(port)
      })
    })
  })
}

function probeTcpPort(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    const finish = (ok: boolean) => {
      socket.destroy()
      resolve(ok)
    }
    socket.once("connect", () => finish(true))
    socket.once("error", () => finish(false))
    socket.setTimeout(500, () => finish(false))
  })
}

async function waitForInternalServer(
  host: string,
  port: number,
  child: ChildProcess,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let childExited = false
  let exitDetail = ""

  const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
    childExited = true
    exitDetail = signal !== null ? `signal ${signal}` : `exit code ${code ?? 1}`
  }
  const onError = (err: Error) => {
    childExited = true
    exitDetail = err.message
  }

  child.once("exit", onExit)
  child.once("error", onError)

  try {
    while (Date.now() < deadline) {
      if (childExited) {
        throw new Error(
          `Next.js standalone server exited before becoming ready (${exitDetail})`,
        )
      }
      if (await probeTcpPort(host, port)) {
        return
      }
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error(
      `Timed out waiting for Next.js standalone server on ${host}:${port}`,
    )
  } finally {
    child.off("exit", onExit)
    child.off("error", onError)
  }
}

export const HEALTHZ_PATH = "/healthz"

export interface StandaloneRequestHandlerOptions {
  proxyHandler: http.RequestListener
  isReady: () => boolean
  isShuttingDown: () => boolean
}

/**
 * Wraps the Next.js HTTP proxy handler to answer `GET`/`HEAD /healthz` directly
 * in the outer standalone process with zero SSR overhead:
 * - `200 {"ok":true}` when Next.js is ready and the server is not draining.
 * - `503 {"ok":false,"status":"draining"}` once shutdown has started.
 * - `503 {"ok":false,"status":"starting"}` while Next.js is not yet ready.
 */
export function createStandaloneRequestHandler(
  options: StandaloneRequestHandlerOptions,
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

      const draining = options.isShuttingDown()
      const ready = !draining && options.isReady()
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

    options.proxyHandler(req, res)
  }
}

export interface StandaloneShutdownChild {
  exitCode: number | null
  signalCode: NodeJS.Signals | null
  kill: (signal?: NodeJS.Signals | number) => boolean
  once: (event: "exit", listener: () => void) => unknown
}

export interface StandaloneShutdownOptions {
  server: http.Server
  wsProxy: { close: () => Promise<void> }
  agent: Pick<http.Agent, "destroy">
  nextChild: StandaloneShutdownChild
  metricsServer?: http.Server | null
  metricsCollector?: Pick<MetricsCollector, "close"> | null
  drainDelayMs?: number
  shutdownTimeoutMs?: number
  onDrainStart: () => void
  onExit: (code: number) => void
  logError?: (message: string, err?: unknown) => void
}

/**
 * Builds an idempotent graceful shutdown handler for the Website standalone
 * server. On `SIGTERM`/`SIGINT`:
 * 1. Synchronously calls `onDrainStart()` so `/healthz` immediately returns
 *    `503 {"ok":false,"status":"draining"}`.
 * 2. Waits `drainDelayMs` (`WEBSITE_DRAIN_DELAY_MS`, default `2000` ms in
 *    production) while keeping the HTTP listener open so upstream proxies
 *    (e.g. Caddy's 1s health check) remove this replica from rotation before
 *    sockets stop being accepted.
 * 3. Closes `wsProxy` (`1001`), drains in-flight HTTP via `server.close()` +
 *    `server.closeIdleConnections()`, closes `metricsServer` & DB pool, and
 *    terminates `nextChild` cleanly before calling `onExit(exitCode)`.
 */
export function createStandaloneShutdown(
  options: StandaloneShutdownOptions,
): (signal: NodeJS.Signals | null, exitCode: number) => Promise<void> {
  const {
    server,
    wsProxy,
    agent,
    nextChild,
    metricsServer = null,
    metricsCollector = null,
    drainDelayMs = 0,
    shutdownTimeoutMs = SHUTDOWN_TIMEOUT_MS,
    onDrainStart,
    onExit,
    logError = (message, err) => {
      if (err !== undefined) console.error(message, err)
      else console.error(message)
    },
  } = options

  let shutdownPromise: Promise<void> | null = null

  return (signal: NodeJS.Signals | null, exitCode: number): Promise<void> => {
    if (shutdownPromise !== null) return shutdownPromise
    onDrainStart()

    shutdownPromise = (async () => {
      if (signal !== null && drainDelayMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, drainDelayMs)
        })
      }

      await wsProxy.close().catch((err: unknown) => {
        logError("[website-proxy] Failed to close WS proxy:", err)
      })

      let httpCloseTimer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          new Promise<void>((resolve) => {
            server.close(() => resolve())
            server.closeIdleConnections()
          }),
          new Promise<void>((resolve) => {
            httpCloseTimer = setTimeout(() => {
              logError(
                `[website-proxy] Timed out draining HTTP connections after ${shutdownTimeoutMs}ms`,
              )
              server.closeAllConnections?.()
              resolve()
            }, shutdownTimeoutMs)
            httpCloseTimer.unref()
          }),
        ])
      } finally {
        if (httpCloseTimer !== undefined) {
          clearTimeout(httpCloseTimer)
        }
      }

      if (metricsServer) {
        const srv = metricsServer
        await new Promise<void>((resolve) => {
          srv.close(() => resolve())
          srv.closeIdleConnections()
        })
      }

      if (metricsCollector) {
        await metricsCollector.close().catch((err: unknown) => {
          logError("[website-metrics] Failed to close metrics DB pool:", err)
        })
      }

      agent.destroy()

      if (nextChild.exitCode === null && nextChild.signalCode === null) {
        const waitChildExit = new Promise<void>((resolve) => {
          nextChild.once("exit", () => resolve())
        })
        nextChild.kill(signal ?? "SIGTERM")

        const killTimer = setTimeout(() => {
          if (nextChild.exitCode === null && nextChild.signalCode === null) {
            nextChild.kill("SIGKILL")
          }
        }, shutdownTimeoutMs)
        killTimer.unref()

        await waitChildExit
        clearTimeout(killTimer)
      }

      onExit(exitCode)
    })()

    return shutdownPromise
  }
}

async function main(): Promise<void> {
  const bootAbort = new AbortController()
  const onBootSignal = () => {
    bootAbort.abort()
    process.exit(0)
  }
  process.once("SIGTERM", onBootSignal)
  process.once("SIGINT", onBootSignal)
  try {
    await runWebsiteStartupProbes({ signal: bootAbort.signal })
  } finally {
    process.off("SIGTERM", onBootSignal)
    process.off("SIGINT", onBootSignal)
  }

  const internalPort =
    parsePositiveInt(process.env.NEXT_INTERNAL_PORT) ??
    (await findFreePort(INTERNAL_HOST))

  const nextChild = spawn(process.execPath, [nextServerScript], {
    cwd: currentDir,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: INTERNAL_HOST,
      PORT: String(internalPort),
    },
  })

  let startupAborted = false
  const onStartupSignal = (signal: NodeJS.Signals) => {
    startupAborted = true
    if (nextChild.exitCode === null && nextChild.signalCode === null) {
      nextChild.kill(signal)
    }
    process.exit(0)
  }
  process.once("SIGTERM", onStartupSignal)
  process.once("SIGINT", onStartupSignal)

  try {
    await waitForInternalServer(
      INTERNAL_HOST,
      internalPort,
      nextChild,
      STARTUP_TIMEOUT_MS,
    )
  } catch (err) {
    if (
      !startupAborted &&
      nextChild.exitCode === null &&
      nextChild.signalCode === null
    ) {
      nextChild.kill("SIGTERM")
    }
    throw err
  } finally {
    process.off("SIGTERM", onStartupSignal)
    process.off("SIGINT", onStartupSignal)
  }

  let nextReady = true
  let shuttingDown = false

  const agent = new http.Agent({
    keepAlive: true,
    maxSockets: 256,
  })

  const proxyHandler = createHttpProxyHandler({
    upstreamHost: INTERNAL_HOST,
    upstreamPort: internalPort,
    agent,
  })

  const server = http.createServer(
    createStandaloneRequestHandler({
      proxyHandler,
      isReady: () => nextReady,
      isShuttingDown: () => shuttingDown,
    }),
  )

  const keepAliveTimeout = parsePositiveInt(process.env.KEEP_ALIVE_TIMEOUT)
  if (keepAliveTimeout !== undefined) {
    server.keepAliveTimeout = keepAliveTimeout
  }

  const wsProxy = attachTerminalWsProxy(server, {
    coordinatorUrl: process.env.COORDINATOR_URL,
    logError: (message, err) => {
      console.error(
        `[website-proxy] ${message}:`,
        err instanceof Error ? err.message : err,
      )
    },
  })

  const rawMetricsPort = parsePositiveInt(process.env.METRICS_PORT)
  const metricsPort =
    rawMetricsPort !== undefined && rawMetricsPort <= 65535
      ? rawMetricsPort
      : undefined
  let metricsServer: http.Server | null = null
  let metricsCollector: MetricsCollector | null = null

  if (metricsPort !== undefined) {
    metricsCollector = createMetricsCollector({
      databaseUrl: process.env.DATABASE_URL,
    })
    metricsServer = http.createServer(
      createMetricsRequestHandler({
        getMetricsText: metricsCollector.getMetricsText,
        logError: (message, err) => {
          console.error(
            `[website-metrics] ${message}:`,
            err instanceof Error ? err.message : err,
          )
        },
      }),
    )
    metricsServer.on("error", (err) => {
      console.error("[website-metrics] HTTP server error:", err)
    })
  }

  const shutdown = createStandaloneShutdown({
    server,
    wsProxy,
    agent,
    nextChild,
    metricsServer,
    metricsCollector,
    drainDelayMs: resolveWebsiteDrainDelayMs(),
    onDrainStart: () => {
      shuttingDown = true
      nextReady = false
    },
    onExit: (code) => {
      process.exit(code)
    },
  })

  nextChild.once("exit", (code, signal) => {
    if (shuttingDown) return
    console.error(
      `[website-proxy] Next.js standalone server exited unexpectedly (code=${code}, signal=${signal})`,
    )
    void shutdown(null, code && code !== 0 ? code : 1)
  })

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM", 0)
  })
  process.on("SIGINT", () => {
    void shutdown("SIGINT", 0)
  })

  server.on("error", (err) => {
    console.error("[website-proxy] HTTP server error:", err)
    void shutdown(null, 1)
  })

  await new Promise<void>((resolve) => {
    server.listen(PUBLIC_PORT, PUBLIC_HOSTNAME, () => {
      console.log(
        `[website-proxy] Listening on http://${PUBLIC_HOSTNAME}:${PUBLIC_PORT} (Next.js internal: http://${INTERNAL_HOST}:${internalPort})`,
      )
      resolve()
    })
  })

  if (metricsServer && metricsPort !== undefined) {
    const srv = metricsServer
    await new Promise<void>((resolve) => {
      srv.listen(metricsPort, "0.0.0.0", () => {
        console.log(
          `[website-metrics] Listening on http://0.0.0.0:${metricsPort}/metrics`,
        )
        resolve()
      })
    })
  }
}

function isDirectEntrypoint(): boolean {
  const argv1 = process.argv[1]
  if (!argv1) return false
  const currentFile = fileURLToPath(import.meta.url)
  try {
    return fs.realpathSync(argv1) === fs.realpathSync(currentFile)
  } catch {
    return path.resolve(argv1) === path.resolve(currentFile)
  }
}

if (isDirectEntrypoint()) {
  main().catch((err: unknown) => {
    if (!(err instanceof StartupProbeError)) {
      console.error("[website-proxy] Fatal startup error:", err)
    }
    process.exit(1)
  })
}
