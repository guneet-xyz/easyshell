import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import path from "node:path"
import Database from "better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"
import type { ValidatedSidecarSpec } from "../../src/services/sidecar-lifecycle"

const {
  dockerMocks,
  snapshotHomeMock,
  sidecarReadyMock,
  sidecarVerifyMock,
  verifyHardeningMocks,
  envState,
} = vi.hoisted(() => ({
  dockerMocks: {
    exec: vi.fn(),
    hasReadOnlyMount: vi.fn(),
    inspect: vi.fn(),
    isOomKilled: vi.fn(),
    kill: vi.fn(),
    networkCreateInternal: vi.fn(),
    networkListManaged: vi.fn(),
    networkRm: vi.fn(),
    ping: vi.fn(),
    rm: vi.fn(),
    run: vi.fn(),
    ensureImageAvailable: vi.fn(),
    listExpiredSessions: vi.fn(),
  },
  snapshotHomeMock: vi.fn(),
  sidecarReadyMock: vi.fn(),
  sidecarVerifyMock: vi.fn(),
  verifyHardeningMocks: {
    prepareTrustedShellDir: vi.fn(),
    runHardenedVerifyScript: vi.fn(),
    runHardenedVerifyCommand: vi.fn(),
  },
  envState: {
    WORKING_DIR: "/tmp/opencode/easyshell-docker-backend-default",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("../../src/env", () => ({ env: envState }))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("../../src/docker/cli", () => ({
  dockerExec: (...args: unknown[]) => dockerMocks.exec(...args),
  dockerHasReadOnlyMount: (...args: unknown[]) =>
    dockerMocks.hasReadOnlyMount(...args),
  dockerInspect: (...args: unknown[]) => dockerMocks.inspect(...args),
  dockerIsOomKilled: (...args: unknown[]) => dockerMocks.isOomKilled(...args),
  dockerKill: (...args: unknown[]) => dockerMocks.kill(...args),
  dockerNetworkCreateInternal: (...args: unknown[]) =>
    dockerMocks.networkCreateInternal(...args),
  dockerNetworkListManaged: (...args: unknown[]) =>
    dockerMocks.networkListManaged(...args),
  dockerNetworkRm: (...args: unknown[]) => dockerMocks.networkRm(...args),
  dockerPing: (...args: unknown[]) => dockerMocks.ping(...args),
  dockerRm: (...args: unknown[]) => dockerMocks.rm(...args),
  dockerRun: (...args: unknown[]) => dockerMocks.run(...args),
  ensureImageAvailable: (...args: unknown[]) =>
    dockerMocks.ensureImageAvailable(...args),
  listExpiredSessions: (...args: unknown[]) =>
    dockerMocks.listExpiredSessions(...args),
  MANAGED_LABEL: "easyshell.managed",
  OWNER_LABEL: "easyshell.owner",
  SESSION_EXPIRES_LABEL: "easyshell.session-expires",
}))

vi.mock("../../src/services/home-snapshot", () => ({
  snapshotContainerHome: (...args: unknown[]) => snapshotHomeMock(...args),
}))

vi.mock("../../src/services/sidecar-lifecycle", () => ({
  waitForSidecarReady: (...args: unknown[]) => sidecarReadyMock(...args),
}))

vi.mock("../../src/services/sidecar-verify", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../src/services/sidecar-verify")>()
  return {
    ...actual,
    verifyViaAdminSocket: (...args: unknown[]) => sidecarVerifyMock(...args),
  }
})

vi.mock("../../src/services/verify-hardening", () => ({
  TRUSTED_SHELL_MOUNT_DIR: "/.easyshell-ro",
  prepareTrustedShellDir: (...args: unknown[]) =>
    verifyHardeningMocks.prepareTrustedShellDir(...args),
  runHardenedVerifyScript: (...args: unknown[]) =>
    verifyHardeningMocks.runHardenedVerifyScript(...args),
  runHardenedVerifyCommand: (...args: unknown[]) =>
    verifyHardeningMocks.runHardenedVerifyCommand(...args),
}))

const { DockerBackend, DOCKER_SUPPORTED_RUNTIMES } =
  await import("../../src/runtime/docker-backend")

const tempDirs: string[] = []
const openServers: Array<net.Server | http.Server> = []

function makeTempDir(prefix: string): string {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  const dir = fs.mkdtempSync(`/tmp/opencode/${prefix}-`)
  tempDirs.push(dir)
  return dir
}

const sampleSidecarSpec: ValidatedSidecarSpec = {
  image: "easyshell-problems/api-sidecar",
  alias: "api",
  memoryMb: 32,
  cpus: 0.1,
  pidsLimit: 64,
  readOnly: true,
  verifyViaAdminSock: true,
  clamped: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  dockerMocks.ping.mockResolvedValue({ ok: true })
  dockerMocks.ensureImageAvailable.mockResolvedValue({ source: "pulled" })
  dockerMocks.networkCreateInternal.mockResolvedValue({ ok: true })
  dockerMocks.networkRm.mockResolvedValue({ ok: true })
  dockerMocks.networkListManaged.mockResolvedValue([])
  dockerMocks.run.mockResolvedValue({
    stdout: "cid\n",
    stderr: "",
    exitCode: 0,
  })
  dockerMocks.exec.mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 })
  dockerMocks.inspect.mockResolvedValue({ exists: true, running: true })
  dockerMocks.isOomKilled.mockResolvedValue(false)
  dockerMocks.kill.mockResolvedValue({ ok: true })
  dockerMocks.rm.mockResolvedValue(undefined)
  dockerMocks.hasReadOnlyMount.mockResolvedValue(true)
  dockerMocks.listExpiredSessions.mockResolvedValue([])
  snapshotHomeMock.mockResolvedValue({ status: "ok", fs: {} })
  sidecarReadyMock.mockResolvedValue(undefined)
  sidecarVerifyMock.mockResolvedValue({
    status: "success",
    result: { passed: true, score: 1, max_score: 1, checks: [] },
    rawBody: "{}",
    httpStatus: 200,
  })
  verifyHardeningMocks.prepareTrustedShellDir.mockResolvedValue(null)
  verifyHardeningMocks.runHardenedVerifyScript.mockResolvedValue({
    status: "exec_result",
    execResult: { stdout: "", stderr: "", exitCode: 0 },
  })
  verifyHardeningMocks.runHardenedVerifyCommand.mockResolvedValue({
    status: "exec_result",
    execResult: { stdout: "", stderr: "", exitCode: 0 },
  })
})

afterEach(async () => {
  while (openServers.length > 0) {
    const srv = openServers.pop()!
    await new Promise<void>((resolve) => srv.close(() => resolve()))
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe("runtime/DockerBackend", () => {
  it("exposes expected name and supportedRuntimes", () => {
    const backend = new DockerBackend()
    expect(backend.name).toBe("docker")
    expect(backend.supportedRuntimes).toEqual(DOCKER_SUPPORTED_RUNTIMES)
    expect(backend.supportedRuntimes).toEqual([
      "alpine-shell",
      "linux-container",
    ])
  })

  it("init() stages the trusted read-only shell directory", async () => {
    const workDir = makeTempDir("docker-be-init")
    const backend = new DockerBackend({ workingDir: workDir })

    await backend.init()
    expect(verifyHardeningMocks.prepareTrustedShellDir).toHaveBeenCalledWith(
      workDir,
    )
  })

  it("checkHealth() succeeds when dockerPing returns ok and throws when unreachable", async () => {
    const backend = new DockerBackend()
    await expect(
      backend.checkHealth({ timeoutMs: 2_000 }),
    ).resolves.toBeUndefined()
    expect(dockerMocks.ping).toHaveBeenCalledWith(2_000)

    dockerMocks.ping.mockResolvedValueOnce({
      ok: false,
      error: "socket missing",
    })
    await expect(backend.checkHealth()).rejects.toThrow("socket missing")

    dockerMocks.ping.mockResolvedValueOnce({ ok: false })
    await expect(backend.checkHealth()).rejects.toThrow(
      "docker daemon unreachable",
    )
  })

  it("prepareImage() delegates to ensureImageAvailable with and without options", async () => {
    const backend = new DockerBackend()
    await backend.prepareImage("easyshell-problems/foo")
    expect(dockerMocks.ensureImageAvailable).toHaveBeenCalledWith(
      "easyshell-problems/foo",
    )

    await backend.prepareImage("easyshell-problems/bar", {
      coldPullTimeoutMs: 90_000,
    })
    expect(dockerMocks.ensureImageAvailable).toHaveBeenCalledWith(
      "easyshell-problems/bar",
      { coldPullTimeoutMs: 90_000 },
    )
  })

  describe("startInstance", () => {
    it("starts a submission container with :ro input.sh and optional trusted shell mount", async () => {
      const workDir = makeTempDir("docker-be-sub")
      verifyHardeningMocks.prepareTrustedShellDir.mockResolvedValueOnce({
        hostDir: `${workDir}/.easyshell-ro`,
        hostBinPath: `${workDir}/.easyshell-ro/busybox`,
        volumeMount: `${workDir}/.easyshell-ro:/.easyshell-ro:ro`,
      })
      const backend = new DockerBackend({ workingDir: workDir })

      const res = await backend.startInstance({
        mode: "submission",
        instanceName: "cnt-sub-1",
        image: "easyshell-problems/lab-1",
        runtime: "linux-container",
        limits: { memoryMb: 256, cpus: 0.5, networkMode: "none" },
        inputPath: `${workDir}/submissions/cnt-sub-1/input.sh`,
        managedNetwork: "easyshell-net-aabbccdd11223344",
        timeoutMs: 30_000,
      })

      expect(res.exitCode).toBe(0)
      expect(res.hasTrustedShell).toBe(true)
      expect(dockerMocks.run).toHaveBeenCalledWith({
        containerName: "cnt-sub-1",
        image: "easyshell-problems/lab-1",
        mode: "submission",
        entrypointMode: "hold",
        detach: true,
        autoRemove: false,
        memoryMb: 256,
        cpus: 0.5,
        managedNetwork: "easyshell-net-aabbccdd11223344",
        labels: { "easyshell.runtime": "linux-container" },
        extraVolumes: [
          `${workDir}/submissions/cnt-sub-1/input.sh:/input.sh:ro`,
          `${workDir}/.easyshell-ro:/.easyshell-ro:ro`,
        ],
        timeoutMs: 30_000,
        pull: false,
      })
    })

    it("starts a session container with session expiry label and networkMode", async () => {
      const workDir = makeTempDir("docker-be-sess")
      const backend = new DockerBackend({ workingDir: workDir })
      const expiresAtMs = 1_800_000_000_000

      const res = await backend.startInstance({
        mode: "session",
        instanceName: "cnt-sess-1",
        image: "easyshell-problems/lab-2",
        limits: { memoryMb: 64, cpus: 0.1, networkMode: "none" },
        sessionDir: `${workDir}/sessions/cnt-sess-1`,
        expiresAtMs,
        timeoutMs: 120_000,
      })

      expect(res.hasTrustedShell).toBe(false)
      expect(dockerMocks.run).toHaveBeenCalledWith({
        containerName: "cnt-sess-1",
        image: "easyshell-problems/lab-2",
        mode: "session",
        memoryMb: 64,
        cpus: 0.1,
        networkMode: "none",
        extraVolumes: [`${workDir}/sessions/cnt-sess-1:/tmp/easyshell`],
        detach: true,
        labels: {
          "easyshell.session-expires": String(Math.floor(expiresAtMs / 1000)),
        },
        timeoutMs: 120_000,
        pull: false,
      })
    })
  })

  describe("startSidecar & verifySidecar", () => {
    it("creates internal network, runner-only admin dir, runs sidecar, and waits for readiness", async () => {
      const workDir = makeTempDir("docker-be-sc")
      const backend = new DockerBackend({ workingDir: workDir })

      const res = await backend.startSidecar({
        ownerInstanceName: "cnt-sc-1",
        sidecarName: "cnt-sc-1-sidecar",
        networkName: "easyshell-net-0123456789abcdef",
        spec: sampleSidecarSpec,
        timeoutMs: 30_000,
      })

      expect(res).toEqual({
        status: "ready",
        networkCreated: true,
        sidecarAttempted: true,
      })
      expect(dockerMocks.networkCreateInternal).toHaveBeenCalledWith(
        "easyshell-net-0123456789abcdef",
        "cnt-sc-1",
      )
      expect(fs.existsSync(path.join(workDir, "sidecars", "cnt-sc-1"))).toBe(
        true,
      )
      expect(dockerMocks.run).toHaveBeenCalledWith(
        expect.objectContaining({
          containerName: "cnt-sc-1-sidecar",
          mode: "sidecar",
          passEntrypointMode: false,
          autoRemove: false,
          detach: true,
          managedNetwork: "easyshell-net-0123456789abcdef",
          networkAlias: "api",
          readOnly: true,
          pull: false,
        }),
      )
      expect(sidecarReadyMock).toHaveBeenCalledWith({
        containerName: "cnt-sc-1",
        sidecarName: "cnt-sc-1-sidecar",
        workingDir: workDir,
        verifyViaAdminSock: true,
      })

      await backend.verifySidecar({
        instanceName: "cnt-sc-1",
        timeoutMs: 4_000,
      })
      expect(sidecarVerifyMock).toHaveBeenCalledWith(
        path.join(workDir, "sidecars", "cnt-sc-1", "admin.sock"),
        { timeoutMs: 4_000 },
      )
    })

    it("handles cancellation and failures across network, run, and readiness stages", async () => {
      const workDir = makeTempDir("docker-be-sc-err")
      const backend = new DockerBackend({ workingDir: workDir })

      // Cancelled before network create
      const preCancel = await backend.startSidecar({
        ownerInstanceName: "cnt-c0",
        sidecarName: "cnt-c0-sidecar",
        networkName: "easyshell-net-1111111111111111",
        spec: sampleSidecarSpec,
        isCancelled: () => true,
      })
      expect(preCancel).toEqual({
        status: "cancelled",
        networkCreated: false,
        sidecarAttempted: false,
      })

      // Network create error
      dockerMocks.networkCreateInternal.mockResolvedValueOnce({
        ok: false,
        error: "pool exhausted",
      })
      const netErr = await backend.startSidecar({
        ownerInstanceName: "cnt-c1",
        sidecarName: "cnt-c1-sidecar",
        networkName: "easyshell-net-2222222222222222",
        spec: sampleSidecarSpec,
      })
      expect(netErr).toEqual({
        status: "error",
        stage: "network",
        message: "pool exhausted",
        networkCreated: false,
        sidecarAttempted: false,
      })

      // dockerRun throws
      dockerMocks.run.mockRejectedValueOnce(new Error("daemon boom"))
      const runThrow = await backend.startSidecar({
        ownerInstanceName: "cnt-c2",
        sidecarName: "cnt-c2-sidecar",
        networkName: "easyshell-net-3333333333333333",
        spec: sampleSidecarSpec,
      })
      expect(runThrow).toEqual({
        status: "error",
        stage: "run",
        message: "daemon boom",
        networkCreated: true,
        sidecarAttempted: true,
      })

      // Cancelled right after dockerRun
      let checks = 0
      const postCancel = await backend.startSidecar({
        ownerInstanceName: "cnt-c3",
        sidecarName: "cnt-c3-sidecar",
        networkName: "easyshell-net-4444444444444444",
        spec: sampleSidecarSpec,
        isCancelled: () => ++checks > 1,
      })
      expect(postCancel).toEqual({
        status: "cancelled",
        networkCreated: true,
        sidecarAttempted: true,
      })

      // dockerRun non-zero exit
      dockerMocks.run.mockResolvedValueOnce({
        stdout: "",
        stderr: "bad entrypoint",
        exitCode: 127,
      })
      const runFail = await backend.startSidecar({
        ownerInstanceName: "cnt-c4",
        sidecarName: "cnt-c4-sidecar",
        networkName: "easyshell-net-5555555555555555",
        spec: sampleSidecarSpec,
      })
      expect(runFail).toEqual({
        status: "error",
        stage: "run",
        message: "bad entrypoint",
        exitCode: 127,
        stderr: "bad entrypoint",
        networkCreated: true,
        sidecarAttempted: true,
      })

      // waitForSidecarReady fails
      sidecarReadyMock.mockRejectedValueOnce(new Error("admin.sock timeout"))
      const readyFail = await backend.startSidecar({
        ownerInstanceName: "cnt-c5",
        sidecarName: "cnt-c5-sidecar",
        networkName: "easyshell-net-6666666666666666",
        spec: sampleSidecarSpec,
      })
      expect(readyFail).toEqual({
        status: "error",
        stage: "ready",
        message: "admin.sock timeout",
        networkCreated: true,
        sidecarAttempted: true,
      })
    })
  })

  describe("exec, inspect, OOM, snapshot, kill, verifyLive, expired", () => {
    it("delegates exec, inspectInstance, isOomKilled, snapshotHome, killInstance, and listExpiredSessions", async () => {
      const backend = new DockerBackend()

      await backend.exec({
        instanceName: "cnt-1",
        command: ["sh", "/input.sh"],
        workdir: "/home",
        user: "65534:65534",
        env: ["HOME=/home"],
        stdin: "echo ok",
        timeoutMs: 10_000,
        maxOutputBytes: 65_536,
      })
      expect(dockerMocks.exec).toHaveBeenCalledWith({
        containerName: "cnt-1",
        command: ["sh", "/input.sh"],
        workdir: "/home",
        user: "65534:65534",
        env: ["HOME=/home"],
        stdin: "echo ok",
        timeoutMs: 10_000,
        maxOutputBytes: 65_536,
      })

      await backend.inspectInstance("cnt-1")
      expect(dockerMocks.inspect).toHaveBeenCalledWith("cnt-1")

      await backend.isOomKilled("cnt-1")
      expect(dockerMocks.isOomKilled).toHaveBeenCalledWith("cnt-1")

      await backend.snapshotHome("cnt-1", { timeoutMs: 5_000, maxBytes: 4096 })
      expect(snapshotHomeMock).toHaveBeenCalledWith("cnt-1", {
        timeoutMs: 5_000,
        maxBytes: 4096,
      })

      await backend.killInstance("cnt-1")
      expect(dockerMocks.kill).toHaveBeenCalledWith("cnt-1")

      await backend.listExpiredSessions(1_700_000_000_000)
      expect(dockerMocks.listExpiredSessions).toHaveBeenCalledWith(
        1_700_000_000_000,
      )
    })

    it("routes verifyLive script (with explicit or probed trusted shell) and command modes", async () => {
      const backend = new DockerBackend()

      // Explicit useTrustedShell: skips mount probe
      await backend.verifyLive({
        kind: "script",
        instanceName: "cnt-v1",
        verifyScript: "echo ok",
        timeoutMs: 5_000,
        maxOutputBytes: 1024,
        useTrustedShell: false,
      })
      expect(dockerMocks.hasReadOnlyMount).not.toHaveBeenCalled()
      expect(verifyHardeningMocks.runHardenedVerifyScript).toHaveBeenCalledWith(
        {
          containerName: "cnt-v1",
          verifyScript: "echo ok",
          timeoutMs: 5_000,
          maxOutputBytes: 1024,
          useTrustedShell: false,
        },
      )

      // Omitted useTrustedShell: probes /.easyshell-ro mount
      dockerMocks.hasReadOnlyMount.mockResolvedValueOnce(true)
      await backend.verifyLive({
        kind: "script",
        instanceName: "cnt-v2",
        verifyScript: "echo ok",
        timeoutMs: 5_000,
      })
      expect(dockerMocks.hasReadOnlyMount).toHaveBeenCalledWith(
        "cnt-v2",
        "/.easyshell-ro",
      )
      expect(verifyHardeningMocks.runHardenedVerifyScript).toHaveBeenCalledWith(
        {
          containerName: "cnt-v2",
          verifyScript: "echo ok",
          timeoutMs: 5_000,
          useTrustedShell: true,
        },
      )

      // In-container verify command
      await backend.verifyLive({
        kind: "command",
        instanceName: "cnt-v3",
        verifyCommand: "/verify.sh",
        timeoutMs: 8_000,
      })
      expect(
        verifyHardeningMocks.runHardenedVerifyCommand,
      ).toHaveBeenCalledWith({
        containerName: "cnt-v3",
        verifyCommand: "/verify.sh",
        timeoutMs: 8_000,
      })
    })
  })

  describe("execSessionCommand & attachPty over real Unix sockets", () => {
    it("executes line-mode commands via main.sock and handles 200, 423, 500, invalid JSON, symlink, and missing socket", async () => {
      const workDir = makeTempDir("docker-be-exec-sock")
      const sessionDir = path.join(workDir, "sessions", "sess-sock")
      fs.mkdirSync(sessionDir, { recursive: true })
      const sockPath = path.join(sessionDir, "main.sock")

      let mode: "ok" | "locked" | "err500" | "badjson" = "ok"
      const server = http.createServer((req, res) => {
        const chunks: Buffer[] = []
        req.on("data", (c: Buffer) => chunks.push(c))
        req.on("end", () => {
          const cmd = Buffer.concat(chunks).toString("utf8")
          if (mode === "locked") {
            res.writeHead(423)
            res.end()
            return
          }
          if (mode === "err500") {
            res.writeHead(500)
            res.end("boom")
            return
          }
          if (mode === "badjson") {
            res.writeHead(200)
            res.end("{not-json")
            return
          }
          res.writeHead(200, { "content-type": "application/json" })
          res.end(JSON.stringify({ stdout: `ran:${cmd}`, stderr: "" }))
        })
      })
      openServers.push(server)
      await new Promise<void>((resolve) => server.listen(sockPath, resolve))

      const backend = new DockerBackend({ workingDir: workDir })

      expect(
        await backend.execSessionCommand({
          instanceName: "sess-sock",
          command: "pwd",
          timeoutMs: 2_000,
        }),
      ).toEqual({ status: "success", stdout: "ran:pwd", stderr: "" })

      mode = "locked"
      expect(
        await backend.execSessionCommand({
          instanceName: "sess-sock",
          command: "pwd",
          timeoutMs: 2_000,
          sessionSocketPath: sockPath,
        }),
      ).toMatchObject({ status: "error", type: "container_locked" })

      mode = "err500"
      expect(
        await backend.execSessionCommand({
          instanceName: "sess-sock",
          command: "pwd",
          timeoutMs: 2_000,
          sessionSocketPath: sockPath,
        }),
      ).toMatchObject({
        status: "error",
        type: "session_error",
        message: "boom",
      })

      mode = "badjson"
      expect(
        await backend.execSessionCommand({
          instanceName: "sess-sock",
          command: "pwd",
          timeoutMs: 2_000,
          sessionSocketPath: sockPath,
        }),
      ).toMatchObject({ status: "error", type: "session_error" })

      // Symlinked socket must be refused (O_NOFOLLOW)
      const linkPath = path.join(sessionDir, "link.sock")
      fs.symlinkSync(sockPath, linkPath)
      expect(
        await backend.execSessionCommand({
          instanceName: "sess-sock",
          command: "pwd",
          timeoutMs: 2_000,
          sessionSocketPath: linkPath,
        }),
      ).toMatchObject({ status: "error", type: "session_not_running" })

      // Non-socket regular file must be refused
      const regFile = path.join(sessionDir, "not-a-sock")
      fs.writeFileSync(regFile, "x")
      expect(
        await backend.execSessionCommand({
          instanceName: "sess-sock",
          command: "pwd",
          timeoutMs: 2_000,
          sessionSocketPath: regFile,
        }),
      ).toMatchObject({ status: "error", type: "session_not_running" })
    })

    it("attaches PTY over pty.sock with writeInput, resize, and close, and rejects missing/symlink sockets", async () => {
      const workDir = makeTempDir("docker-be-pty-sock")
      const sessionDir = path.join(workDir, "sessions", "sess-pty")
      fs.mkdirSync(sessionDir, { recursive: true })
      const mainSock = path.join(sessionDir, "main.sock")
      const ptySock = path.join(sessionDir, "pty.sock")

      const received: string[] = []
      const server = net.createServer((conn) => {
        conn.on("data", (chunk: Buffer) => {
          received.push(chunk.toString("utf8"))
        })
      })
      openServers.push(server)
      await new Promise<void>((resolve) => server.listen(ptySock, resolve))

      const backend = new DockerBackend({ workingDir: workDir })

      // Missing socket of a container that is gone returns null
      dockerMocks.inspect.mockResolvedValueOnce({
        exists: false,
        running: false,
      })
      expect(
        await backend.attachPty({ instanceName: "nonexistent" }),
      ).toBeNull()

      const connPromise = new Promise<net.Socket>((resolve) =>
        server.once("connection", resolve),
      )
      const attachment = await backend.attachPty({
        instanceName: "sess-pty",
        sessionSocketPath: mainSock,
      })
      expect(attachment).not.toBeNull()

      const serverConn = await connPromise
      expect(attachment!.writeInput("echo hi\r")).toBe(true)
      expect(attachment!.resize(120.9, 40.2)).toBe(true)

      await new Promise((r) => setTimeout(r, 30))
      expect(received.join("")).toBe(
        '{"type":"input","data":"echo hi\\r"}\n{"type":"resize","cols":120,"rows":40}\n',
      )

      attachment!.close()
      // Idempotent second close and post-close stream error must not throw.
      expect(() => attachment!.close()).not.toThrow()
      expect(() =>
        attachment!.stream.emit("error", new Error("ECONNRESET")),
      ).not.toThrow()
      serverConn.destroy()
      expect(attachment!.writeInput("after-close")).toBe(false)
      expect(attachment!.resize(80, 24)).toBe(false)
    })

    it("waits for a starting container to bind and listen on pty.sock (#709)", async () => {
      const workDir = makeTempDir("docker-be-pty-wait")
      const sessionDir = path.join(workDir, "sessions", "sess-wait")
      fs.mkdirSync(sessionDir, { recursive: true })
      const ptySock = path.join(sessionDir, "pty.sock")
      const backend = new DockerBackend({ workingDir: workDir })

      let attached = false
      const attaching = backend
        .attachPty({ instanceName: "sess-wait" })
        .finally(() => {
          attached = true
        })

      // No socket yet: the entrypoint is still running boot scripts.
      await new Promise((r) => setTimeout(r, 150))
      expect(attached).toBe(false)

      // Socket file exists but refuses connections, as between bind and listen.
      const boundSock = path.join(sessionDir, "bound.sock")
      const boundServer = net.createServer()
      await new Promise<void>((resolve) =>
        boundServer.listen(boundSock, resolve),
      )
      fs.renameSync(boundSock, ptySock)
      await new Promise<void>((resolve) => boundServer.close(() => resolve()))
      await new Promise((r) => setTimeout(r, 150))
      expect(attached).toBe(false)

      const readySock = path.join(sessionDir, "ready.sock")
      const connections: net.Socket[] = []
      const readyServer = net.createServer((conn) => connections.push(conn))
      openServers.push(readyServer)
      await new Promise<void>((resolve) =>
        readyServer.listen(readySock, resolve),
      )
      fs.renameSync(readySock, ptySock)

      const attachment = await attaching
      expect(attachment).not.toBeNull()
      await vi.waitFor(() => expect(connections).toHaveLength(1))
      attachment!.close()
      connections[0]!.destroy()
    })

    it("stops waiting for pty.sock when the container exits or the client leaves (#709)", async () => {
      const backend = new DockerBackend({
        workingDir: makeTempDir("docker-be-pty-stop"),
      })

      dockerMocks.inspect.mockResolvedValue({ exists: true, running: false })
      expect(await backend.attachPty({ instanceName: "sess-exit" })).toBeNull()

      dockerMocks.inspect.mockResolvedValue({ exists: true, running: true })
      const client = new AbortController()
      const attaching = backend.attachPty({
        instanceName: "sess-left",
        signal: client.signal,
      })
      client.abort()
      expect(await attaching).toBeNull()
    })

    it("lets only the newest attach wait, and gives it the terminal (#709)", async () => {
      const workDir = makeTempDir("docker-be-pty-newest")
      const sessionDir = path.join(workDir, "sessions", "sess-newest")
      fs.mkdirSync(sessionDir, { recursive: true })
      const backend = new DockerBackend({ workingDir: workDir })

      const endedEarly: string[] = []
      const attaches = Array.from({ length: 20 }, () => {
        const attaching = backend.attachPty({ instanceName: "sess-newest" })
        attaching.catch((err: Error) => endedEarly.push(err.name))
        return attaching
      })
      const newest = attaches.pop()!

      // Every older attach ends while the socket is still missing.
      await new Promise((r) => setTimeout(r, 150))
      expect(endedEarly).toEqual(Array(19).fill("PtyReplacedError"))

      const connections: net.Socket[] = []
      const server = net.createServer((conn) => connections.push(conn))
      openServers.push(server)
      await new Promise<void>((resolve) =>
        server.listen(path.join(sessionDir, "pty.sock"), resolve),
      )

      const attachment = await newest
      expect(attachment).not.toBeNull()
      await new Promise((r) => setTimeout(r, 100))
      expect(connections).toHaveLength(1)
      attachment!.close()
      connections[0]!.destroy()
    })

    it("checks a container about once a second however many attaches come and go (#709)", async () => {
      const backend = new DockerBackend({
        workingDir: makeTempDir("docker-be-pty-checks"),
      })
      let running = 0
      let mostRunning = 0
      const startedAt: number[] = []
      dockerMocks.inspect.mockImplementation(async () => {
        startedAt.push(Date.now())
        mostRunning = Math.max(mostRunning, ++running)
        await new Promise((r) => setTimeout(r, 200))
        running--
        return { exists: true, running: true }
      })

      // Clients that connect and leave again, several at a time.
      const attaches: Promise<unknown>[] = []
      const until = Date.now() + 1_500
      while (Date.now() < until) {
        for (let i = 0; i < 5; i++) {
          const client = new AbortController()
          attaches.push(
            backend
              .attachPty({
                instanceName: "sess-checks",
                signal: client.signal,
              })
              .catch(() => null),
          )
          setTimeout(() => client.abort(), 20)
        }
        await new Promise((r) => setTimeout(r, 30))
      }

      expect(attaches.length).toBeGreaterThan(100)
      expect(mostRunning).toBe(1)
      expect(startedAt).toHaveLength(2)
      expect(startedAt[1]! - startedAt[0]!).toBeGreaterThanOrEqual(1_000)
      await Promise.all(attaches)
    })
  })

  describe("destroyInstance & recoverOrphans", () => {
    it("tears down learner -> sidecar -> network -> dirs in strict order", async () => {
      const workDir = makeTempDir("docker-be-destroy")
      const subDir = path.join(workDir, "submissions", "cnt-d1")
      const scDir = path.join(workDir, "sidecars", "cnt-d1")
      fs.mkdirSync(subDir, { recursive: true })
      fs.mkdirSync(scDir, { recursive: true })

      const order: string[] = []
      dockerMocks.rm.mockImplementation(async (name: string) => {
        order.push(`rm:${name}`)
      })
      dockerMocks.networkRm.mockImplementation(async (netName: string) => {
        order.push(`netrm:${netName}`)
        return { ok: true }
      })

      const backend = new DockerBackend({ workingDir: workDir })
      const res = await backend.destroyInstance({
        instanceName: "cnt-d1",
        sidecarName: "cnt-d1-sidecar",
        networkName: "easyshell-net-deadbeef00112233",
        cleanupDirs: ["submission", "sidecar"],
        bestEffort: true,
      })

      expect(res).toEqual({ networkRemoved: true })
      expect(order).toEqual([
        "rm:cnt-d1",
        "rm:cnt-d1-sidecar",
        "netrm:easyshell-net-deadbeef00112233",
      ])
      expect(fs.existsSync(subDir)).toBe(false)
      expect(fs.existsSync(scDir)).toBe(false)
    })

    it("supports bestEffort=true error capture vs bestEffort=false error propagation", async () => {
      const workDir = makeTempDir("docker-be-destroy-err")
      const backend = new DockerBackend({ workingDir: workDir })

      dockerMocks.rm.mockRejectedValueOnce(new Error("rm boom"))
      dockerMocks.networkRm.mockResolvedValueOnce({
        ok: false,
        error: "active endpoints",
      })
      const soft = await backend.destroyInstance({
        instanceName: "cnt-soft",
        networkName: "easyshell-net-1122334455667788",
        bestEffort: true,
      })
      expect(soft).toEqual({
        networkRemoved: false,
        networkError: "active endpoints",
      })

      dockerMocks.networkRm.mockResolvedValueOnce({
        ok: false,
        error: "active endpoints",
      })
      await expect(
        backend.destroyInstance({
          instanceName: "cnt-strict",
          networkName: "easyshell-net-1122334455667788",
          bestEffort: false,
        }),
      ).rejects.toThrow(/failed to remove managed network/)
    })

    it("recoverOrphans sweeps leaked 0-container networks while skipping active/in-flight owners", async () => {
      const db = new Database(":memory:")
      migrate(db)
      db.prepare(
        `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, network_name)
         VALUES (?,?,?,?,?,?,?)`,
      ).run(
        "job-active",
        "cnt-active",
        "img",
        "session",
        "running",
        Date.now(),
        "easyshell-net-active",
      )

      dockerMocks.networkListManaged.mockResolvedValueOnce([
        {
          name: "easyshell-net-active",
          owner: "cnt-active",
          containerCount: 0,
        },
        { name: "easyshell-net-busy", owner: "cnt-busy", containerCount: 2 },
        { name: "easyshell-net-leaked", owner: "cnt-gone", containerCount: 0 },
      ])

      const backend = new DockerBackend()
      const res = await backend.recoverOrphans({
        db,
        isJobInFlight: () => false,
      })

      expect(res).toEqual({ removedNetworks: 1 })
      expect(dockerMocks.networkRm).toHaveBeenCalledTimes(1)
      expect(dockerMocks.networkRm).toHaveBeenCalledWith("easyshell-net-leaked")

      // Handles list error gracefully
      dockerMocks.networkListManaged.mockRejectedValueOnce(
        new Error("daemon down"),
      )
      expect(
        await backend.recoverOrphans({ db, isJobInFlight: () => false }),
      ).toEqual({ removedNetworks: 0 })

      db.close()
    })
  })
})
