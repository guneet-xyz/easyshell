import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"
import { WebSocket, WebSocketServer } from "ws"

import {
  attachTerminalWsProxy,
  createHttpProxyHandler,
  resolveCoordinatorWsUpstreamUrl,
} from "@/server/ws-proxy"

function listenServer(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject)
      const addr = server.address() as AddressInfo
      resolve(addr.port)
    })
  })
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
  })
}

function connectExpectRejected(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let resolved = false
    ws.once("open", () => {
      ws.terminate()
      reject(new Error(`Expected upgrade to be rejected for ${url}`))
    })
    ws.once("unexpected-response", (_req, res) => {
      resolved = true
      res.resume()
      ws.on("error", () => {})
      ws.terminate()
      resolve(res.statusCode ?? 0)
    })
    ws.once("error", (err) => {
      if (!resolved) reject(err)
    })
  })
}

describe("resolveCoordinatorWsUpstreamUrl", () => {
  it("maps /ws/terminal and preserves query parameters", () => {
    expect(
      resolveCoordinatorWsUpstreamUrl(
        "http://coordinator:4100",
        "/ws/terminal?ticket=abc%2B1",
      ),
    ).toEqual({
      ok: true,
      upstreamUrl: "ws://coordinator:4100/ws/terminal?ticket=abc%2B1",
    })

    expect(
      resolveCoordinatorWsUpstreamUrl(
        "https://coordinator.internal/base/",
        "/ws/terminal?ticket=xyz",
      ),
    ).toEqual({
      ok: true,
      upstreamUrl: "wss://coordinator.internal/base/ws/terminal?ticket=xyz",
    })
  })

  it("rejects non-/ws/terminal paths so tRPC endpoints are never reachable", () => {
    for (const path of [
      "/trpc",
      "/trpc/terminalSessions.kill",
      "/health.ping",
      "/ws/terminal/extra",
      "/ws/terminal/../trpc",
      "/ws/terminal/%2e%2e/trpc",
      "/",
    ]) {
      expect(
        resolveCoordinatorWsUpstreamUrl("http://coordinator:4100", path),
      ).toEqual({
        ok: false,
        statusLine: "404 Not Found",
      })
    }
  })

  it("rejects protocol-relative and malformed request URLs with 400", () => {
    for (const raw of [
      "//evil.com/ws/terminal",
      "",
      "http://evil.com/ws/terminal",
    ]) {
      expect(
        resolveCoordinatorWsUpstreamUrl("http://coordinator:4100", raw),
      ).toEqual({
        ok: false,
        statusLine: "400 Bad Request",
      })
    }
  })

  it("returns 503 when COORDINATOR_URL is missing or invalid", () => {
    expect(
      resolveCoordinatorWsUpstreamUrl(undefined, "/ws/terminal?ticket=1"),
    ).toEqual({
      ok: false,
      statusLine: "503 Service Unavailable",
    })
    expect(
      resolveCoordinatorWsUpstreamUrl("ftp://coordinator:4100", "/ws/terminal"),
    ).toEqual({
      ok: false,
      statusLine: "503 Service Unavailable",
    })
  })
})

describe("attachTerminalWsProxy", () => {
  const cleanups: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()
      if (fn) await fn()
    }
  })

  it("forwards bidirectional frames on /ws/terminal?ticket=... and rejects non-terminal paths", async () => {
    const receivedUpstreamUrls: string[] = []
    let lastUpstreamSocket: WebSocket | null = null

    const upstreamServer = http.createServer()
    const upstreamWss = new WebSocketServer({ noServer: true })

    upstreamServer.on("upgrade", (req, socket, head) => {
      receivedUpstreamUrls.push(req.url ?? "")
      const parsed = new URL(req.url ?? "", "http://localhost")
      if (parsed.searchParams.get("ticket") === "invalid") {
        socket.write(
          "HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        )
        socket.destroy()
        return
      }
      upstreamWss.handleUpgrade(req, socket, head, (ws) => {
        lastUpstreamSocket = ws
        ws.send(JSON.stringify({ type: "output", data: "welcome\r\n" }))
        ws.on("message", (data, isBinary) => {
          if (isBinary) {
            ws.send(data, { binary: true })
          } else {
            ws.send(`echo:${data.toString("utf8")}`)
          }
        })
      })
    })

    const upstreamPort = await listenServer(upstreamServer)
    cleanups.push(async () => {
      upstreamWss.close()
      await closeServer(upstreamServer)
    })

    const proxyServer = http.createServer((_req, res) => {
      res.writeHead(200)
      res.end("ok")
    })
    const proxy = attachTerminalWsProxy(proxyServer, {
      coordinatorUrl: `http://127.0.0.1:${upstreamPort}`,
    })
    const proxyPort = await listenServer(proxyServer)
    cleanups.push(async () => {
      await proxy.close()
      await closeServer(proxyServer)
    })

    // 1. Non-/ws/terminal paths must be rejected without touching upstream.
    expect(
      await connectExpectRejected(`ws://127.0.0.1:${proxyPort}/trpc`),
    ).toBe(404)
    expect(
      await connectExpectRejected(`ws://127.0.0.1:${proxyPort}/ws/other`),
    ).toBe(404)
    expect(
      await connectExpectRejected(
        `ws://127.0.0.1:${proxyPort}//evil.com/ws/terminal`,
      ),
    ).toBe(400)
    expect(receivedUpstreamUrls).toHaveLength(0)

    // 2. Upstream 401 on invalid ticket is propagated cleanly.
    expect(
      await connectExpectRejected(
        `ws://127.0.0.1:${proxyPort}/ws/terminal?ticket=invalid`,
      ),
    ).toBe(401)
    expect(receivedUpstreamUrls).toEqual(["/ws/terminal?ticket=invalid"])

    // 3. Valid /ws/terminal?ticket=... proxies bidirectional text & binary frames.
    const clientWs = new WebSocket(
      `ws://127.0.0.1:${proxyPort}/ws/terminal?ticket=valid-123`,
    )
    const received: Array<{ data: string | Buffer; isBinary: boolean }> = []
    const waiters: Array<
      (msg: { data: string | Buffer; isBinary: boolean }) => void
    > = []
    clientWs.on("message", (data, isBinary) => {
      const msg = {
        data: isBinary ? Buffer.from(data as Buffer) : data.toString("utf8"),
        isBinary,
      }
      const waiter = waiters.shift()
      if (waiter) waiter(msg)
      else received.push(msg)
    })

    const nextMessage = () =>
      new Promise<{ data: string | Buffer; isBinary: boolean }>((resolve) => {
        const queued = received.shift()
        if (queued) resolve(queued)
        else waiters.push(resolve)
      })

    await new Promise<void>((resolve, reject) => {
      clientWs.once("open", () => resolve())
      clientWs.once("error", reject)
    })

    const welcome = await nextMessage()
    expect(welcome).toEqual({
      data: JSON.stringify({ type: "output", data: "welcome\r\n" }),
      isBinary: false,
    })

    clientWs.send("ls -la\n")
    const echoedText = await nextMessage()
    expect(echoedText).toEqual({
      data: "echo:ls -la\n",
      isBinary: false,
    })

    clientWs.send(Buffer.from([1, 2, 3, 4]), { binary: true })
    const echoedBin = await nextMessage()
    expect(echoedBin.isBinary).toBe(true)
    expect(echoedBin.data).toEqual(Buffer.from([1, 2, 3, 4]))

    expect(receivedUpstreamUrls).toEqual([
      "/ws/terminal?ticket=invalid",
      "/ws/terminal?ticket=valid-123",
    ])

    // 4. Upstream disconnect cleanly closes client with close code & reason.
    const clientClose = new Promise<{ code: number; reason: string }>(
      (resolve) => {
        clientWs.once("close", (code, reason) => {
          resolve({ code, reason: reason.toString("utf8") })
        })
      },
    )
    expect(lastUpstreamSocket).not.toBeNull()
    ;(lastUpstreamSocket as unknown as WebSocket).close(1000, "shell exited")
    expect(await clientClose).toEqual({ code: 1000, reason: "shell exited" })
  })

  it("closes active proxied sockets cleanly on shutdown", async () => {
    const upstreamServer = http.createServer()
    const upstreamWss = new WebSocketServer({ noServer: true })
    let upstreamClosedPromise: Promise<number> | null = null

    upstreamServer.on("upgrade", (req, socket, head) => {
      upstreamWss.handleUpgrade(req, socket, head, (ws) => {
        upstreamClosedPromise = new Promise((resolve) => {
          ws.once("close", (code) => resolve(code))
        })
      })
    })

    const upstreamPort = await listenServer(upstreamServer)
    cleanups.push(async () => {
      upstreamWss.close()
      await closeServer(upstreamServer)
    })

    const proxyServer = http.createServer()
    const proxy = attachTerminalWsProxy(proxyServer, {
      coordinatorUrl: `http://127.0.0.1:${upstreamPort}`,
    })
    const proxyPort = await listenServer(proxyServer)
    cleanups.push(async () => {
      await closeServer(proxyServer)
    })

    const clientWs = new WebSocket(
      `ws://127.0.0.1:${proxyPort}/ws/terminal?ticket=shutdown-test`,
    )
    await new Promise<void>((resolve, reject) => {
      clientWs.once("open", () => resolve())
      clientWs.once("error", reject)
    })

    const clientClosed = new Promise<number>((resolve) => {
      clientWs.once("close", (code) => resolve(code))
    })

    await proxy.close()

    expect(await clientClosed).toBe(1001)
    expect(await upstreamClosedPromise).toBe(1001)
  })

  it("rejects with 502 Bad Gateway when upstream coordinator is unreachable", async () => {
    // Bind and immediately close a server to get an unused localhost port.
    const deadServer = http.createServer()
    const deadPort = await listenServer(deadServer)
    await closeServer(deadServer)

    const proxyServer = http.createServer()
    const proxy = attachTerminalWsProxy(proxyServer, {
      coordinatorUrl: `http://127.0.0.1:${deadPort}`,
    })
    const proxyPort = await listenServer(proxyServer)
    cleanups.push(async () => {
      await proxy.close()
      await closeServer(proxyServer)
    })

    expect(
      await connectExpectRejected(
        `ws://127.0.0.1:${proxyPort}/ws/terminal?ticket=abc`,
      ),
    ).toBe(502)
  })
})

describe("createHttpProxyHandler", () => {
  const cleanups: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()
      if (fn) await fn()
    }
  })

  it("asks again for a missing script, up to 10 times, but not for a missing page", async () => {
    const seen: string[] = []
    const backend = http.createServer((req, res) => {
      seen.push(req.url!)
      res.writeHead(404).end("Not Found")
    })
    const backendPort = await listenServer(backend)
    cleanups.push(() => closeServer(backend))
    const proxy = http.createServer(
      createHttpProxyHandler({ upstreamPort: backendPort }),
    )
    const base = `http://127.0.0.1:${await listenServer(proxy)}`
    cleanups.push(() => closeServer(proxy))

    const first = await fetch(`${base}/_next/static/chunks/a.js`, {
      redirect: "manual",
    })
    expect(first.status).toBe(307)
    expect(first.headers.get("cache-control")).toBe("no-store")
    expect(first.headers.get("location")).toBe(
      "/_next/static/chunks/a.js?retry=1",
    )
    await first.body?.cancel()

    seen.length = 0
    const script = await fetch(`${base}/_next/static/chunks/a.js`)
    expect(script.status).toBe(404)
    await script.text()
    expect(seen).toHaveLength(11)

    seen.length = 0
    await (await fetch(`${base}/_next/static/chunks/a.js?retry=-5`)).text()
    expect(seen).toHaveLength(11)

    const page = await fetch(`${base}/problems/missing?retry=1`)
    expect(page.status).toBe(404)
    expect(page.redirected).toBe(false)
    await page.text()
  })

  it("forwards HTTP requests, bodies, and multi-value headers verbatim", async () => {
    const backend = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (c: Buffer) => chunks.push(c))
      req.on("end", () => {
        res.setHeader("set-cookie", ["a=1; Path=/", "b=2; Path=/"])
        res.setHeader("x-seen-host", req.headers.host ?? "")
        res.writeHead(201, { "content-type": "application/json" })
        res.end(
          JSON.stringify({
            method: req.method,
            url: req.url,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        )
      })
    })
    const backendPort = await listenServer(backend)
    cleanups.push(() => closeServer(backend))

    const proxy = http.createServer(
      createHttpProxyHandler({ upstreamPort: backendPort }),
    )
    const proxyPort = await listenServer(proxy)
    cleanups.push(() => closeServer(proxy))

    const resp = await fetch(`http://127.0.0.1:${proxyPort}/api/test?foo=bar`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hello world",
    })

    expect(resp.status).toBe(201)
    expect(resp.headers.get("x-seen-host")).toBe(`127.0.0.1:${proxyPort}`)
    expect(resp.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"])
    expect(await resp.json()).toEqual({
      method: "POST",
      url: "/api/test?foo=bar",
      body: "hello world",
    })
  })
})
