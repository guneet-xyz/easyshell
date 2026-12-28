import http from "node:http"
import type { Duplex } from "node:stream"
import { WebSocket, WebSocketServer, type RawData } from "ws"

export const TERMINAL_WS_PATH = "/ws/terminal"

const DEFAULT_MAX_WS_PAYLOAD_BYTES = 64 * 1024
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 10_000
const MAX_EARLY_UPSTREAM_MESSAGES = 256

export type ResolveUpstreamResult =
  { ok: true; upstreamUrl: string } | { ok: false; statusLine: string }

/**
 * Validates an incoming WebSocket upgrade request URL and maps it to the
 * internal coordinator `/ws/terminal` WebSocket endpoint.
 *
 * Strictly requires `pathname === "/ws/terminal"` and rejects protocol-relative
 * or malformed URLs so coordinator tRPC and other internal routes are never
 * reachable through the website server.
 */
export function resolveCoordinatorWsUpstreamUrl(
  coordinatorUrl: string | undefined,
  rawRequestUrl: string | undefined,
): ResolveUpstreamResult {
  const raw = rawRequestUrl ?? ""
  if (!raw.startsWith("/") || raw.startsWith("//")) {
    return { ok: false, statusLine: "400 Bad Request" }
  }

  let incoming: URL
  try {
    incoming = new URL(raw, "http://localhost")
  } catch {
    return { ok: false, statusLine: "400 Bad Request" }
  }

  if (incoming.origin !== "http://localhost") {
    return { ok: false, statusLine: "400 Bad Request" }
  }

  if (incoming.pathname !== TERMINAL_WS_PATH) {
    return { ok: false, statusLine: "404 Not Found" }
  }

  if (!coordinatorUrl) {
    return { ok: false, statusLine: "503 Service Unavailable" }
  }

  let upstream: URL
  try {
    upstream = new URL(coordinatorUrl)
  } catch {
    return { ok: false, statusLine: "503 Service Unavailable" }
  }

  if (upstream.protocol !== "http:" && upstream.protocol !== "https:") {
    return { ok: false, statusLine: "503 Service Unavailable" }
  }

  upstream.protocol = upstream.protocol === "https:" ? "wss:" : "ws:"
  const basePath = upstream.pathname.replace(/\/+$/, "")
  upstream.pathname = `${basePath}${TERMINAL_WS_PATH}`
  upstream.search = incoming.search
  upstream.hash = ""

  return { ok: true, upstreamUrl: upstream.toString() }
}

function rejectUpgrade(socket: Duplex, statusLine: string): void {
  if (!socket.destroyed && socket.writable) {
    try {
      socket.write(
        `HTTP/1.1 ${statusLine}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      )
    } catch {
      // Ignore write errors on already-closed sockets.
    }
  }
  socket.destroy()
}

function mapUpstreamStatusLine(statusCode: number | undefined): string {
  switch (statusCode) {
    case 400:
      return "400 Bad Request"
    case 401:
      return "401 Unauthorized"
    case 403:
      return "403 Forbidden"
    case 404:
      return "404 Not Found"
    case 503:
      return "503 Service Unavailable"
    default:
      return "502 Bad Gateway"
  }
}

function terminateQuietly(ws: WebSocket): void {
  if (ws.listenerCount("error") === 0) {
    ws.on("error", () => {
      // Suppress expected "closed before connection was established" errors
      // emitted by `ws` when terminating a CONNECTING socket.
    })
  }
  ws.terminate()
}

function safeCloseWs(ws: WebSocket, code = 1000, reason = ""): void {
  if (ws.readyState === WebSocket.CONNECTING) {
    terminateQuietly(ws)
    return
  }
  if (ws.readyState === WebSocket.OPEN) {
    const validCode =
      code === 1000 ||
      (code >= 1001 && code <= 4999 && code !== 1005 && code !== 1006)
        ? code
        : 1000
    try {
      ws.close(validCode, reason.slice(0, 120))
    } catch {
      terminateQuietly(ws)
    }
  }
}

export interface TerminalWsProxyOptions {
  coordinatorUrl: string | undefined
  maxPayloadBytes?: number
  handshakeTimeoutMs?: number
  logError?: (message: string, err?: unknown) => void
}

export interface TerminalWsProxyHandle {
  wss: WebSocketServer
  close: () => Promise<void>
}

interface ActivePair {
  clientWs: WebSocket
  upstreamWs: WebSocket
}

/**
 * Attaches an HTTP `upgrade` handler to `httpServer` that proxies ONLY
 * `/ws/terminal` WebSocket upgrades to `${coordinatorUrl}/ws/terminal`.
 */
export function attachTerminalWsProxy(
  httpServer: http.Server,
  options: TerminalWsProxyOptions,
): TerminalWsProxyHandle {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: options.maxPayloadBytes ?? DEFAULT_MAX_WS_PAYLOAD_BYTES,
  })
  const handshakeTimeoutMs =
    options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS
  const logError = options.logError

  const pendingUpstreams = new Set<WebSocket>()
  const activePairs = new Set<ActivePair>()
  let closing = false

  httpServer.on("upgrade", (req, socket, head) => {
    if (closing) {
      rejectUpgrade(socket, "503 Service Unavailable")
      return
    }

    const resolved = resolveCoordinatorWsUpstreamUrl(
      options.coordinatorUrl,
      req.url,
    )
    if (!resolved.ok) {
      rejectUpgrade(socket, resolved.statusLine)
      return
    }

    const upstreamWs = new WebSocket(resolved.upstreamUrl, {
      handshakeTimeout: handshakeTimeoutMs,
    })
    pendingUpstreams.add(upstreamWs)

    const earlyMessages: Array<{ data: RawData; isBinary: boolean }> = []
    let clientWs: WebSocket | null = null
    let settled = false

    const onEarlySocketClose = () => {
      if (settled) return
      settled = true
      pendingUpstreams.delete(upstreamWs)
      detachEarlyListeners()
      terminateQuietly(upstreamWs)
    }

    const detachEarlyListeners = () => {
      socket.off("close", onEarlySocketClose)
      socket.off("error", onEarlySocketClose)
      upstreamWs.off("unexpected-response", onUnexpectedResponse)
      upstreamWs.off("error", onPreOpenError)
    }

    const onUnexpectedResponse = (
      _clientReq: http.ClientRequest,
      res: http.IncomingMessage,
    ) => {
      if (settled) return
      settled = true
      pendingUpstreams.delete(upstreamWs)
      detachEarlyListeners()
      res.resume()
      terminateQuietly(upstreamWs)
      rejectUpgrade(socket, mapUpstreamStatusLine(res.statusCode))
    }

    const onPreOpenError = (err: Error) => {
      if (settled) return
      settled = true
      pendingUpstreams.delete(upstreamWs)
      detachEarlyListeners()
      logError?.("ws-proxy upstream connect error", err)
      terminateQuietly(upstreamWs)
      rejectUpgrade(socket, "502 Bad Gateway")
    }

    socket.once("close", onEarlySocketClose)
    socket.once("error", onEarlySocketClose)
    upstreamWs.once("unexpected-response", onUnexpectedResponse)
    upstreamWs.once("error", onPreOpenError)

    upstreamWs.on("message", (data, isBinary) => {
      if (clientWs && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(data, { binary: isBinary })
      } else if (
        !clientWs &&
        earlyMessages.length < MAX_EARLY_UPSTREAM_MESSAGES
      ) {
        earlyMessages.push({ data, isBinary })
      }
    })

    upstreamWs.once("open", () => {
      if (settled) {
        terminateQuietly(upstreamWs)
        return
      }
      settled = true
      pendingUpstreams.delete(upstreamWs)
      detachEarlyListeners()

      if (closing || socket.destroyed || !socket.writable) {
        terminateQuietly(upstreamWs)
        return
      }

      wss.handleUpgrade(req, socket, head, (upgradedClientWs) => {
        clientWs = upgradedClientWs
        const pair: ActivePair = {
          clientWs: upgradedClientWs,
          upstreamWs,
        }
        activePairs.add(pair)

        const cleanupPair = () => {
          activePairs.delete(pair)
        }

        if (upstreamWs.readyState !== WebSocket.OPEN) {
          cleanupPair()
          safeCloseWs(upgradedClientWs, 1000, "")
          return
        }

        for (const msg of earlyMessages.splice(0)) {
          if (upgradedClientWs.readyState === WebSocket.OPEN) {
            upgradedClientWs.send(msg.data, { binary: msg.isBinary })
          }
        }

        upgradedClientWs.on("message", (data, isBinary) => {
          if (upstreamWs.readyState === WebSocket.OPEN) {
            upstreamWs.send(data, { binary: isBinary })
          }
        })

        upgradedClientWs.on("close", (code, reason) => {
          cleanupPair()
          safeCloseWs(upstreamWs, code, reason.toString("utf8"))
        })

        upgradedClientWs.on("error", () => {
          cleanupPair()
          safeCloseWs(upstreamWs, 1011, "Client WebSocket error")
        })

        upstreamWs.on("close", (code, reason) => {
          cleanupPair()
          safeCloseWs(upgradedClientWs, code, reason.toString("utf8"))
        })

        upstreamWs.on("error", (err) => {
          cleanupPair()
          logError?.("ws-proxy upstream socket error", err)
          safeCloseWs(upgradedClientWs, 1011, "Upstream WebSocket error")
        })
      })
    })
  })

  async function close(): Promise<void> {
    closing = true
    for (const pending of pendingUpstreams) {
      terminateQuietly(pending)
    }
    pendingUpstreams.clear()

    for (const pair of activePairs) {
      safeCloseWs(pair.clientWs, 1001, "Server shutting down")
      safeCloseWs(pair.upstreamWs, 1001, "Server shutting down")
    }
    activePairs.clear()

    await new Promise<void>((resolve) => {
      wss.close(() => resolve())
    })
  }

  return { wss, close }
}

export interface HttpProxyOptions {
  upstreamHost?: string
  upstreamPort: number
  agent?: http.Agent
}

const MAX_ASSET_RETRIES = 10

/**
 * During an update the old and new websites both answer, and each has only its
 * own scripts and styles. A page breaks if it asks the wrong one, so a missing
 * file is asked for again, which reaches the other website half of the time.
 */
function getAssetRetryUrl(url = "/"): string | null {
  const [pathname, query] = url.split("?", 2)
  if (!pathname?.startsWith("/_next/static/")) return null
  const retries = Math.max(
    0,
    Number(new URLSearchParams(query).get("retry")) || 0,
  )
  return retries < MAX_ASSET_RETRIES ? `${pathname}?retry=${retries + 1}` : null
}

/**
 * Creates a lightweight HTTP request listener that forwards all non-upgrade
 * HTTP traffic verbatim to an internal loopback Next.js standalone server.
 */
export function createHttpProxyHandler(
  options: HttpProxyOptions,
): http.RequestListener {
  const upstreamHost = options.upstreamHost ?? "127.0.0.1"
  const { upstreamPort, agent } = options

  return (req, res) => {
    const proxyReq = http.request(
      {
        hostname: upstreamHost,
        port: upstreamPort,
        path: req.url ?? "/",
        method: req.method,
        headers: req.headers,
        agent,
      },
      (proxyRes) => {
        const retryUrl =
          proxyRes.statusCode === 404 ? getAssetRetryUrl(req.url) : null
        if (retryUrl) {
          proxyRes.resume()
          res.writeHead(307, {
            location: retryUrl,
            "cache-control": "no-store",
          })
          res.end()
          return
        }
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers)
        proxyRes.pipe(res)
        proxyRes.on("error", () => {
          res.destroy()
        })
      },
    )

    proxyReq.on("error", () => {
      if (!res.headersSent) {
        res.writeHead(502, { "content-type": "text/plain; charset=utf-8" })
        res.end("Bad Gateway")
      } else {
        res.destroy()
      }
    })

    req.on("aborted", () => {
      proxyReq.destroy()
    })

    res.on("close", () => {
      if (!res.writableEnded) {
        proxyReq.destroy()
      }
    })

    req.pipe(proxyReq)
  }
}
