import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it, vi } from "vitest"
import { WebSocket, WebSocketServer } from "ws"

// ── Mocks MUST be registered before importing the SUT ───────────────────────
vi.mock("../../src/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    WEBSITE_TOKEN: "test-website-token",
    COORDINATOR_PORT: 4100,
    MAX_ATTEMPTS: 3,
    PTY_UPSTREAM_PING_INTERVAL_MS: 3_000,
    PTY_UPSTREAM_MAX_MISSED_PONGS: 3,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    COORDINATOR_SECRET_KEY: undefined,
  },
}))

const logInfoSpy = vi.fn()
const logWarnSpy = vi.fn()
const logErrorSpy = vi.fn()

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: logInfoSpy,
    debug: vi.fn(),
    warn: logWarnSpy,
    error: logErrorSpy,
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

const dbSelectLimitSpy = vi.fn().mockResolvedValue([])

vi.mock("../../src/db", () => {
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    limit: (n: number) => dbSelectLimitSpy(n),
  }
  return {
    db: {
      select: () => selectChain,
    },
  }
})

const {
  attachCoordinatorPtyGateway,
  closeCoordinatorPtyGateway,
  proxyWebSocket,
  PTY_SHUTDOWN_CLOSE_CODE,
  PTY_SHUTDOWN_CLOSE_REASON,
  RUNNER_OFFLINE_PTY_ERROR_MESSAGE,
} = await import("../../src/services/pty-gateway")
const { signClientPtyTicket } = await import("../../src/services/pty-ticket")

const openServers: Array<http.Server | WebSocketServer> = []
const openSockets: WebSocket[] = []

function trackSocket(ws: WebSocket): WebSocket {
  openSockets.push(ws)
  return ws
}

async function startWsPair(options?: {
  autoPong?: boolean
  pingIntervalMs?: number
  maxMissedPongs?: number
  onUpstreamConnection?: (upstreamServerWs: WebSocket) => void
}) {
  const upstreamServer = http.createServer()
  const upstreamWss = new WebSocketServer({
    server: upstreamServer,
    // Disable ws's built-in automatic pong when simulating a blackholed/silent host
    autoPong: options?.autoPong ?? true,
  })
  openServers.push(upstreamWss, upstreamServer)

  let upstreamServerWs!: WebSocket
  upstreamWss.on("connection", (ws) => {
    upstreamServerWs = trackSocket(ws)
    options?.onUpstreamConnection?.(ws)
  })

  await new Promise<void>((resolve) =>
    upstreamServer.listen(0, "127.0.0.1", resolve),
  )
  const upstreamPort = (upstreamServer.address() as AddressInfo).port
  const upstreamUrl = `ws://127.0.0.1:${upstreamPort}`

  // Gateway client-facing server that hands the accepted clientWs to proxyWebSocket
  const clientFacingServer = http.createServer()
  const clientFacingWss = new WebSocketServer({ server: clientFacingServer })
  openServers.push(clientFacingWss, clientFacingServer)

  let gatewayUpstreamWs!: WebSocket
  let gatewayClientWs!: WebSocket
  const proxyReady = new Promise<void>((resolve) => {
    clientFacingWss.on("connection", (clientWs) => {
      gatewayClientWs = trackSocket(clientWs)
      gatewayUpstreamWs = trackSocket(
        proxyWebSocket(
          clientWs,
          upstreamUrl,
          {
            sessionId: 7,
            runnerId: "kojiro",
            containerName: "easyshell-test-pty",
          },
          {
            pingIntervalMs: options?.pingIntervalMs ?? 30,
            maxMissedPongs: options?.maxMissedPongs ?? 3,
          },
        ),
      )
      resolve()
    })
  })

  await new Promise<void>((resolve) =>
    clientFacingServer.listen(0, "127.0.0.1", resolve),
  )
  const clientPort = (clientFacingServer.address() as AddressInfo).port

  const browserWs = trackSocket(new WebSocket(`ws://127.0.0.1:${clientPort}`))
  await Promise.all([
    proxyReady,
    new Promise<void>((resolve) => browserWs.once("open", () => resolve())),
  ])
  await new Promise<void>((resolve) => {
    if (gatewayUpstreamWs.readyState === WebSocket.OPEN) {
      resolve()
      return
    }
    gatewayUpstreamWs.once("open", () => resolve())
  })

  return {
    browserWs,
    gatewayClientWs,
    gatewayUpstreamWs,
    getUpstreamServerWs: () => upstreamServerWs,
  }
}

afterEach(async () => {
  dbSelectLimitSpy.mockReset().mockResolvedValue([])
  logInfoSpy.mockReset()
  logWarnSpy.mockReset()
  logErrorSpy.mockReset()

  for (const ws of openSockets.splice(0)) {
    try {
      ws.terminate()
    } catch {
      // ignore
    }
  }
  for (const srv of openServers.splice(0)) {
    await new Promise<void>((resolve) => srv.close(() => resolve()))
  }
})

describe("pty-gateway upstream WebSocket ping/pong keepalive", () => {
  it("terminates dead upstream WS after >3 missed pongs, sends friendly offline JSON error, closes client with 1011, and leaks zero timers", async () => {
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval")
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval")
    let receivedPings = 0

    try {
      const { browserWs, gatewayUpstreamWs } = await startWsPair({
        autoPong: false, // simulate silent host power-off / network blackhole (no pong, no TCP RST)
        pingIntervalMs: 25,
        maxMissedPongs: 3,
        onUpstreamConnection: (ws) => {
          ws.on("ping", () => {
            receivedPings += 1
            // Deliberately do NOT reply with pong!
          })
        },
      })

      const receivedMessages: string[] = []
      browserWs.on("message", (data) => {
        receivedMessages.push(data.toString("utf8"))
      })

      const closeEvent = await new Promise<{ code: number; reason: string }>(
        (resolve) => {
          browserWs.once("close", (code, reason) => {
            resolve({ code, reason: reason.toString("utf8") })
          })
        },
      )

      // Must tolerate 3 missed pongs and terminate on the 4th missed pong (>3)
      expect(receivedPings).toBeGreaterThanOrEqual(4)
      expect(closeEvent.code).toBe(1011)
      expect(receivedMessages).toHaveLength(1)
      expect(JSON.parse(receivedMessages[0]!)).toEqual({
        type: "error",
        message: RUNNER_OFFLINE_PTY_ERROR_MESSAGE,
      })
      expect(gatewayUpstreamWs.readyState).not.toBe(WebSocket.OPEN)
      expect(logWarnSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 7,
          runnerId: "kojiro",
          missed_pongs: 4,
          max_missed_pongs: 3,
        }),
        "pty-gateway.upstream-ping-timeout",
      )
      // Every interval created by proxyWebSocket was cleared cleanly
      expect(setIntervalSpy).toHaveBeenCalledTimes(1)
      expect(clearIntervalSpy).toHaveBeenCalledTimes(1)
    } finally {
      clearIntervalSpy.mockRestore()
      setIntervalSpy.mockRestore()
    }
  })

  it("keeps the PTY session alive when upstream responds with pong and recovers after transient missed pongs", async () => {
    let pingCount = 0
    const { browserWs } = await startWsPair({
      autoPong: false,
      pingIntervalMs: 25,
      maxMissedPongs: 3,
      onUpstreamConnection: (ws) => {
        ws.on("ping", () => {
          pingCount += 1
          // Drop first 2 pongs (transient stall), then answer subsequent pings
          if (pingCount >= 3) {
            ws.pong()
          }
        })
        ws.on("message", (data) => {
          ws.send(
            JSON.stringify({ type: "output", data: `echo:${data.toString()}` }),
          )
        })
      },
    })

    // Wait across ~6 ping intervals — must stay OPEN because pong arrived before >3 misses
    await new Promise((r) => setTimeout(r, 175))
    expect(browserWs.readyState).toBe(WebSocket.OPEN)
    expect(pingCount).toBeGreaterThanOrEqual(5)

    // Verify bidirectional data still flows
    const echoed = new Promise<string>((resolve) => {
      browserWs.once("message", (data) => resolve(data.toString("utf8")))
    })
    browserWs.send("ls")
    expect(JSON.parse(await echoed)).toEqual({
      type: "output",
      data: "echo:ls",
    })
  })

  it("clears keepalive interval cleanly when client disconnects", async () => {
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval")
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval")

    try {
      const { browserWs, gatewayUpstreamWs } = await startWsPair({
        autoPong: true,
        pingIntervalMs: 30,
        maxMissedPongs: 3,
      })

      const upstreamClosed = new Promise<void>((resolve) => {
        gatewayUpstreamWs.once("close", () => resolve())
      })
      browserWs.close(1000, "done")
      await upstreamClosed

      expect(setIntervalSpy).toHaveBeenCalledTimes(1)
      expect(clearIntervalSpy).toHaveBeenCalledTimes(1)
    } finally {
      clearIntervalSpy.mockRestore()
      setIntervalSpy.mockRestore()
    }
  })
})

describe("closeCoordinatorPtyGateway", () => {
  it("closes active client & upstream WebSockets with 1001, clears keepalive timers, and rejects new upgrades with 503", async () => {
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval")
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval")

    try {
      const upstreamServer = http.createServer()
      const upstreamWss = new WebSocketServer({ server: upstreamServer })
      openServers.push(upstreamWss, upstreamServer)

      let upstreamClosed: Promise<{ code: number; reason: string }> | null =
        null
      upstreamWss.on("connection", (ws) => {
        trackSocket(ws)
        upstreamClosed = new Promise((resolve) => {
          ws.once("close", (code, reason) =>
            resolve({ code, reason: reason.toString("utf8") }),
          )
        })
      })
      await new Promise<void>((resolve) =>
        upstreamServer.listen(0, "127.0.0.1", resolve),
      )
      const upstreamPort = (upstreamServer.address() as AddressInfo).port

      const gatewayHttp = http.createServer()
      const gatewayWss = attachCoordinatorPtyGateway(gatewayHttp, {
        pingIntervalMs: 30,
      })
      openServers.push(gatewayWss, gatewayHttp)
      await new Promise<void>((resolve) =>
        gatewayHttp.listen(0, "127.0.0.1", resolve),
      )
      const gatewayPort = (gatewayHttp.address() as AddressInfo).port

      dbSelectLimitSpy
        .mockResolvedValueOnce([{ id: 99 }])
        .mockResolvedValueOnce([
          {
            publicUrl: `http://127.0.0.1:${upstreamPort}`,
            secretCiphertext: Buffer.from("runner-secret").toString("base64"),
            secretNonce: "plaintext",
            status: "active",
            revokedAt: null,
          },
        ])

      const { ticket } = signClientPtyTicket({
        sessionId: 99,
        userId: "user-99",
        runnerId: "runner-99",
        containerName: "easyshell-pty-99",
      })

      const clientWs = trackSocket(
        new WebSocket(
          `ws://127.0.0.1:${gatewayPort}/ws/terminal?ticket=${encodeURIComponent(ticket)}`,
        ),
      )
      await new Promise<void>((resolve, reject) => {
        clientWs.once("open", () => resolve())
        clientWs.once("error", reject)
      })
      await vi.waitFor(() => {
        expect(upstreamClosed).not.toBeNull()
        expect(setIntervalSpy).toHaveBeenCalledTimes(1)
      })

      const clientClosed = new Promise<{ code: number; reason: string }>(
        (resolve) => {
          clientWs.once("close", (code, reason) =>
            resolve({ code, reason: reason.toString("utf8") }),
          )
        },
      )

      await closeCoordinatorPtyGateway(gatewayWss)

      expect(await clientClosed).toEqual({
        code: PTY_SHUTDOWN_CLOSE_CODE,
        reason: PTY_SHUTDOWN_CLOSE_REASON,
      })
      expect(await upstreamClosed).toEqual({
        code: PTY_SHUTDOWN_CLOSE_CODE,
        reason: PTY_SHUTDOWN_CLOSE_REASON,
      })
      expect(clearIntervalSpy).toHaveBeenCalledTimes(1)
      // No spurious upstream-error warnings emitted during graceful shutdown.
      expect(logWarnSpy).not.toHaveBeenCalled()

      // Subsequent upgrade attempts after shutdown must be rejected with 503.
      const rejectedStatus = await new Promise<number>((resolve, reject) => {
        const ws = trackSocket(
          new WebSocket(
            `ws://127.0.0.1:${gatewayPort}/ws/terminal?ticket=${encodeURIComponent(ticket)}`,
          ),
        )
        let settled = false
        ws.once("unexpected-response", (_req, res) => {
          settled = true
          res.resume()
          ws.on("error", () => {})
          ws.terminate()
          resolve(res.statusCode ?? 0)
        })
        ws.once("error", (err) => {
          if (!settled) reject(err)
        })
      })
      expect(rejectedStatus).toBe(503)
    } finally {
      clearIntervalSpy.mockRestore()
      setIntervalSpy.mockRestore()
    }
  })
})
