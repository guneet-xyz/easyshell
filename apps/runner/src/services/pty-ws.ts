import fs from "node:fs"
import type http from "node:http"
import net from "node:net"
import path from "node:path"
import type { Duplex } from "node:stream"
import { WebSocket, WebSocketServer, type RawData } from "ws"

import { createLogger } from "@easyshell/logger"

import { getDb } from "../db/sqlite"
import { isSafeContainerName } from "../docker/cli"
import { env } from "../env"
import { verifyRunnerPtyToken } from "./pty-auth"

const log = createLogger("runner:pty-ws")

// Linux O_PATH (not exported by node:fs); same value on x86_64 and arm64.
const O_PATH = 0o10000000
const MAX_WS_PAYLOAD_BYTES = 64 * 1024
const ACTIVITY_TOUCH_THROTTLE_MS = 5_000
const KEEPALIVE_INTERVAL_MS = 30_000

const PTY_WS_PATH_RE = /^\/ws\/terminal\/([^/]+)$/

function openPtySocket(socketPath: string): number | null {
  let fd: number
  try {
    fd = fs.openSync(socketPath, O_PATH | fs.constants.O_NOFOLLOW)
  } catch {
    return null
  }
  if (!fs.fstatSync(fd).isSocket()) {
    fs.closeSync(fd)
    return null
  }
  return fd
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
  const buf = Array.isArray(data)
    ? Buffer.concat(data)
    : data instanceof ArrayBuffer
      ? Buffer.from(data)
      : data

  if (isBinary) {
    return JSON.stringify({ type: "input", data: buf.toString("utf8") }) + "\n"
  }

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
      return JSON.stringify({ type: "input", data: parsed.data }) + "\n"
    }
    if (
      parsed.type === "resize" &&
      typeof parsed.cols === "number" &&
      typeof parsed.rows === "number" &&
      Number.isFinite(parsed.cols) &&
      Number.isFinite(parsed.rows)
    ) {
      return (
        JSON.stringify({
          type: "resize",
          cols: Math.trunc(parsed.cols),
          rows: Math.trunc(parsed.rows),
        }) + "\n"
      )
    }
    return null
  } catch {
    return null
  }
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
): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  })

  httpServer.on("upgrade", (req, socket, head) => {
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
        "SELECT socket_path FROM terminal_session WHERE container_name=?",
      )
      .get(containerName) as { socket_path: string } | undefined

    if (!row) {
      rejectUpgrade(socket, "404 Not Found")
      return
    }

    const ptySocketPath = path.join(path.dirname(row.socket_path), "pty.sock")
    const fd = openPtySocket(ptySocketPath)
    if (fd === null) {
      log.warn(
        { container_name: containerName, pty_socket: ptySocketPath },
        "pty-ws.socket-unavailable",
      )
      rejectUpgrade(socket, "503 Service Unavailable")
      return
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      bridgeWebSocketToPty(ws, containerName, fd)
    })
  })

  return wss
}

function bridgeWebSocketToPty(
  ws: WebSocket,
  containerName: string,
  fd: number,
): void {
  let fdClosed = false
  const closeFd = () => {
    if (!fdClosed) {
      fdClosed = true
      try {
        fs.closeSync(fd)
      } catch {
        // Ignore close errors.
      }
    }
  }

  let lastTouchedAt = Date.now()
  touchSessionActivity(containerName, lastTouchedAt)
  const maybeTouchActivity = () => {
    const now = Date.now()
    if (now - lastTouchedAt >= ACTIVITY_TOUCH_THROTTLE_MS) {
      lastTouchedAt = now
      touchSessionActivity(containerName, now)
    }
  }

  const ptyConn = net.createConnection({ path: `/proc/self/fd/${fd}` })
  let pendingLine = ""

  const keepalive = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      touchSessionActivity(containerName)
      ws.ping()
    }
  }, KEEPALIVE_INTERVAL_MS)

  const cleanup = () => {
    clearInterval(keepalive)
    touchSessionActivity(containerName)
    closeFd()
  }

  ptyConn.on("connect", () => {
    closeFd()
    log.info({ container_name: containerName }, "pty-ws.connected")
  })

  ptyConn.on("data", (chunk: Buffer) => {
    maybeTouchActivity()
    pendingLine += chunk.toString("utf8")
    let newlineIdx = pendingLine.indexOf("\n")
    while (newlineIdx !== -1) {
      const line = pendingLine.slice(0, newlineIdx).trim()
      pendingLine = pendingLine.slice(newlineIdx + 1)
      if (line && ws.readyState === WebSocket.OPEN) {
        ws.send(line)
      }
      newlineIdx = pendingLine.indexOf("\n")
    }
  })

  ptyConn.on("error", (err) => {
    log.warn(
      { container_name: containerName, error: err.message },
      "pty-ws.socket-error",
    )
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "error",
          message: "PTY socket disconnected",
        }),
      )
    }
    cleanup()
    safeCloseWs(ws, 1011, "PTY socket error")
  })

  ptyConn.on("close", () => {
    cleanup()
    safeCloseWs(ws, 1000, "PTY closed")
  })

  ws.on("message", (data, isBinary) => {
    maybeTouchActivity()
    const frame = normalizeClientWsFrame(data, isBinary)
    if (!frame) return
    if (!ptyConn.destroyed) {
      ptyConn.write(frame)
    }
  })

  ws.on("close", () => {
    cleanup()
    if (!ptyConn.destroyed) {
      ptyConn.destroy()
    }
    log.info({ container_name: containerName }, "pty-ws.disconnected")
  })

  ws.on("error", () => {
    cleanup()
    if (!ptyConn.destroyed) {
      ptyConn.destroy()
    }
  })
}
