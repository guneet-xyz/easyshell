import type { TRPCError } from "@trpc/server"

import { databaseErrorCode, errorText } from "./db-error"

/**
 * Keeps a failed query's values out of the answer: the caller would log them,
 * and they can contain a learner's script or output.
 */
export function formatTrpcError<
  Shape extends { message: string; data: object },
>({ shape, error }: { shape: Shape; error: TRPCError }): Shape {
  if (databaseErrorCode(error) === undefined) return shape
  return {
    ...shape,
    message: errorText(error),
    // The stack starts with the message.
    data: { ...shape.data, stack: undefined },
  }
}

export function logTrpcError(
  log: { error: (fields: object, message: string) => void },
  { error, path }: { error: TRPCError; path?: string },
): void {
  if (error.code !== "INTERNAL_SERVER_ERROR") return
  // suppress "not implemented" noise from the stub procedures
  if (error.message === "not implemented") return
  log.error(
    databaseErrorCode(error) === undefined
      ? { path, err: error }
      : { path, error: errorText(error) },
    "tRPC error",
  )
}
