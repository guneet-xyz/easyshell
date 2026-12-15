// ==========================================
// Unit tests for runner-only sidecar `admin.sock` verification.
//
// Exercises real local Unix domain HTTP servers in a process-scoped temp dir
// so symlink rejection (`O_PATH | O_NOFOLLOW`), `fstatSync(fd).isSocket()`,
// `/proc/self/fd/${fd}` dialing, response byte caps, and deadlines are tested
// against the real Linux kernel rather than mocked streams.
// ==========================================

import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest"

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

const {
  combineVerifyResults,
  MAX_SIDECAR_VERIFY_RESPONSE_BYTES,
  openAdminSocket,
  sidecarAdminSocketPath,
  sidecarSocketDir,
  verifyViaAdminSocket,
} = await import("../../src/services/sidecar-verify")

const TEST_DIR = `/tmp/easyshell-sidecar-verify-${process.pid}`
const activeServers: http.Server[] = []

async function startUnixHttpServer(
  socketPath: string,
  handler: http.RequestListener,
): Promise<http.Server> {
  fs.mkdirSync(path.dirname(socketPath), { recursive: true })
  fs.rmSync(socketPath, { force: true })
  const server = http.createServer(handler)
  activeServers.push(server)
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(socketPath, () => {
      server.off("error", reject)
      resolve()
    })
  })
  return server
}

beforeAll(() => {
  fs.mkdirSync(TEST_DIR, { recursive: true })
})

afterEach(async () => {
  const toClose = activeServers.splice(0)
  await Promise.all(
    toClose.map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.closeAllConnections?.()
          srv.close(() => resolve())
        }),
    ),
  )
})

afterAll(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true })
})

describe("services/sidecar-verify", () => {
  it("computes runner-only sidecar socket directory and admin.sock path", () => {
    expect(sidecarSocketDir("/work", "easyshell-abc")).toBe(
      "/work/sidecars/easyshell-abc",
    )
    expect(sidecarAdminSocketPath("/work", "easyshell-abc")).toBe(
      "/work/sidecars/easyshell-abc/admin.sock",
    )
  })

  it("happy path: queries GET /_verify over a real Unix socket and returns parsed LiveVerifyResult", async () => {
    const sock = path.join(TEST_DIR, "happy.sock")
    const seenRequests: Array<{ method?: string; url?: string }> = []
    const payload = {
      passed: true,
      score: 2,
      max_score: 2,
      checks: [
        { name: "POST /items received", passed: true, weight: 1 },
        { name: "Authorization header valid", passed: true, weight: 1 },
      ],
    }

    await startUnixHttpServer(sock, (req, res) => {
      seenRequests.push({ method: req.method, url: req.url })
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify(payload))
    })

    const outcome = await verifyViaAdminSocket(sock)

    expect(seenRequests).toEqual([{ method: "GET", url: "/_verify" }])
    expect(outcome).toEqual({
      status: "success",
      result: payload,
      rawBody: JSON.stringify(payload),
      httpStatus: 200,
    })
  })

  it("preserves structured failing checks returned from /_verify", async () => {
    const sock = path.join(TEST_DIR, "fail-checks.sock")
    const payload = {
      passed: false,
      score: 1,
      max_score: 2,
      checks: [
        { name: "request seen", passed: true },
        { name: "token matched", passed: false, message: "missing X-Token" },
      ],
    }

    await startUnixHttpServer(sock, (_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify(payload))
    })

    const outcome = await verifyViaAdminSocket(sock)
    expect(outcome.status).toBe("success")
    if (outcome.status === "success") {
      expect(outcome.result).toEqual(payload)
    }
  })

  it("refuses a symlinked admin.sock via O_NOFOLLOW without connecting", async () => {
    const targetSock = path.join(TEST_DIR, "target.sock")
    const linkSock = path.join(TEST_DIR, "symlink-admin.sock")
    let hitCount = 0

    await startUnixHttpServer(targetSock, (_req, res) => {
      hitCount++
      res.writeHead(200)
      res.end(
        JSON.stringify({
          passed: true,
          score: 1,
          max_score: 1,
          checks: [{ name: "spoofed", passed: true }],
        }),
      )
    })

    fs.rmSync(linkSock, { force: true })
    fs.symlinkSync(targetSock, linkSock)

    expect(openAdminSocket(linkSock)).toBeNull()
    const outcome = await verifyViaAdminSocket(linkSock)
    expect(outcome).toEqual({
      status: "error",
      type: "socket_unavailable",
      message: "sidecar admin socket unavailable",
    })
    expect(hitCount).toBe(0)
  })

  it("rejects a regular file (non-socket) at admin.sock", async () => {
    const regularFile = path.join(TEST_DIR, "not-a-socket.sock")
    fs.writeFileSync(regularFile, "hello")

    expect(openAdminSocket(regularFile)).toBeNull()
    const outcome = await verifyViaAdminSocket(regularFile)
    expect(outcome).toEqual({
      status: "error",
      type: "socket_unavailable",
      message: "sidecar admin socket unavailable",
    })
  })

  it("returns socket_unavailable when admin.sock is missing", async () => {
    const missing = path.join(TEST_DIR, "does-not-exist.sock")
    const outcome = await verifyViaAdminSocket(missing)
    expect(outcome).toEqual({
      status: "error",
      type: "socket_unavailable",
      message: "sidecar admin socket unavailable",
    })
  })

  it("rejects oversized /_verify responses exceeding the 64 KiB cap", async () => {
    const sock = path.join(TEST_DIR, "oversized.sock")
    await startUnixHttpServer(sock, (_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end("x".repeat(MAX_SIDECAR_VERIFY_RESPONSE_BYTES + 1024))
    })

    const outcome = await verifyViaAdminSocket(sock)
    expect(outcome.status).toBe("error")
    if (outcome.status === "error") {
      expect(outcome.type).toBe("response_too_large")
    }
  })

  it("enforces bounded timeout when sidecar hangs or trickles bytes", async () => {
    const sock = path.join(TEST_DIR, "slow.sock")
    await startUnixHttpServer(sock, (_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.write('{"passed":')
      // Intentionally never end the response.
    })

    const outcome = await verifyViaAdminSocket(sock, { timeoutMs: 120 })
    expect(outcome.status).toBe("error")
    if (outcome.status === "error") {
      expect(outcome.type).toBe("timeout")
      expect(outcome.message).toContain("timed out")
    }
  })

  it("fails closed on invalid or non-LiveVerifyResult JSON even with HTTP 200", async () => {
    const badJsonSock = path.join(TEST_DIR, "bad-json.sock")
    await startUnixHttpServer(badJsonSock, (_req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" })
      res.end("not valid json")
    })

    const badJson = await verifyViaAdminSocket(badJsonSock)
    expect(badJson).toEqual({
      status: "error",
      type: "invalid_response",
      message: "sidecar /_verify returned invalid LiveVerifyResult JSON",
    })

    const wrongShapeSock = path.join(TEST_DIR, "wrong-shape.sock")
    await startUnixHttpServer(wrongShapeSock, (_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ ok: true }))
    })

    const wrongShape = await verifyViaAdminSocket(wrongShapeSock)
    expect(wrongShape.status).toBe("error")
    if (wrongShape.status === "error") {
      expect(wrongShape.type).toBe("invalid_response")
    }
  })

  it("returns request_error on HTTP 500 responses", async () => {
    const sock = path.join(TEST_DIR, "err500.sock")
    await startUnixHttpServer(sock, (_req, res) => {
      res.writeHead(500)
      res.end("internal failure")
    })

    const outcome = await verifyViaAdminSocket(sock)
    expect(outcome).toEqual({
      status: "error",
      type: "request_error",
      message: "sidecar /_verify failed with HTTP 500",
    })
  })

  it("combineVerifyResults merges passed, scores, and checks cleanly", () => {
    const merged = combineVerifyResults(
      {
        passed: true,
        score: 1,
        max_score: 1,
        checks: [{ name: "file check", passed: true }],
      },
      {
        passed: false,
        score: 0,
        max_score: 2,
        checks: [{ name: "sidecar check", passed: false, message: "no POST" }],
      },
    )

    expect(merged).toEqual({
      passed: false,
      score: 1,
      max_score: 3,
      checks: [
        { name: "file check", passed: true },
        { name: "sidecar check", passed: false, message: "no POST" },
      ],
    })
  })
})
