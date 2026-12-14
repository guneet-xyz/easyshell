import { spawn, type ChildProcess } from "node:child_process"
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

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined
  return parsed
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

  const agent = new http.Agent({
    keepAlive: true,
    maxSockets: 256,
  })

  const server = http.createServer(
    createHttpProxyHandler({
      upstreamHost: INTERNAL_HOST,
      upstreamPort: internalPort,
      agent,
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

  let shuttingDown = false

  const shutdown = (signal: NodeJS.Signals | null, exitCode: number) => {
    if (shuttingDown) return
    shuttingDown = true

    void (async () => {
      await wsProxy.close().catch((err: unknown) => {
        console.error("[website-proxy] Failed to close WS proxy:", err)
      })

      if (metricsServer) {
        const srv = metricsServer
        await new Promise<void>((resolve) => {
          srv.close(() => resolve())
          srv.closeIdleConnections()
        })
      }

      if (metricsCollector) {
        await metricsCollector.close().catch((err: unknown) => {
          console.error(
            "[website-metrics] Failed to close metrics DB pool:",
            err,
          )
        })
      }

      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeIdleConnections()
      })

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
        }, SHUTDOWN_TIMEOUT_MS)
        killTimer.unref()

        await waitChildExit
        clearTimeout(killTimer)
      }

      process.exit(exitCode)
    })()
  }

  nextChild.once("exit", (code, signal) => {
    if (shuttingDown) return
    console.error(
      `[website-proxy] Next.js standalone server exited unexpectedly (code=${code}, signal=${signal})`,
    )
    shutdown(null, code && code !== 0 ? code : 1)
  })

  process.on("SIGTERM", () => shutdown("SIGTERM", 0))
  process.on("SIGINT", () => shutdown("SIGINT", 0))

  server.on("error", (err) => {
    console.error("[website-proxy] HTTP server error:", err)
    shutdown(null, 1)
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

main().catch((err: unknown) => {
  if (!(err instanceof StartupProbeError)) {
    console.error("[website-proxy] Fatal startup error:", err)
  }
  process.exit(1)
})
