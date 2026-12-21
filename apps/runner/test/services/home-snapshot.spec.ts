import { EventEmitter } from "node:events"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { spawnMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
}))

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
  execFile: vi.fn(),
}))

vi.mock("../../src/env", () => ({
  env: {
    RUNNER_ID: "test-runner-id",
    RUNNER_TOKEN: "test-runner-token",
    RUNNER_NAME: "test-runner",
    RUNNER_PUBLIC_URL: "http://test-runner:4200",
    COORDINATOR_URL: "http://test-coordinator:4100",
    RUNNER_DB_PATH: ":memory:",
    WORKING_DIR: "/tmp/easyshell-test",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 64,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

const {
  normalizeHomeTarPath,
  parseHomeTarBuffer,
  snapshotContainerHome,
  SnapshotTarError,
  SnapshotTooLargeError,
  TarHomeSnapshotParser,
} = await import("../../src/services/home-snapshot")

// ─── Minimal POSIX USTAR / PAX tar builder for deterministic unit tests ──────

interface TarEntrySpec {
  name: string
  typeflag?: string
  content?: Buffer | string
  linkname?: string
  prefix?: string
  sizeOverride?: number
  base256Size?: boolean
  badChecksum?: boolean
}

function buildTarEntry(spec: TarEntrySpec): Buffer {
  const header = Buffer.alloc(512, 0)
  const contentBuf =
    spec.content === undefined
      ? Buffer.alloc(0)
      : typeof spec.content === "string"
        ? Buffer.from(spec.content, "utf8")
        : spec.content
  const size = spec.sizeOverride ?? contentBuf.length
  const typeflag = spec.typeflag ?? "0"

  header.write(spec.name.slice(0, 100), 0, "utf8")
  header.write("0000644\0", 100, "ascii")
  header.write("0000000\0", 108, "ascii")
  header.write("0000000\0", 116, "ascii")

  if (spec.base256Size) {
    header[124] = 0x80
    let rem = size
    for (let i = 135; i >= 125; i--) {
      header[i] = rem & 0xff
      rem = Math.floor(rem / 256)
    }
  } else {
    header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "ascii")
  }

  header.write("00000000000\0", 136, "ascii")
  header.fill(0x20, 148, 156)
  header.write(typeflag, 156, 1, "ascii")
  if (spec.linkname) {
    header.write(spec.linkname.slice(0, 100), 157, "utf8")
  }
  header.write("ustar\0", 257, "ascii")
  header.write("00", 263, "ascii")
  if (spec.prefix) {
    header.write(spec.prefix.slice(0, 155), 345, "utf8")
  }

  let checksum = 0
  for (let i = 0; i < 512; i++) checksum += header[i]!
  if (spec.badChecksum) checksum += 7
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, "ascii")

  if (contentBuf.length === 0) return header
  const padLen = (512 - (contentBuf.length % 512)) % 512
  return Buffer.concat([header, contentBuf, Buffer.alloc(padLen, 0)])
}

function buildPaxRecord(key: string, value: string): Buffer {
  const body = ` ${key}=${value}\n`
  const bodyBytes = Buffer.byteLength(body, "utf8")
  let len = bodyBytes + String(bodyBytes).length
  while (String(len).length + bodyBytes !== len) {
    len = String(len).length + bodyBytes
  }
  return Buffer.from(`${len}${body}`, "utf8")
}

function buildTarArchive(entries: TarEntrySpec[]): Buffer {
  return Buffer.concat([
    ...entries.map(buildTarEntry),
    Buffer.alloc(1024, 0), // EOF two zero blocks
  ])
}

type FakeChild = EventEmitter & {
  stdout: EventEmitter
  stderr: EventEmitter
  kill: ReturnType<typeof vi.fn>
}

function makeFakeChild(): FakeChild {
  const child = new EventEmitter() as FakeChild
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = vi.fn()
  return child
}

describe("services/home-snapshot", () => {
  beforeEach(() => {
    spawnMock.mockReset()
  })

  describe("normalizeHomeTarPath", () => {
    it("normalizes relative /home paths to match submission.go keys", () => {
      expect(normalizeHomeTarPath("home/result.txt")).toBe("result.txt")
      expect(normalizeHomeTarPath("./home/sub/file.txt")).toBe("sub/file.txt")
      expect(normalizeHomeTarPath("/home/a/b/c")).toBe("a/b/c")
    })

    it("rejects root dir, non-/home paths, traversal, and NUL bytes", () => {
      expect(normalizeHomeTarPath("home")).toBeNull()
      expect(normalizeHomeTarPath("home/")).toBeNull()
      expect(normalizeHomeTarPath("etc/passwd")).toBeNull()
      expect(normalizeHomeTarPath("home/../etc/passwd")).toBeNull()
      expect(normalizeHomeTarPath("home/sub/../../etc/shadow")).toBeNull()
      expect(normalizeHomeTarPath("home/./file.txt")).toBeNull()
      expect(normalizeHomeTarPath("home/sub/")).toBeNull()
      expect(normalizeHomeTarPath("home/bad\0name")).toBeNull()
      expect(normalizeHomeTarPath("")).toBeNull()
    })
  })

  describe("TarHomeSnapshotParser / parseHomeTarBuffer", () => {
    it("extracts regular files (nested, empty, UTF-8) and skips symlinks, dirs, FIFOs, and devices", () => {
      const tar = buildTarArchive([
        { name: "home/", typeflag: "5" },
        { name: "home/result.txt", typeflag: "0", content: "42\n" },
        { name: "home/empty.txt", typeflag: "\0", content: "" },
        { name: "home/sub/", typeflag: "5" },
        { name: "home/sub/café.txt", typeflag: "0", content: "héllo 🚀\n" },
        { name: "home/evil-link", typeflag: "2", linkname: "/etc/passwd" },
        { name: "home/pipe", typeflag: "6" },
        { name: "home/devnull", typeflag: "3" },
        { name: "home/blk", typeflag: "4" },
      ])

      const fsMap = parseHomeTarBuffer(tar)
      expect(fsMap).toEqual({
        "result.txt": "42\n",
        "empty.txt": "",
        "sub/café.txt": "héllo 🚀\n",
      })
    })

    it("strips NUL bytes from binary files (e.g. gzip present.tar.gz) while preserving the file key and text files", () => {
      const gzipBinary = Buffer.from([
        0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0xff, 0x4b, 0xcb,
        0xcf, 0x07, 0x00, 0x21, 0x65, 0x73, 0x8c, 0x03, 0x00, 0x00, 0x00,
      ])
      const allNulBinary = Buffer.alloc(16, 0x00)
      const tar = buildTarArchive([
        { name: "home/", typeflag: "5" },
        { name: "home/present.tar.gz", typeflag: "0", content: gzipBinary },
        {
          name: "home/present-link.tar.gz",
          typeflag: "1",
          linkname: "home/present.tar.gz",
        },
        { name: "home/zeros.bin", typeflag: "0", content: allNulBinary },
        { name: "home/note.txt", typeflag: "0", content: "Happy Birthday!\n" },
      ])

      const fsMap = parseHomeTarBuffer(tar)
      expect(Object.keys(fsMap)).toEqual([
        "present.tar.gz",
        "present-link.tar.gz",
        "zeros.bin",
        "note.txt",
      ])
      expect(fsMap["note.txt"]).toBe("Happy Birthday!\n")
      expect(fsMap["zeros.bin"]).toBe("")
      expect(fsMap["present.tar.gz"]).not.toContain("\u0000")
      expect(fsMap["present-link.tar.gz"]).toBe(fsMap["present.tar.gz"])

      const serialized = JSON.stringify(fsMap)
      expect(serialized).not.toContain("\\u0000")
      expect(serialized).not.toContain("\u0000")
    })

    it("skips a symlinked /home root without leaking host or container files", () => {
      const tar = buildTarArchive([
        { name: "home", typeflag: "2", linkname: "/etc" },
      ])
      expect(parseHomeTarBuffer(tar)).toEqual({})
    })

    it("resolves intra-/home hard links and skips hard links targeting outside /home", () => {
      const tar = buildTarArchive([
        { name: "home/", typeflag: "5" },
        { name: "home/a.txt", typeflag: "0", content: "shared" },
        { name: "home/b.txt", typeflag: "1", linkname: "home/a.txt" },
        { name: "home/escape.txt", typeflag: "1", linkname: "/etc/passwd" },
      ])

      expect(parseHomeTarBuffer(tar)).toEqual({
        "a.txt": "shared",
        "b.txt": "shared",
      })
    })

    it("handles PAX extended headers (long UTF-8 paths), GNU LongName, USTAR prefix, and base-256 sizes", () => {
      const longPath = `home/${"a".repeat(90)}/é-${"b".repeat(40)}.txt`
      const paxPayload = buildPaxRecord("path", longPath)
      const gnuLongName = `home/${"c".repeat(120)}.txt\0`

      const tar = buildTarArchive([
        { name: "PaxHeaders/long", typeflag: "x", content: paxPayload },
        { name: "home/truncated", typeflag: "0", content: "pax-ok" },
        { name: "././@LongLink", typeflag: "L", content: gnuLongName },
        { name: "home/truncated2", typeflag: "0", content: "gnu-ok" },
        {
          name: "leaf.txt",
          prefix: "home/deep/prefix",
          typeflag: "0",
          content: "ustar-ok",
          base256Size: true,
        },
      ])

      expect(parseHomeTarBuffer(tar)).toEqual({
        [longPath.slice("home/".length)]: "pax-ok",
        [`${"c".repeat(120)}.txt`]: "gnu-ok",
        "deep/prefix/leaf.txt": "ustar-ok",
      })
    })

    it("stores __proto__ filenames safely without polluting Object.prototype", () => {
      const tar = buildTarArchive([
        { name: "home/__proto__", typeflag: "0", content: "harmless" },
      ])
      const fsMap = parseHomeTarBuffer(tar)
      expect(Object.prototype.hasOwnProperty.call(fsMap, "__proto__")).toBe(
        true,
      )
      expect(Object.getOwnPropertyDescriptor(fsMap, "__proto__")?.value).toBe(
        "harmless",
      )
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    })

    it("handles arbitrary small stream chunk boundaries cleanly", () => {
      const tar = buildTarArchive([
        { name: "home/chunked.txt", typeflag: "0", content: "hello chunks!" },
      ])
      const parser = new TarHomeSnapshotParser()
      for (let i = 0; i < tar.length; i += 7) {
        parser.write(tar.subarray(i, Math.min(tar.length, i + 7)))
      }
      expect(parser.finalize()).toEqual({ "chunked.txt": "hello chunks!" })
    })

    it("enforces raw byte cap, JSON byte cap, entry cap, and stream byte cap", () => {
      const bigFile = buildTarArchive([
        { name: "home/big.txt", typeflag: "0", content: "x".repeat(200) },
      ])
      expect(() => parseHomeTarBuffer(bigFile, { maxBytes: 100 })).toThrow(
        SnapshotTooLargeError,
      )

      // Raw bytes fit (20 bytes), but JSON escaping/keys push JSON over maxBytes (30).
      const jsonHeavy = buildTarArchive([
        {
          name: "home/long-key-name.txt",
          typeflag: "0",
          content: "\n".repeat(10),
        },
      ])
      expect(() => parseHomeTarBuffer(jsonHeavy, { maxBytes: 30 })).toThrow(
        SnapshotTooLargeError,
      )

      // Entry cap defeated even with 0-byte empty files.
      const manyEntries = buildTarArchive([
        { name: "home/1", typeflag: "0", content: "" },
        { name: "home/2", typeflag: "0", content: "" },
        { name: "home/3", typeflag: "0", content: "" },
      ])
      expect(() => parseHomeTarBuffer(manyEntries, { maxEntries: 2 })).toThrow(
        SnapshotTooLargeError,
      )

      // Raw tar stream cap.
      expect(() =>
        parseHomeTarBuffer(manyEntries, { maxStreamBytes: 1024 }),
      ).toThrow(SnapshotTooLargeError)
    })

    it("throws SnapshotTarError on corrupted checksum or truncated tar", () => {
      const badChecksum = buildTarArchive([
        { name: "home/a.txt", content: "hi", badChecksum: true },
      ])
      expect(() => parseHomeTarBuffer(badChecksum)).toThrow(SnapshotTarError)

      const valid = buildTarArchive([{ name: "home/a.txt", content: "hello" }])
      const truncated = valid.subarray(0, 514)
      expect(() => parseHomeTarBuffer(truncated)).toThrow(SnapshotTarError)
    })
  })

  describe("snapshotContainerHome", () => {
    it("streams docker cp <container>:/home - without executing any container binary", async () => {
      const child = makeFakeChild()
      spawnMock.mockReturnValue(child)
      const tar = buildTarArchive([
        { name: "home/", typeflag: "5" },
        { name: "home/ok.txt", typeflag: "0", content: "authentic\n" },
        { name: "home/link", typeflag: "2", linkname: "/etc/shadow" },
      ])

      const promise = snapshotContainerHome("cnt-happy")
      child.stdout.emit("data", tar.subarray(0, 300))
      child.stdout.emit("data", tar.subarray(300))
      child.emit("close", 0, null)

      const result = await promise
      expect(spawnMock).toHaveBeenCalledWith(
        "docker",
        ["cp", "cnt-happy:/home", "-"],
        { stdio: ["ignore", "pipe", "pipe"] },
      )
      expect(result).toEqual({ status: "ok", fs: { "ok.txt": "authentic\n" } })
    })

    it("returns empty {} snapshot when /home was deleted inside the container", async () => {
      const child = makeFakeChild()
      spawnMock.mockReturnValue(child)

      const promise = snapshotContainerHome("cnt-nohome")
      child.stderr.emit(
        "data",
        Buffer.from(
          "Error response from daemon: Could not find the file /home in container cnt-nohome\n",
        ),
      )
      child.emit("close", 1, null)

      expect(await promise).toEqual({ status: "ok", fs: {} })
    })

    it("returns error when the container itself does not exist", async () => {
      const child = makeFakeChild()
      spawnMock.mockReturnValue(child)

      const promise = snapshotContainerHome("cnt-missing")
      child.stderr.emit(
        "data",
        Buffer.from(
          "Error response from daemon: No such container: cnt-missing\n",
        ),
      )
      child.emit("close", 1, null)

      const res = await promise
      expect(res.status).toBe("error")
      if (res.status === "error") {
        expect(res.message).toContain("No such container")
      }
    })

    it("kills docker cp with SIGKILL and returns too_large when /home exceeds maxBytes", async () => {
      const child = makeFakeChild()
      spawnMock.mockReturnValue(child)
      const tar = buildTarArchive([
        { name: "home/huge.bin", typeflag: "0", content: "A".repeat(1024) },
      ])

      const promise = snapshotContainerHome("cnt-huge", { maxBytes: 128 })
      child.stdout.emit("data", tar)
      expect(child.kill).toHaveBeenCalledWith("SIGKILL")
      child.emit("close", null, "SIGKILL")

      expect(await promise).toEqual({ status: "too_large" })
    })

    it("kills docker cp with SIGKILL and returns timeout on deadline expiry", async () => {
      vi.useFakeTimers()
      try {
        const child = makeFakeChild()
        spawnMock.mockReturnValue(child)

        const promise = snapshotContainerHome("cnt-slow", { timeoutMs: 1000 })
        await vi.advanceTimersByTimeAsync(1000)
        expect(child.kill).toHaveBeenCalledWith("SIGKILL")
        child.emit("close", null, "SIGKILL")

        expect(await promise).toEqual({ status: "timeout" })
      } finally {
        vi.useRealTimers()
      }
    })

    it("rejects unsafe container names without spawning docker", async () => {
      const res = await snapshotContainerHome("bad;name")
      expect(res).toEqual({
        status: "error",
        message: "invalid container name",
      })
      expect(spawnMock).not.toHaveBeenCalled()
    })

    it("returns error on spawn failure event", async () => {
      const child = makeFakeChild()
      spawnMock.mockReturnValue(child)

      const promise = snapshotContainerHome("cnt-enoent")
      child.emit("error", new Error("spawn docker ENOENT"))

      expect(await promise).toEqual({
        status: "error",
        message: "docker cp spawn failed: spawn docker ENOENT",
      })
    })
  })
})
