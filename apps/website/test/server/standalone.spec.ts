import { EventEmitter } from "node:events"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  createStandaloneRequestHandler,
  createStandaloneShutdown,
  resolveWebsiteDrainDelayMs,
} from "@/server/standalone"

function listenServer(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject)
      resolve((server.address() as AddressInfo).port)
    })
  })
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
  })
}

describe("createStandaloneRequestHandler (/healthz)", () => {
  const cleanups: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()
      if (fn) await fn()
    }
  })

  it("returns 503 starting, 200 ok when ready, and 503 draining without forwarding to Next.js", async () => {
    let ready = false
    let shuttingDown = false
    const proxyHandler = vi.fn<http.RequestListener>((req, res) => {
      res.writeHead(200, { "content-type": "text/plain" })
      res.end(`proxied:${req.method}:${req.url}`)
    })

    const server = http.createServer(
      createStandaloneRequestHandler({
        proxyHandler,
        isReady: () => ready,
        isShuttingDown: () => shuttingDown,
      }),
    )
    const port = await listenServer(server)
    cleanups.push(() => closeServer(server))

    // 1. Starting up -> 503 {"ok":false,"status":"starting"}
    const startingRes = await fetch(`http://127.0.0.1:${port}/healthz`)
    expect(startingRes.status).toBe(503)
    expect(startingRes.headers.get("content-type")).toContain(
      "application/json",
    )
    expect(startingRes.headers.get("cache-control")).toBe("no-store")
    expect(await startingRes.json()).toEqual({
      ok: false,
      status: "starting",
    })

    // 2. Ready -> 200 {"ok":true} (GET and HEAD, including query strings)
    ready = true
    const readyRes = await fetch(`http://127.0.0.1:${port}/healthz`)
    expect(readyRes.status).toBe(200)
    expect(readyRes.headers.get("content-type")).toContain("application/json")
    expect(readyRes.headers.get("cache-control")).toBe("no-store")
    expect(await readyRes.json()).toEqual({ ok: true })

    const readyQueryRes = await fetch(
      `http://127.0.0.1:${port}/healthz?probe=docker`,
    )
    expect(readyQueryRes.status).toBe(200)
    expect(await readyQueryRes.json()).toEqual({ ok: true })

    const headRes = await fetch(`http://127.0.0.1:${port}/healthz`, {
      method: "HEAD",
    })
    expect(headRes.status).toBe(200)
    expect(await headRes.text()).toBe("")
    expect(Number(headRes.headers.get("content-length"))).toBe(
      '{"ok":true}'.length,
    )

    // 3. Draining -> 503 {"ok":false,"status":"draining"} even if ready was true
    shuttingDown = true
    const drainingRes = await fetch(`http://127.0.0.1:${port}/healthz`)
    expect(drainingRes.status).toBe(503)
    expect(await drainingRes.json()).toEqual({
      ok: false,
      status: "draining",
    })

    const drainingHeadRes = await fetch(`http://127.0.0.1:${port}/healthz`, {
      method: "HEAD",
    })
    expect(drainingHeadRes.status).toBe(503)
    expect(await drainingHeadRes.text()).toBe("")

    // 4. Unsupported HTTP method on /healthz -> 405 Method Not Allowed
    const postRes = await fetch(`http://127.0.0.1:${port}/healthz`, {
      method: "POST",
    })
    expect(postRes.status).toBe(405)
    expect(postRes.headers.get("allow")).toBe("GET, HEAD")

    // Zero /healthz requests ever reached the Next.js proxy handler!
    expect(proxyHandler).not.toHaveBeenCalled()

    // 5. All non-/healthz paths are forwarded verbatim to the proxy handler.
    const rootRes = await fetch(`http://127.0.0.1:${port}/`)
    expect(rootRes.status).toBe(200)
    expect(await rootRes.text()).toBe("proxied:GET:/")

    const extraPathRes = await fetch(`http://127.0.0.1:${port}/healthz/extra`)
    expect(extraPathRes.status).toBe(200)
    expect(await extraPathRes.text()).toBe("proxied:GET:/healthz/extra")

    expect(proxyHandler).toHaveBeenCalledTimes(2)
  })
})

describe("resolveWebsiteDrainDelayMs", () => {
  it("defaults to 2000ms in production and 0ms otherwise", () => {
    expect(resolveWebsiteDrainDelayMs({ NODE_ENV: "production" })).toBe(2_000)
    expect(resolveWebsiteDrainDelayMs({ NODE_ENV: "test" })).toBe(0)
    expect(resolveWebsiteDrainDelayMs({ NODE_ENV: "development" })).toBe(0)
    expect(resolveWebsiteDrainDelayMs({})).toBe(0)
  })

  it("honors explicit WEBSITE_DRAIN_DELAY_MS including 0 and falls back on invalid values", () => {
    expect(
      resolveWebsiteDrainDelayMs({
        NODE_ENV: "production",
        WEBSITE_DRAIN_DELAY_MS: "0",
      }),
    ).toBe(0)
    expect(
      resolveWebsiteDrainDelayMs({
        NODE_ENV: "test",
        WEBSITE_DRAIN_DELAY_MS: "3500",
      }),
    ).toBe(3_500)
    expect(
      resolveWebsiteDrainDelayMs({
        NODE_ENV: "production",
        WEBSITE_DRAIN_DELAY_MS: "-10",
      }),
    ).toBe(2_000)
    expect(
      resolveWebsiteDrainDelayMs({
        NODE_ENV: "production",
        WEBSITE_DRAIN_DELAY_MS: "999999",
      }),
    ).toBe(2_000)
  })
})

describe("createStandaloneShutdown (pre-close drain grace)", () => {
  const cleanups: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()
      if (fn) await fn()
    }
  })

  it("flips /healthz to 503 synchronously, serves late requests during WEBSITE_DRAIN_DELAY_MS, then closes wsProxy -> server -> metrics -> nextChild", async () => {
    const events: string[] = []
    let nextReady = true
    let shuttingDown = false

    const proxyHandler = vi.fn<http.RequestListener>((req, res) => {
      res.writeHead(200, { "content-type": "text/plain" })
      res.end(`proxied:${req.url}`)
    })

    const server = http.createServer(
      createStandaloneRequestHandler({
        proxyHandler,
        isReady: () => nextReady,
        isShuttingDown: () => shuttingDown,
      }),
    )
    const port = await listenServer(server)
    cleanups.push(() => closeServer(server))

    const origClose = server.close.bind(server)
    vi.spyOn(server, "close").mockImplementation((cb) => {
      events.push("server-close-called")
      return origClose(() => {
        events.push("server-closed")
        cb?.()
      })
    })

    const metricsServer = http.createServer((_req, res) => res.end("metrics"))
    await listenServer(metricsServer)
    cleanups.push(() => closeServer(metricsServer))
    const origMetricsClose = metricsServer.close.bind(metricsServer)
    vi.spyOn(metricsServer, "close").mockImplementation((cb) => {
      events.push("metrics-server-closed")
      return origMetricsClose(cb)
    })

    const wsProxy = {
      close: vi.fn(async () => {
        events.push("ws-proxy-closed")
      }),
    }
    const metricsCollector = {
      close: vi.fn(async () => {
        events.push("metrics-db-closed")
      }),
    }
    const agent = {
      destroy: vi.fn(() => {
        events.push("agent-destroyed")
      }),
    }

    const childEmitter = new EventEmitter()
    const nextChild = Object.assign(childEmitter, {
      exitCode: null as number | null,
      signalCode: null as NodeJS.Signals | null,
      kill: vi.fn((sig?: NodeJS.Signals | number) => {
        events.push(`child-kill:${String(sig)}`)
        nextChild.exitCode = 0
        childEmitter.emit("exit", 0, null)
        return true
      }),
    })

    const onExit = vi.fn((code: number) => {
      events.push(`exit-${code}`)
    })

    const shutdown = createStandaloneShutdown({
      server,
      wsProxy,
      agent,
      nextChild,
      metricsServer,
      metricsCollector,
      drainDelayMs: 120,
      onDrainStart: () => {
        shuttingDown = true
        nextReady = false
        events.push("drain-start")
      },
      onExit,
    })

    // Ready before SIGTERM -> /healthz 200
    const beforeRes = await fetch(`http://127.0.0.1:${port}/healthz`)
    expect(beforeRes.status).toBe(200)

    const p1 = shutdown("SIGTERM", 0)
    // Duplicate signal is idempotent
    expect(shutdown("SIGINT", 0)).toBe(p1)

    // Synchronously flipped before server.close()
    expect(shuttingDown).toBe(true)
    expect(nextReady).toBe(false)
    expect(events).toEqual(["drain-start"])

    // During drainDelayMs: /healthz returns 503 draining while normal requests still succeed!
    const drainingHealthz = await fetch(`http://127.0.0.1:${port}/healthz`, {
      headers: { connection: "close" },
    })
    expect(drainingHealthz.status).toBe(503)
    expect(await drainingHealthz.json()).toEqual({
      ok: false,
      status: "draining",
    })

    const latePageRes = await fetch(`http://127.0.0.1:${port}/problems`, {
      headers: { connection: "close" },
    })
    expect(latePageRes.status).toBe(200)
    expect(await latePageRes.text()).toBe("proxied:/problems")
    events.push("late-request-served")

    await p1

    expect(onExit).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledWith(0)
    expect(events).toEqual([
      "drain-start",
      "late-request-served",
      "ws-proxy-closed",
      "server-close-called",
      "server-closed",
      "metrics-server-closed",
      "metrics-db-closed",
      "agent-destroyed",
      "child-kill:SIGTERM",
      "exit-0",
    ])
  })

  it("skips drainDelayMs when shutting down due to unexpected child exit (signal=null)", async () => {
    const server = http.createServer((_req, res) => res.end("ok"))
    await listenServer(server)
    cleanups.push(() => closeServer(server))

    const childEmitter = new EventEmitter()
    const nextChild = Object.assign(childEmitter, {
      exitCode: 1 as number | null,
      signalCode: null as NodeJS.Signals | null,
      kill: vi.fn(),
    })

    const onExit = vi.fn()
    const startedAt = Date.now()
    const shutdown = createStandaloneShutdown({
      server,
      wsProxy: { close: vi.fn().mockResolvedValue(undefined) },
      agent: { destroy: vi.fn() },
      nextChild,
      drainDelayMs: 5_000,
      onDrainStart: vi.fn(),
      onExit,
    })

    await shutdown(null, 1)
    const elapsedMs = Date.now() - startedAt
    expect(elapsedMs).toBeLessThan(1_000)
    expect(nextChild.kill).not.toHaveBeenCalled()
    expect(onExit).toHaveBeenCalledWith(1)
  })
})
