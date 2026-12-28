// ==========================================
// Host-side `/home` snapshot via `docker cp <container>:/home -`.
//
// Captures every regular file under `/home` directly from the container's
// overlayfs via the Docker daemon WITHOUT executing any binary inside the
// untrusted container. This completely eliminates container-resident binary
// tampering (e.g., replacing `/entrypoint` to forge snapshot JSON).
//
// Format parity with `apps/entrypoint/submission/submission.go`:
//   - Returns `Record<string, string>` mapping relative slash-separated paths
//     under `/home` (e.g. `"result.txt"`, `"sub/file.txt"`) to UTF-8 strings.
//   - Skips symlinks, directories, FIFOs, sockets, and device nodes.
//   - Resolves intra-`/home` hard links safely (skipping any link escaping
//     `/home`), matching `filepath.Walk` where hard-linked files appear as
//     regular files.
//   - Enforces a strict 1 MiB cap on BOTH cumulative raw file bytes AND the
//     final serialized JSON payload, plus tar-stream/entry caps against DoS.
//   - Treats a missing `/home` directory (e.g. learner ran `rm -rf /home`) as
//     an empty `{}` snapshot, matching Go's `os.IsNotExist` handling.
// ==========================================

import { spawn } from "node:child_process"

import { createLogger } from "@easyshell/logger"

import { isSafeContainerName } from "../docker/cli"
import { describeError, type ErrorDetails } from "./error-details"

const log = createLogger("runner:home-snapshot")

/** Default cap on raw file bytes and serialized JSON size (1 MiB). */
export const DEFAULT_MAX_SNAPSHOT_BYTES = 1024 * 1024
/** Upper bound on total streamed tar bytes to defeat empty-file / symlink tar-bombs. */
export const DEFAULT_MAX_TAR_STREAM_BYTES = 8 * 1024 * 1024
/** Upper bound on total tar entries processed in one snapshot. */
export const DEFAULT_MAX_SNAPSHOT_ENTRIES = 4096
/** Default timeout for `docker cp <container>:/home -`. */
export const DEFAULT_SNAPSHOT_TIMEOUT_MS = 15_000
/** Maximum size of a single PAX or GNU LongName/LongLink metadata payload. */
const MAX_METADATA_ENTRY_BYTES = 64 * 1024
/** Maximum stderr captured from `docker cp` for diagnostics. */
const MAX_STDERR_BYTES = 8 * 1024
const TAR_BLOCK_SIZE = 512

export type HomeSnapshotResult =
  | { status: "ok"; fs: Record<string, string> }
  | { status: "too_large" }
  | { status: "timeout" }
  /** `message` can quote the learner's files. Log `details` instead. */
  | { status: "error"; message: string; details: ErrorDetails }

export class SnapshotTooLargeError extends Error {
  constructor(message = "filesystem snapshot exceeds maximum size") {
    super(message)
    this.name = "SnapshotTooLargeError"
  }
}

export class SnapshotTarError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SnapshotTarError"
  }
}

interface ParsedTarHeader {
  name: string
  size: number
  typeflag: string
  linkname: string
}

interface PendingOverrides {
  path?: string
  linkpath?: string
  size?: number
}

function isZeroBlock(block: Buffer): boolean {
  for (let i = 0; i < TAR_BLOCK_SIZE; i++) {
    if (block[i] !== 0) return false
  }
  return true
}

function readCString(buf: Buffer, start: number, length: number): string {
  const end = start + length
  let nul = start
  while (nul < end && buf[nul] !== 0) nul++
  return buf.toString("utf8", start, nul)
}

function parseOctalOrBase256(
  buf: Buffer,
  start: number,
  length: number,
): number {
  const first = buf[start]!
  if ((first & 0x80) !== 0) {
    // GNU base-256 big-endian encoding; reject negative numbers (bit 6 set).
    if ((first & 0x40) !== 0) {
      throw new SnapshotTarError("negative tar entry size")
    }
    let value = first & 0x7f
    for (let i = 1; i < length; i++) {
      value = value * 256 + buf[start + i]!
      if (!Number.isSafeInteger(value)) {
        throw new SnapshotTooLargeError("tar entry size exceeds safe integer")
      }
    }
    return value
  }
  const raw = readCString(buf, start, length).trim()
  if (raw.length === 0) return 0
  if (!/^[0-7]+$/.test(raw)) {
    throw new SnapshotTarError(`invalid octal field "${raw}"`)
  }
  const parsed = Number.parseInt(raw, 8)
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new SnapshotTarError(`invalid octal size "${raw}"`)
  }
  return parsed
}

function verifyHeaderChecksum(block: Buffer): boolean {
  const rawChecksum = readCString(block, 148, 8).trim()
  if (!/^[0-7]+$/.test(rawChecksum)) return false
  const expected = Number.parseInt(rawChecksum, 8)
  let unsignedSum = 0
  let signedSum = 0
  for (let i = 0; i < TAR_BLOCK_SIZE; i++) {
    const byte = i >= 148 && i < 156 ? 0x20 : block[i]!
    unsignedSum += byte
    signedSum += byte < 128 ? byte : byte - 256
  }
  return expected === unsignedSum || expected === signedSum
}

function parseTarHeader(block: Buffer): ParsedTarHeader {
  if (!verifyHeaderChecksum(block)) {
    throw new SnapshotTarError("invalid tar header checksum")
  }
  const nameField = readCString(block, 0, 100)
  const magic = readCString(block, 257, 6)
  const prefixField = magic.startsWith("ustar")
    ? readCString(block, 345, 155)
    : ""
  const name = prefixField ? `${prefixField}/${nameField}` : nameField
  const size = parseOctalOrBase256(block, 124, 12)
  const typeflag = String.fromCharCode(block[156]!)
  const linkname = readCString(block, 157, 100)
  return { name, size, typeflag, linkname }
}

/**
 * Parses PAX extended header records (`<byte-len> <key>=<value>\n`) using
 * raw byte offsets so multi-byte UTF-8 paths are decoded accurately.
 */
function parsePaxRecords(data: Buffer): PendingOverrides {
  const overrides: PendingOverrides = {}
  let offset = 0
  while (offset < data.length) {
    const spaceIdx = data.indexOf(0x20, offset)
    if (spaceIdx === -1) break
    const lenStr = data.toString("ascii", offset, spaceIdx)
    if (!/^\d+$/.test(lenStr)) break
    const recordLen = Number.parseInt(lenStr, 10)
    if (
      recordLen <= spaceIdx - offset + 1 ||
      offset + recordLen > data.length
    ) {
      break
    }
    const recordEnd =
      data[offset + recordLen - 1] === 0x0a
        ? offset + recordLen - 1
        : offset + recordLen
    const eqIdx = data.indexOf(0x3d, spaceIdx + 1)
    if (eqIdx !== -1 && eqIdx < recordEnd) {
      const key = data.toString("utf8", spaceIdx + 1, eqIdx)
      const val = data.toString("utf8", eqIdx + 1, recordEnd)
      if (key === "path") {
        overrides.path = val
      } else if (key === "linkpath") {
        overrides.linkpath = val
      } else if (key === "size" && /^\d+$/.test(val)) {
        const parsed = Number.parseInt(val, 10)
        if (!Number.isSafeInteger(parsed)) {
          throw new SnapshotTooLargeError("PAX size exceeds safe integer")
        }
        overrides.size = parsed
      }
    }
    offset += recordLen
  }
  return overrides
}

/**
 * Normalizes a tar path from `docker cp <container>:/home -` into a relative
 * key matching `apps/entrypoint/submission/submission.go` (`filepath.ToSlash(rel)`).
 * Returns `null` for the `/home` root itself, non-`/home` paths, or traversal attempts.
 */
export function normalizeHomeTarPath(rawPath: string): string | null {
  if (!rawPath || rawPath.includes("\0")) return null
  let normalized = rawPath.replace(/\\/g, "/")
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2)
  }
  while (normalized.startsWith("/")) {
    normalized = normalized.slice(1)
  }
  if (normalized === "home" || normalized === "home/") return null
  if (!normalized.startsWith("home/")) return null
  const rel = normalized.slice("home/".length)
  if (!rel || rel.endsWith("/")) return null
  const segments = rel.split("/")
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") return null
  }
  return rel
}

export interface TarHomeSnapshotParserOptions {
  maxBytes?: number
  maxStreamBytes?: number
  maxEntries?: number
}

/**
 * Incremental streaming parser for `docker cp <container>:/home -` tar archives.
 * Throws `SnapshotTooLargeError` immediately if any size or entry cap is exceeded
 * so callers can SIGKILL `docker cp` without buffering oversized payloads.
 */
export class TarHomeSnapshotParser {
  private readonly maxBytes: number
  private readonly maxStreamBytes: number
  private readonly maxEntries: number

  private readonly files = new Map<string, string>()
  private totalRawBytes = 0
  private totalStreamBytes = 0
  private entryCount = 0
  private eofReached = false

  private state: "header" | "body" | "padding" = "header"
  private headerChunks: Buffer[] = []
  private headerLen = 0

  private currentAction:
    "file" | "pax" | "pax_global" | "gnu_longname" | "gnu_longlink" | "skip" =
    "skip"
  private currentRelPath: string | null = null
  private bodyRemaining = 0
  private paddingRemaining = 0
  private bodyChunks: Buffer[] = []

  private globalOverrides: PendingOverrides = {}
  private nextOverrides: PendingOverrides = {}

  constructor(opts: TarHomeSnapshotParserOptions = {}) {
    this.maxBytes = opts.maxBytes ?? DEFAULT_MAX_SNAPSHOT_BYTES
    this.maxStreamBytes = opts.maxStreamBytes ?? DEFAULT_MAX_TAR_STREAM_BYTES
    this.maxEntries = opts.maxEntries ?? DEFAULT_MAX_SNAPSHOT_ENTRIES
  }

  write(chunk: Buffer): void {
    if (chunk.length === 0) return
    this.totalStreamBytes += chunk.length
    if (this.totalStreamBytes > this.maxStreamBytes) {
      throw new SnapshotTooLargeError("tar stream exceeds maximum size")
    }
    if (this.eofReached) return

    let offset = 0
    while (offset < chunk.length && !this.eofReached) {
      if (this.state === "header") {
        const needed = TAR_BLOCK_SIZE - this.headerLen
        const take = Math.min(needed, chunk.length - offset)
        this.headerChunks.push(chunk.subarray(offset, offset + take))
        this.headerLen += take
        offset += take

        if (this.headerLen === TAR_BLOCK_SIZE) {
          const block =
            this.headerChunks.length === 1
              ? this.headerChunks[0]!
              : Buffer.concat(this.headerChunks, TAR_BLOCK_SIZE)
          this.headerChunks = []
          this.headerLen = 0
          this.handleHeader(block)
        }
      } else if (this.state === "body") {
        const take = Math.min(this.bodyRemaining, chunk.length - offset)
        if (this.currentAction !== "skip") {
          this.bodyChunks.push(chunk.subarray(offset, offset + take))
        }
        this.bodyRemaining -= take
        offset += take

        if (this.bodyRemaining === 0) {
          this.finishBody()
          this.state = this.paddingRemaining > 0 ? "padding" : "header"
        }
      } else {
        const take = Math.min(this.paddingRemaining, chunk.length - offset)
        this.paddingRemaining -= take
        offset += take
        if (this.paddingRemaining === 0) {
          this.state = "header"
        }
      }
    }
  }

  finalize(): Record<string, string> {
    if (!this.eofReached && (this.state !== "header" || this.headerLen !== 0)) {
      throw new SnapshotTarError("truncated tar archive")
    }

    const out: Record<string, string> = {}
    for (const [key, value] of this.files.entries()) {
      Object.defineProperty(out, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      })
    }

    const encodedBytes = Buffer.byteLength(JSON.stringify(out), "utf8")
    if (this.maxBytes > 0 && encodedBytes > this.maxBytes) {
      throw new SnapshotTooLargeError(
        "serialized snapshot JSON exceeds maximum size",
      )
    }
    return out
  }

  private handleHeader(block: Buffer): void {
    if (isZeroBlock(block)) {
      this.eofReached = true
      return
    }

    this.entryCount++
    if (this.entryCount > this.maxEntries) {
      throw new SnapshotTooLargeError(
        "snapshot exceeds maximum file entry count",
      )
    }

    const header = parseTarHeader(block)
    const isMeta =
      header.typeflag === "x" ||
      header.typeflag === "g" ||
      header.typeflag === "L" ||
      header.typeflag === "K"

    if (isMeta) {
      if (header.size > MAX_METADATA_ENTRY_BYTES) {
        throw new SnapshotTooLargeError("tar metadata header exceeds limit")
      }
      this.currentAction =
        header.typeflag === "x"
          ? "pax"
          : header.typeflag === "g"
            ? "pax_global"
            : header.typeflag === "L"
              ? "gnu_longname"
              : "gnu_longlink"
      this.currentRelPath = null
      this.beginBody(header.size)
      return
    }

    const effectivePath =
      this.nextOverrides.path ?? this.globalOverrides.path ?? header.name
    const effectiveLink =
      this.nextOverrides.linkpath ??
      this.globalOverrides.linkpath ??
      header.linkname
    const effectiveSize =
      this.nextOverrides.size ?? this.globalOverrides.size ?? header.size
    this.nextOverrides = {}

    const isRegularFile = header.typeflag === "0" || header.typeflag === "\0"
    const isHardLink = header.typeflag === "1"

    if (isRegularFile) {
      const rel = normalizeHomeTarPath(effectivePath)
      if (!rel) {
        this.currentAction = "skip"
        this.currentRelPath = null
        this.beginBody(effectiveSize)
        return
      }
      if (
        this.maxBytes > 0 &&
        effectiveSize > this.maxBytes - this.totalRawBytes
      ) {
        throw new SnapshotTooLargeError()
      }
      this.currentAction = "file"
      this.currentRelPath = rel
      this.beginBody(effectiveSize)
      return
    }

    if (isHardLink) {
      const rel = normalizeHomeTarPath(effectivePath)
      const targetRel = normalizeHomeTarPath(effectiveLink)
      if (rel && targetRel && this.files.has(targetRel)) {
        const content = this.files.get(targetRel)!
        const contentBytes = Buffer.byteLength(content, "utf8")
        if (
          this.maxBytes > 0 &&
          contentBytes > this.maxBytes - this.totalRawBytes
        ) {
          throw new SnapshotTooLargeError()
        }
        this.totalRawBytes += contentBytes
        this.files.set(rel, content)
      }
      this.currentAction = "skip"
      this.currentRelPath = null
      this.beginBody(effectiveSize)
      return
    }

    // Symlinks ('2'), directories ('5'), FIFOs ('6'), devices ('3','4'), etc.
    this.currentAction = "skip"
    this.currentRelPath = null
    this.beginBody(effectiveSize)
  }

  private beginBody(size: number): void {
    this.bodyChunks = []
    this.bodyRemaining = size
    const rem = size % TAR_BLOCK_SIZE
    this.paddingRemaining = rem === 0 ? 0 : TAR_BLOCK_SIZE - rem
    if (size === 0) {
      this.finishBody()
      this.state = "header"
    } else {
      this.state = "body"
    }
  }

  private finishBody(): void {
    const data =
      this.bodyChunks.length === 0
        ? Buffer.alloc(0)
        : this.bodyChunks.length === 1
          ? this.bodyChunks[0]!
          : Buffer.concat(this.bodyChunks)
    this.bodyChunks = []

    switch (this.currentAction) {
      case "file": {
        if (this.currentRelPath) {
          this.totalRawBytes += data.length
          if (this.maxBytes > 0 && this.totalRawBytes > this.maxBytes) {
            throw new SnapshotTooLargeError()
          }
          this.files.set(this.currentRelPath, data.toString("utf8"))
        }
        break
      }
      case "pax": {
        this.nextOverrides = {
          ...this.nextOverrides,
          ...parsePaxRecords(data),
        }
        break
      }
      case "pax_global": {
        this.globalOverrides = {
          ...this.globalOverrides,
          ...parsePaxRecords(data),
        }
        break
      }
      case "gnu_longname": {
        this.nextOverrides.path = readCString(data, 0, data.length)
        break
      }
      case "gnu_longlink": {
        this.nextOverrides.linkpath = readCString(data, 0, data.length)
        break
      }
      case "skip":
        break
    }
    this.currentAction = "skip"
    this.currentRelPath = null
  }
}

/**
 * Convenience helper for parsing a complete tar buffer in memory (used in tests).
 */
export function parseHomeTarBuffer(
  tarBuffer: Buffer,
  opts?: TarHomeSnapshotParserOptions,
): Record<string, string> {
  const parser = new TarHomeSnapshotParser(opts)
  parser.write(tarBuffer)
  return parser.finalize()
}

function isMissingHomeError(stderr: string): boolean {
  if (
    /no such container/i.test(stderr) &&
    !/could not find the file/i.test(stderr)
  ) {
    return false
  }
  return /could not find the file|no such file or directory/i.test(stderr)
}

export interface SnapshotContainerHomeOptions {
  timeoutMs?: number
  maxBytes?: number
  maxStreamBytes?: number
  maxEntries?: number
}

/**
 * Snapshots `/home` from a container strictly from the host/runner side using
 * `docker cp <container>:/home -` (argv-only, zero code execution inside the
 * container).
 */
export async function snapshotContainerHome(
  containerName: string,
  opts: SnapshotContainerHomeOptions = {},
): Promise<HomeSnapshotResult> {
  if (!isSafeContainerName(containerName)) {
    return {
      status: "error",
      message: "invalid container name",
      details: { error_type: "invalid_container_name" },
    }
  }

  const timeoutMs = opts.timeoutMs ?? DEFAULT_SNAPSHOT_TIMEOUT_MS
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_SNAPSHOT_BYTES
  const maxStreamBytes = opts.maxStreamBytes ?? DEFAULT_MAX_TAR_STREAM_BYTES
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_SNAPSHOT_ENTRIES

  log.debug({ container_name: containerName }, "home-snapshot.start")

  return new Promise<HomeSnapshotResult>((resolve) => {
    const child = spawn("docker", ["cp", `${containerName}:/home`, "-"], {
      stdio: ["ignore", "pipe", "pipe"],
    })
    const parser = new TarHomeSnapshotParser({
      maxBytes,
      maxStreamBytes,
      maxEntries,
    })

    let settled = false
    let timedOut = false
    let tooLarge = false
    let parseError: Error | null = null
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0

    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill("SIGKILL")
      } catch {
        // Ignore kill race.
      }
    }, timeoutMs)

    const settle = (result: HomeSnapshotResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    child.stdout.on("data", (chunk: Buffer) => {
      if (tooLarge || timedOut || parseError !== null) return
      try {
        parser.write(chunk)
      } catch (err: unknown) {
        if (err instanceof SnapshotTooLargeError) {
          tooLarge = true
        } else {
          parseError = err instanceof Error ? err : new Error(String(err))
        }
        try {
          child.kill("SIGKILL")
        } catch {
          // Ignore kill race.
        }
      }
    })

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrBytes >= MAX_STDERR_BYTES) return
      const remaining = MAX_STDERR_BYTES - stderrBytes
      const slice =
        chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stderrChunks.push(slice)
      stderrBytes += slice.length
    })

    child.on("error", (err) => {
      settle({
        status: "error",
        message: `docker cp spawn failed: ${err.message}`,
        details: describeError(err),
      })
    })

    child.on("close", (code, signal) => {
      if (tooLarge) {
        settle({ status: "too_large" })
        return
      }
      if (timedOut) {
        settle({ status: "timeout" })
        return
      }
      if (parseError !== null) {
        settle({
          status: "error",
          message: `failed to parse fs snapshot tar: ${parseError.message}`,
          details: describeError(parseError),
        })
        return
      }
      if (code !== 0) {
        const stderr = Buffer.concat(stderrChunks).toString("utf8").trim()
        if (isMissingHomeError(stderr)) {
          settle({ status: "ok", fs: {} })
          return
        }
        const detail =
          stderr ||
          (signal ? `killed by ${signal}` : `exit ${code ?? "unknown"}`)
        settle({
          status: "error",
          message: `docker cp failed: ${detail.slice(0, 500)}`,
          details: {
            error_type: "docker_cp_failed",
            ...(code !== null ? { exit_code: code } : {}),
            ...(signal !== null ? { signal } : {}),
            stderr_length: stderr.length,
          },
        })
        return
      }
      try {
        const fsMap = parser.finalize()
        settle({ status: "ok", fs: fsMap })
      } catch (err: unknown) {
        if (err instanceof SnapshotTooLargeError) {
          settle({ status: "too_large" })
          return
        }
        settle({
          status: "error",
          message: `failed to finalize fs snapshot: ${
            err instanceof Error ? err.message : String(err)
          }`,
          details: describeError(err),
        })
      }
    })
  })
}
