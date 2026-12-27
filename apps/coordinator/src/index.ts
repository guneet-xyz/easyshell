import http from "node:http"
import { createHTTPHandler } from "@trpc/server/adapters/standalone"

import { createLogger } from "@easyshell/logger"

import { createContext } from "./context"
import { closeDb } from "./db"
import { env } from "./env"
import { appRouter } from "./router"
import { errorText } from "./services/db-error"
import { attachCoordinatorPtyGateway } from "./services/pty-gateway"
import {
  assertMigrationsApplied,
  StartupProbeError,
} from "./services/schema-check"
import {
  createCoordinatorRequestHandler,
  createGracefulShutdown,
} from "./services/shutdown"
import { logTrpcError } from "./services/trpc-errors"
import { startQueuePoller } from "./workers/queue-poller"
import { startWatchdog } from "./workers/watchdog"

const log = createLogger("coordinator", { env: env.NODE_ENV })

async function main(): Promise<void> {
  const bootAbort = new AbortController()
  const onBootSignal = () => {
    bootAbort.abort()
    void closeDb()
      .catch(() => undefined)
      .finally(() => {
        process.exit(0)
      })
  }
  process.once("SIGTERM", onBootSignal)
  process.once("SIGINT", onBootSignal)
  try {
    await assertMigrationsApplied({ signal: bootAbort.signal })
  } finally {
    process.off("SIGTERM", onBootSignal)
    process.off("SIGINT", onBootSignal)
  }

  let draining = false

  const trpcHandler = createHTTPHandler({
    router: appRouter,
    createContext,
    onError: (failure) => logTrpcError(log, failure),
  })

  const server = http.createServer(
    createCoordinatorRequestHandler({
      trpcHandler,
      isDraining: () => draining,
    }),
  )

  const wss = attachCoordinatorPtyGateway(server)

  const watchdog = startWatchdog()

  const pollerController = new AbortController()
  const pollerDone = startQueuePoller({
    signal: pollerController.signal,
  }).catch((err: unknown) => {
    log.error({ err: errorText(err) }, "queue-poller crashed")
  })

  const shutdown = createGracefulShutdown({
    server,
    wss,
    watchdog,
    pollerController,
    pollerDone,
    closeDb,
    log,
    drainDelayMs: env.COORDINATOR_DRAIN_DELAY_MS,
    onDrainStart: () => {
      draining = true
    },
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

  server.listen(env.COORDINATOR_PORT, () => {
    log.info({ port: env.COORDINATOR_PORT }, "coordinator listening")
  })
}

main().catch((err: unknown) => {
  if (!(err instanceof StartupProbeError)) {
    log.fatal(
      { error: errorText(err) },
      "coordinator.boot.unhandled — unhandled error during boot",
    )
  }
  process.exit(1)
})
