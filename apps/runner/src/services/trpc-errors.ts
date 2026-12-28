import type { TRPCError } from "@trpc/server"

import { describeError } from "./error-details"

/**
 * The error's message and causes stay out of the log. A request that isn't valid
 * JSON is quoted in them, and requests contain learners' scripts and commands.
 */
export function logTrpcError(
  log: { error: (fields: object, message: string) => void },
  { error, path }: { error: TRPCError; path?: string },
): void {
  if (error.message === "not implemented") return
  log.error({ path, ...describeError(error) }, "tRPC error")
}
