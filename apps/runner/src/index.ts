import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { createHTTPHandler } from "@trpc/server/adapters/standalone"

import { createLogger } from "@easyshell/logger"

import { createContext } from "./context"
import { migrate } from "./db/migrations"
import { getDb } from "./db/sqlite"
import { env } from "./env"
import { createAppRouter, createRunnerRequestHandler } from "./router"
import { createDefaultRuntimeRegistry } from "./runtime"
import { createRunnerShutdown, listenRunnerServer } from "./server"
import { getCapacity, isDraining, setDraining } from "./services/capacity"
import { attachPtyWebSocketServer } from "./services/pty-ws"
import {
  runRunnerStartupProbes,
  StartupProbeError,
} from "./services/startup-probe"
import { heartbeatLoop, notifyCoordinatorDrain } from "./workers/heartbeat"
import { pushRetryLoop } from "./workers/push-retry"
import { startReconciliation } from "./workers/reconciliation"
import { runRecovery } from "./workers/recovery"

const log = createLogger("runner", { env: env.NODE_ENV })

async function main(): Promise<void> {
  const runtimeRegistry = createDefaultRuntimeRegistry()

  const bootAbort = new AbortController()
  const onBootSignal = () => {
    bootAbort.abort()
    process.exit(0)
  }
  process.once("SIGTERM", onBootSignal)
  process.once("SIGINT", onBootSignal)
  try {
    await runRunnerStartupProbes({
      signal: bootAbort.signal,
      runtimeRegistry,
    })
  } finally {
    process.off("SIGTERM", onBootSignal)
    process.off("SIGINT", onBootSignal)
  }

  for (const sub of ["sessions", "submissions", "sidecars"]) {
    const dir = path.join(env.WORKING_DIR, sub)
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  }

  await runtimeRegistry.initAll()

  const dbDir = path.dirname(env.RUNNER_DB_PATH)
  if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true })

  const db = getDb(env.RUNNER_DB_PATH)
  migrate(db)

  // Reconcile SQLite ↔ runtime backends once before exposing capacity to the coordinator.
  await runRecovery(runtimeRegistry)

  // Periodic 30s reconciliation sweep — non-blocking.
  const reconciliation = startReconciliation(runtimeRegistry)

  const heartbeatController = new AbortController()
  const pushRetryController = new AbortController()

  // push-retry loop — non-blocking. Replays terminal job statuses to the
  // coordinator until acked.
  pushRetryLoop(pushRetryController.signal).catch((err: unknown) => {
    log.error(
      { err: err instanceof Error ? err.message : String(err) },
      "push-retry-loop crashed",
    )
  })

  const trpcHandler = createHTTPHandler({
    router: createAppRouter(runtimeRegistry),
    createContext,
    onError({ error, path: p }) {
      if (error.message === "not implemented") return
      log.error({ path: p, err: error }, "tRPC error")
    },
  })

  const server = http.createServer(
    createRunnerRequestHandler({
      trpcHandler,
      isDraining,
    }),
  )

  const wss = attachPtyWebSocketServer(server, undefined, runtimeRegistry)

  const shutdown = createRunnerShutdown({
    server,
    wss,
    setDraining,
    getCapacity,
    heartbeatController,
    notifyDrain: () => notifyCoordinatorDrain(),
    reconciliation,
    pushRetryController,
    log,
    drainTimeoutMs: env.RUNNER_SHUTDOWN_DRAIN_MS,
    onExit: (code) => {
      process.exit(code)
    },
  })
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM")
  })
  process.on("SIGINT", () => {
    void shutdown("SIGINT")
  })

  const onListening = () => {
    log.info(
      {
        host: env.RUNNER_HOST ?? "0.0.0.0",
        port: env.RUNNER_PORT,
        backends: runtimeRegistry.getBackends().map((b) => b.name),
        runtimes: runtimeRegistry.getSupportedRuntimes(),
      },
      "runner listening",
    )

    // Start heartbeat loop once HTTP/WS is listening so an immediate boot
    // heartbeat (`status: "active"`) transitions `draining -> active` only
    // after this runner is ready to accept dispatches.
    heartbeatLoop(getCapacity, undefined, {
      signal: heartbeatController.signal,
      activateOnBoot: true,
    }).catch((err: unknown) => {
      log.error(
        { err: err instanceof Error ? err.message : String(err) },
        "heartbeat-loop crashed",
      )
    })
  }

  listenRunnerServer(server, env.RUNNER_PORT, env.RUNNER_HOST, onListening)
}

main().catch((err: unknown) => {
  if (!(err instanceof StartupProbeError)) {
    log.fatal(
      { err: err instanceof Error ? err.message : String(err) },
      "runner.boot.failed",
    )
  }
  process.exit(1)
})
