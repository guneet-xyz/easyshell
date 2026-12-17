import http from "node:http"
import type { AddressInfo } from "node:net"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { listenRunnerServer } from "../src/server"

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
