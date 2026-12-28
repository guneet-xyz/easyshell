import { TRPCClientError } from "@trpc/client"

export type SendFailure = {
  /**
   * - `auth`: this runner's token was rejected.
   * - `refused`: the coordinator won't take this request.
   * - `error`: the coordinator broke while handling it, or a proxy found it too
   *   large. That can be because of what was sent, or because the database is
   *   down or the proxy set up wrongly.
   * - `unavailable`: no answer from the coordinator itself. Any other
   *   answer from a proxy counts as this too: it says nothing about the result.
   */
  kind: "auth" | "refused" | "error" | "unavailable"
  code: string
}

const REFUSAL_CODES = new Set(["BAD_REQUEST", "FORBIDDEN", "PAYLOAD_TOO_LARGE"])

/** The code of a failed connection is on an inner error, e.g. `ECONNREFUSED`. */
function connectionCode(err: unknown): string {
  let current = err
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if (current.name === "TimeoutError") return "TIMEOUT"
    const { code } = current as { code?: unknown }
    if (typeof code === "string") return code
    current = current.cause
  }
  return "NO_ANSWER"
}

/**
 * Describes why a request to the coordinator failed, without the error's
 * message: older coordinators put database query values in it, including the
 * learner's output.
 */
export function describeSendFailure(err: unknown): SendFailure {
  const data =
    err instanceof TRPCClientError
      ? (err.data as { code?: string; httpStatus?: number } | null | undefined)
      : undefined
  if (data?.httpStatus === 401 || data?.code === "UNAUTHORIZED") {
    return { kind: "auth", code: "UNAUTHORIZED" }
  }
  const code = data?.code ?? connectionCode(err)
  if (REFUSAL_CODES.has(code)) return { kind: "refused", code }
  if (code === "INTERNAL_SERVER_ERROR" || code === "HTTP_413")
    return { kind: "error", code }
  return { kind: "unavailable", code }
}

/**
 * Turns an answer that isn't the coordinator's own, such as a proxy's error page,
 * into an error with the HTTP status as its code. tRPC would lose the status.
 */
export async function rejectForeignAnswer(res: Response): Promise<Response> {
  if (res.headers.get("content-type")?.includes("json")) return res
  await res.body?.cancel()
  throw Object.assign(new Error("Not an answer from the coordinator"), {
    code: `HTTP_${res.status}`,
  })
}
