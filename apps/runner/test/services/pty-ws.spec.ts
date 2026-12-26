import { EventEmitter } from "node:events"
import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import path from "node:path"
import { PassThrough } from "node:stream"
import Database from "better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { WebSocket, type RawData } from "ws"

import { migrate } from "../../src/db/migrations"
import {
  PtyReplacedError,
  RuntimeRegistry,
  type PtyAttachment,
  type RuntimeBackend,
} from "../../src/runtime"
import {
  createBridgedPtyAttachment,
  FrameDecoder,
} from "../../src/runtime/firecracker/vm-agent-client"

// ── Mocks MUST be registered before importing the SUT ────────────────────────
const { envState, dbHolder, loggerSpies } = vi.hoisted(() => ({
  envState: {
    RUNNER_ID: "test-runner-id",
    RUNNER_TOKEN:
      "test-token-64hex00000000000000000000000000000000000000000000000000000",
    RUNNER_NAME: "test-runner",
    RUNNER_PUBLIC_URL: "http://test-runner:4200",
    COORDINATOR_URL: "http://test-coordinator:4100",
    RUNNER_DB_PATH: ":memory:",
    WORKING_DIR: "/tmp/opencode/easyshell-test-pty-ws",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 64,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  dbHolder: { db: null as Database.Database | null },
  loggerSpies: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  },
}))

vi.mock("../../src/env", () => ({ env: envState }))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => loggerSpies,
}))

vi.mock("../../src/db/sqlite", () => ({
  getDb: () => {
    if (!dbHolder.db) throw new Error("test db not initialized")
    return dbHolder.db
  },
}))

// ── Import SUT after mocks are registered ────────────────────────────────────
const { signRunnerPtyToken } = await import("../../src/services/pty-auth")
const {
  attachPtyWebSocketServer,
  bridgePtyStreams,
  MAX_PTY_LINE_BYTES,
  MAX_WS_PAYLOAD_BYTES,
  normalizeClientWsFrame,
} = await import("../../src/services/pty-ws")

// ── Helpers ──────────────────────────────────────────────────────────────────
function makeMemDb(): Database.Database {
  const db = new Database(":memory:")
  db.pragma("foreign_keys = ON")
  migrate(db)
  return db
}

function seedSession(
  db: Database.Database,
  containerName: string,
  socketPath: string,
): void {
  const now = Date.now()
  const jobId = `session-${containerName}`
  db.prepare(
    `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at)
     VALUES (?, ?, ?, 'session', 'running', ?)`,
  ).run(jobId, containerName, "easyshell-test:latest", now)
  db.prepare(
    `INSERT INTO terminal_session (container_name, job_id, socket_path, created_at, last_exec_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(containerName, jobId, socketPath, now, now)
}

class MockWebSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN
  bufferedAmount = 0
  sent: string[] = []
  closedWith: { code: number; reason: string } | null = null
  terminated = false
  paused = false

  send = vi.fn((data: string) => {
    this.sent.push(data)
  })

  ping = vi.fn()

  pause = vi.fn(() => {
    this.paused = true
  })

  resume = vi.fn(() => {
    this.paused = false
  })

  close = vi.fn((code = 1000, reason = "") => {
    if (
      this.readyState === WebSocket.OPEN ||
      this.readyState === WebSocket.CONNECTING
    ) {
      this.readyState = WebSocket.CLOSED
      this.closedWith = { code, reason }
      this.emit("close", code, Buffer.from(reason))
    }
  })

  terminate = vi.fn(() => {
    this.terminated = true
    this.readyState = WebSocket.CLOSED
  })
}

class MockPtySocket extends EventEmitter {
  destroyed = false
  paused = false
  writableLength = 0
  written: string[] = []
  writeReturnValue = true

  pause = vi.fn(() => {
    this.paused = true
    return this
  })

  resume = vi.fn(() => {
    this.paused = false
    return this
  })

  isPaused = vi.fn(() => this.paused)

  write = vi.fn((data: string | Buffer) => {
    const str = typeof data === "string" ? data : data.toString("utf8")
    this.written.push(str)
    return this.writeReturnValue
  })

  destroy = vi.fn(() => {
    if (!this.destroyed) {
      this.destroyed = true
      this.emit("close", false)
    }
    return this
  })
}

// ── Test lifecycle ───────────────────────────────────────────────────────────
const tempDirs: string[] = []

beforeEach(() => {
  vi.clearAllMocks()
  dbHolder.db = makeMemDb()
})

afterEach(() => {
  vi.useRealTimers()
  if (dbHolder.db) {
    dbHolder.db.close()
    dbHolder.db = null
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ── Unit tests: normalizeClientWsFrame ───────────────────────────────────────
describe("services/pty-ws normalizeClientWsFrame", () => {
  it("normalizes JSON input, resize, binary, Buffer[], and ArrayBuffer frames", () => {
    expect(
      normalizeClientWsFrame(
        Buffer.from(JSON.stringify({ type: "input", data: "vim file.txt\r" })),
        false,
      ),
    ).toBe('{"type":"input","data":"vim file.txt\\r"}\n')

    expect(
      normalizeClientWsFrame(
        [
          Buffer.from('{"type":"resize",'),
          Buffer.from('"cols":100,"rows":30}'),
        ],
        false,
      ),
    ).toBe('{"type":"resize","cols":100,"rows":30}\n')

    const ab = new TextEncoder().encode("\x1b[A").buffer
    expect(normalizeClientWsFrame(ab, true)).toBe(
      '{"type":"input","data":"\\u001b[A"}\n',
    )
  })

  it("rejects incoming frames exceeding MAX_WS_PAYLOAD_BYTES across all RawData shapes", () => {
    const oversizedBuf = Buffer.alloc(MAX_WS_PAYLOAD_BYTES + 1, 0x61)
    expect(normalizeClientWsFrame(oversizedBuf, true)).toBeNull()
    expect(normalizeClientWsFrame(oversizedBuf, false)).toBeNull()

    const half = Buffer.alloc(MAX_WS_PAYLOAD_BYTES / 2 + 1, 0x61)
    expect(normalizeClientWsFrame([half, half], true)).toBeNull()

    const oversizedAb = new ArrayBuffer(MAX_WS_PAYLOAD_BYTES + 1)
    expect(normalizeClientWsFrame(oversizedAb, true)).toBeNull()
  })

  it("rejects binary frame whose JSON-escaped UTF-8 exceeds MAX_PTY_LINE_BYTES", () => {
    // 64 KiB of NUL bytes expands 6x to ~384 KiB when JSON-escaped (\u0000)
    const nulPayload = Buffer.alloc(MAX_WS_PAYLOAD_BYTES, 0x00)
    expect(normalizeClientWsFrame(nulPayload, true)).toBeNull()
  })

  it("ignores empty, malformed, and invalid frames", () => {
    expect(normalizeClientWsFrame(Buffer.from("   "), false)).toBeNull()
    expect(normalizeClientWsFrame(Buffer.from("{bad"), false)).toBeNull()
    expect(
      normalizeClientWsFrame(
        Buffer.from(JSON.stringify({ type: "resize", cols: NaN, rows: 24 })),
        false,
      ),
    ).toBeNull()
    expect(
      normalizeClientWsFrame(
        Buffer.from(JSON.stringify({ type: "ping" })),
        false,
      ),
    ).toBeNull()
  })
})

// ── Unit tests: bridgePtyStreams (line framing, UTF-8, limits, backpressure) ─
describe("services/pty-ws bridgePtyStreams", () => {
  const containerName = "easyshell-sess-525"

  it("assembles multi-chunk lines, ANSI traffic, and multi-byte UTF-8 split across chunks without corruption", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
    )

    // Frame containing ANSI colors + 2-byte (é), 3-byte (─, 世), and 4-byte (🚀) UTF-8 chars.
    const ansiAndUtf8Text = "\x1b[32mOK\x1b[0m café ── 世界 🚀"
    const frame1 = JSON.stringify({ type: "output", data: ansiAndUtf8Text })
    const frame2 = JSON.stringify({ type: "output", data: "line-two" })
    const combined = Buffer.from(`${frame1}\r\n\n${frame2}\n`, "utf8")

    // Split right inside the 4-byte 🚀 and 3-byte 世 UTF-8 sequences (every 5 bytes).
    for (let i = 0; i < combined.length; i += 5) {
      ptyConn.emit("data", combined.subarray(i, i + 5))
    }

    expect(ws.sent).toEqual([frame1, frame2])
    const decoded = JSON.parse(ws.sent[0]!) as { data: string }
    expect(decoded.data).toBe(ansiAndUtf8Text)
    expect(decoded.data).not.toContain("\uFFFD")
    expect(ptyConn.destroyed).toBe(false)
    expect(ws.closedWith).toBeNull()

    ws.close()
  })

  it("handles large multi-line output (e.g. large cat / htop) when each line stays under maxLineBytes", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      { limits: { maxLineBytes: 512 } },
    )

    // Emit 200 lines of ~200 bytes each (total ~40 KiB, far exceeding maxLineBytes=512).
    const payloadLines: string[] = []
    for (let i = 0; i < 200; i++) {
      payloadLines.push(
        JSON.stringify({
          type: "output",
          data: `\x1b[36mline-${i}:\x1b[0m ${"a".repeat(150)}`,
        }),
      )
    }
    const streamBuf = Buffer.from(payloadLines.join("\n") + "\n", "utf8")
    for (let i = 0; i < streamBuf.length; i += 333) {
      ptyConn.emit("data", streamBuf.subarray(i, i + 333))
    }

    expect(ws.sent).toHaveLength(200)
    expect(ws.sent[0]).toBe(payloadLines[0])
    expect(ws.sent[199]).toBe(payloadLines[199])
    expect(ptyConn.destroyed).toBe(false)

    ws.close()
  })

  it("accepts a line of exactly maxLineBytes and rejects maxLineBytes + 1", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      { limits: { maxLineBytes: 64 } },
    )

    const exactLine = "x".repeat(64)
    ptyConn.emit("data", Buffer.from(exactLine + "\n", "utf8"))
    expect(ws.sent).toEqual([exactLine])
    expect(ptyConn.destroyed).toBe(false)

    // Now send 65 bytes + newline -> must reject with 1009.
    const overLine = "y".repeat(65)
    ptyConn.emit("data", Buffer.from(overLine + "\n", "utf8"))
    expect(ptyConn.destroyed).toBe(true)
    expect(ws.closedWith).toEqual({
      code: 1009,
      reason: "PTY output line limit exceeded",
    })
  })

  it("destroys ptyConn and closes WS with 1009 on multi-chunk newline-free stream without logging payload bytes", () => {
    vi.useFakeTimers()
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()
    const onCleanup = vi.fn()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      { onCleanup, limits: { maxLineBytes: 128 } },
    )

    const secretPayload = "UNTRUSTED_CONTAINER_SECRET_MARKER_"
    // 4 chunks of 34 bytes = 136 bytes (> 128) with no newline.
    for (let i = 0; i < 4; i++) {
      ptyConn.emit("data", Buffer.from(secretPayload, "utf8"))
    }

    expect(ptyConn.destroyed).toBe(true)
    expect(ws.closedWith).toEqual({
      code: 1009,
      reason: "PTY output line limit exceeded",
    })
    expect(ws.sent).toEqual([])
    expect(onCleanup).toHaveBeenCalledTimes(1)

    // Verify warning was logged without leaking any untrusted payload bytes.
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      {
        container_name: containerName,
        line_bytes: 136,
        max_line_bytes: 128,
      },
      "pty-ws.line-limit-exceeded",
    )
    expect(JSON.stringify(loggerSpies.warn.mock.calls)).not.toContain(
      "UNTRUSTED_CONTAINER_SECRET_MARKER_",
    )

    // Verify keepalive timer was cleaned up (advancing timers does not ping).
    vi.advanceTimersByTime(120_000)
    expect(ws.ping).not.toHaveBeenCalled()
  })

  it("destroys ptyConn and closes WS with 1009 on a single oversized chunk", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      { limits: { maxLineBytes: 1024 } },
    )

    ptyConn.emit("data", Buffer.alloc(2048, 0x41))

    expect(ptyConn.destroyed).toBe(true)
    expect(ws.closedWith).toEqual({
      code: 1009,
      reason: "PTY output line limit exceeded",
    })
    // Subsequent late events must not trigger duplicate closes or errors.
    ptyConn.emit("error", new Error("late error after destroy"))
    expect(ws.close).toHaveBeenCalledTimes(1)
  })

  it("enforces UTF-8 byte length rather than JS UTF-16 character length", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    // Limit is 100 bytes. 40 copies of '世' has JS string.length === 40 (< 100),
    // but UTF-8 byte length === 120 (> 100).
    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      { limits: { maxLineBytes: 100 } },
    )

    const cjk = "世".repeat(40)
    expect(cjk.length).toBe(40)
    expect(Buffer.byteLength(cjk, "utf8")).toBe(120)

    ptyConn.emit("data", Buffer.from(cjk + "\n", "utf8"))

    expect(ptyConn.destroyed).toBe(true)
    expect(ws.closedWith).toEqual({
      code: 1009,
      reason: "PTY output line limit exceeded",
    })
  })

  it("pauses ptyConn on ws.bufferedAmount high-water mark and resumes once drained below low-water mark", () => {
    vi.useFakeTimers()
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      {
        limits: {
          wsHighWaterMarkBytes: 1_000,
          wsLowWaterMarkBytes: 250,
          wsMaxBufferedBytes: 4_000,
          wsBackpressurePollMs: 20,
          wsBackpressureTimeoutMs: 5_000,
        },
      },
    )

    // Simulate slow WS client accumulating 1,200 buffered bytes.
    ws.bufferedAmount = 1_200
    ptyConn.emit("data", Buffer.from('{"type":"output","data":"burst"}\n'))

    expect(ptyConn.pause).toHaveBeenCalledTimes(1)
    expect(ptyConn.paused).toBe(true)
    expect(ptyConn.resume).not.toHaveBeenCalled()

    // Partial drain (still above low-water mark 250) -> stays paused (hysteresis).
    ws.bufferedAmount = 600
    vi.advanceTimersByTime(60)
    expect(ptyConn.paused).toBe(true)
    expect(ptyConn.resume).not.toHaveBeenCalled()

    // Drains below low-water mark -> resumes cleanly.
    ws.bufferedAmount = 200
    vi.advanceTimersByTime(20)
    expect(ptyConn.resume).toHaveBeenCalledTimes(1)
    expect(ptyConn.paused).toBe(false)
    expect(ptyConn.destroyed).toBe(false)
    expect(ws.closedWith).toBeNull()

    ws.close()
  })

  it("closes stalled WS client with 1011 when backpressure persists beyond timeout", () => {
    vi.useFakeTimers()
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      {
        limits: {
          wsHighWaterMarkBytes: 1_000,
          wsLowWaterMarkBytes: 250,
          wsMaxBufferedBytes: 4_000,
          wsBackpressurePollMs: 50,
          wsBackpressureTimeoutMs: 500,
        },
      },
    )

    ws.bufferedAmount = 1_500
    ptyConn.emit("data", Buffer.from('{"type":"output","data":"stalled"}\n'))
    expect(ptyConn.paused).toBe(true)

    // Advance just short of timeout -> still open.
    vi.advanceTimersByTime(450)
    expect(ptyConn.destroyed).toBe(false)
    expect(ws.closedWith).toBeNull()

    // Cross timeout -> destroyed & closed with 1011.
    vi.advanceTimersByTime(50)
    expect(ptyConn.destroyed).toBe(true)
    expect(ws.closedWith).toEqual({
      code: 1011,
      reason: "PTY output backpressure overflow",
    })
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      {
        container_name: containerName,
        reason: "timeout",
        buffered_amount: 1_500,
        max_buffered_bytes: 4_000,
      },
      "pty-ws.backpressure-overflow",
    )
  })

  it("immediately closes with 1011 when ws.bufferedAmount exceeds hard wsMaxBufferedBytes cap", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      {
        limits: {
          wsHighWaterMarkBytes: 1_000,
          wsLowWaterMarkBytes: 250,
          wsMaxBufferedBytes: 2_000,
        },
      },
    )

    ws.bufferedAmount = 2_500
    ptyConn.emit(
      "data",
      Buffer.from(
        '{"type":"output","data":"one"}\n{"type":"output","data":"two"}\n',
      ),
    )

    expect(ws.sent).toEqual([])
    expect(ptyConn.destroyed).toBe(true)
    expect(ws.closedWith).toEqual({
      code: 1011,
      reason: "PTY output backpressure overflow",
    })
    expect(loggerSpies.warn).toHaveBeenCalledWith(
      {
        container_name: containerName,
        reason: "max_buffered",
        buffered_amount: 2_500,
        max_buffered_bytes: 2_000,
      },
      "pty-ws.backpressure-overflow",
    )
  })

  it("cleans up backpressure and keepalive timers when WS closes while paused", () => {
    vi.useFakeTimers()
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()
    const onCleanup = vi.fn()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      {
        onCleanup,
        limits: {
          wsHighWaterMarkBytes: 100,
          wsLowWaterMarkBytes: 50,
          wsMaxBufferedBytes: 1_000,
          wsBackpressurePollMs: 25,
          wsBackpressureTimeoutMs: 500,
        },
      },
    )

    ws.bufferedAmount = 200
    ptyConn.emit("data", Buffer.from('{"type":"output","data":"hi"}\n'))
    expect(ptyConn.paused).toBe(true)

    // Close WebSocket while paused.
    ws.close(1000, "client left")
    expect(ptyConn.destroyed).toBe(true)
    expect(onCleanup).toHaveBeenCalledTimes(1)

    // Advance well past backpressure timeout and keepalive interval:
    // no resume, no overflow warning, no ping should fire.
    ws.bufferedAmount = 0
    vi.advanceTimersByTime(120_000)
    expect(ptyConn.resume).not.toHaveBeenCalled()
    expect(ws.ping).not.toHaveBeenCalled()
    expect(loggerSpies.warn).not.toHaveBeenCalled()
  })

  it("applies WS-to-PTY write backpressure (pause/drain/resume) and enforces maxPtyWriteBufferBytes", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      { limits: { maxPtyWriteBufferBytes: 1_000 } },
    )

    ptyConn.writeReturnValue = false
    ws.emit(
      "message",
      Buffer.from(JSON.stringify({ type: "input", data: "ls\r" })),
      false,
    )
    expect(ws.pause).toHaveBeenCalledTimes(1)
    expect(ws.paused).toBe(true)

    ptyConn.emit("drain")
    expect(ws.resume).toHaveBeenCalledTimes(1)
    expect(ws.paused).toBe(false)

    // Simulate non-reading rogue socket causing outgoing write buffer overflow.
    ptyConn.writableLength = 1_500
    ws.emit(
      "message",
      Buffer.from(JSON.stringify({ type: "input", data: "spam" })),
      false,
    )
    expect(ptyConn.destroyed).toBe(true)
    expect(ws.closedWith).toEqual({
      code: 1011,
      reason: "PTY input backpressure overflow",
    })
  })

  it("enforces WS pause/resume and maxPtyWriteBufferBytes overflow end-to-end with Firecracker PTY Duplex bridge (#652)", async () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/v.sock")
    const ws = new MockWebSocket()
    const rawSocket = new MockPtySocket()
    rawSocket.writeReturnValue = false

    const attachment = createBridgedPtyAttachment(
      rawSocket as unknown as net.Socket,
      new FrameDecoder(),
      [],
      { highWaterMarkBytes: 256, maxSocketWriteBufferBytes: 8_192 },
    )

    bridgePtyStreams(
      ws as unknown as WebSocket,
      attachment.stream,
      containerName,
      {
        onCleanup: () => attachment.close(),
        limits: { maxPtyWriteBufferBytes: 1_024 },
      },
    )

    // First 300-byte input frame crosses highWaterMark (256) while rawSocket.write() === false:
    // bridgePtyStreams MUST pause the WebSocket and keep rawSocket writes bounded!
    ws.emit(
      "message",
      Buffer.from(JSON.stringify({ type: "input", data: "a".repeat(300) })),
      false,
    )
    expect(ws.pause).toHaveBeenCalledTimes(1)
    expect(ws.paused).toBe(true)
    expect(rawSocket.written).toHaveLength(1)

    // Draining rawSocket resumes the WebSocket cleanly.
    rawSocket.writeReturnValue = true
    rawSocket.emit("drain")
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(ws.resume).toHaveBeenCalledTimes(1)
    expect(ws.paused).toBe(false)

    // Stall rawSocket again and flood frames beyond maxPtyWriteBufferBytes (1,024):
    // must terminate with 1011 and tear down cleanly without pushing unbounded writes to rawSocket.
    rawSocket.writeReturnValue = false
    for (let i = 0; i < 6; i++) {
      ws.emit(
        "message",
        Buffer.from(JSON.stringify({ type: "input", data: "x".repeat(300) })),
        false,
      )
    }

    expect(attachment.stream.destroyed).toBe(true)
    expect(rawSocket.destroyed).toBe(true)
    expect(rawSocket.written.length).toBeLessThanOrEqual(2)
    expect(ws.closedWith).toEqual({
      code: 1011,
      reason: "PTY input backpressure overflow",
    })
  })

  it("grows pending line buffer dynamically for large legitimate lines (> 4 KiB) up to maxLineBytes", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws = new MockWebSocket()
    const ptyConn = new MockPtySocket()

    bridgePtyStreams(
      ws as unknown as WebSocket,
      ptyConn as unknown as net.Socket,
      containerName,
      { limits: { maxLineBytes: 16_384 } },
    )

    // Three 5,000-byte chunks (total 15,000 bytes, triggering buffer doubling past 4096 -> 8192 -> 16384).
    const payload = "a".repeat(15_000)
    const raw = Buffer.from(payload + "\n", "utf8")
    ptyConn.emit("data", raw.subarray(0, 5_000))
    ptyConn.emit("data", raw.subarray(5_000, 10_000))
    ptyConn.emit("data", raw.subarray(10_000))

    expect(ws.sent).toEqual([payload])
    expect(ptyConn.destroyed).toBe(false)
    ws.close()
  })

  it("handles ptyConn error and normal close cleanly", () => {
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const ws1 = new MockWebSocket()
    const pty1 = new MockPtySocket()
    bridgePtyStreams(
      ws1 as unknown as WebSocket,
      pty1 as unknown as net.Socket,
      containerName,
    )
    pty1.emit("error", new Error("ECONNRESET"))
    expect(ws1.sent).toEqual([
      JSON.stringify({ type: "error", message: "PTY socket disconnected" }),
    ])
    expect(ws1.closedWith).toEqual({ code: 1011, reason: "PTY socket error" })
    expect(pty1.destroyed).toBe(true)

    const ws2 = new MockWebSocket()
    const pty2 = new MockPtySocket()
    bridgePtyStreams(
      ws2 as unknown as WebSocket,
      pty2 as unknown as net.Socket,
      containerName,
    )
    pty2.emit("close")
    expect(ws2.closedWith).toEqual({ code: 1000, reason: "PTY closed" })
  })
})

// ── Integration tests: real HTTP server + real Unix pty.sock + real WebSocket ─
describe("services/pty-ws attachPtyWebSocketServer integration", () => {
  async function startServerAndUnixSocket(
    containerName: string,
    limits?: Parameters<typeof attachPtyWebSocketServer>[1],
  ) {
    fs.mkdirSync("/tmp/opencode", { recursive: true })
    const dir = fs.mkdtempSync("/tmp/opencode/pty-ws-")
    tempDirs.push(dir)

    const mainSock = path.join(dir, "main.sock")
    const ptySock = path.join(dir, "pty.sock")
    seedSession(dbHolder.db!, containerName, mainSock)

    const unixConnections: net.Socket[] = []
    const unixServer = net.createServer((conn) => {
      unixConnections.push(conn)
    })
    await new Promise<void>((resolve) => unixServer.listen(ptySock, resolve))

    const httpServer = http.createServer()
    const wss = attachPtyWebSocketServer(httpServer, limits)
    await new Promise<void>((resolve) =>
      httpServer.listen(0, "127.0.0.1", resolve),
    )
    const address = httpServer.address() as net.AddressInfo

    const closeAll = async () => {
      for (const c of unixConnections) c.destroy()
      wss.close()
      await new Promise<void>((resolve) => httpServer.close(() => resolve()))
      await new Promise<void>((resolve) => unixServer.close(() => resolve()))
    }

    return {
      port: address.port,
      unixServer,
      unixConnections,
      closeAll,
    }
  }

  it("bridges real WebSocket and Unix pty.sock including split UTF-8 and disconnects rogue oversized stream with 1009", async () => {
    const containerName = "easyshell-real-525"
    const { port, unixServer, closeAll } = await startServerAndUnixSocket(
      containerName,
      { maxLineBytes: 256 },
    )

    try {
      const { token } = signRunnerPtyToken(
        envState.RUNNER_TOKEN,
        containerName,
        60_000,
      )

      const unixConnPromise = new Promise<net.Socket>((resolve) =>
        unixServer.once("connection", resolve),
      )

      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/ws/terminal/${containerName}?token=${encodeURIComponent(token)}`,
      )
      await new Promise<void>((resolve, reject) => {
        ws.once("open", resolve)
        ws.once("error", reject)
      })
      const unixConn = await unixConnPromise

      // 1. Send WS -> PTY input frame and verify Unix socket receives normalized JSON + newline.
      const unixDataPromise = new Promise<string>((resolve) => {
        unixConn.once("data", (d) => resolve(d.toString("utf8")))
      })
      ws.send(JSON.stringify({ type: "input", data: "echo hi\r" }))
      expect(await unixDataPromise).toBe(
        '{"type":"input","data":"echo hi\\r"}\n',
      )

      // 2. Send PTY -> WS frame with split 4-byte UTF-8 emoji across two Unix socket writes.
      const expectedFrame = JSON.stringify({
        type: "output",
        data: "hello 🚀 world",
      })
      const raw = Buffer.from(expectedFrame + "\n", "utf8")
      const emojiIdx = raw.indexOf(0xf0)
      const wsMsgPromise = new Promise<string>((resolve) => {
        ws.once("message", (d: RawData) => resolve(String(d)))
      })
      unixConn.write(raw.subarray(0, emojiIdx + 2))
      await new Promise((r) => setTimeout(r, 15))
      unixConn.write(raw.subarray(emojiIdx + 2))
      expect(await wsMsgPromise).toBe(expectedFrame)

      // 3. Rogue Unix socket floods > 256 bytes without newline -> runner destroys Unix socket & closes WS with 1009.
      const wsClosePromise = new Promise<{ code: number; reason: string }>(
        (resolve) => {
          ws.once("close", (code, reason) =>
            resolve({ code, reason: reason.toString("utf8") }),
          )
        },
      )
      const unixClosePromise = new Promise<void>((resolve) => {
        unixConn.once("close", () => resolve())
      })

      unixConn.write(Buffer.alloc(300, 0x58))

      const closed = await wsClosePromise
      expect(closed.code).toBe(1009)
      expect(closed.reason).toBe("PTY output line limit exceeded")
      await unixClosePromise
    } finally {
      await closeAll()
    }
  })

  it("rejects oversized incoming WS payload (> 64 KiB) via WebSocketServer maxPayload", async () => {
    const containerName = "easyshell-maxpayload-525"
    const { port, closeAll } = await startServerAndUnixSocket(containerName)

    try {
      const { token } = signRunnerPtyToken(
        envState.RUNNER_TOKEN,
        containerName,
        60_000,
      )
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/ws/terminal/${containerName}?token=${encodeURIComponent(token)}`,
      )
      await new Promise<void>((resolve, reject) => {
        ws.once("open", resolve)
        ws.once("error", reject)
      })

      const closePromise = new Promise<number>((resolve) => {
        ws.once("close", (code) => resolve(code))
      })
      ws.send(Buffer.alloc(MAX_WS_PAYLOAD_BYTES + 1024, 0x61))
      const code = await closePromise
      expect(code).toBe(1009)
    } finally {
      await closeAll()
    }
  })

  it("rejects unauthorized or invalid upgrade requests cleanly", async () => {
    const containerName = "easyshell-auth-525"
    const { port, closeAll } = await startServerAndUnixSocket(containerName)

    try {
      const badTokenWs = new WebSocket(
        `ws://127.0.0.1:${port}/ws/terminal/${containerName}?token=invalid`,
      )
      const status = await new Promise<number>((resolve, reject) => {
        badTokenWs.once("unexpected-response", (_req, res) => {
          resolve(res.statusCode ?? 0)
        })
        badTokenWs.once("open", () => reject(new Error("should not open")))
      })
      expect(status).toBe(401)
    } finally {
      await closeAll()
    }
  })

  function makeMockPtyRegistry(
    attachPtyImpl: RuntimeBackend["attachPty"],
  ): RuntimeRegistry {
    const backend: RuntimeBackend = {
      name: "mock-pty",
      supportedRuntimes: ["alpine-shell"],
      init: vi.fn(),
      checkHealth: vi.fn(),
      prepareImage: vi.fn(),
      startInstance: vi.fn(),
      exec: vi.fn(),
      execSessionCommand: vi.fn(),
      attachPty: attachPtyImpl,
      inspectInstance: vi.fn(),
      isOomKilled: vi.fn(),
      snapshotHome: vi.fn(),
      verifyLive: vi.fn(),
      killInstance: vi.fn(),
      destroyInstance: vi.fn(),
      listExpiredSessions: vi.fn(),
      recoverOrphans: vi.fn(),
    }
    return new RuntimeRegistry([backend])
  }

  function makeTestAttachment(): {
    attachment: PtyAttachment
    stream: PassThrough
    closeSpy: ReturnType<typeof vi.fn>
  } {
    const stream = new PassThrough()
    const closeSpy = vi.fn(() => {
      if (!stream.destroyed) {
        stream.destroy()
      }
    })
    const attachment: PtyAttachment = {
      stream,
      writeInput: vi.fn(() => true),
      resize: vi.fn(() => true),
      close: closeSpy,
    }
    return { attachment, stream, closeSpy }
  }

  it("closes PtyAttachment and avoids uncaught stream error when wss.handleUpgrade rejects malformed WebSocket handshake", async () => {
    const containerName = "easyshell-malformed-ws"
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")

    const { attachment, stream, closeSpy } = makeTestAttachment()
    const registry = makeMockPtyRegistry(vi.fn().mockResolvedValue(attachment))

    const httpServer = http.createServer()
    const wss = attachPtyWebSocketServer(httpServer, undefined, registry)
    await new Promise<void>((resolve) =>
      httpServer.listen(0, "127.0.0.1", resolve),
    )
    const { port } = httpServer.address() as net.AddressInfo

    try {
      const { token } = signRunnerPtyToken(
        envState.RUNNER_TOKEN,
        containerName,
        60_000,
      )

      // Send valid Upgrade + auth token, but omit Sec-WebSocket-Key and use wrong version
      // so wss.handleUpgrade rejects with 400 without invoking its callback.
      const rawResponse = await new Promise<string>((resolve, reject) => {
        const client = net.createConnection({ host: "127.0.0.1", port }, () => {
          client.write(
            [
              `GET /ws/terminal/${containerName}?token=${encodeURIComponent(token)} HTTP/1.1`,
              `Host: 127.0.0.1:${port}`,
              "Connection: Upgrade",
              "Upgrade: websocket",
              "Sec-WebSocket-Version: 99",
              "",
              "",
            ].join("\r\n"),
          )
        })
        const chunks: Buffer[] = []
        client.on("data", (c) => chunks.push(c))
        client.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
        client.on("error", reject)
      })

      expect(rawResponse).toContain("400 Bad Request")
      expect(closeSpy).toHaveBeenCalledTimes(1)

      // Emitting an error on the rejected attachment's stream must NOT crash the process.
      expect(() =>
        stream.emit("error", new Error("ECONNREFUSED")),
      ).not.toThrow()
    } finally {
      wss.close()
      await new Promise<void>((resolve) => httpServer.close(() => resolve()))
    }
  })

  it("handles client TCP socket error/disconnect mid-attachPty without crashing and closes resolved PtyAttachment", async () => {
    const containerName = "easyshell-mid-attach-drop"
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")

    let resolveAttach!: (att: PtyAttachment | null) => void
    const attachMock = vi.fn(
      () =>
        new Promise<PtyAttachment | null>((resolve) => {
          resolveAttach = resolve
        }),
    )
    const registry = makeMockPtyRegistry(attachMock)

    const httpServer = http.createServer()
    const wss = attachPtyWebSocketServer(httpServer, undefined, registry)

    try {
      const { token } = signRunnerPtyToken(
        envState.RUNNER_TOKEN,
        containerName,
        60_000,
      )
      const fakeReq = {
        url: `/ws/terminal/${containerName}?token=${encodeURIComponent(token)}`,
        headers: {
          host: "127.0.0.1:4200",
          upgrade: "websocket",
          connection: "Upgrade",
          "sec-websocket-version": "13",
          "sec-websocket-key":
            Buffer.from("0123456789abcdef").toString("base64"),
        },
        method: "GET",
      } as unknown as http.IncomingMessage
      const fakeSocket = new PassThrough()

      httpServer.emit("upgrade", fakeReq, fakeSocket, Buffer.alloc(0))
      expect(attachMock).toHaveBeenCalledTimes(1)

      // Client TCP reset arrives while backend.attachPty() is still pending.
      expect(() =>
        fakeSocket.emit("error", new Error("read ECONNRESET")),
      ).not.toThrow()
      expect(fakeSocket.destroyed).toBe(true)

      // Now attachPty() finishes resolving; pty-ws must immediately close it.
      const { attachment, stream, closeSpy } = makeTestAttachment()
      resolveAttach(attachment)
      await new Promise((r) => setTimeout(r, 20))

      expect(closeSpy).toHaveBeenCalledTimes(1)
      expect(() => stream.emit("error", new Error("EPIPE"))).not.toThrow()
    } finally {
      wss.close()
    }
  })

  it("cancels a pending attachPty when the client disconnects (#709)", async () => {
    const containerName = "easyshell-client-left"
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")

    let signal: AbortSignal | undefined
    let resolveAttach!: (att: PtyAttachment | null) => void
    const registry = makeMockPtyRegistry((params) => {
      signal = params.signal
      return new Promise((resolve) => {
        resolveAttach = resolve
      })
    })

    const httpServer = http.createServer()
    const wss = attachPtyWebSocketServer(httpServer, undefined, registry)
    await new Promise<void>((resolve) =>
      httpServer.listen(0, "127.0.0.1", resolve),
    )
    const { port } = httpServer.address() as net.AddressInfo

    try {
      const { token } = signRunnerPtyToken(
        envState.RUNNER_TOKEN,
        containerName,
        60_000,
      )
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/ws/terminal/${containerName}?token=${encodeURIComponent(token)}`,
      )
      ws.on("error", () => {})
      await vi.waitFor(() => expect(signal?.aborted).toBe(false))

      ws.terminate()
      await vi.waitFor(() => expect(signal?.aborted).toBe(true))
      resolveAttach(null)
    } finally {
      wss.close()
      await new Promise<void>((resolve) => httpServer.close(() => resolve()))
    }
  })

  it("closes a waiting client like a replaced terminal when a newer one takes over (#709)", async () => {
    const containerName = "easyshell-replaced"
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")
    const registry = makeMockPtyRegistry(
      vi.fn().mockRejectedValue(new PtyReplacedError()),
    )

    const httpServer = http.createServer()
    const wss = attachPtyWebSocketServer(httpServer, undefined, registry)
    await new Promise<void>((resolve) =>
      httpServer.listen(0, "127.0.0.1", resolve),
    )
    const { port } = httpServer.address() as net.AddressInfo

    try {
      const { token } = signRunnerPtyToken(
        envState.RUNNER_TOKEN,
        containerName,
        60_000,
      )
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/ws/terminal/${containerName}?token=${encodeURIComponent(token)}`,
      )
      const closed = await new Promise<{ code: number; reason: string }>(
        (resolve, reject) => {
          ws.once("close", (code, reason) =>
            resolve({ code, reason: reason.toString("utf8") }),
          )
          ws.once("error", reject)
        },
      )
      expect(closed).toEqual({ code: 1000, reason: "PTY closed" })
    } finally {
      wss.close()
      await new Promise<void>((resolve) => httpServer.close(() => resolve()))
    }
  })

  it("ends a pending attachPty when the server closes (#709)", async () => {
    const containerName = "easyshell-server-closes"
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")

    let attaching = false
    const registry = makeMockPtyRegistry(({ signal }) => {
      attaching = true
      return new Promise((resolve) => {
        signal?.addEventListener("abort", () => resolve(null))
      })
    })

    const httpServer = http.createServer()
    const wss = attachPtyWebSocketServer(httpServer, undefined, registry)
    await new Promise<void>((resolve) =>
      httpServer.listen(0, "127.0.0.1", resolve),
    )
    const { port } = httpServer.address() as net.AddressInfo

    const { token } = signRunnerPtyToken(
      envState.RUNNER_TOKEN,
      containerName,
      60_000,
    )
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws/terminal/${containerName}?token=${encodeURIComponent(token)}`,
    )
    ws.on("error", () => {})
    await vi.waitFor(() => expect(attaching).toBe(true))

    let closed = false
    wss.close()
    httpServer.close(() => {
      closed = true
    })
    try {
      await vi.waitFor(() => expect(closed).toBe(true))
    } finally {
      ws.terminate()
    }
  })

  it("invokes attachment.close() on normal WebSocket teardown", async () => {
    const containerName = "easyshell-normal-close"
    seedSession(dbHolder.db!, containerName, "/tmp/fake/main.sock")

    const { attachment, closeSpy } = makeTestAttachment()
    const registry = makeMockPtyRegistry(vi.fn().mockResolvedValue(attachment))

    const httpServer = http.createServer()
    const wss = attachPtyWebSocketServer(httpServer, undefined, registry)
    await new Promise<void>((resolve) =>
      httpServer.listen(0, "127.0.0.1", resolve),
    )
    const { port } = httpServer.address() as net.AddressInfo

    try {
      const { token } = signRunnerPtyToken(
        envState.RUNNER_TOKEN,
        containerName,
        60_000,
      )

      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/ws/terminal/${containerName}?token=${encodeURIComponent(token)}`,
      )
      await new Promise<void>((resolve, reject) => {
        ws.once("open", resolve)
        ws.once("error", reject)
      })
      expect(closeSpy).not.toHaveBeenCalled()

      const closedPromise = new Promise<void>((resolve) =>
        ws.once("close", () => resolve()),
      )
      ws.close(1000, "bye")
      await closedPromise
      // Allow server-side close handler to run.
      await new Promise((r) => setTimeout(r, 20))

      expect(closeSpy).toHaveBeenCalledTimes(1)
    } finally {
      wss.close()
      await new Promise<void>((resolve) => httpServer.close(() => resolve()))
    }
  })
})
