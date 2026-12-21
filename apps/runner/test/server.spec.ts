import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { WebSocket, WebSocketServer } from "ws"

import {
  createRunnerShutdown,
  listenRunnerServer,
  RUNNER_PTY_SHUTDOWN_CLOSE_CODE,
  RUNNER_PTY_SHUTDOWN_CLOSE_REASON,
} from "../src/server"

const BASE_ENV: Record<string, string | undefined> = {
  RUNNER_ID: "test-runner-id",
  RUNNER_TOKEN: "test-runner-token",
  RUNNER_NAME: "test-runner",
  RUNNER_PUBLIC_URL: "http://127.0.0.1:4200",
  COORDINATOR_URL: "http://localhost:4100",
  RUNNER_HOST: undefined,
  NODE_ENV: "test",
}

const openServers: http.Server[] = []

function createTestServer(): http.Server {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify({ ok: true }))
  })
  openServers.push(server)
  return server
}

function listenAsync(
  server: http.Server,
  port: number,
  host: string | undefined,
): Promise<AddressInfo> {
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    listenRunnerServer(server, port, host, () => {
      server.off("error", reject)
      const addr = server.address()
      if (!addr || typeof addr === "string") {
        reject(new Error("expected TCP AddressInfo from server.address()"))
        return
      }
      resolve(addr)
    })
  })
}

beforeEach(() => {
  vi.resetModules()
  for (const [k, v] of Object.entries(BASE_ENV)) {
    vi.stubEnv(k, v)
  }
})

afterEach(async () => {
  vi.unstubAllEnvs()
  while (openServers.length > 0) {
    const server = openServers.pop()
    if (!server) continue
    await new Promise<void>((resolve) => {
      if (!server.listening) {
        resolve()
        return
      }
      server.close(() => resolve())
    })
  }
})

describe("listenRunnerServer", () => {
  it("binds strictly to 127.0.0.1 when RUNNER_HOST=127.0.0.1", async () => {
    vi.stubEnv("RUNNER_HOST", "127.0.0.1")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBe("127.0.0.1")

    const server = createTestServer()
    const addr = await listenAsync(server, 0, env.RUNNER_HOST)

    expect(addr.address).toBe("127.0.0.1")
    expect(addr.family).toBe("IPv4")
    expect(addr.port).toBeGreaterThan(0)

    const response = await fetch(`http://127.0.0.1:${addr.port}/health.ping`)
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ ok: true })
  })

  it("binds to the wildcard interface when RUNNER_HOST is omitted", async () => {
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBeUndefined()

    const server = createTestServer()
    const addr = await listenAsync(server, 0, env.RUNNER_HOST)

    expect(["::", "0.0.0.0"]).toContain(addr.address)
    expect(addr.port).toBeGreaterThan(0)

    const response = await fetch(`http://127.0.0.1:${addr.port}/health.ping`)
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ ok: true })
  })
})

describe("createRunnerRequestHandler (/healthz)", () => {
  it("returns 200 ok when ready, 503 draining when draining, 405 on POST, and forwards tRPC paths", async () => {
    const { createRunnerRequestHandler } = await import("../src/router")
    let ready = false
    let draining = false
    const trpcHandler = vi.fn<http.RequestListener>((req, res) => {
      res.writeHead(200, { "content-type": "text/plain" })
      res.end(`trpc:${req.url}`)
    })

    const server = http.createServer(
      createRunnerRequestHandler({
        trpcHandler,
        isReady: () => ready,
        isDraining: () => draining,
      }),
    )
    openServers.push(server)
    const addr = await listenAsync(server, 0, "127.0.0.1")

    const startingRes = await fetch(`http://127.0.0.1:${addr.port}/healthz`)
    expect(startingRes.status).toBe(503)
    expect(startingRes.headers.get("cache-control")).toBe("no-store")
    expect(await startingRes.json()).toEqual({ ok: false, status: "starting" })

    ready = true
    const readyRes = await fetch(
      `http://127.0.0.1:${addr.port}/healthz?probe=1`,
    )
    expect(readyRes.status).toBe(200)
    expect(await readyRes.json()).toEqual({ ok: true })

    const headRes = await fetch(`http://127.0.0.1:${addr.port}/healthz`, {
      method: "HEAD",
    })
    expect(headRes.status).toBe(200)
    expect(await headRes.text()).toBe("")

    draining = true
    const drainingRes = await fetch(`http://127.0.0.1:${addr.port}/healthz`)
    expect(drainingRes.status).toBe(503)
    expect(await drainingRes.json()).toEqual({ ok: false, status: "draining" })

    const drainingHead = await fetch(`http://127.0.0.1:${addr.port}/healthz`, {
      method: "HEAD",
    })
    expect(drainingHead.status).toBe(503)
    expect(await drainingHead.text()).toBe("")

    const postRes = await fetch(`http://127.0.0.1:${addr.port}/healthz`, {
      method: "POST",
    })
    expect(postRes.status).toBe(405)
    expect(postRes.headers.get("allow")).toBe("GET, HEAD")
    expect(trpcHandler).not.toHaveBeenCalled()

    const pingRes = await fetch(`http://127.0.0.1:${addr.port}/health.ping`)
    expect(pingRes.status).toBe(200)
    expect(await pingRes.text()).toBe("trpc:/health.ping")
    expect(trpcHandler).toHaveBeenCalledTimes(1)
  })
})

describe("createRunnerShutdown", () => {
  it("sets draining immediately, stops heartbeat, calls runners.drain, waits for in-flight submissions to hit 0, closes PTY WS + HTTP, stops timers, and exits 0", async () => {
    const { createRunnerRequestHandler } = await import("../src/router")
    const events: string[] = []
    let draining = false
    let submissionUsed = 2

    const server = http.createServer(
      createRunnerRequestHandler({
        trpcHandler: (_req, res) => {
          res.writeHead(200)
          res.end("ok")
        },
        isDraining: () => draining,
      }),
    )
    openServers.push(server)
    const wss = new WebSocketServer({ server })
    const addr = await listenAsync(server, 0, "127.0.0.1")

    // Connect a live PTY WebSocket client to verify 1001 close during shutdown.
    const clientWs = new WebSocket(`ws://127.0.0.1:${addr.port}/ws/terminal`)
    await new Promise<void>((resolve, reject) => {
      clientWs.once("open", () => resolve())
      clientWs.once("error", reject)
    })
    const clientWsClosed = new Promise<{ code: number; reason: string }>(
      (resolve) => {
        clientWs.once("close", (code, reason) =>
          resolve({ code, reason: reason.toString("utf8") }),
        )
      },
    )

    const heartbeatController = new AbortController()
    const pushRetryController = new AbortController()
    const reconciliationStop = vi.fn(() => {
      events.push("reconciliation-stopped")
    })
    const notifyDrain = vi.fn(async () => {
      events.push("notify-drain")
      return true
    })
    const onExit = vi.fn((code: number) => {
      events.push(`exit-${code}`)
    })
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

    const shutdown = createRunnerShutdown({
      server,
      wss,
      setDraining: (v) => {
        draining = v
        events.push(`draining-${v}`)
      },
      getCapacity: () => ({
        session_used: 1,
        session_max: 64,
        submission_used: submissionUsed,
        submission_max: 4,
      }),
      heartbeatController,
      notifyDrain,
      reconciliation: { stop: reconciliationStop },
      pushRetryController,
      log,
      drainTimeoutMs: 5_000,
      drainPollMs: 20,
      onExit,
    })

    // Trigger SIGTERM (and duplicate SIGINT to verify idempotency)
    const p1 = shutdown("SIGTERM")
    expect(shutdown("SIGINT")).toBe(p1)

    // Synchronously draining & heartbeat aborted
    expect(draining).toBe(true)
    expect(heartbeatController.signal.aborted).toBe(true)

    // /healthz immediately returns 503 draining while waiting for submissions!
    const drainingHealthz = await fetch(
      `http://127.0.0.1:${addr.port}/healthz`,
      { headers: { connection: "close" } },
    )
    expect(drainingHealthz.status).toBe(503)
    expect(await drainingHealthz.json()).toEqual({
      ok: false,
      status: "draining",
    })

    // Wait a couple poll ticks: shutdown MUST stay blocked while submissionUsed > 0!
    await new Promise((r) => setTimeout(r, 60))
    expect(notifyDrain).toHaveBeenCalledTimes(1)
    expect(reconciliationStop).not.toHaveBeenCalled()
    expect(pushRetryController.signal.aborted).toBe(false)
    expect(onExit).not.toHaveBeenCalled()

    // Finish the two in-flight submissions
    submissionUsed = 1
    await new Promise((r) => setTimeout(r, 30))
    expect(onExit).not.toHaveBeenCalled()

    events.push("submissions-drained")
    submissionUsed = 0

    await p1

    expect(await clientWsClosed).toEqual({
      code: RUNNER_PTY_SHUTDOWN_CLOSE_CODE,
      reason: RUNNER_PTY_SHUTDOWN_CLOSE_REASON,
    })
    expect(reconciliationStop).toHaveBeenCalledTimes(1)
    expect(pushRetryController.signal.aborted).toBe(true)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledWith(0)
    expect(events).toEqual([
      "draining-true",
      "notify-drain",
      "submissions-drained",
      "reconciliation-stopped",
      "exit-0",
    ])
  })

  it("proceeds with shutdown after drainTimeoutMs if submissions stay stuck and tolerates notifyDrain errors", async () => {
    const server = createTestServer()
    await listenAsync(server, 0, "127.0.0.1")

    const heartbeatController = new AbortController()
    const pushRetryController = new AbortController()
    const reconciliationStop = vi.fn()
    const onExit = vi.fn()
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

    const shutdown = createRunnerShutdown({
      server,
      setDraining: vi.fn(),
      getCapacity: () => ({
        session_used: 0,
        session_max: 64,
        submission_used: 1, // stays stuck at 1
        submission_max: 4,
      }),
      heartbeatController,
      notifyDrain: vi.fn().mockRejectedValue(new Error("coordinator timeout")),
      reconciliation: { stop: reconciliationStop },
      pushRetryController,
      log,
      drainTimeoutMs: 60,
      drainPollMs: 15,
      onExit,
    })

    await shutdown("SIGTERM")

    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ error: "coordinator timeout" }),
      "runner.shutdown.drain-notify-error",
    )
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        signal: "SIGTERM",
        drain_timeout_ms: 60,
        remaining_submissions: 1,
      }),
      "runner.shutdown.drain-timeout",
    )
    expect(reconciliationStop).toHaveBeenCalledTimes(1)
    expect(pushRetryController.signal.aborted).toBe(true)
    expect(onExit).toHaveBeenCalledWith(0)
  })
})
