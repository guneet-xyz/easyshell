// ==========================================
// Runner-only privileged sidecar verification over Unix domain socket.
//
// Each sidecar container bind-mounts `{WORKING_DIR}/sidecars/<containerName>`
// at `/run/easyshell-admin` — NEVER mounted into the learner container.
//
// As defense-in-depth (matching `pty-ws.ts` and `terminal-sessions.ts`), the
// runner opens `admin.sock` with `O_PATH | O_NOFOLLOW`, verifies via
// `fstatSync(fd).isSocket()` that the inode is a Unix socket, and dials
// `/proc/self/fd/${fd}` so symlink planting or TOCTOU swaps cannot redirect
// the runner to any other socket on the host.
// ==========================================

import fs from "node:fs"
import http from "node:http"
import path from "node:path"

import {
  LiveVerifyResultSchema,
  type LiveVerifyResult,
} from "@easyshell/problems/schema"

import { parseLiveVerifyOutput } from "./live-verify"

/** In-container mount path inside the sidecar for the runner-only admin dir. */
export const SIDECAR_ADMIN_MOUNT_PATH = "/run/easyshell-admin"
/** Unix domain socket filename bound by verifying sidecars. */
export const SIDECAR_ADMIN_SOCKET_NAME = "admin.sock"
/** Hard upper bound on `/_verify` HTTP response payload (64 KiB). */
export const MAX_SIDECAR_VERIFY_RESPONSE_BYTES = 64 * 1024
/** Default bounded timeout for querying `GET http://localhost/_verify` (5s). */
export const DEFAULT_SIDECAR_VERIFY_TIMEOUT_MS = 5_000

// Linux O_PATH (not exported by node:fs); same value on x86_64 and arm64.
const O_PATH = 0o10000000

export function sidecarSocketDir(
  workingDir: string,
  containerName: string,
): string {
  return path.join(workingDir, "sidecars", containerName)
}

export function sidecarAdminSocketPath(
  workingDir: string,
  containerName: string,
): string {
  return path.join(
    sidecarSocketDir(workingDir, containerName),
    SIDECAR_ADMIN_SOCKET_NAME,
  )
}

/**
 * Opens `admin.sock` without following symlinks and verifies it is a Unix
 * socket. Caller owns closing the returned file descriptor.
 */
export function openAdminSocket(socketPath: string): number | null {
  let fd: number
  try {
    fd = fs.openSync(socketPath, O_PATH | fs.constants.O_NOFOLLOW)
  } catch {
    return null
  }
  try {
    if (!fs.fstatSync(fd).isSocket()) {
      fs.closeSync(fd)
      return null
    }
    return fd
  } catch {
    try {
      fs.closeSync(fd)
    } catch {
      // Ignore close error on already-failed fstat.
    }
    return null
  }
}

export type SidecarVerifyOutcome =
  | {
      status: "success"
      result: LiveVerifyResult
      rawBody: string
      httpStatus: number
    }
  | {
      status: "error"
      type:
        | "socket_unavailable"
        | "timeout"
        | "response_too_large"
        | "invalid_response"
        | "request_error"
      message: string
    }

export interface SidecarVerifyOptions {
  timeoutMs?: number
  maxResponseBytes?: number
  path?: string
}

/**
 * Queries `GET http://localhost/_verify` over the sidecar's runner-only
 * `admin.sock`, enforcing symlink safety (`O_PATH | O_NOFOLLOW`), a strict
 * response byte cap (`64 KiB` default), and an absolute deadline (`5s` default).
 *
 * Fails closed on malformed JSON or 5xx responses rather than silently
 * passing verification.
 */
export function verifyViaAdminSocket(
  socketPath: string,
  options?: SidecarVerifyOptions,
): Promise<SidecarVerifyOutcome> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_SIDECAR_VERIFY_TIMEOUT_MS
  const maxResponseBytes =
    options?.maxResponseBytes ?? MAX_SIDECAR_VERIFY_RESPONSE_BYTES
  const verifyPath = options?.path ?? "/_verify"

  return new Promise<SidecarVerifyOutcome>((resolve) => {
    const fd = openAdminSocket(socketPath)
    if (fd === null) {
      resolve({
        status: "error",
        type: "socket_unavailable",
        message: "sidecar admin socket unavailable",
      })
      return
    }

    let settled = false
    let deadline: NodeJS.Timeout | undefined
    const settle = (outcome: SidecarVerifyOutcome): void => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      try {
        fs.closeSync(fd)
      } catch {
        // Ignore close errors.
      }
      resolve(outcome)
    }

    const req = http.request(
      {
        socketPath: `/proc/self/fd/${fd}`,
        host: "localhost",
        path: verifyPath,
        method: "GET",
        // Never reuse pooled keep-alive connections across ephemeral `/proc/self/fd/${fd}`
        // paths, because Linux recycles numeric fd slots between calls.
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = []
        let received = 0

        res.on("data", (chunk: Buffer) => {
          received += chunk.length
          if (received > maxResponseBytes) {
            req.destroy()
            settle({
              status: "error",
              type: "response_too_large",
              message: `sidecar verify response exceeded ${maxResponseBytes} bytes`,
            })
            return
          }
          chunks.push(chunk)
        })

        res.on("end", () => {
          const httpStatus = res.statusCode ?? 0
          const rawBody = Buffer.concat(chunks).toString("utf8")

          if (httpStatus === 0 || httpStatus >= 500) {
            settle({
              status: "error",
              type: "request_error",
              message: `sidecar /_verify failed with HTTP ${httpStatus}`,
            })
            return
          }

          // Fail closed unless the response contains valid LiveVerifyResult JSON.
          let isValidPayload = false
          try {
            const parsed: unknown = JSON.parse(rawBody.trim())
            isValidPayload = LiveVerifyResultSchema.safeParse(parsed).success
          } catch {
            isValidPayload = false
          }

          if (!isValidPayload) {
            settle({
              status: "error",
              type: "invalid_response",
              message:
                "sidecar /_verify returned invalid LiveVerifyResult JSON",
            })
            return
          }

          const result = parseLiveVerifyOutput({
            stdout: rawBody,
            stderr: "",
            exitCode: httpStatus >= 200 && httpStatus < 300 ? 0 : 1,
          })

          settle({
            status: "success",
            result,
            rawBody,
            httpStatus,
          })
        })

        res.on("error", (err) => {
          settle({
            status: "error",
            type: "request_error",
            message: `sidecar verify stream error: ${err.message}`,
          })
        })
      },
    )

    deadline = setTimeout(() => {
      req.destroy()
      settle({
        status: "error",
        type: "timeout",
        message: `sidecar /_verify timed out after ${timeoutMs}ms`,
      })
    }, timeoutMs)

    req.on("error", (err) => {
      settle({
        status: "error",
        type: "request_error",
        message: `sidecar /_verify request failed: ${err.message}`,
      })
    })

    req.end()
  })
}

/**
 * Combines two `LiveVerifyResult` payloads (for example, an in-container
 * `verify_script` result and a sidecar `admin.sock` `/_verify` result).
 */
export function combineVerifyResults(
  primary: LiveVerifyResult,
  secondary: LiveVerifyResult,
): LiveVerifyResult {
  return {
    passed: primary.passed && secondary.passed,
    score: primary.score + secondary.score,
    max_score: primary.max_score + secondary.max_score,
    checks: [...primary.checks, ...secondary.checks],
  }
}
