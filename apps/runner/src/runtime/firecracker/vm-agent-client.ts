// ==========================================
// Guest VM Agent (`-mode vm-agent`) binary wire protocol client.
//
// Authoritative spec: `docs/protocol/vm-agent.md`
// Reference server:   `apps/entrypoint/vmagent/{protocol,server}.go`
//
// Transports:
//   - `vsock`: Connects to Firecracker's host Unix socket (`v.sock`), performs
//              the ASCII `CONNECT <port>\n` -> `OK <host_port>\n` handshake
//              with bounded timeout and line-length cap, then speaks binary
//              frames on the same stream.
//   - `unix`:  Connects directly to `-vm-agent-listen unix://...` with no
//              handshake (used for deterministic cross-language CI integration
//              tests against the real Go `entrypoint -mode vm-agent` binary).
// ==========================================

import net from "node:net"
import { Duplex } from "node:stream"
import { StringDecoder } from "node:string_decoder"

import type { PtyAttachment } from "../types"
import { openUnixSocketNoFollow, type OpenedUnixSocket } from "./unix-socket"

export const DEFAULT_VM_AGENT_VSOCK_PORT = 10789
export const VM_AGENT_HEADER_SIZE = 5
export const VM_AGENT_MAX_FRAME_PAYLOAD_BYTES = 1024 * 1024 // 1 MiB
export const VM_AGENT_STREAM_CHUNK_SIZE = 32 * 1024 // 32 KiB
export const MAX_VSOCK_HANDSHAKE_LINE_BYTES = 256
/** High-water mark for the bridged Firecracker PTY Duplex stream. */
export const PTY_BRIDGE_HIGH_WATER_MARK_BYTES = 16 * 1024
/** Hard cap on buffered outgoing bytes queued on the underlying PTY socket. */
export const MAX_PTY_SOCKET_WRITE_BUFFER_BYTES = 1024 * 1024
const MAX_PTY_CONTROL_LINE_BYTES = 256 * 1024
const DEFAULT_CONNECT_TIMEOUT_MS = 5_000
const DEFAULT_RPC_TIMEOUT_MS = 30_000
const HOST_RPC_GRACE_MS = 5_000

export const FrameType = {
  REQ: 0x01,
  RESP: 0x02,
  STDIN: 0x03,
  STDOUT: 0x04,
  STDERR: 0x05,
  RESIZE: 0x06,
  EOF: 0x07,
  EXIT: 0x08,
} as const

export type FrameTypeValue = (typeof FrameType)[keyof typeof FrameType]

export function isValidFrameType(value: number): value is FrameTypeValue {
  return value >= FrameType.REQ && value <= FrameType.EXIT
}

export interface DecodedFrame {
  type: FrameTypeValue
  payload: Buffer
}

export class VmAgentProtocolError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "VmAgentProtocolError"
    this.code = code
  }
}

export class VmAgentRpcError extends Error {
  readonly errorCode?: string

  constructor(message: string, errorCode?: string) {
    super(message)
    this.name = "VmAgentRpcError"
    this.errorCode = errorCode
  }
}

export class VmAgentTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "VmAgentTimeoutError"
  }
}

export type VmAgentTransport =
  | { kind: "vsock"; socketPath: string; port?: number }
  | { kind: "unix"; socketPath: string }

interface RawRequestEnvelope {
  op: "health" | "pty" | "exec" | "verify" | "snapshot"
  shell?: string
  cols?: number
  rows?: number
  term?: string
  command?: string
  args?: string[]
  cwd?: string
  env?: string[]
  uid?: number
  gid?: number
  timeout_ms?: number
  max_output_bytes?: number
  close_stdin?: boolean
  path?: string
  max_bytes?: number
}

interface RawResponseEnvelope {
  ok: boolean
  error?: string
  error_code?: string
  agent_version?: string
  pid?: number
  uptime_ms?: number
  systemd_state?: string
  ready?: boolean
  snapshot?: string
  file_count?: number
  raw_bytes?: number
}

interface RawExitPayload {
  code: number
  signal?: string
  timed_out?: boolean
  truncated?: boolean
}

export interface VmAgentHealthResponse {
  ok: true
  agentVersion: string
  pid: number
  uptimeMs: number
  systemdState?: string
  ready: boolean
}

export interface VmAgentPtyRequest {
  shell?: string
  cols?: number
  rows?: number
  cwd?: string
  term?: string
  uid?: number
  gid?: number
  env?: string[]
  connectTimeoutMs?: number
}

export interface VmAgentExecRequest {
  command: string
  args?: string[]
  cwd?: string
  env?: string[]
  uid?: number
  gid?: number
  timeoutMs?: number
  maxOutputBytes?: number
  closeStdin?: boolean
  connectTimeoutMs?: number
  rpcTimeoutMs?: number
}

export interface VmAgentVerifyOptions {
  cwd?: string
  timeoutMs?: number
  maxOutputBytes?: number
  connectTimeoutMs?: number
  rpcTimeoutMs?: number
}

export interface VmAgentExecResult {
  stdout: string
  stderr: string
  exitCode: number
  signal?: string
  timedOut: boolean
  truncated: boolean
  pid: number
}

export interface VmAgentSnapshotOptions {
  path?: string
  maxBytes?: number
  timeoutMs?: number
}

export interface VmAgentSnapshotResponse {
  snapshot: string
  fileCount: number
  rawBytes: number
}

/**
 * Serializes a single binary protocol frame (`1B type + 4B uint32 BE length + payload`).
 * Enforces frame type, zero-length EOF, and payload size cap before allocating.
 */
export function encodeFrame(
  type: FrameTypeValue,
  payload: Buffer = Buffer.alloc(0),
  maxPayloadBytes = VM_AGENT_MAX_FRAME_PAYLOAD_BYTES,
): Buffer {
  if (!isValidFrameType(type)) {
    throw new VmAgentProtocolError(
      "invalid_frame",
      `unknown vm-agent frame type 0x${Number(type).toString(16).padStart(2, "0")}`,
    )
  }
  if (type === FrameType.EOF && payload.length !== 0) {
    throw new VmAgentProtocolError(
      "invalid_frame",
      `EOF frame must have zero length, got ${payload.length}`,
    )
  }
  if (payload.length > maxPayloadBytes) {
    throw new VmAgentProtocolError(
      "frame_too_large",
      `vm-agent frame payload ${payload.length} exceeds limit ${maxPayloadBytes}`,
    )
  }

  const out = Buffer.allocUnsafe(VM_AGENT_HEADER_SIZE + payload.length)
  out[0] = type
  out.writeUInt32BE(payload.length, 1)
  if (payload.length > 0) {
    payload.copy(out, VM_AGENT_HEADER_SIZE)
  }
  return out
}

export function encodeJsonFrame(
  type: FrameTypeValue,
  value: unknown,
  maxPayloadBytes = VM_AGENT_MAX_FRAME_PAYLOAD_BYTES,
): Buffer {
  const payload = Buffer.from(JSON.stringify(value), "utf8")
  return encodeFrame(type, payload, maxPayloadBytes)
}

/**
 * Incremental binary frame decoder enforcing `length <= maxPayloadBytes`
 * strictly BEFORE allocating any payload buffer.
 */
export class FrameDecoder {
  private readonly maxPayloadBytes: number
  private readonly headerBuf = Buffer.allocUnsafe(VM_AGENT_HEADER_SIZE)
  private headerOffset = 0

  private state: "header" | "payload" = "header"
  private currentType: FrameTypeValue = FrameType.REQ
  private currentLength = 0
  private payloadBuf: Buffer | null = null
  private payloadOffset = 0

  constructor(maxPayloadBytes = VM_AGENT_MAX_FRAME_PAYLOAD_BYTES) {
    this.maxPayloadBytes = maxPayloadBytes
  }

  push(chunk: Buffer): DecodedFrame[] {
    const frames: DecodedFrame[] = []
    let offset = 0

    while (offset < chunk.length) {
      if (this.state === "header") {
        const needed = VM_AGENT_HEADER_SIZE - this.headerOffset
        const take = Math.min(needed, chunk.length - offset)
        chunk.copy(this.headerBuf, this.headerOffset, offset, offset + take)
        this.headerOffset += take
        offset += take

        if (this.headerOffset === VM_AGENT_HEADER_SIZE) {
          const rawType = this.headerBuf[0]!
          const length = this.headerBuf.readUInt32BE(1)
          this.headerOffset = 0

          // CRITICAL: validate length BEFORE allocating payload buffer.
          if (length > this.maxPayloadBytes) {
            throw new VmAgentProtocolError(
              "frame_too_large",
              `vm-agent frame exceeds maximum payload size: ${length} > ${this.maxPayloadBytes}`,
            )
          }
          if (!isValidFrameType(rawType)) {
            throw new VmAgentProtocolError(
              "invalid_frame",
              `vm-agent unknown frame type: 0x${rawType.toString(16).padStart(2, "0")}`,
            )
          }
          if (rawType === FrameType.EOF && length !== 0) {
            throw new VmAgentProtocolError(
              "invalid_frame",
              `EOF frame must have zero length, got ${length}`,
            )
          }

          if (length === 0) {
            frames.push({ type: rawType, payload: Buffer.alloc(0) })
          } else {
            this.currentType = rawType
            this.currentLength = length
            this.payloadBuf = Buffer.allocUnsafe(length)
            this.payloadOffset = 0
            this.state = "payload"
          }
        }
      } else {
        const needed = this.currentLength - this.payloadOffset
        const take = Math.min(needed, chunk.length - offset)
        chunk.copy(this.payloadBuf!, this.payloadOffset, offset, offset + take)
        this.payloadOffset += take
        offset += take

        if (this.payloadOffset === this.currentLength) {
          frames.push({ type: this.currentType, payload: this.payloadBuf! })
          this.payloadBuf = null
          this.payloadOffset = 0
          this.currentLength = 0
          this.state = "header"
        }
      }
    }

    return frames
  }
}

interface ConnectedStream {
  socket: net.Socket
  initialData: Buffer
}

function safeDestroySocket(socket: net.Socket): void {
  if (socket.listenerCount("error") === 0) {
    socket.on("error", () => {
      // Swallow teardown socket errors.
    })
  }
  if (!socket.destroyed) {
    socket.destroy()
  }
}

function connectTransport(
  transport: VmAgentTransport,
  timeoutMs: number,
): Promise<ConnectedStream> {
  return new Promise<ConnectedStream>((resolve, reject) => {
    const port =
      transport.kind === "vsock"
        ? (transport.port ?? DEFAULT_VM_AGENT_VSOCK_PORT)
        : 0

    if (
      transport.kind === "vsock" &&
      (!Number.isInteger(port) || port < 1 || port > 65_535)
    ) {
      reject(
        new VmAgentProtocolError(
          "invalid_port",
          `invalid vsock port: ${String(port)}`,
        ),
      )
      return
    }

    let openedSocket: OpenedUnixSocket
    try {
      openedSocket = openUnixSocketNoFollow(transport.socketPath)
    } catch (err: unknown) {
      reject(err instanceof Error ? err : new Error(String(err)))
      return
    }

    let socket: net.Socket
    try {
      socket = net.createConnection({ path: openedSocket.connectPath })
    } catch (err: unknown) {
      openedSocket.close()
      reject(err instanceof Error ? err : new Error(String(err)))
      return
    }
    let settled = false
    const handshakeChunks: Buffer[] = []
    let handshakeBytes = 0

    const timer = setTimeout(() => {
      fail(
        new VmAgentTimeoutError(
          `vm-agent ${transport.kind} connect/handshake timed out after ${timeoutMs}ms`,
        ),
      )
    }, timeoutMs)

    const detach = (): void => {
      clearTimeout(timer)
      socket.off("connect", onConnect)
      socket.off("data", onHandshakeData)
      socket.off("error", onError)
      socket.off("close", onClose)
      socket.off("end", onEnd)
    }

    const fail = (err: Error): void => {
      if (settled) return
      settled = true
      detach()
      openedSocket.close()
      safeDestroySocket(socket)
      reject(err)
    }

    const succeed = (initialData: Buffer): void => {
      if (settled) return
      settled = true
      detach()
      openedSocket.close()
      // Keep an error guard attached until the caller installs its own handler.
      socket.on("error", noopErrorGuard)
      resolve({ socket, initialData })
    }

    const onError = (err: Error): void => {
      fail(err)
    }

    const onEnd = (): void => {
      fail(
        new VmAgentProtocolError(
          "handshake_eof",
          "vm-agent socket closed before handshake completed",
        ),
      )
    }

    const onClose = (): void => {
      fail(
        new VmAgentProtocolError(
          "handshake_closed",
          "vm-agent socket closed before ready",
        ),
      )
    }

    const onHandshakeData = (chunk: Buffer): void => {
      const nlIdx = chunk.indexOf(0x0a)
      if (nlIdx === -1) {
        handshakeBytes += chunk.length
        if (handshakeBytes > MAX_VSOCK_HANDSHAKE_LINE_BYTES) {
          fail(
            new VmAgentProtocolError(
              "handshake_too_long",
              `Firecracker vsock handshake line exceeded ${MAX_VSOCK_HANDSHAKE_LINE_BYTES} bytes`,
            ),
          )
          return
        }
        handshakeChunks.push(chunk)
        return
      }

      const lineLen = handshakeBytes + nlIdx
      if (lineLen > MAX_VSOCK_HANDSHAKE_LINE_BYTES) {
        fail(
          new VmAgentProtocolError(
            "handshake_too_long",
            `Firecracker vsock handshake line exceeded ${MAX_VSOCK_HANDSHAKE_LINE_BYTES} bytes`,
          ),
        )
        return
      }

      handshakeChunks.push(chunk.subarray(0, nlIdx))
      const rawLine = Buffer.concat(handshakeChunks, lineLen)
        .toString("ascii")
        .replace(/\r$/, "")

      if (!/^OK \d+$/.test(rawLine)) {
        fail(
          new VmAgentProtocolError(
            "handshake_rejected",
            `unexpected Firecracker vsock handshake response: ${JSON.stringify(rawLine)}`,
          ),
        )
        return
      }

      const trailing =
        nlIdx + 1 < chunk.length ? chunk.subarray(nlIdx + 1) : Buffer.alloc(0)
      succeed(trailing)
    }

    const onConnect = (): void => {
      // Once connected, the O_PATH fd is no longer needed.
      openedSocket.close()
      if (transport.kind === "unix") {
        succeed(Buffer.alloc(0))
        return
      }
      socket.on("data", onHandshakeData)
      socket.write(`CONNECT ${port}\n`)
    }

    socket.on("error", onError)
    socket.on("close", onClose)
    socket.on("end", onEnd)
    socket.once("connect", onConnect)
  })
}

function noopErrorGuard(): void {
  // Intentionally empty guard preventing uncaught EventEmitter 'error' throws
  // during handoff or teardown.
}

function parseJsonPayload<T>(payload: Buffer, label: string): T {
  try {
    return JSON.parse(payload.toString("utf8")) as T
  } catch (err: unknown) {
    throw new VmAgentProtocolError(
      "invalid_json",
      `failed to parse vm-agent ${label} JSON: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

function parseResponseFrame(frame: DecodedFrame): RawResponseEnvelope {
  if (frame.type !== FrameType.RESP) {
    throw new VmAgentProtocolError(
      "unexpected_frame",
      `expected RESP (0x02) frame, got 0x${frame.type.toString(16).padStart(2, "0")}`,
    )
  }
  const resp = parseJsonPayload<RawResponseEnvelope>(frame.payload, "RESP")
  if (
    typeof resp !== "object" ||
    resp === null ||
    typeof resp.ok !== "boolean"
  ) {
    throw new VmAgentProtocolError(
      "invalid_response",
      "malformed vm-agent RESP envelope",
    )
  }
  if (!resp.ok) {
    throw new VmAgentRpcError(
      resp.error ?? "vm-agent RPC failed",
      resp.error_code,
    )
  }
  return resp
}

function writeChunkedStdinAndEof(
  socket: net.Socket,
  data: Buffer,
  sendEof: boolean,
): void {
  if (socket.destroyed) return
  for (
    let offset = 0;
    offset < data.length;
    offset += VM_AGENT_STREAM_CHUNK_SIZE
  ) {
    if (socket.destroyed) return
    const end = Math.min(offset + VM_AGENT_STREAM_CHUNK_SIZE, data.length)
    socket.write(encodeFrame(FrameType.STDIN, data.subarray(offset, end)))
  }
  if (sendEof && !socket.destroyed) {
    socket.write(encodeFrame(FrameType.EOF))
  }
}

export interface VmAgentClientOptions {
  connectTimeoutMs?: number
  defaultRpcTimeoutMs?: number
  maxFramePayloadBytes?: number
}

/**
 * Framed binary RPC client for EasyShell's guest `-mode vm-agent`.
 * Opens one dedicated connection per RPC stream so interactive PTYs never
 * block concurrent `health`, `exec`, `verify`, or `snapshot` calls.
 */
export class VmAgentClient {
  private readonly transport: VmAgentTransport
  private readonly connectTimeoutMs: number
  private readonly defaultRpcTimeoutMs: number
  private readonly maxFramePayloadBytes: number

  constructor(transport: VmAgentTransport, opts: VmAgentClientOptions = {}) {
    this.transport = transport
    this.connectTimeoutMs = opts.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS
    this.defaultRpcTimeoutMs =
      opts.defaultRpcTimeoutMs ?? DEFAULT_RPC_TIMEOUT_MS
    this.maxFramePayloadBytes =
      opts.maxFramePayloadBytes ?? VM_AGENT_MAX_FRAME_PAYLOAD_BYTES
  }

  async health(opts?: { timeoutMs?: number }): Promise<VmAgentHealthResponse> {
    const timeoutMs = opts?.timeoutMs ?? this.connectTimeoutMs
    const resp = await this.unaryRpc({ op: "health" }, timeoutMs)
    return {
      ok: true,
      agentVersion: resp.agent_version ?? "",
      pid: resp.pid ?? 0,
      uptimeMs: resp.uptime_ms ?? 0,
      ...(resp.systemd_state !== undefined && resp.systemd_state !== ""
        ? { systemdState: resp.systemd_state }
        : {}),
      ready: resp.ready ?? true,
    }
  }

  async snapshot(
    opts: VmAgentSnapshotOptions = {},
  ): Promise<VmAgentSnapshotResponse> {
    const timeoutMs = opts.timeoutMs ?? this.defaultRpcTimeoutMs
    const req: RawRequestEnvelope = {
      op: "snapshot",
      ...(opts.path !== undefined ? { path: opts.path } : {}),
      ...(opts.maxBytes !== undefined ? { max_bytes: opts.maxBytes } : {}),
    }
    const resp = await this.unaryRpc(req, timeoutMs)
    return {
      snapshot: resp.snapshot ?? "{}",
      fileCount: resp.file_count ?? 0,
      rawBytes: resp.raw_bytes ?? 0,
    }
  }

  async exec(
    req: VmAgentExecRequest,
    stdin?: string | Buffer,
  ): Promise<VmAgentExecResult> {
    const closeStdin =
      req.closeStdin !== undefined ? req.closeStdin : stdin === undefined
    const envelope: RawRequestEnvelope = {
      op: "exec",
      command: req.command,
      ...(req.args !== undefined ? { args: req.args } : {}),
      ...(req.cwd !== undefined ? { cwd: req.cwd } : {}),
      ...(req.env !== undefined ? { env: req.env } : {}),
      ...(req.uid !== undefined ? { uid: req.uid } : {}),
      ...(req.gid !== undefined ? { gid: req.gid } : {}),
      ...(req.timeoutMs !== undefined ? { timeout_ms: req.timeoutMs } : {}),
      ...(req.maxOutputBytes !== undefined
        ? { max_output_bytes: req.maxOutputBytes }
        : {}),
      close_stdin: closeStdin,
    }

    const stdinBuf =
      stdin === undefined
        ? undefined
        : Buffer.isBuffer(stdin)
          ? stdin
          : Buffer.from(stdin, "utf8")

    return this.streamingCommandRpc({
      envelope,
      stdinBuf,
      closeStdin,
      connectTimeoutMs: req.connectTimeoutMs ?? this.connectTimeoutMs,
      rpcTimeoutMs:
        req.rpcTimeoutMs ??
        (req.timeoutMs !== undefined
          ? req.timeoutMs + HOST_RPC_GRACE_MS
          : this.defaultRpcTimeoutMs + HOST_RPC_GRACE_MS),
      maxOutputBytes: req.maxOutputBytes ?? VM_AGENT_MAX_FRAME_PAYLOAD_BYTES,
    })
  }

  /**
   * Streams a hidden `verify_script` strictly over `STDIN` frames + `EOF`
   * directly into the agent's trusted read-only shell (zero guest disk writes).
   */
  async verify(
    verifyScript: string,
    opts: VmAgentVerifyOptions = {},
  ): Promise<VmAgentExecResult> {
    const envelope: RawRequestEnvelope = {
      op: "verify",
      ...(opts.cwd !== undefined ? { cwd: opts.cwd } : {}),
      ...(opts.timeoutMs !== undefined ? { timeout_ms: opts.timeoutMs } : {}),
      ...(opts.maxOutputBytes !== undefined
        ? { max_output_bytes: opts.maxOutputBytes }
        : {}),
    }

    return this.streamingCommandRpc({
      envelope,
      stdinBuf: Buffer.from(verifyScript, "utf8"),
      closeStdin: false,
      connectTimeoutMs: opts.connectTimeoutMs ?? this.connectTimeoutMs,
      rpcTimeoutMs:
        opts.rpcTimeoutMs ??
        (opts.timeoutMs !== undefined
          ? opts.timeoutMs + HOST_RPC_GRACE_MS
          : this.defaultRpcTimeoutMs + HOST_RPC_GRACE_MS),
      maxOutputBytes: opts.maxOutputBytes ?? VM_AGENT_MAX_FRAME_PAYLOAD_BYTES,
    })
  }

  /**
   * Opens a dedicated `pty` stream connection, waits for `RESP { ok: true }`,
   * and returns a leak-free `PtyAttachment` whose `stream` speaks EasyShell's
   * newline-delimited PTY JSON frame format (`output`/`exit` out,
   * `input`/`resize` in) for seamless WebSocket bridging.
   */
  async attachPty(req: VmAgentPtyRequest = {}): Promise<PtyAttachment> {
    const connectTimeoutMs = req.connectTimeoutMs ?? this.connectTimeoutMs
    const { socket, initialData } = await connectTransport(
      this.transport,
      connectTimeoutMs,
    )

    const envelope: RawRequestEnvelope = {
      op: "pty",
      ...(req.shell !== undefined ? { shell: req.shell } : {}),
      ...(req.cols !== undefined ? { cols: Math.trunc(req.cols) } : {}),
      ...(req.rows !== undefined ? { rows: Math.trunc(req.rows) } : {}),
      ...(req.cwd !== undefined ? { cwd: req.cwd } : {}),
      ...(req.term !== undefined ? { term: req.term } : {}),
      ...(req.uid !== undefined ? { uid: req.uid } : {}),
      ...(req.gid !== undefined ? { gid: req.gid } : {}),
      ...(req.env !== undefined ? { env: req.env } : {}),
    }

    const decoder = new FrameDecoder(this.maxFramePayloadBytes)

    let bufferedAfterResp: DecodedFrame[]
    try {
      bufferedAfterResp = await this.sendReqAndAwaitResp(
        socket,
        decoder,
        initialData,
        envelope,
        connectTimeoutMs,
      ).then((r) => r.trailingFrames)
    } catch (err: unknown) {
      safeDestroySocket(socket)
      throw err
    }

    return createBridgedPtyAttachment(socket, decoder, bufferedAfterResp)
  }

  private async unaryRpc(
    envelope: RawRequestEnvelope,
    timeoutMs: number,
  ): Promise<RawResponseEnvelope> {
    const startedAt = Date.now()
    const { socket, initialData } = await connectTransport(
      this.transport,
      timeoutMs,
    )
    const remaining = Math.max(1, timeoutMs - (Date.now() - startedAt))
    const decoder = new FrameDecoder(this.maxFramePayloadBytes)

    try {
      const { response } = await this.sendReqAndAwaitResp(
        socket,
        decoder,
        initialData,
        envelope,
        remaining,
      )
      return response
    } finally {
      safeDestroySocket(socket)
    }
  }

  private sendReqAndAwaitResp(
    socket: net.Socket,
    decoder: FrameDecoder,
    initialData: Buffer,
    envelope: RawRequestEnvelope,
    timeoutMs: number,
  ): Promise<{
    response: RawResponseEnvelope
    trailingFrames: DecodedFrame[]
  }> {
    return new Promise((resolve, reject) => {
      let settled = false

      const timer = setTimeout(() => {
        fail(
          new VmAgentTimeoutError(
            `vm-agent ${envelope.op} RESP timed out after ${timeoutMs}ms`,
          ),
        )
      }, timeoutMs)

      const detach = (): void => {
        clearTimeout(timer)
        socket.off("data", onData)
        socket.off("error", onError)
        socket.off("close", onClose)
        socket.off("end", onEnd)
      }

      const fail = (err: Error): void => {
        if (settled) return
        settled = true
        detach()
        reject(err)
      }

      const succeed = (
        response: RawResponseEnvelope,
        trailingFrames: DecodedFrame[],
      ): void => {
        if (settled) return
        settled = true
        detach()
        resolve({ response, trailingFrames })
      }

      const onError = (err: Error): void => {
        fail(err)
      }

      const onEnd = (): void => {
        fail(
          new VmAgentProtocolError(
            "unexpected_eof",
            `vm-agent closed connection before ${envelope.op} RESP`,
          ),
        )
      }

      const onClose = (): void => {
        fail(
          new VmAgentProtocolError(
            "unexpected_close",
            `vm-agent closed connection before ${envelope.op} RESP`,
          ),
        )
      }

      const onData = (chunk: Buffer): void => {
        let frames: DecodedFrame[]
        try {
          frames = decoder.push(chunk)
        } catch (err: unknown) {
          fail(err instanceof Error ? err : new Error(String(err)))
          return
        }
        if (frames.length === 0) return
        try {
          const response = parseResponseFrame(frames[0]!)
          succeed(response, frames.slice(1))
        } catch (err: unknown) {
          fail(err instanceof Error ? err : new Error(String(err)))
        }
      }

      socket.on("data", onData)
      socket.on("error", onError)
      socket.on("end", onEnd)
      socket.on("close", onClose)

      try {
        socket.write(
          encodeJsonFrame(FrameType.REQ, envelope, this.maxFramePayloadBytes),
        )
      } catch (err: unknown) {
        fail(err instanceof Error ? err : new Error(String(err)))
        return
      }

      if (initialData.length > 0) {
        onData(initialData)
      }
    })
  }

  private async streamingCommandRpc(args: {
    envelope: RawRequestEnvelope
    stdinBuf?: Buffer
    closeStdin: boolean
    connectTimeoutMs: number
    rpcTimeoutMs: number
    maxOutputBytes: number
  }): Promise<VmAgentExecResult> {
    const startedAt = Date.now()
    const { socket, initialData } = await connectTransport(
      this.transport,
      args.connectTimeoutMs,
    )
    const decoder = new FrameDecoder(this.maxFramePayloadBytes)

    try {
      const respTimeout = Math.max(
        1,
        Math.min(
          args.connectTimeoutMs,
          args.rpcTimeoutMs - (Date.now() - startedAt),
        ),
      )
      const { response, trailingFrames } = await this.sendReqAndAwaitResp(
        socket,
        decoder,
        initialData,
        args.envelope,
        respTimeout,
      )
      const pid = response.pid ?? 0

      // Stream stdin frames + zero-length EOF when stdin is open.
      if (!args.closeStdin) {
        writeChunkedStdinAndEof(socket, args.stdinBuf ?? Buffer.alloc(0), true)
      }

      const remainingTimeout = Math.max(
        1,
        args.rpcTimeoutMs - (Date.now() - startedAt),
      )

      return await new Promise<VmAgentExecResult>((resolve, reject) => {
        let settled = false
        const stdoutChunks: Buffer[] = []
        const stderrChunks: Buffer[] = []
        let totalOutputBytes = 0
        let hostTruncated = false

        const timer = setTimeout(() => {
          fail(
            new VmAgentTimeoutError(
              `vm-agent ${args.envelope.op} timed out after ${args.rpcTimeoutMs}ms`,
            ),
          )
        }, remainingTimeout)

        const detach = (): void => {
          clearTimeout(timer)
          socket.off("data", onData)
          socket.off("error", onError)
          socket.off("close", onClose)
          socket.off("end", onEnd)
        }

        const fail = (err: Error): void => {
          if (settled) return
          settled = true
          detach()
          reject(err)
        }

        const finish = (exitPayload: RawExitPayload): void => {
          if (settled) return
          settled = true
          detach()
          resolve({
            stdout: Buffer.concat(stdoutChunks).toString("utf8"),
            stderr: Buffer.concat(stderrChunks).toString("utf8"),
            exitCode: exitPayload.code,
            ...(exitPayload.signal ? { signal: exitPayload.signal } : {}),
            timedOut: exitPayload.timed_out === true,
            truncated: exitPayload.truncated === true || hostTruncated,
            pid,
          })
        }

        const appendBounded = (target: Buffer[], payload: Buffer): void => {
          if (payload.length === 0) return
          const remaining = args.maxOutputBytes - totalOutputBytes
          if (remaining <= 0) {
            hostTruncated = true
            return
          }
          if (payload.length <= remaining) {
            target.push(payload)
            totalOutputBytes += payload.length
          } else {
            target.push(payload.subarray(0, remaining))
            totalOutputBytes += remaining
            hostTruncated = true
          }
        }

        const handleFrames = (frames: DecodedFrame[]): void => {
          for (const frame of frames) {
            if (settled) return
            switch (frame.type) {
              case FrameType.STDOUT:
                appendBounded(stdoutChunks, frame.payload)
                break
              case FrameType.STDERR:
                appendBounded(stderrChunks, frame.payload)
                break
              case FrameType.EXIT: {
                let exitPayload: RawExitPayload
                try {
                  exitPayload = parseJsonPayload<RawExitPayload>(
                    frame.payload,
                    "EXIT",
                  )
                } catch (err: unknown) {
                  fail(err instanceof Error ? err : new Error(String(err)))
                  return
                }
                if (
                  typeof exitPayload !== "object" ||
                  exitPayload === null ||
                  typeof exitPayload.code !== "number"
                ) {
                  fail(
                    new VmAgentProtocolError(
                      "invalid_exit",
                      "malformed vm-agent EXIT payload",
                    ),
                  )
                  return
                }
                finish(exitPayload)
                return
              }
              case FrameType.RESP: {
                try {
                  parseResponseFrame(frame)
                } catch (err: unknown) {
                  fail(err instanceof Error ? err : new Error(String(err)))
                  return
                }
                break
              }
              default:
                fail(
                  new VmAgentProtocolError(
                    "unexpected_frame",
                    `unexpected frame type 0x${frame.type.toString(16).padStart(2, "0")} during ${args.envelope.op}`,
                  ),
                )
                return
            }
          }
        }

        const onData = (chunk: Buffer): void => {
          let frames: DecodedFrame[]
          try {
            frames = decoder.push(chunk)
          } catch (err: unknown) {
            fail(err instanceof Error ? err : new Error(String(err)))
            return
          }
          handleFrames(frames)
        }

        const onError = (err: Error): void => {
          fail(err)
        }

        const onEnd = (): void => {
          fail(
            new VmAgentProtocolError(
              "unexpected_eof",
              `vm-agent closed connection before ${args.envelope.op} EXIT`,
            ),
          )
        }

        const onClose = (): void => {
          fail(
            new VmAgentProtocolError(
              "unexpected_close",
              `vm-agent closed connection before ${args.envelope.op} EXIT`,
            ),
          )
        }

        socket.on("data", onData)
        socket.on("error", onError)
        socket.on("end", onEnd)
        socket.on("close", onClose)

        if (trailingFrames.length > 0) {
          handleFrames(trailingFrames)
        }
      })
    } finally {
      safeDestroySocket(socket)
    }
  }
}

export interface BridgedPtyOptions {
  /** Readable/writable highWaterMark for the bridged Duplex stream. */
  highWaterMarkBytes?: number
  /** Hard cap on queued outgoing bytes on the underlying vsock socket. */
  maxSocketWriteBufferBytes?: number
}

export function createBridgedPtyAttachment(
  socket: net.Socket,
  decoder: FrameDecoder,
  trailingFrames: DecodedFrame[],
  options: BridgedPtyOptions = {},
): PtyAttachment {
  const highWaterMarkBytes =
    options.highWaterMarkBytes ?? PTY_BRIDGE_HIGH_WATER_MARK_BYTES
  const maxSocketWriteBufferBytes =
    options.maxSocketWriteBufferBytes ?? MAX_PTY_SOCKET_WRITE_BUFFER_BYTES

  let closed = false
  let eofPushed = false
  let writeLineBuf = ""
  let pendingWriteCallback: ((error?: Error | null) => void) | null = null
  const utf8Decoder = new StringDecoder("utf8")

  const isSocketWriteBufferExceeded = (): boolean =>
    socket.writableLength > maxSocketWriteBufferBytes

  const onSocketDrain = (): void => {
    settlePendingWrite()
  }

  const settlePendingWrite = (err?: Error | null): void => {
    socket.off("drain", onSocketDrain)
    const cb = pendingWriteCallback
    if (!cb) return
    pendingWriteCallback = null
    cb(err)
  }

  const sendInputBytes = (data: string): boolean => {
    if (closed || socket.destroyed || isSocketWriteBufferExceeded()) {
      return false
    }
    const buf = Buffer.from(data, "utf8")
    if (buf.length === 0) return true
    let ok = true
    for (
      let offset = 0;
      offset < buf.length;
      offset += VM_AGENT_STREAM_CHUNK_SIZE
    ) {
      if (closed || socket.destroyed || isSocketWriteBufferExceeded()) {
        return false
      }
      const end = Math.min(offset + VM_AGENT_STREAM_CHUNK_SIZE, buf.length)
      if (
        !socket.write(encodeFrame(FrameType.STDIN, buf.subarray(offset, end)))
      ) {
        ok = false
      }
    }
    return ok
  }

  const sendResize = (cols: number, rows: number): boolean => {
    if (closed || socket.destroyed || isSocketWriteBufferExceeded()) {
      return false
    }
    return socket.write(
      encodeJsonFrame(FrameType.RESIZE, {
        cols: Math.trunc(cols),
        rows: Math.trunc(rows),
      }),
    )
  }

  const pushEof = (): void => {
    if (eofPushed || stream.destroyed) return
    eofPushed = true
    const tail = utf8Decoder.end()
    if (tail.length > 0) {
      stream.push(`${JSON.stringify({ type: "output", data: tail })}\n`)
    }
    stream.push(null)
    if (!stream.writableEnded && !stream.destroyed) {
      stream.end()
    }
  }

  const detachSocketListeners = (): void => {
    socket.off("data", onSocketData)
    socket.off("end", onSocketEnd)
    socket.off("close", onSocketClose)
    socket.off("error", onSocketError)
    socket.off("drain", onSocketDrain)
  }

  const stream = new Duplex({
    readableHighWaterMark: highWaterMarkBytes,
    writableHighWaterMark: highWaterMarkBytes,
    read(): void {
      if (
        !closed &&
        !socket.destroyed &&
        typeof socket.isPaused === "function" &&
        socket.isPaused()
      ) {
        socket.resume()
      }
    },
    write(
      chunk: Buffer | string,
      _encoding: BufferEncoding,
      callback: (error?: Error | null) => void,
    ): void {
      if (closed || socket.destroyed) {
        callback()
        return
      }
      const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : chunk
      writeLineBuf += text
      if (
        Buffer.byteLength(writeLineBuf, "utf8") > MAX_PTY_CONTROL_LINE_BYTES
      ) {
        writeLineBuf = ""
        callback(
          new VmAgentProtocolError(
            "pty_line_too_large",
            "PTY control line exceeded maximum size",
          ),
        )
        return
      }

      let backpressured = false
      let nlIdx = writeLineBuf.indexOf("\n")
      while (nlIdx !== -1) {
        const line = writeLineBuf.slice(0, nlIdx).trim()
        writeLineBuf = writeLineBuf.slice(nlIdx + 1)
        if (line) {
          try {
            const parsed = JSON.parse(line) as {
              type?: unknown
              data?: unknown
              cols?: unknown
              rows?: unknown
            }
            if (parsed.type === "input" && typeof parsed.data === "string") {
              if (!sendInputBytes(parsed.data)) {
                backpressured = true
              }
            } else if (
              parsed.type === "resize" &&
              typeof parsed.cols === "number" &&
              typeof parsed.rows === "number" &&
              Number.isFinite(parsed.cols) &&
              Number.isFinite(parsed.rows)
            ) {
              if (!sendResize(parsed.cols, parsed.rows)) {
                backpressured = true
              }
            }
          } catch {
            // Ignore malformed client control lines (matching ptyserver.go).
          }
        }
        if (closed || socket.destroyed) {
          callback()
          return
        }
        if (isSocketWriteBufferExceeded()) {
          closed = true
          detachSocketListeners()
          safeDestroySocket(socket)
          callback(
            new VmAgentProtocolError(
              "pty_write_buffer_overflow",
              "PTY socket write buffer exceeded maximum size",
            ),
          )
          return
        }
        nlIdx = writeLineBuf.indexOf("\n")
      }

      if (closed || socket.destroyed) {
        callback()
        return
      }

      if (backpressured && !socket.writableEnded) {
        pendingWriteCallback = callback
        socket.once("drain", onSocketDrain)
        return
      }

      callback()
    },
    destroy(err, callback): void {
      closed = true
      detachSocketListeners()
      safeDestroySocket(socket)
      settlePendingWrite(err)
      callback(err)
    },
  })

  // Guard against uncaught 'error' events before callers attach listeners or
  // after close() tears down the stream (exact parity with DockerBackend).
  const onStreamErrorGuard = (): void => {
    if (closed) {
      safeDestroySocket(socket)
    }
  }
  stream.on("error", onStreamErrorGuard)

  const handleFrames = (frames: DecodedFrame[]): void => {
    for (const frame of frames) {
      if (closed || stream.destroyed) return
      switch (frame.type) {
        case FrameType.STDOUT: {
          const text = utf8Decoder.write(frame.payload)
          if (text.length > 0) {
            const keepReading = stream.push(
              `${JSON.stringify({ type: "output", data: text })}\n`,
            )
            if (!keepReading && !socket.destroyed) {
              socket.pause()
            }
          }
          break
        }
        case FrameType.EXIT: {
          const tail = utf8Decoder.end()
          if (tail.length > 0) {
            stream.push(`${JSON.stringify({ type: "output", data: tail })}\n`)
          }
          let code = 0
          try {
            const parsed = parseJsonPayload<RawExitPayload>(
              frame.payload,
              "EXIT",
            )
            if (typeof parsed.code === "number") {
              code = parsed.code
            }
          } catch {
            code = 1
          }
          stream.push(`${JSON.stringify({ type: "exit", code })}\n`)
          eofPushed = true
          stream.push(null)
          closed = true
          detachSocketListeners()
          safeDestroySocket(socket)
          settlePendingWrite()
          if (!stream.writableEnded && !stream.destroyed) {
            stream.end()
          }
          return
        }
        default: {
          // Unexpected frame on PTY stream; terminate cleanly.
          const protocolErr = new VmAgentProtocolError(
            "unexpected_frame",
            `unexpected PTY frame type 0x${frame.type.toString(16).padStart(2, "0")}`,
          )
          closed = true
          detachSocketListeners()
          safeDestroySocket(socket)
          settlePendingWrite(protocolErr)
          if (!stream.destroyed) {
            stream.destroy(protocolErr)
          }
          return
        }
      }
    }
  }

  const onSocketData = (chunk: Buffer): void => {
    if (closed) return
    let frames: DecodedFrame[]
    try {
      frames = decoder.push(chunk)
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err))
      closed = true
      detachSocketListeners()
      safeDestroySocket(socket)
      settlePendingWrite(error)
      if (!stream.destroyed) {
        stream.destroy(error)
      }
      return
    }
    handleFrames(frames)
  }

  const onSocketEnd = (): void => {
    if (closed) return
    pushEof()
  }

  const onSocketClose = (): void => {
    if (closed) return
    closed = true
    detachSocketListeners()
    settlePendingWrite()
    pushEof()
    if (!stream.destroyed) {
      stream.destroy()
    }
  }

  const onSocketError = (err: Error): void => {
    if (closed) return
    closed = true
    detachSocketListeners()
    safeDestroySocket(socket)
    settlePendingWrite(err)
    if (!stream.destroyed) {
      stream.destroy(err)
    }
  }

  socket.on("data", onSocketData)
  socket.on("end", onSocketEnd)
  socket.on("close", onSocketClose)
  socket.on("error", onSocketError)

  if (trailingFrames.length > 0) {
    handleFrames(trailingFrames)
  }

  return {
    stream,
    writeInput(data: string): boolean {
      return sendInputBytes(data)
    },
    resize(cols: number, rows: number): boolean {
      return sendResize(cols, rows)
    },
    close(): void {
      if (closed) return
      closed = true
      detachSocketListeners()
      safeDestroySocket(socket)
      settlePendingWrite()
      if (stream.listenerCount("error") === 0) {
        stream.on("error", onStreamErrorGuard)
      }
      if (!stream.destroyed) {
        stream.destroy()
      }
    },
  }
}
