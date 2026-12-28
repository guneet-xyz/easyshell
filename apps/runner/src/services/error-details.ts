export type ErrorDetails = {
  error_type: string
  /** Such as `ENOENT`, or a tRPC code. */
  error_code?: string
  exit_code?: number
  signal?: string
  /** Length of the message, which is left out. */
  error_length?: number
  stderr_length?: number
  /** Where it was thrown: the first few lines of the stack. */
  error_at?: string[]
  cause?: ErrorDetails
}

const MAX_CAUSES = 5
const MAX_STACK_FRAMES = 3

/**
 * The codes vm-agent sends. A learner can be root in a microVM, so any other
 * code could be text of theirs.
 */
const VM_AGENT_ERROR_CODES: ReadonlySet<unknown> = new Set([
  "frame_too_large",
  "invalid_frame",
  "invalid_path",
  "invalid_request",
  "snapshot_failed",
  "snapshot_too_large",
  "spawn_failed",
  "unknown_op",
])

/** The stack without its first part, which repeats the message. */
function stackFrames({ stack, message }: Error): string[] {
  const start = stack?.indexOf(message) ?? -1
  if (stack === undefined || start === -1) return []
  const rest = stack.slice(start + message.length)
  // Otherwise the message was changed after the stack was made.
  if (!rest.startsWith("\n    at ")) return []
  return rest
    .split("\n")
    .slice(1, 1 + MAX_STACK_FRAMES)
    .map((line) => line.trim().replace(/^at /, ""))
}

/**
 * Describes an error for the log, without its message. Messages can quote what
 * a learner printed, their files, or their commands: `JSON.parse` quotes its
 * input, for example, and a failed command's message includes its stderr.
 */
export function describeError(
  err: unknown,
  causesLeft = MAX_CAUSES,
): ErrorDetails {
  if (!(err instanceof Error)) return { error_type: typeof err }
  const { code, errorCode, signal, stderr } = err as Error & {
    code?: unknown
    errorCode?: unknown
    signal?: unknown
    stderr?: unknown
  }
  const frames = stackFrames(err)
  return {
    error_type: err.name,
    ...(typeof code === "string" ? { error_code: code } : {}),
    ...(errorCode !== undefined
      ? {
          error_code: VM_AGENT_ERROR_CODES.has(errorCode)
            ? String(errorCode)
            : "unrecognized",
        }
      : {}),
    ...(typeof code === "number" ? { exit_code: code } : {}),
    ...(typeof signal === "string" ? { signal } : {}),
    error_length: err.message.length,
    ...(typeof stderr === "string" ? { stderr_length: stderr.length } : {}),
    ...(frames.length > 0 ? { error_at: frames } : {}),
    ...(err.cause !== undefined && causesLeft > 0
      ? { cause: describeError(err.cause, causesLeft - 1) }
      : {}),
  }
}
