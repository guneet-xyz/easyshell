import type http from "node:http"
import type { Duplex } from "node:stream"
import { and, eq, gt, isNull } from "drizzle-orm"
import { WebSocket, WebSocketServer, type RawData } from "ws"

import { runners, terminalSessions } from "@easyshell/db/schema"
import { createLogger } from "@easyshell/logger"

import { db } from "../db"
import {
  buildRunnerPtyWsUrl,
  signRunnerPtyToken,
  verifyClientPtyTicket,
} from "./pty-ticket"
import { decryptSecret } from "./secret"

const log = createLogger("coordinator:pty-gateway")

const MAX_WS_PAYLOAD_BYTES = 64 * 1024
const MAX_PENDING_MESSAGES = 64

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

export function attachCoordinatorPtyGateway(
  httpServer: http.Server,
): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  })

  httpServer.on("upgrade", (req, socket, head) => {
    void handleUpgrade(wss, req, socket, head).catch((err: unknown) => {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "pty-gateway.upgrade-error",
      )
      rejectUpgrade(socket, "500 Internal Server Error")
    })
  })

  return wss
}

async function handleUpgrade(
  wss: WebSocketServer,
  req: http.IncomingMessage,
  socket: Duplex,
  head: Buffer,
): Promise<void> {
  const rawUrl = req.url ?? ""
  let url: URL
  try {
    url = new URL(rawUrl, "http://localhost")
  } catch {
    rejectUpgrade(socket, "400 Bad Request")
    return
  }

  if (url.pathname !== "/ws/terminal") {
    rejectUpgrade(socket, "404 Not Found")
    return
  }

  const ticket = url.searchParams.get("ticket") ?? ""
  const verified = verifyClientPtyTicket(ticket)
  if (!verified.valid) {
    log.warn({ reason: verified.reason }, "pty-gateway.ticket-rejected")
    rejectUpgrade(socket, "401 Unauthorized")
    return
  }

  const { sessionId, userId, runnerId, containerName } = verified.payload

  // Re-verify the session is still live and owned by the ticket's user.
  const sessionRow = (
    await db
      .select({ id: terminalSessions.id })
      .from(terminalSessions)
      .where(
        and(
          eq(terminalSessions.id, sessionId),
          eq(terminalSessions.userId, userId),
          isNull(terminalSessions.deletedAt),
          gt(terminalSessions.expiresAt, new Date()),
        ),
      )
      .limit(1)
  )[0]

  if (!sessionRow) {
    rejectUpgrade(socket, "404 Not Found")
    return
  }

  const runnerRow = (
    await db
      .select({
        publicUrl: runners.publicUrl,
        secretCiphertext: runners.secretCiphertext,
        secretNonce: runners.secretNonce,
        status: runners.status,
        revokedAt: runners.revokedAt,
      })
      .from(runners)
      .where(eq(runners.id, runnerId))
      .limit(1)
  )[0]

  if (!runnerRow || runnerRow.status !== "active" || runnerRow.revokedAt) {
    rejectUpgrade(socket, "503 Service Unavailable")
    return
  }

  const runnerSecret = decryptSecret(
    runnerRow.secretCiphertext,
    runnerRow.secretNonce,
  )
  const { token: runnerToken } = signRunnerPtyToken(runnerSecret, containerName)
  const upstreamUrl = buildRunnerPtyWsUrl(
    runnerRow.publicUrl,
    containerName,
    runnerToken,
  )

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    proxyWebSocket(clientWs, upstreamUrl, {
      sessionId,
      runnerId,
      containerName,
    })
  })
}

function proxyWebSocket(
  clientWs: WebSocket,
  upstreamUrl: string,
  meta: { sessionId: number; runnerId: string; containerName: string },
): void {
  const upstreamWs = new WebSocket(upstreamUrl)
  const pendingFromClient: Array<{ data: RawData; isBinary: boolean }> = []

  upstreamWs.on("open", () => {
    log.info(meta, "pty-gateway.connected")
    for (const msg of pendingFromClient.splice(0)) {
      if (upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(msg.data, { binary: msg.isBinary })
      }
    }
  })

  upstreamWs.on("message", (data, isBinary) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(data, { binary: isBinary })
    }
  })

  upstreamWs.on("close", (code, reason) => {
    safeCloseWs(clientWs, code, reason.toString("utf8"))
  })

  upstreamWs.on("error", (err) => {
    log.warn({ ...meta, error: err.message }, "pty-gateway.upstream-error")
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          type: "error",
          message: "Terminal connection to runner failed",
        }),
      )
    }
    safeCloseWs(clientWs, 1011, "Runner WebSocket error")
  })

  clientWs.on("message", (data, isBinary) => {
    if (upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.send(data, { binary: isBinary })
    } else if (
      upstreamWs.readyState === WebSocket.CONNECTING &&
      pendingFromClient.length < MAX_PENDING_MESSAGES
    ) {
      pendingFromClient.push({ data, isBinary })
    }
  })

  clientWs.on("close", (code, reason) => {
    safeCloseWs(upstreamWs, code, reason.toString("utf8"))
    log.info(meta, "pty-gateway.disconnected")
  })

  clientWs.on("error", () => {
    safeCloseWs(upstreamWs, 1011, "Client WebSocket error")
  })
}
