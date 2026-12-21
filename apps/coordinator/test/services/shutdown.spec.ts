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

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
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
  PTY_SHUTDOWN_CLOSE_CODE,
  PTY_SHUTDOWN_CLOSE_REASON,
} = await import("../../src/services/pty-gateway")
const { signClientPtyTicket } = await import("../../src/services/pty-ticket")
const { createCoordinatorRequestHandler, createGracefulShutdown } =
  await import("../../src/services/shutdown")

const openServers: Array<http.Server | WebSocketServer> = []
const openSockets: WebSocket[] = []

function listenServer(server: http.Server): Promise<number> {
  openServers.push(server)
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject)
      resolve((server.address() as AddressInfo).port)
    })
  })
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

afterEach(async () => {
  dbSelectLimitSpy.mockReset().mockResolvedValue([])
  for (const ws of openSockets.splice(0)) {
    try {
      ws.terminate()
    } catch {
      // ignore
    }
  }
  for (const srv of openServers.splice(0)) {
    await new Promise<void>((resolve) => {
      try {
        srv.close(() => resolve())
      } catch {
        resolve()
      }
    })
  }
})

describe("createGracefulShutdown", () => {
  it("awaits in-flight HTTP requests finishing AFTER pollerDone, closes PTY WS with 1001, stops watchdog, and closes DB pool last", async () => {
    const events: string[] = []

    // 1. Upstream runner PTY WS server
    const upstreamServer = http.createServer()
    const upstreamWss = new WebSocketServer({ server: upstreamServer })
    openServers.push(upstreamWss)
    let upstreamClosePromise: Promise<{ code: number; reason: string }> | null =
      null
    upstreamWss.on("connection", (ws) => {
      openSockets.push(ws)
      upstreamClosePromise = new Promise((resolve) => {
        ws.once("close", (code, reason) =>
          resolve({ code, reason: reason.toString("utf8") }),
        )
      })
    })
    const upstreamPort = await listenServer(upstreamServer)

    // 2. Coordinator HTTP server with a controllable slow in-flight request
    const requestStarted = deferred<void>()
    const releaseHttpResponse = deferred<void>()
    const server = http.createServer((_req, res) => {
      requestStarted.resolve()
      void releaseHttpResponse.promise.then(() => {
        events.push("http-response-finished")
        res.writeHead(200, { "content-type": "application/json" })
        res.end('{"ok":true}')
      })
    })
    const wss = attachCoordinatorPtyGateway(server, { pingIntervalMs: 50 })
    openServers.push(wss)
    const port = await listenServer(server)

    // 3. Establish an active PTY WebSocket through the coordinator gateway
    dbSelectLimitSpy.mockResolvedValueOnce([{ id: 42 }]).mockResolvedValueOnce([
      {
        publicUrl: `http://127.0.0.1:${upstreamPort}`,
        secretCiphertext: Buffer.from("runner-secret").toString("base64"),
        secretNonce: "plaintext",
        status: "active",
        revokedAt: null,
      },
    ])

    const { ticket } = signClientPtyTicket({
      sessionId: 42,
      userId: "user-1",
      runnerId: "runner-1",
      containerName: "easyshell-pty-42",
    })

    const clientWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws/terminal?ticket=${encodeURIComponent(ticket)}`,
    )
    openSockets.push(clientWs)
    await new Promise<void>((resolve, reject) => {
      clientWs.once("open", () => resolve())
      clientWs.once("error", reject)
    })
    // Wait until upstream WS connection is established as well.
    await vi.waitFor(() => {
      expect(upstreamClosePromise).not.toBeNull()
    })

    const clientWsClose = new Promise<{ code: number; reason: string }>(
      (resolve) => {
        clientWs.once("close", (code, reason) =>
          resolve({ code, reason: reason.toString("utf8") }),
        )
      },
    )

    // 4. Start an in-flight HTTP request and wait until the server receives it.
    const httpFetchPromise = fetch(`http://127.0.0.1:${port}/slow-trpc`, {
      headers: { connection: "close" },
    }).then(async (r) => ({ status: r.status, text: await r.text() }))
    await requestStarted.promise

    // 5. Wire graceful shutdown where pollerDone resolves IMMEDIATELY, while
    //    the HTTP request is STILL in flight!
    const pollerController = new AbortController()
    const pollerDone = new Promise<void>((resolve) => {
      pollerController.signal.addEventListener(
        "abort",
        () => {
          events.push("poller-done")
          resolve()
        },
        { once: true },
      )
    })

    const watchdogStop = vi.fn(() => {
      events.push("watchdog-stopped")
    })
    const closeDb = vi.fn(async () => {
      events.push("db-closed")
    })
    const onExit = vi.fn((code: number) => {
      events.push(`exit-${code}`)
    })
    const log = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    }

    const shutdown = createGracefulShutdown({
      server,
      wss,
      watchdog: { stop: watchdogStop },
      pollerController,
      pollerDone,
      closeDb,
      log,
      timeoutMs: 5_000,
      onExit,
    })

    let shutdownCompleted = false
    const shutdownPromise = shutdown("SIGTERM").then(() => {
      shutdownCompleted = true
    })

    // Give pollerDone + PTY close time to settle while HTTP request stays open.
    await new Promise((r) => setTimeout(r, 40))

    // Poller aborted and finished, watchdog stopped, PTY WS closed with 1001,
    // BUT shutdown MUST still be waiting for the in-flight HTTP request!
    expect(watchdogStop).toHaveBeenCalledTimes(1)
    expect(pollerController.signal.aborted).toBe(true)
    expect(await clientWsClose).toEqual({
      code: PTY_SHUTDOWN_CLOSE_CODE,
      reason: PTY_SHUTDOWN_CLOSE_REASON,
    })
    expect(await upstreamClosePromise).toEqual({
      code: PTY_SHUTDOWN_CLOSE_CODE,
      reason: PTY_SHUTDOWN_CLOSE_REASON,
    })
    expect(shutdownCompleted).toBe(false)
    expect(closeDb).not.toHaveBeenCalled()
    expect(onExit).not.toHaveBeenCalled()

    // Release the in-flight HTTP response -> request completes cleanly with 200,
    // THEN DB pool closes, THEN process exits 0!
    releaseHttpResponse.resolve()
    expect(await httpFetchPromise).toEqual({
      status: 200,
      text: '{"ok":true}',
    })

    await shutdownPromise
    expect(shutdownCompleted).toBe(true)
    expect(closeDb).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledWith(0)

    // Verify ordering: HTTP response finished BEFORE db-closed and exit-0!
    const httpIdx = events.indexOf("http-response-finished")
    const dbIdx = events.indexOf("db-closed")
    const exitIdx = events.indexOf("exit-0")
    expect(httpIdx).toBeGreaterThanOrEqual(0)
    expect(dbIdx).toBeGreaterThan(httpIdx)
    expect(exitIdx).toBeGreaterThan(dbIdx)
  })

  it("guards against duplicate SIGTERM/SIGINT signals and runs teardown exactly once", async () => {
    const server = http.createServer((_req, res) => res.end("ok"))
    const wss = attachCoordinatorPtyGateway(server)
    openServers.push(wss)
    await listenServer(server)

    const pollerController = new AbortController()
    const watchdogStop = vi.fn()
    const closeDb = vi.fn().mockResolvedValue(undefined)
    const onExit = vi.fn()
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

    const shutdown = createGracefulShutdown({
      server,
      wss,
      watchdog: { stop: watchdogStop },
      pollerController,
      pollerDone: Promise.resolve(),
      closeDb,
      log,
      onExit,
    })

    const p1 = shutdown("SIGTERM")
    const p2 = shutdown("SIGINT")
    expect(p2).toBe(p1)

    await p1
    expect(watchdogStop).toHaveBeenCalledTimes(1)
    expect(closeDb).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledWith(0)
  })

  it("enforces bounded safety timeout when a request or poller hangs and still closes DB + exits", async () => {
    const requestStarted = deferred<void>()
    const server = http.createServer((_req, _res) => {
      // Deliberately never ends the response (simulates a wedged client).
      requestStarted.resolve()
    })
    const wss = attachCoordinatorPtyGateway(server)
    openServers.push(wss)
    const port = await listenServer(server)

    const stuckFetch = fetch(`http://127.0.0.1:${port}/wedged`).catch(
      () => undefined,
    )
    await requestStarted.promise

    const pollerController = new AbortController()
    const neverEndingPoller = new Promise<void>(() => {
      // intentionally never resolves
    })
    const closeDb = vi.fn().mockResolvedValue(undefined)
    const onExit = vi.fn()
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

    const shutdown = createGracefulShutdown({
      server,
      wss,
      watchdog: { stop: vi.fn() },
      pollerController,
      pollerDone: neverEndingPoller,
      closeDb,
      log,
      timeoutMs: 80,
      onExit,
    })

    await shutdown("SIGTERM")
    await stuckFetch

    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ signal: "SIGTERM", timeout_ms: 80 }),
      "coordinator.shutdown.timeout",
    )
    expect(closeDb).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledWith(0)
  })

  it("logs DB close errors and still invokes onExit(0)", async () => {
    const server = http.createServer((_req, res) => res.end("ok"))
    const wss = attachCoordinatorPtyGateway(server)
    openServers.push(wss)
    await listenServer(server)

    const closeDb = vi.fn().mockRejectedValue(new Error("pool already ended"))
    const onExit = vi.fn()
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

    const shutdown = createGracefulShutdown({
      server,
      wss,
      watchdog: { stop: vi.fn() },
      pollerController: new AbortController(),
      pollerDone: Promise.reject(new Error("poller boom")),
      closeDb,
      log,
      onExit,
    })

    await shutdown("SIGINT")

    expect(log.error).toHaveBeenCalledWith(
      { error: "poller boom" },
      "coordinator.shutdown.poller-error",
    )
    expect(log.error).toHaveBeenCalledWith(
      { error: "pool already ended" },
      "coordinator.shutdown.db-close-error",
    )
    expect(onExit).toHaveBeenCalledWith(0)
  })

  it("flips /healthz to 503 immediately via onDrainStart and waits drainDelayMs before closing server", async () => {
    const events: string[] = []
    let draining = false

    const trpcHandler = vi.fn<http.RequestListener>((req, res) => {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ ok: true, path: req.url }))
    })

    const server = http.createServer(
      createCoordinatorRequestHandler({
        trpcHandler,
        isDraining: () => draining,
      }),
    )
    const wss = attachCoordinatorPtyGateway(server)
    openServers.push(wss)
    const port = await listenServer(server)

    const origClose = server.close.bind(server)
    vi.spyOn(server, "close").mockImplementation((cb) => {
      events.push("server-close-called")
      return origClose(cb)
    })

    // Before shutdown: /healthz returns 200 {"ok":true}
    const beforeRes = await fetch(`http://127.0.0.1:${port}/healthz`)
    expect(beforeRes.status).toBe(200)
    expect(await beforeRes.json()).toEqual({ ok: true })

    const pollerController = new AbortController()
    const watchdogStop = vi.fn(() => {
      events.push("watchdog-stopped")
    })
    const closeDb = vi.fn(async () => {
      events.push("db-closed")
    })
    const onExit = vi.fn((code: number) => {
      events.push(`exit-${code}`)
    })
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

    const shutdown = createGracefulShutdown({
      server,
      wss,
      watchdog: { stop: watchdogStop },
      pollerController,
      pollerDone: Promise.resolve(),
      closeDb,
      log,
      drainDelayMs: 120,
      onDrainStart: () => {
        draining = true
        events.push("drain-start")
      },
      onExit,
    })

    const shutdownPromise = shutdown("SIGTERM")

    // Immediately after SIGTERM (before drainDelayMs finishes):
    // 1. drain-start, watchdog stop, and poller abort already ran synchronously.
    expect(draining).toBe(true)
    expect(watchdogStop).toHaveBeenCalledTimes(1)
    expect(pollerController.signal.aborted).toBe(true)
    expect(events).not.toContain("server-close-called")

    // 2. /healthz returns 503 {"ok":false,"status":"draining"}!
    const drainingHealthz = await fetch(`http://127.0.0.1:${port}/healthz`, {
      headers: { connection: "close" },
    })
    expect(drainingHealthz.status).toBe(503)
    expect(await drainingHealthz.json()).toEqual({
      ok: false,
      status: "draining",
    })

    // 3. Regular tRPC traffic still succeeds during the grace window!
    const lateReq = await fetch(`http://127.0.0.1:${port}/health.ping`, {
      headers: { connection: "close" },
    })
    expect(lateReq.status).toBe(200)
    expect(await lateReq.json()).toEqual({ ok: true, path: "/health.ping" })
    events.push("late-request-served")

    await shutdownPromise

    expect(onExit).toHaveBeenCalledWith(0)
    expect(events.indexOf("drain-start")).toBe(0)
    expect(events.indexOf("late-request-served")).toBeLessThan(
      events.indexOf("server-close-called"),
    )
    expect(events.indexOf("server-close-called")).toBeLessThan(
      events.indexOf("db-closed"),
    )
    expect(events.indexOf("db-closed")).toBeLessThan(events.indexOf("exit-0"))
  })
})

describe("createCoordinatorRequestHandler (/healthz)", () => {
  it("handles GET/HEAD /healthz states (starting, ready, draining), 405, and forwards tRPC paths", async () => {
    let ready = false
    let draining = false
    const trpcHandler = vi.fn<http.RequestListener>((req, res) => {
      res.writeHead(200, { "content-type": "text/plain" })
      res.end(`trpc:${req.url}`)
    })

    const server = http.createServer(
      createCoordinatorRequestHandler({
        trpcHandler,
        isReady: () => ready,
        isDraining: () => draining,
      }),
    )
    const port = await listenServer(server)

    const startingRes = await fetch(`http://127.0.0.1:${port}/healthz`)
    expect(startingRes.status).toBe(503)
    expect(startingRes.headers.get("cache-control")).toBe("no-store")
    expect(await startingRes.json()).toEqual({ ok: false, status: "starting" })

    ready = true
    const readyRes = await fetch(`http://127.0.0.1:${port}/healthz?probe=caddy`)
    expect(readyRes.status).toBe(200)
    expect(await readyRes.json()).toEqual({ ok: true })

    const headRes = await fetch(`http://127.0.0.1:${port}/healthz`, {
      method: "HEAD",
    })
    expect(headRes.status).toBe(200)
    expect(await headRes.text()).toBe("")
    expect(Number(headRes.headers.get("content-length"))).toBe(
      '{"ok":true}'.length,
    )

    draining = true
    const drainingRes = await fetch(`http://127.0.0.1:${port}/healthz`)
    expect(drainingRes.status).toBe(503)
    expect(await drainingRes.json()).toEqual({ ok: false, status: "draining" })

    const drainingHead = await fetch(`http://127.0.0.1:${port}/healthz`, {
      method: "HEAD",
    })
    expect(drainingHead.status).toBe(503)
    expect(await drainingHead.text()).toBe("")

    const postRes = await fetch(`http://127.0.0.1:${port}/healthz`, {
      method: "POST",
    })
    expect(postRes.status).toBe(405)
    expect(postRes.headers.get("allow")).toBe("GET, HEAD")
    expect(trpcHandler).not.toHaveBeenCalled()

    const trpcRes = await fetch(`http://127.0.0.1:${port}/health.ping`)
    expect(trpcRes.status).toBe(200)
    expect(await trpcRes.text()).toBe("trpc:/health.ping")
    expect(trpcHandler).toHaveBeenCalledTimes(1)
  })
})
