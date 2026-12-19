import { EventEmitter } from "node:events"
import fs from "node:fs"
import net from "node:net"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  createBridgedPtyAttachment,
  encodeFrame,
  encodeJsonFrame,
  FrameDecoder,
  FrameType,
  MAX_PTY_SOCKET_WRITE_BUFFER_BYTES,
  MAX_VSOCK_HANDSHAKE_LINE_BYTES,
  PTY_BRIDGE_HIGH_WATER_MARK_BYTES,
  VM_AGENT_MAX_FRAME_PAYLOAD_BYTES,
  VmAgentClient,
  VmAgentProtocolError,
  VmAgentRpcError,
  VmAgentTimeoutError,
  type DecodedFrame,
} from "../../../src/runtime/firecracker/vm-agent-client"

const tempDirs: string[] = []
const openServers: net.Server[] = []
const openSockets: net.Socket[] = []

function makeSocketPath(prefix: string): string {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  const dir = fs.mkdtempSync(`/tmp/opencode/${prefix}-`)
  tempDirs.push(dir)
  return path.join(dir, "agent.sock")
}

async function startUnixServer(
  socketPath: string,
  handler: (conn: net.Socket) => void,
): Promise<net.Server> {
  const server = net.createServer((conn) => {
    openSockets.push(conn)
    handler(conn)
  })
  openServers.push(server)
  await new Promise<void>((resolve) => server.listen(socketPath, resolve))
  return server
}

afterEach(async () => {
  while (openSockets.length > 0) {
    const sock = openSockets.pop()!
    if (!sock.destroyed) sock.destroy()
  }
  while (openServers.length > 0) {
    const srv = openServers.pop()!
    await new Promise<void>((resolve) => srv.close(() => resolve()))
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe("firecracker/vm-agent-client framing", () => {
  it("encodes and decodes binary frames across arbitrary chunk splits", () => {
    const f1 = encodeJsonFrame(FrameType.REQ, { op: "health" })
    const f2 = encodeFrame(FrameType.STDIN, Buffer.from("hello world", "utf8"))
    const f3 = encodeFrame(FrameType.EOF)
    const combined = Buffer.concat([f1, f2, f3])

    const decoder = new FrameDecoder()
    const decoded: DecodedFrame[] = []
    // Feed 1 byte at a time to exercise every header/payload boundary.
    for (let i = 0; i < combined.length; i++) {
      decoded.push(...decoder.push(combined.subarray(i, i + 1)))
    }

    expect(decoded).toHaveLength(3)
    expect(decoded[0]!.type).toBe(FrameType.REQ)
    expect(JSON.parse(decoded[0]!.payload.toString("utf8"))).toEqual({
      op: "health",
    })
    expect(decoded[1]!.type).toBe(FrameType.STDIN)
    expect(decoded[1]!.payload.toString("utf8")).toBe("hello world")
    expect(decoded[2]!.type).toBe(FrameType.EOF)
    expect(decoded[2]!.payload.length).toBe(0)
  })

  it("rejects frames declaring payload > 1 MiB BEFORE allocating payload buffer", () => {
    const decoder = new FrameDecoder()
    const oversizedHeader = Buffer.alloc(5)
    oversizedHeader[0] = FrameType.STDOUT
    oversizedHeader.writeUInt32BE(VM_AGENT_MAX_FRAME_PAYLOAD_BYTES + 1, 1)

    // Only 5 header bytes arrive — must fail immediately without buffering payload.
    expect(() => decoder.push(oversizedHeader)).toThrow(VmAgentProtocolError)
    try {
      new FrameDecoder().push(oversizedHeader)
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(VmAgentProtocolError)
      expect((err as VmAgentProtocolError).code).toBe("frame_too_large")
    }

    // Encoder also enforces 1 MiB cap.
    expect(() => encodeFrame(FrameType.STDIN, Buffer.alloc(10), 9)).toThrow(
      VmAgentProtocolError,
    )
  })

  it("rejects unknown frame types and non-empty EOF frames", () => {
    const unknownHdr = Buffer.from([0x99, 0, 0, 0, 0])
    expect(() => new FrameDecoder().push(unknownHdr)).toThrow(
      VmAgentProtocolError,
    )

    const badEofHdr = Buffer.from([FrameType.EOF, 0, 0, 0, 1])
    expect(() => new FrameDecoder().push(badEofHdr)).toThrow(
      VmAgentProtocolError,
    )

    expect(() => encodeFrame(FrameType.EOF, Buffer.from("x"))).toThrow(
      VmAgentProtocolError,
    )
  })
})

describe("firecracker/vm-agent-client Firecracker vsock handshake", () => {
  it("completes CONNECT <port>\\n -> OK <host_port>\\n handshake including coalesced trailing RESP bytes", async () => {
    const sockPath = makeSocketPath("vsock-ok")
    const seenConnectLines: string[] = []

    await startUnixServer(sockPath, (conn) => {
      let handshakeBuf = ""
      let handshaken = false
      const decoder = new FrameDecoder()

      conn.on("data", (chunk: Buffer) => {
        if (!handshaken) {
          handshakeBuf += chunk.toString("ascii")
          const nl = handshakeBuf.indexOf("\n")
          if (nl === -1) return
          seenConnectLines.push(handshakeBuf.slice(0, nl))
          handshaken = true
          // Reply with OK line; wait for REQ frame next.
          conn.write("OK 41234\n")
          return
        }
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            conn.write(
              encodeJsonFrame(FrameType.RESP, {
                ok: true,
                agent_version: "0.1.0",
                pid: 42,
                uptime_ms: 500,
                systemd_state: "running",
                ready: true,
              }),
            )
            conn.end()
          }
        }
      })
    })

    const client = new VmAgentClient({
      kind: "vsock",
      socketPath: sockPath,
      port: 10789,
    })
    const health = await client.health()

    expect(seenConnectLines).toEqual(["CONNECT 10789"])
    expect(health).toEqual({
      ok: true,
      agentVersion: "0.1.0",
      pid: 42,
      uptimeMs: 500,
      systemdState: "running",
      ready: true,
    })
  })

  it("preserves binary frame bytes coalesced immediately after OK <port>\\n", async () => {
    const sockPath = makeSocketPath("vsock-coalesce")

    await startUnixServer(sockPath, (conn) => {
      conn.once("data", () => {
        // Server proactively coalesces OK line + RESP in a single write
        // (validates trailing-bytes preservation).
        const resp = encodeJsonFrame(FrameType.RESP, {
          ok: true,
          agent_version: "0.2.0",
          pid: 7,
          uptime_ms: 10,
          ready: true,
        })
        conn.write(Buffer.concat([Buffer.from("OK 9999\n", "ascii"), resp]))
      })
    })

    const client = new VmAgentClient({
      kind: "vsock",
      socketPath: sockPath,
      port: 10789,
    })
    const res = await client.health()
    expect(res.agentVersion).toBe("0.2.0")
    expect(res.pid).toBe(7)
  })

  it("rejects bad handshake lines, oversized handshake lines, premature EOF, invalid port, and timeouts", async () => {
    // 1. Error line from Firecracker
    const badLineSock = makeSocketPath("vsock-bad")
    await startUnixServer(badLineSock, (conn) => {
      conn.once("data", () => {
        conn.write("ERR connection refused\n")
        conn.end()
      })
    })
    const badClient = new VmAgentClient({
      kind: "vsock",
      socketPath: badLineSock,
      port: 10789,
    })
    await expect(badClient.health()).rejects.toThrow(
      /unexpected Firecracker vsock handshake response/,
    )

    // 2. Oversized line > MAX_VSOCK_HANDSHAKE_LINE_BYTES without newline
    const longLineSock = makeSocketPath("vsock-long")
    await startUnixServer(longLineSock, (conn) => {
      conn.once("data", () => {
        conn.write("A".repeat(MAX_VSOCK_HANDSHAKE_LINE_BYTES + 10))
      })
    })
    const longClient = new VmAgentClient({
      kind: "vsock",
      socketPath: longLineSock,
      port: 10789,
    })
    await expect(longClient.health()).rejects.toThrow(/exceeded/)

    // 3. Premature EOF
    const eofSock = makeSocketPath("vsock-eof")
    await startUnixServer(eofSock, (conn) => {
      conn.once("data", () => conn.end())
    })
    await expect(
      new VmAgentClient({ kind: "vsock", socketPath: eofSock }).health(),
    ).rejects.toThrow(VmAgentProtocolError)

    // 4. Invalid port
    await expect(
      new VmAgentClient({
        kind: "vsock",
        socketPath: eofSock,
        port: 99_999,
      }).health(),
    ).rejects.toThrow(/invalid vsock port/)

    // 5. Handshake timeout
    const hangSock = makeSocketPath("vsock-hang")
    await startUnixServer(hangSock, () => {
      // Never responds.
    })
    await expect(
      new VmAgentClient({ kind: "vsock", socketPath: hangSock }).health({
        timeoutMs: 60,
      }),
    ).rejects.toThrow(VmAgentTimeoutError)
  })
})

describe("firecracker/vm-agent-client RPCs over unix transport", () => {
  it("handles exec with chunked stdin (>32 KiB), stderr, timeout, truncation, and RPC errors", async () => {
    const sockPath = makeSocketPath("unix-exec")
    const receivedStdinFrames: number[] = []
    let sawEof = false

    await startUnixServer(sockPath, (conn) => {
      const decoder = new FrameDecoder()
      let reqOp = ""
      let reqCmd = ""
      const stdinChunks: Buffer[] = []

      conn.on("data", (chunk: Buffer) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            const req = JSON.parse(frame.payload.toString("utf8")) as {
              op: string
              command?: string
            }
            reqOp = req.op
            reqCmd = req.command ?? ""
            if (reqCmd === "fail-spawn") {
              conn.write(
                encodeJsonFrame(FrameType.RESP, {
                  ok: false,
                  error: "binary not found",
                  error_code: "spawn_failed",
                }),
              )
              conn.end()
              return
            }
            conn.write(encodeJsonFrame(FrameType.RESP, { ok: true, pid: 215 }))
            if (reqCmd === "timeout-cmd") {
              conn.write(
                encodeJsonFrame(FrameType.EXIT, {
                  code: 137,
                  signal: "SIGKILL",
                  timed_out: true,
                  truncated: false,
                }),
              )
              conn.end()
            } else if (reqCmd === "trunc-cmd") {
              conn.write(
                encodeFrame(FrameType.STDOUT, Buffer.from("0123456789")),
              )
              conn.write(
                encodeJsonFrame(FrameType.EXIT, {
                  code: 137,
                  timed_out: false,
                  truncated: true,
                }),
              )
              conn.end()
            }
          } else if (frame.type === FrameType.STDIN) {
            receivedStdinFrames.push(frame.payload.length)
            stdinChunks.push(frame.payload)
          } else if (frame.type === FrameType.EOF) {
            sawEof = true
            const payload = Buffer.concat(stdinChunks)
            conn.write(
              encodeFrame(
                FrameType.STDOUT,
                Buffer.from(`${reqOp}:len=${payload.length}`),
              ),
            )
            conn.write(encodeFrame(FrameType.STDERR, Buffer.from("warn\n")))
            conn.write(encodeJsonFrame(FrameType.EXIT, { code: 0 }))
            conn.end()
          }
        }
      })
    })

    const client = new VmAgentClient({ kind: "unix", socketPath: sockPath })

    // 70 KiB stdin -> split into 32 KiB + 32 KiB + 6 KiB STDIN frames + EOF
    const bigStdin = "x".repeat(70 * 1024)
    const execRes = await client.exec(
      { command: "cat", cwd: "/home" },
      bigStdin,
    )
    expect(execRes.exitCode).toBe(0)
    expect(execRes.stdout).toBe(`exec:len=${70 * 1024}`)
    expect(execRes.stderr).toBe("warn\n")
    expect(execRes.pid).toBe(215)
    expect(sawEof).toBe(true)
    expect(receivedStdinFrames).toEqual([32768, 32768, 6144])

    // verify streams script over stdin + EOF
    const verifyRes = await client.verify("echo verify-ok", {
      timeoutMs: 5_000,
    })
    expect(verifyRes.stdout).toBe("verify:len=14")
    expect(verifyRes.exitCode).toBe(0)

    // timeout flag
    const timeoutRes = await client.exec({ command: "timeout-cmd" })
    expect(timeoutRes.timedOut).toBe(true)
    expect(timeoutRes.signal).toBe("SIGKILL")
    expect(timeoutRes.exitCode).toBe(137)

    // truncation flag + host maxOutputBytes enforcement
    const truncRes = await client.exec({
      command: "trunc-cmd",
      maxOutputBytes: 5,
    })
    expect(truncRes.truncated).toBe(true)
    expect(truncRes.stdout).toBe("01234")

    // RPC error response
    await expect(client.exec({ command: "fail-spawn" })).rejects.toMatchObject({
      name: "VmAgentRpcError",
      errorCode: "spawn_failed",
    })
  })

  it("handles snapshot success and snapshot_too_large error", async () => {
    const sockPath = makeSocketPath("unix-snap")
    let failTooLarge = false

    await startUnixServer(sockPath, (conn) => {
      const decoder = new FrameDecoder()
      conn.on("data", (chunk: Buffer) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            if (failTooLarge) {
              conn.write(
                encodeJsonFrame(FrameType.RESP, {
                  ok: false,
                  error: "too large",
                  error_code: "snapshot_too_large",
                }),
              )
            } else {
              conn.write(
                encodeJsonFrame(FrameType.RESP, {
                  ok: true,
                  snapshot: JSON.stringify({ "a.txt": "hello\n" }),
                  file_count: 1,
                  raw_bytes: 6,
                }),
              )
            }
            conn.end()
          }
        }
      })
    })

    const client = new VmAgentClient({ kind: "unix", socketPath: sockPath })
    const snap = await client.snapshot({ path: "/home", maxBytes: 1024 })
    expect(snap).toEqual({
      snapshot: '{"a.txt":"hello\\n"}',
      fileCount: 1,
      rawBytes: 6,
    })

    failTooLarge = true
    await expect(client.snapshot()).rejects.toThrow(VmAgentRpcError)
    try {
      await client.snapshot()
    } catch (err: unknown) {
      expect((err as VmAgentRpcError).errorCode).toBe("snapshot_too_large")
    }
  })

  it("bridges attachPty STDOUT/STDIN/RESIZE/EXIT cleanly with multi-byte UTF-8 and idempotent error-safe close()", async () => {
    const sockPath = makeSocketPath("unix-pty")
    const receivedInputs: string[] = []
    const receivedResizes: Array<{ cols: number; rows: number }> = []

    await startUnixServer(sockPath, (conn) => {
      const decoder = new FrameDecoder()
      conn.on("data", (chunk: Buffer) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            conn.write(encodeJsonFrame(FrameType.RESP, { ok: true, pid: 108 }))
            // Send a 4-byte emoji split across two STDOUT frames to test StringDecoder!
            const emoji = Buffer.from("hi🚀\n", "utf8")
            conn.write(encodeFrame(FrameType.STDOUT, emoji.subarray(0, 4)))
            conn.write(encodeFrame(FrameType.STDOUT, emoji.subarray(4)))
          } else if (frame.type === FrameType.STDIN) {
            const text = frame.payload.toString("utf8")
            receivedInputs.push(text)
            if (text.includes("bye")) {
              conn.write(encodeJsonFrame(FrameType.EXIT, { code: 0 }))
              conn.end()
            }
          } else if (frame.type === FrameType.RESIZE) {
            receivedResizes.push(
              JSON.parse(frame.payload.toString("utf8")) as {
                cols: number
                rows: number
              },
            )
          }
        }
      })
    })

    const client = new VmAgentClient({ kind: "unix", socketPath: sockPath })
    const attachment = await client.attachPty({ cols: 100, rows: 30 })

    const lines: string[] = []
    let closeFired = false
    const done = new Promise<void>((resolve) => {
      attachment.stream.on("data", (chunk: Buffer) => {
        lines.push(chunk.toString("utf8"))
      })
      attachment.stream.on("close", () => {
        closeFired = true
        resolve()
      })
    })

    // Exercise direct API + Duplex JSON control write (as bridgePtyStreams does)
    expect(attachment.writeInput("ls\r")).toBe(true)
    expect(attachment.resize(132.7, 45.2)).toBe(true)
    attachment.stream.write('{"type":"resize","cols":140,"rows":50}\n')
    attachment.stream.write('{"type":"input","data":"bye\\r"}\n')

    await done
    expect(closeFired).toBe(true)

    const parsedFrames = lines
      .join("")
      .trim()
      .split("\n")
      .map(
        (l) => JSON.parse(l) as { type: string; data?: string; code?: number },
      )

    const outputText = parsedFrames
      .filter((f) => f.type === "output")
      .map((f) => f.data ?? "")
      .join("")
    expect(outputText).toBe("hi🚀\n")
    expect(parsedFrames[parsedFrames.length - 1]).toEqual({
      type: "exit",
      code: 0,
    })
    expect(receivedInputs.join("")).toBe("ls\rbye\r")
    expect(receivedResizes).toEqual([
      { cols: 132, rows: 45 },
      { cols: 140, rows: 50 },
    ])

    // Idempotent close & post-close error guard must never throw
    expect(() => attachment.close()).not.toThrow()
    expect(() => attachment.close()).not.toThrow()
    expect(() =>
      attachment.stream.emit("error", new Error("ECONNRESET")),
    ).not.toThrow()
    expect(attachment.writeInput("after-close")).toBe(false)
    expect(attachment.resize(80, 24)).toBe(false)
  })

  it("handles attachPty spawn_failed, unexpected PTY frame, and exec host timeout / premature EOF", async () => {
    const ptyFailSock = makeSocketPath("unix-pty-fail")
    await startUnixServer(ptyFailSock, (conn) => {
      const decoder = new FrameDecoder()
      conn.on("data", (chunk: Buffer) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            conn.write(
              encodeJsonFrame(FrameType.RESP, {
                ok: false,
                error: "ptmx open failed",
                error_code: "spawn_failed",
              }),
            )
            conn.end()
          }
        }
      })
    })
    const ptyFailClient = new VmAgentClient({
      kind: "unix",
      socketPath: ptyFailSock,
    })
    await expect(ptyFailClient.attachPty()).rejects.toMatchObject({
      name: "VmAgentRpcError",
      errorCode: "spawn_failed",
    })

    // Unexpected EOF during exec before EXIT
    const eofExecSock = makeSocketPath("unix-exec-eof")
    await startUnixServer(eofExecSock, (conn) => {
      const decoder = new FrameDecoder()
      conn.on("data", (chunk: Buffer) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            conn.write(encodeJsonFrame(FrameType.RESP, { ok: true, pid: 55 }))
            conn.end()
          }
        }
      })
    })
    await expect(
      new VmAgentClient({ kind: "unix", socketPath: eofExecSock }).exec({
        command: "true",
      }),
    ).rejects.toThrow(VmAgentProtocolError)

    // Host-side RPC timeout when agent never sends EXIT
    const hangExecSock = makeSocketPath("unix-exec-hang")
    await startUnixServer(hangExecSock, (conn) => {
      const decoder = new FrameDecoder()
      conn.on("data", (chunk: Buffer) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            conn.write(encodeJsonFrame(FrameType.RESP, { ok: true, pid: 56 }))
          }
        }
      })
    })
    await expect(
      new VmAgentClient({ kind: "unix", socketPath: hangExecSock }).exec({
        command: "sleep",
        args: ["99"],
        rpcTimeoutMs: 60,
      }),
    ).rejects.toThrow(VmAgentTimeoutError)
  })

  it("connects to host Unix socket paths longer than Linux's 108-byte sun_path limit via O_PATH and rejects symlinks", async () => {
    fs.mkdirSync("/tmp/opencode", { recursive: true })
    const root = fs.mkdtempSync("/tmp/opencode/fc-longsock-")
    tempDirs.push(root)

    // Bind in short root, then rename into a >120-byte nested chroot path
    const shortSock = path.join(root, "v.sock")
    const deepDir = path.join(
      root,
      "vm-pool/chroot/firecracker/easyshell-550e8400-e29b-41d4-a716-446655440000/root",
    )
    fs.mkdirSync(deepDir, { recursive: true })
    const longSock = path.join(deepDir, "v.sock")
    expect(Buffer.byteLength(longSock, "utf8")).toBeGreaterThan(108)

    await startUnixServer(shortSock, (conn) => {
      const decoder = new FrameDecoder()
      conn.on("data", (chunk: Buffer) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type === FrameType.REQ) {
            conn.write(
              encodeJsonFrame(FrameType.RESP, {
                ok: true,
                agent_version: "0.1.0",
                pid: 99,
                uptime_ms: 1,
                ready: true,
              }),
            )
            conn.end()
          }
        }
      })
    })
    fs.renameSync(shortSock, longSock)

    const client = new VmAgentClient({ kind: "unix", socketPath: longSock })
    const res = await client.health()
    expect(res.ok).toBe(true)
    expect(res.pid).toBe(99)

    // Symlinked socket MUST be rejected by O_NOFOLLOW
    const symlinkSock = path.join(root, "link.sock")
    fs.symlinkSync(longSock, symlinkSock)
    await expect(
      new VmAgentClient({ kind: "unix", socketPath: symlinkSock }).health(),
    ).rejects.toThrow()
  })
})

class MockSlowPtySocket extends EventEmitter {
  destroyed = false
  writableEnded = false
  writableLength = 0
  backpressured = false
  paused = false
  writes: Buffer[] = []

  write(chunk: Buffer | string): boolean {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    this.writes.push(buf)
    if (this.backpressured) {
      this.writableLength += buf.length
      return false
    }
    return true
  }

  flush(): void {
    this.backpressured = false
    this.writableLength = 0
    this.emit("drain")
  }

  pause(): this {
    this.paused = true
    return this
  }

  resume(): this {
    this.paused = false
    return this
  }

  isPaused(): boolean {
    return this.paused
  }

  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true
      this.emit("close", false)
    }
    return this
  }
}

describe("firecracker/vm-agent-client PTY Duplex backpressure (#652)", () => {
  it("defers _write callback until socket drain, exposes real writableLength backpressure, and leaves zero leaked drain listeners", async () => {
    const mockSock = new MockSlowPtySocket()
    mockSock.backpressured = true

    const attachment = createBridgedPtyAttachment(
      mockSock as unknown as net.Socket,
      new FrameDecoder(),
      [],
      { highWaterMarkBytes: 1024, maxSocketWriteBufferBytes: 8192 },
    )
    expect(attachment.stream.writableHighWaterMark).toBe(1024)
    expect(attachment.stream.readableHighWaterMark).toBe(1024)

    const payload1 =
      JSON.stringify({ type: "input", data: "a".repeat(1200) }) + "\n"
    const payload2 =
      JSON.stringify({ type: "input", data: "b".repeat(1200) }) + "\n"
    const payload3 =
      JSON.stringify({ type: "resize", cols: 100, rows: 30 }) + "\n"

    const settled: string[] = []
    let streamDrained = false
    attachment.stream.once("drain", () => {
      streamDrained = true
    })

    // First write exceeds highWaterMark (1024) while socket.write returns false:
    // stream.write MUST return false, defer callback, and hold exactly 1 drain listener.
    const ok1 = attachment.stream.write(payload1, (err) => {
      settled.push(err ? `1:err:${err.message}` : "1:ok")
    })
    expect(ok1).toBe(false)
    expect(attachment.stream.writableLength).toBeGreaterThanOrEqual(
      Buffer.byteLength(payload1),
    )
    expect(mockSock.writes).toHaveLength(1)
    expect(mockSock.listenerCount("drain")).toBe(1)
    expect(settled).toEqual([])

    // Subsequent writes MUST queue inside Duplex (NOT pushed directly to socket)
    // while waiting for the first write to drain!
    const ok2 = attachment.stream.write(payload2, (err) => {
      settled.push(err ? `2:err:${err.message}` : "2:ok")
    })
    const ok3 = attachment.stream.write(payload3, (err) => {
      settled.push(err ? `3:err:${err.message}` : "3:ok")
    })
    expect(ok2).toBe(false)
    expect(ok3).toBe(false)
    expect(mockSock.writes).toHaveLength(1)
    expect(attachment.stream.writableLength).toBeGreaterThanOrEqual(
      Buffer.byteLength(payload1) +
        Buffer.byteLength(payload2) +
        Buffer.byteLength(payload3),
    )
    expect(mockSock.listenerCount("drain")).toBe(1)

    // Draining the socket flushes all queued writes, fires callbacks in order,
    // emits Duplex 'drain', and leaves zero lingering 'drain' listeners.
    mockSock.flush()
    await new Promise<void>((resolve) => setImmediate(resolve))

    expect(settled).toEqual(["1:ok", "2:ok", "3:ok"])
    expect(mockSock.writes).toHaveLength(3)
    expect(attachment.stream.writableLength).toBe(0)
    expect(streamDrained).toBe(true)
    expect(mockSock.listenerCount("drain")).toBe(0)

    attachment.close()
    expect(mockSock.listenerCount("data")).toBe(0)
    // safeDestroySocket intentionally installs a single teardown error guard.
    expect(mockSock.listenerCount("error")).toBeLessThanOrEqual(1)
    expect(mockSock.listenerCount("close")).toBe(0)
    expect(mockSock.listenerCount("end")).toBe(0)
    expect(mockSock.listenerCount("drain")).toBe(0)
  })

  it("fails fast with pty_write_buffer_overflow when socket.writableLength exceeds hard cap and blocks unbounded direct writes", async () => {
    const mockSock = new MockSlowPtySocket()
    mockSock.backpressured = true

    const attachment = createBridgedPtyAttachment(
      mockSock as unknown as net.Socket,
      new FrameDecoder(),
      [],
      { highWaterMarkBytes: 512, maxSocketWriteBufferBytes: 1024 },
    )

    const errors: Error[] = []
    attachment.stream.on("error", (err) => errors.push(err))

    // Single write whose encoded STDIN frame pushes socket.writableLength > 1024.
    const bigLine =
      JSON.stringify({ type: "input", data: "x".repeat(1200) }) + "\n"
    let writeCbErr: Error | null | undefined
    attachment.stream.write(bigLine, (err) => {
      writeCbErr = err
    })

    await new Promise<void>((resolve) => setImmediate(resolve))

    expect(writeCbErr).toBeInstanceOf(VmAgentProtocolError)
    expect((writeCbErr as VmAgentProtocolError).code).toBe(
      "pty_write_buffer_overflow",
    )
    expect(errors).toHaveLength(1)
    expect(mockSock.destroyed).toBe(true)
    expect(mockSock.listenerCount("drain")).toBe(0)

    // Direct writeInput/resize also enforce maxSocketWriteBufferBytes cap.
    const sock2 = new MockSlowPtySocket()
    sock2.backpressured = true
    const att2 = createBridgedPtyAttachment(
      sock2 as unknown as net.Socket,
      new FrameDecoder(),
      [],
      { maxSocketWriteBufferBytes: 100 },
    )
    expect(att2.writeInput("y".repeat(120))).toBe(false)
    const writesAtCap = sock2.writes.length
    expect(att2.writeInput("more-data")).toBe(false)
    expect(att2.resize(80, 24)).toBe(false)
    expect(sock2.writes.length).toBe(writesAtCap)
    att2.close()

    expect(PTY_BRIDGE_HIGH_WATER_MARK_BYTES).toBe(16 * 1024)
    expect(MAX_PTY_SOCKET_WRITE_BUFFER_BYTES).toBe(1024 * 1024)
  })

  it("settles pending _write callbacks without hanging or leaking listeners on close(), socket error, socket close, and EXIT frame", async () => {
    // 1. attachment.close() while waiting on drain
    const sock1 = new MockSlowPtySocket()
    sock1.backpressured = true
    const att1 = createBridgedPtyAttachment(
      sock1 as unknown as net.Socket,
      new FrameDecoder(),
      [],
    )
    let cb1Called = false
    att1.stream.write('{"type":"input","data":"a"}\n', () => {
      cb1Called = true
    })
    expect(sock1.listenerCount("drain")).toBe(1)
    att1.close()
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(cb1Called).toBe(true)
    expect(sock1.listenerCount("drain")).toBe(0)

    // 2. socket 'error' while waiting on drain
    const sock2 = new MockSlowPtySocket()
    sock2.backpressured = true
    const att2 = createBridgedPtyAttachment(
      sock2 as unknown as net.Socket,
      new FrameDecoder(),
      [],
    )
    const errs2: Error[] = []
    att2.stream.on("error", (e) => errs2.push(e))
    let cb2Err: Error | null | undefined
    att2.stream.write('{"type":"input","data":"b"}\n', (err) => {
      cb2Err = err
    })
    expect(sock2.listenerCount("drain")).toBe(1)
    sock2.emit("error", new Error("EPIPE"))
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(cb2Err?.message).toBe("EPIPE")
    expect(errs2.map((e) => e.message)).toEqual(["EPIPE"])
    expect(sock2.listenerCount("drain")).toBe(0)

    // 3. socket 'close' while waiting on drain
    const sock3 = new MockSlowPtySocket()
    sock3.backpressured = true
    const att3 = createBridgedPtyAttachment(
      sock3 as unknown as net.Socket,
      new FrameDecoder(),
      [],
    )
    let cb3Called = false
    att3.stream.write('{"type":"input","data":"c"}\n', () => {
      cb3Called = true
    })
    expect(sock3.listenerCount("drain")).toBe(1)
    sock3.emit("close", false)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(cb3Called).toBe(true)
    expect(sock3.listenerCount("drain")).toBe(0)

    // 4. Guest EXIT frame arrives while waiting on drain
    const sock4 = new MockSlowPtySocket()
    sock4.backpressured = true
    const att4 = createBridgedPtyAttachment(
      sock4 as unknown as net.Socket,
      new FrameDecoder(),
      [],
    )
    let cb4Called = false
    let closed4 = false
    att4.stream.on("data", () => {})
    att4.stream.on("close", () => {
      closed4 = true
    })
    att4.stream.write('{"type":"input","data":"d"}\n', () => {
      cb4Called = true
    })
    expect(sock4.listenerCount("drain")).toBe(1)
    sock4.emit("data", encodeJsonFrame(FrameType.EXIT, { code: 0 }))
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(cb4Called).toBe(true)
    expect(closed4).toBe(true)
    expect(sock4.listenerCount("drain")).toBe(0)
  })
})
