import {
  LiveVerifyResultSchema,
  type LiveVerifyResult,
} from "@easyshell/problems/schema"

const MAX_FALLBACK_MESSAGE_CHARS = 2_000

/**
 * Parses structured `LiveVerifyResult` JSON from a verifier's stdout.
 *
 * First tries parsing the entire trimmed stdout as JSON, then falls back to
 * scanning trailing lines for a JSON object (so verifiers that print brief
 * setup output before their final JSON payload still work). If no valid
 * `LiveVerifyResultSchema` payload is present, falls back cleanly to a single
 * check derived from the process exit code and stderr/stdout.
 */
export function parseLiveVerifyOutput(opts: {
  stdout: string
  stderr: string
  exitCode: number
}): LiveVerifyResult {
  const trimmedStdout = opts.stdout.trim()

  if (trimmedStdout.length > 0) {
    const direct = tryParseResultJson(trimmedStdout)
    if (direct) return direct

    // Also allow a trailing JSON line if diagnostic text preceded it.
    const lines = trimmedStdout.split(/\r?\n/)
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]?.trim() ?? ""
      if (!line.startsWith("{")) continue
      const parsedLine = tryParseResultJson(line)
      if (parsedLine) return parsedLine
    }
  }

  const passed = opts.exitCode === 0
  const rawDetail = (opts.stderr.trim() || trimmedStdout).slice(
    0,
    MAX_FALLBACK_MESSAGE_CHARS,
  )

  return {
    passed,
    score: passed ? 1 : 0,
    max_score: 1,
    checks: [
      {
        name: "Verification",
        passed,
        ...(rawDetail
          ? { message: rawDetail }
          : passed
            ? {}
            : { message: `Verifier exited with code ${opts.exitCode}` }),
      },
    ],
  }
}

function tryParseResultJson(raw: string): LiveVerifyResult | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    const validated = LiveVerifyResultSchema.safeParse(parsed)
    return validated.success ? validated.data : null
  } catch {
    return null
  }
}
