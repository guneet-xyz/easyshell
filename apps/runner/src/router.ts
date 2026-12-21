import type http from "node:http"
import { initTRPC, TRPCError } from "@trpc/server"
import type { z } from "zod"

import { type Context } from "./context"
import { createJobsRouter } from "./routers/jobs"
import { createTerminalSessionsRouter } from "./routers/terminal-sessions"
import { createDefaultRuntimeRegistry, type RuntimeRegistry } from "./runtime"
import {
  HealthCapacityInputSchema,
  HealthCapacityOutputSchema,
  HealthPingInputSchema,
  HealthPingOutputSchema,
} from "./schemas"
import { getCapacity, isDraining } from "./services/capacity"
import { getHostMemoryStats } from "./services/host-memory"

export const HEALTHZ_PATH = "/healthz"

export type RunnerRequestHandlerOptions = {
  trpcHandler: http.RequestListener
  isDraining?: () => boolean
  isReady?: () => boolean
}

/**
 * Wraps the Runner tRPC HTTP handler to answer `GET`/`HEAD /healthz` directly:
 * - `200 {"ok":true}` when ready and not draining.
 * - `503 {"ok":false,"status":"draining"}` immediately once draining begins.
 * - `503 {"ok":false,"status":"starting"}` while readiness has not been reached.
 */
export function createRunnerRequestHandler(
  options: RunnerRequestHandlerOptions,
): http.RequestListener {
  const checkDraining = options.isDraining ?? isDraining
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

      const draining = checkDraining()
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

const t = initTRPC.context<Context>().create()
const router = t.router
const publicProcedure = t.procedure
const coordinatorProcedure = t.procedure.use(({ ctx, next }) => {
  if (ctx.actor !== "coordinator") {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Coordinator credentials required",
    })
  }
  return next({ ctx })
})

export function createAppRouter(
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
) {
  return router({
    jobs: createJobsRouter(runtimeRegistry),
    terminalSessions: createTerminalSessionsRouter(runtimeRegistry),
    health: router({
      // INTENTIONALLY unauth — this is the compose healthcheck endpoint.
      ping: publicProcedure
        .input(HealthPingInputSchema)
        .query((): z.infer<typeof HealthPingOutputSchema> => ({
          ok: true as const,
          version: "0.1.0",
        })),
      capacity: coordinatorProcedure
        .input(HealthCapacityInputSchema)
        .query((): z.infer<typeof HealthCapacityOutputSchema> => {
          const hostMemory = getHostMemoryStats()
          return {
            ...getCapacity(),
            ...(hostMemory ? { host_memory: hostMemory } : {}),
          }
        }),
    }),
  })
}

export const appRouter = createAppRouter()

export type AppRouter = typeof appRouter
