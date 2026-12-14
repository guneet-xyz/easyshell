import { createHTTPServer } from "@trpc/server/adapters/standalone"

import { createLogger } from "@easyshell/logger"

import { createContext } from "./context"
import { env } from "./env"
import { appRouter } from "./router"
import { attachCoordinatorPtyGateway } from "./services/pty-gateway"
import {
  assertMigrationsApplied,
  StartupProbeError,
} from "./services/schema-check"
import { startQueuePoller } from "./workers/queue-poller"
import { startWatchdog } from "./workers/watchdog"

const log = createLogger("coordinator", { env: env.NODE_ENV })

async function main(): Promise<void> {
  const bootAbort = new AbortController()
  const onBootSignal = () => {
    bootAbort.abort()
    process.exit(0)
  }
  process.once("SIGTERM", onBootSignal)
  process.once("SIGINT", onBootSignal)
  try {
    await assertMigrationsApplied({ signal: bootAbort.signal })
  } finally {
    process.off("SIGTERM", onBootSignal)
    process.off("SIGINT", onBootSignal)
  }

  const server = createHTTPServer({
    router: appRouter,
    createContext,
    onError({ error, path }) {
      if (error.code !== "INTERNAL_SERVER_ERROR") return
      // suppress "not implemented" noise from the stub procedures
      if (error.message === "not implemented") return
      log.error({ path, err: error }, "tRPC error")
    },
  })

  attachCoordinatorPtyGateway(server)

  startWatchdog()

  const pollerController = new AbortController()
  const pollerDone = startQueuePoller({
    signal: pollerController.signal,
  }).catch((err: unknown) => {
    log.error(
      { err: err instanceof Error ? err.message : String(err) },
      "queue-poller crashed",
    )
  })

  let shuttingDown = false
  const shutdown = (sig: NodeJS.Signals): void => {
    if (shuttingDown) return
    shuttingDown = true
    log.info({ signal: sig }, "coordinator shutting down")
    pollerController.abort()
    server.close()
    void pollerDone.finally(() => {
      process.exit(0)
    })
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"))
  process.on("SIGINT", () => shutdown("SIGINT"))

  server.listen(env.COORDINATOR_PORT, () => {
    log.info({ port: env.COORDINATOR_PORT }, "coordinator listening")
  })
}

main().catch((err: unknown) => {
  if (!(err instanceof StartupProbeError)) {
    log.fatal(
      { error: err instanceof Error ? err.message : String(err) },
      "coordinator.boot.unhandled — unhandled error during boot",
    )
  }
  process.exit(1)
})
