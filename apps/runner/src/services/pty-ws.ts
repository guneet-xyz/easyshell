import type http from "node:http"
import type { Duplex } from "node:stream"
import { WebSocket, WebSocketServer, type RawData } from "ws"

import { createLogger } from "@easyshell/logger"

import { getDb } from "../db/sqlite"
import { isSafeContainerName } from "../docker/cli"
import { env } from "../env"
import {
  createDefaultRuntimeRegistry,
  PtyReplacedError,
  type PtyAttachment,
  type RuntimeRegistry,
} from "../runtime"
import { verifyRunnerPtyToken } from "./pty-auth"

const log = createLogger("runner:pty-ws")

export const MAX_WS_PAYLOAD_BYTES = 64 * 1024
/** Maximum UTF-8 byte length for a single newline-delimited PTY output line. */
export const MAX_PTY_LINE_BYTES = 256 * 1024
/** Pause PTY socket reads when ws.bufferedAmount reaches this high-water mark. */
export const WS_HIGH_WATER_MARK_BYTES = 1024 * 1024
/** Resume PTY socket reads once ws.bufferedAmount drains to or below this low-water mark. */
export const WS_LOW_WATER_MARK_BYTES = 256 * 1024
/** Hard cap on ws.bufferedAmount before closing the session. */
export const WS_MAX_BUFFERED_BYTES = 4 * 1024 * 1024
/** Poll interval while PTY reads are paused for WebSocket backpressure. */
export const WS_BACKPRESSURE_POLL_MS = 25
/** Maximum time PTY reads may remain paused before closing a stalled WebSocket client. */
export const WS_BACKPRESSURE_TIMEOUT_MS = 15_000
/** Hard cap on buffered outgoing bytes written to the PTY socket. */
export const MAX_PTY_WRITE_BUFFER_BYTES = 1024 * 1024

const ACTIVITY_TOUCH_THROTTLE_MS = 5_000
const KEEPALIVE_INTERVAL_MS = 30_000

const PTY_WS_PATH_RE = /^\/ws\/terminal\/([^/]+)$/

export interface PtyWsLimits {
  maxLineBytes: number
  wsHighWaterMarkBytes: number
  wsLowWaterMarkBytes: number
  wsMaxBufferedBytes: number
  wsBackpressurePollMs: number
  wsBackpressureTimeoutMs: number
  maxPtyWriteBufferBytes: number
}

export const DEFAULT_PTY_WS_LIMITS: Readonly<PtyWsLimits> = {
  maxLineBytes: MAX_PTY_LINE_BYTES,
  wsHighWaterMarkBytes: WS_HIGH_WATER_MARK_BYTES,
  wsLowWaterMarkBytes: WS_LOW_WATER_MARK_BYTES,
  wsMaxBufferedBytes: WS_MAX_BUFFERED_BYTES,
  wsBackpressurePollMs: WS_BACKPRESSURE_POLL_MS,
  wsBackpressureTimeoutMs: WS_BACKPRESSURE_TIMEOUT_MS,
  maxPtyWriteBufferBytes: MAX_PTY_WRITE_BUFFER_BYTES,
}

function resolveLimits(overrides?: Partial<PtyWsLimits>): PtyWsLimits {
  const merged: PtyWsLimits = {
    ...DEFAULT_PTY_WS_LIMITS,
    ...overrides,
  }
  merged.wsLowWaterMarkBytes = Math.min(
    merged.wsLowWaterMarkBytes,
    merged.wsHighWaterMarkBytes,
  )
  return merged
}

function rejectUpgrade(socket: Duplex, statusLine: string): void {
  try {
    socket.write(
      `HTTP/1.1 ${statusLine}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
    )
  } catch {
    // Ignore write errors on already-closed sockets.
  }
  socket.destroy()
}

function touchSessionActivity(containerName: string, now = Date.now()): void {
  try {
    const db = getDb(env.RUNNER_DB_PATH)
    db.prepare(
      "UPDATE terminal_session SET last_exec_at=? WHERE container_name=?",
    ).run(now, containerName)
  } catch (err: unknown) {
    log.debug(
      {
        container_name: containerName,
        error: err instanceof Error ? err.message : String(err),
      },
      "pty-ws.touch-activity-failed",
    )
  }
}

export function normalizeClientWsFrame(
  data: RawData,
  isBinary: boolean,
): string | null {
  let buf: Buffer
  if (Array.isArray(data)) {
    let totalBytes = 0
    for (const part of data) {
      totalBytes += part.length
      if (totalBytes > MAX_WS_PAYLOAD_BYTES) return null
    }
    buf = Buffer.concat(data, totalBytes)
  } else if (data instanceof ArrayBuffer) {
    if (data.byteLength > MAX_WS_PAYLOAD_BYTES) return null
    buf = Buffer.from(data)
  } else {
    if (data.length > MAX_WS_PAYLOAD_BYTES) return null
    buf = data
  }

  let frame: string | null = null
  if (isBinary) {
    frame = JSON.stringify({ type: "input", data: buf.toString("utf8") }) + "\n"
  } else {
    const text = buf.toString("utf8").trim()
    if (!text) return null

    try {
      const parsed = JSON.parse(text) as {
        type?: unknown
        data?: unknown
        cols?: unknown
        rows?: unknown
      }
      if (parsed.type === "input" && typeof parsed.data === "string") {
        frame = JSON.stringify({ type: "input", data: parsed.data }) + "\n"
      } else if (
        parsed.type === "resize" &&
        typeof parsed.cols === "number" &&
        typeof parsed.rows === "number" &&
        Number.isFinite(parsed.cols) &&
        Number.isFinite(parsed.rows)
      ) {
        frame =
          JSON.stringify({
            type: "resize",
            cols: Math.trunc(parsed.cols),
            rows: Math.trunc(parsed.rows),
          }) + "\n"
      }
    } catch {
      return null
    }
  }

  if (frame === null) return null
  if (Buffer.byteLength(frame, "utf8") > MAX_PTY_LINE_BYTES) return null
  return frame
}

function safeCloseWs(ws: WebSocket, code = 1000, reason = ""): void {
  if (
    ws.readyState === WebSocket.OPEN ||
    ws.readyState === WebSocket.CONNECTING
  ) {
    const validCode =
      code === 1000 ||
      (code >= 1001 && code <= 4999 && code !== 1005 && code !== 1006)
        ? code
        : 1000
    try {
      ws.close(validCode, reason.slice(0, 120))
    } catch {
      ws.terminate()
    }
  }
}

export function attachPtyWebSocketServer(
  httpServer: http.Server,
  limits?: Partial<PtyWsLimits>,
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  })

  // Attaches that have no WebSocket yet, so closing `wss` does not reach them.
  const pendingAttaches = new Set<AbortController>()
  let closed = false
  wss.once("close", () => {
    closed = true
    for (const pending of pendingAttaches) pending.abort()
  })

  httpServer.on("upgrade", (req, socket, head) => {
    if (closed) {
      rejectUpgrade(socket, "503 Service Unavailable")
      return
    }

    const rawUrl = req.url ?? ""
    let url: URL
    try {
      url = new URL(rawUrl, "http://localhost")
    } catch {
      rejectUpgrade(socket, "400 Bad Request")
      return
    }

    const match = PTY_WS_PATH_RE.exec(url.pathname)
    if (!match) {
      rejectUpgrade(socket, "404 Not Found")
      return
    }

    let containerName: string
    try {
      containerName = decodeURIComponent(match[1] ?? "")
    } catch {
      rejectUpgrade(socket, "400 Bad Request")
      return
    }

    if (!isSafeContainerName(containerName)) {
      rejectUpgrade(socket, "400 Bad Request")
      return
    }

    const token =
      url.searchParams.get("token") ??
      (typeof req.headers["x-pty-token"] === "string"
        ? req.headers["x-pty-token"]
        : "")

    const auth = verifyRunnerPtyToken(env.RUNNER_TOKEN, token, containerName)
    if (!auth.valid) {
      log.warn(
        { container_name: containerName, reason: auth.reason },
        "pty-ws.auth-rejected",
      )
      rejectUpgrade(socket, "401 Unauthorized")
      return
    }

    const db = getDb(env.RUNNER_DB_PATH)
    const row = db
      .prepare(
        `SELECT ts.socket_path, aj.runtime
           FROM terminal_session ts
           LEFT JOIN accepted_job aj ON aj.job_id = ts.job_id
          WHERE ts.container_name=?`,
      )
      .get(containerName) as
      { socket_path: string; runtime: string | null } | undefined

    if (!row) {
      rejectUpgrade(socket, "404 Not Found")
      return
    }

    const pendingAttach = new AbortController()
    pendingAttaches.add(pendingAttach)

    let upgradeSocketClosed = false
    const onUpgradeSocketError = (err: Error): void => {
      upgradeSocketClosed = true
      log.debug(
        { container_name: containerName, error: err.message },
        "pty-ws.upgrade-socket-error",
      )
      pendingAttach.abort()
      if (!socket.destroyed) {
        socket.destroy()
      }
    }
    const onUpgradeSocketClose = (): void => {
      upgradeSocketClosed = true
      pendingAttach.abort()
    }
    // The client can leave while attachPty() waits for a starting container.
    const onUpgradeSocketEnd = (): void => {
      upgradeSocketClosed = true
      pendingAttach.abort()
      socket.destroy()
    }
    socket.on("error", onUpgradeSocketError)
    socket.once("end", onUpgradeSocketEnd)
    socket.once("close", onUpgradeSocketClose)

    const detachUpgradeSocketListeners = (): void => {
      socket.off("error", onUpgradeSocketError)
      socket.off("end", onUpgradeSocketEnd)
      socket.off("close", onUpgradeSocketClose)
    }

    void (async () => {
      let attachment: PtyAttachment | null = null
      let upgraded = false
      // Guard attachment.stream against uncaught 'error' events between
      // attachPty() resolving and bridgePtyStreams() taking over (and during
      // or after teardown if wss.handleUpgrade rejects or aborts).
      const onPreBridgeStreamError = (): void => {
        // Intentionally swallowed when not bridged.
      }

      try {
        try {
          const backend = runtimeRegistry.resolveBackendOrSole(row.runtime)
          attachment = await backend.attachPty({
            instanceName: containerName,
            sessionSocketPath: row.socket_path,
            signal: pendingAttach.signal,
          })
        } catch (err: unknown) {
          if (err instanceof PtyReplacedError) {
            log.info({ container_name: containerName }, "pty-ws.replaced")
            if (!socket.destroyed && !upgradeSocketClosed) {
              detachUpgradeSocketListeners()
              // Ends the same way as replacing a connected terminal.
              wss.handleUpgrade(req, socket, head, (ws) => {
                ws.on("error", () => {})
                safeCloseWs(ws, 1000, "PTY closed")
              })
            }
            return
          }
          log.warn(
            {
              container_name: containerName,
              error: err instanceof Error ? err.message : String(err),
            },
            "pty-ws.attach-failed",
          )
          if (!socket.destroyed && !upgradeSocketClosed) {
            rejectUpgrade(socket, "503 Service Unavailable")
          }
          return
        }

        if (!attachment) {
          log.warn(
            { container_name: containerName },
            "pty-ws.socket-unavailable",
          )
          if (!socket.destroyed && !upgradeSocketClosed) {
            rejectUpgrade(socket, "503 Service Unavailable")
          }
          return
        }

        const activeAttachment = attachment
        activeAttachment.stream.on("error", onPreBridgeStreamError)

        if (socket.destroyed || upgradeSocketClosed) {
          return
        }

        detachUpgradeSocketListeners()

        wss.handleUpgrade(req, socket, head, (ws) => {
          upgraded = true
          bridgePtyStreams(ws, activeAttachment.stream, containerName, {
            onCleanup: () => activeAttachment.close(),
            limits,
          })
          activeAttachment.stream.off("error", onPreBridgeStreamError)
        })
      } finally {
        pendingAttaches.delete(pendingAttach)
        detachUpgradeSocketListeners()
        if (attachment && !upgraded) {
          attachment.close()
        }
      }
    })().catch((err: unknown) => {
      detachUpgradeSocketListeners()
      log.error(
        {
          container_name: containerName,
          error: err instanceof Error ? err.message : String(err),
        },
        "pty-ws.upgrade-error",
      )
      if (!socket.destroyed) {
        rejectUpgrade(socket, "500 Internal Server Error")
      }
    })
  })

  return wss
}

export interface BridgePtyStreamsOptions {
  onCleanup?: () => void
  limits?: Partial<PtyWsLimits>
}

export function bridgePtyStreams(
  ws: WebSocket,
  ptyConn: Duplex,
  containerName: string,
  options?: BridgePtyStreamsOptions,
): void {
  const limits = resolveLimits(options?.limits)

  let lastTouchedAt = Date.now()
  touchSessionActivity(containerName, lastTouchedAt)
  const maybeTouchActivity = () => {
    const now = Date.now()
    if (now - lastTouchedAt >= ACTIVITY_TOUCH_THROTTLE_MS) {
      lastTouchedAt = now
      touchSessionActivity(containerName, now)
    }
  }

  let terminated = false
  let pendingBuf: Buffer | null = null
  let pendingBytes = 0
  let ptyPaused = false
  let pausedSince: number | null = null
  let backpressureTimer: NodeJS.Timeout | null = null
  let wsPaused = false

  const clearBackpressureTimer = () => {
    if (backpressureTimer !== null) {
      clearInterval(backpressureTimer)
      backpressureTimer = null
    }
    pausedSince = null
  }

  const keepalive = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      touchSessionActivity(containerName)
      ws.ping()
    }
  }, KEEPALIVE_INTERVAL_MS)

  const cleanup = () => {
    clearInterval(keepalive)
    clearBackpressureTimer()
    pendingBuf = null
    pendingBytes = 0
    ptyConn.off("data", onPtyData)
    ptyConn.off("drain", onPtyDrain)
    ws.off("message", onWsMessage)
    touchSessionActivity(containerName)
    options?.onCleanup?.()
  }

  const terminate = (
    wsCode: number,
    wsReason: string,
    opts?: { sendErrorMessage?: string },
  ): void => {
    if (terminated) return
    terminated = true
    cleanup()
    if (opts?.sendErrorMessage && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(
          JSON.stringify({
            type: "error",
            message: opts.sendErrorMessage,
          }),
        )
      } catch {
        // Ignore send errors while terminating.
      }
    }
    if (!ptyConn.destroyed) {
      ptyConn.destroy()
    }
    safeCloseWs(ws, wsCode, wsReason)
  }

  const handleLineLimitExceeded = (lineBytes: number): void => {
    log.warn(
      {
        container_name: containerName,
        line_bytes: lineBytes,
        max_line_bytes: limits.maxLineBytes,
      },
      "pty-ws.line-limit-exceeded",
    )
    terminate(1009, "PTY output line limit exceeded")
  }

  const handleBackpressureOverflow = (
    reason: "max_buffered" | "timeout",
  ): void => {
    log.warn(
      {
        container_name: containerName,
        reason,
        buffered_amount: ws.bufferedAmount,
        max_buffered_bytes: limits.wsMaxBufferedBytes,
      },
      "pty-ws.backpressure-overflow",
    )
    terminate(1011, "PTY output backpressure overflow")
  }

  const checkWsBackpressure = (): boolean => {
    const buffered = ws.bufferedAmount
    if (buffered > limits.wsMaxBufferedBytes) {
      handleBackpressureOverflow("max_buffered")
      return false
    }
    if (buffered >= limits.wsHighWaterMarkBytes && !ptyPaused) {
      ptyPaused = true
      pausedSince = Date.now()
      ptyConn.pause()
      backpressureTimer = setInterval(() => {
        if (
          terminated ||
          ptyConn.destroyed ||
          ws.readyState !== WebSocket.OPEN
        ) {
          clearBackpressureTimer()
          return
        }
        const currentBuffered = ws.bufferedAmount
        if (currentBuffered > limits.wsMaxBufferedBytes) {
          handleBackpressureOverflow("max_buffered")
          return
        }
        if (currentBuffered <= limits.wsLowWaterMarkBytes) {
          clearBackpressureTimer()
          ptyPaused = false
          ptyConn.resume()
          return
        }
        if (
          pausedSince !== null &&
          Date.now() - pausedSince >= limits.wsBackpressureTimeoutMs
        ) {
          handleBackpressureOverflow("timeout")
        }
      }, limits.wsBackpressurePollMs)
    }
    return true
  }

  const appendPending = (src: Buffer, start: number, end: number): boolean => {
    const len = end - start
    if (len <= 0) return true
    const nextBytes = pendingBytes + len
    if (nextBytes > limits.maxLineBytes) {
      return false
    }
    if (pendingBuf === null) {
      const cap = Math.min(limits.maxLineBytes, Math.max(4096, nextBytes))
      pendingBuf = Buffer.allocUnsafe(cap)
    } else if (nextBytes > pendingBuf.length) {
      let nextCap = pendingBuf.length * 2
      while (nextCap < nextBytes) {
        nextCap *= 2
      }
      nextCap = Math.min(limits.maxLineBytes, nextCap)
      const grown = Buffer.allocUnsafe(nextCap)
      pendingBuf.copy(grown, 0, 0, pendingBytes)
      pendingBuf = grown
    }
    src.copy(pendingBuf, pendingBytes, start, end)
    pendingBytes = nextBytes
    return true
  }

  const onPtyData = (rawChunk: Buffer | string) => {
    if (terminated) return
    maybeTouchActivity()
    const chunk = Buffer.isBuffer(rawChunk)
      ? rawChunk
      : Buffer.from(rawChunk, "utf8")

    let offset = 0
    while (offset < chunk.length) {
      const newlineIdx = chunk.indexOf(0x0a, offset)
      if (newlineIdx === -1) {
        const remaining = chunk.length - offset
        if (!appendPending(chunk, offset, chunk.length)) {
          handleLineLimitExceeded(pendingBytes + remaining)
          return
        }
        break
      }

      const segmentLen = newlineIdx - offset
      const lineBytes = pendingBytes + segmentLen
      if (lineBytes > limits.maxLineBytes) {
        handleLineLimitExceeded(lineBytes)
        return
      }

      let lineText: string
      if (pendingBytes === 0 || pendingBuf === null) {
        lineText = chunk.subarray(offset, newlineIdx).toString("utf8")
      } else {
        if (segmentLen === 0) {
          lineText = pendingBuf.subarray(0, pendingBytes).toString("utf8")
        } else if (lineBytes <= pendingBuf.length) {
          chunk.copy(pendingBuf, pendingBytes, offset, newlineIdx)
          lineText = pendingBuf.subarray(0, lineBytes).toString("utf8")
        } else {
          lineText = Buffer.concat(
            [
              pendingBuf.subarray(0, pendingBytes),
              chunk.subarray(offset, newlineIdx),
            ],
            lineBytes,
          ).toString("utf8")
        }
        pendingBuf = null
        pendingBytes = 0
      }

      offset = newlineIdx + 1

      const line = lineText.trim()
      if (line && ws.readyState === WebSocket.OPEN) {
        if (ws.bufferedAmount > limits.wsMaxBufferedBytes) {
          handleBackpressureOverflow("max_buffered")
          return
        }
        ws.send(line)
        if (!checkWsBackpressure()) {
          return
        }
      }
    }
  }

  const onPtyDrain = () => {
    wsPaused = false
    if (!terminated && ws.readyState === WebSocket.OPEN) {
      if (typeof ws.resume === "function") {
        ws.resume()
      }
    }
  }

  const onWsMessage = (data: RawData, isBinary: boolean) => {
    if (terminated) return
    maybeTouchActivity()
    const frame = normalizeClientWsFrame(data, isBinary)
    if (!frame) return
    if (ptyConn.destroyed) return
    if (ptyConn.writableLength > limits.maxPtyWriteBufferBytes) {
      log.warn(
        {
          container_name: containerName,
          writable_length: ptyConn.writableLength,
          max_write_buffer_bytes: limits.maxPtyWriteBufferBytes,
        },
        "pty-ws.write-backpressure-overflow",
      )
      terminate(1011, "PTY input backpressure overflow")
      return
    }
    const ok = ptyConn.write(frame)
    if (ptyConn.writableLength > limits.maxPtyWriteBufferBytes) {
      log.warn(
        {
          container_name: containerName,
          writable_length: ptyConn.writableLength,
          max_write_buffer_bytes: limits.maxPtyWriteBufferBytes,
        },
        "pty-ws.write-backpressure-overflow",
      )
      terminate(1011, "PTY input backpressure overflow")
      return
    }
    if (!ok && !wsPaused) {
      wsPaused = true
      if (typeof ws.pause === "function") {
        ws.pause()
      }
      ptyConn.once("drain", onPtyDrain)
    }
  }

  log.info({ container_name: containerName }, "pty-ws.connected")

  ptyConn.on("data", onPtyData)

  ptyConn.on("error", (err) => {
    if (terminated) return
    log.warn(
      { container_name: containerName, error: err.message },
      "pty-ws.socket-error",
    )
    terminate(1011, "PTY socket error", {
      sendErrorMessage: "PTY socket disconnected",
    })
  })

  ptyConn.on("close", () => {
    if (terminated) return
    terminate(1000, "PTY closed")
  })

  ws.on("message", onWsMessage)

  ws.on("close", () => {
    if (!terminated) {
      terminated = true
      cleanup()
      if (!ptyConn.destroyed) {
        ptyConn.destroy()
      }
    }
    log.info({ container_name: containerName }, "pty-ws.disconnected")
  })

  ws.on("error", () => {
    if (!terminated) {
      terminated = true
      cleanup()
      if (!ptyConn.destroyed) {
        ptyConn.destroy()
      }
    }
  })
}
