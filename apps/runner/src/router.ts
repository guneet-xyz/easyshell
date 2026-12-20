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
import { getCapacity } from "./services/capacity"
import { getHostMemoryStats } from "./services/host-memory"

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
