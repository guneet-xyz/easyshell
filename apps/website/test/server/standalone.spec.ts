import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it, vi } from "vitest"

import { createStandaloneRequestHandler } from "@/server/standalone"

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
