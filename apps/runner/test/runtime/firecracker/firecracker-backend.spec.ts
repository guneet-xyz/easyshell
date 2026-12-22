import fs from "node:fs"
import path from "node:path"
import Database from "better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../../src/db/migrations"
import type {
  HealthFs,
  VmAgentClientLike,
} from "../../../src/runtime/firecracker/firecracker-backend"
import type { VmInstanceMetadata } from "../../../src/runtime/firecracker/jailer"
import type { RuntimeBackend } from "../../../src/runtime/types"

const { envState } = vi.hoisted(() => ({
  envState: {
    WORKING_DIR: "/tmp/opencode/easyshell-fc-be-test",
    RUNNER_BACKENDS: "docker",
    FIRECRACKER_BIN: "/usr/local/bin/firecracker",
    FIRECRACKER_JAILER_BIN: "/usr/local/bin/jailer",
    FIRECRACKER_KERNEL_PATH: "/var/lib/easyshell-runner/firecracker/vmlinux",
    FIRECRACKER_AGENT_DISK_PATH:
      "/var/lib/easyshell-runner/firecracker/agent.ext4",
    FIRECRACKER_POOL_DIR: "/var/lib/easyshell-runner/firecracker/pool",
    FIRECRACKER_CHROOT_BASE_DIR: "/srv/jailer",
    FIRECRACKER_JAILER_UID: 1000,
    FIRECRACKER_JAILER_GID: 1000,
    FIRECRACKER_VSOCK_PORT: 10789,
    FIRECRACKER_BOOT_TIMEOUT_MS: 15_000,
    FIRECRACKER_K8S_BOOT_TIMEOUT_MS: 45_000,
    FIRECRACKER_ROOTFS_SIZE_MB: 2_048,
    FIRECRACKER_K8S_ROOTFS_SIZE_MB: 4_096,
    FIRECRACKER_MAX_EXTRA_DISKS: 4,
    FIRECRACKER_MAX_EXTRA_DISK_MB: 1_024,
    FIRECRACKER_MAX_ROOTFS_SIZE_MB: 8_192,
    FIRECRACKER_DEFAULT_VCPUS: 2,
    FIRECRACKER_DEFAULT_MEM_MIB: 512,
    FIRECRACKER_REFLINK_MODE: "always" as const,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("../../../src/env", () => ({ env: envState }))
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

const {
  createDefaultRuntimeRegistry,
  FIRECRACKER_SUPPORTED_RUNTIMES,
  FirecrackerBackend,
  FirecrackerImageCache,
  FirecrackerJailer,
  FirecrackerSnapshotCache,
  parseRunnerBackends,
  UnsupportedRuntimeError,
  VmAgentRpcError,
  VmAgentTimeoutError,
} = await import("../../../src/runtime")
const { SnapshotUnavailableError } =
  await import("../../../src/runtime/firecracker/snapshot-cache")
const {
  clearWarmupReservations,
  getPendingWarmupMemoryMb,
  reserveWarmupMemory,
  setHostMemoryReader,
} = await import("../../../src/services/host-memory")

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  const dir = fs.mkdtempSync(`/tmp/opencode/${prefix}-`)
  tempDirs.push(dir)
  return dir
}

function makeFakeHealthFs(opts: {
  missing?: ReadonlySet<string>
  unwritable?: ReadonlySet<string>
  emptyFiles?: ReadonlySet<string>
}): HealthFs {
  const missing = opts.missing ?? new Set<string>()
  const unwritable = opts.unwritable ?? new Set<string>()
  const emptyFiles = opts.emptyFiles ?? new Set<string>()

  return {
    existsSync(p: string): boolean {
      return !missing.has(p)
    },
    accessSync(p: string, mode: number): void {
      if (missing.has(p)) {
        throw Object.assign(new Error(`ENOENT: ${p}`), { code: "ENOENT" })
      }
      if ((mode & fs.constants.W_OK) !== 0 && unwritable.has(p)) {
        throw Object.assign(new Error(`EACCES: ${p}`), { code: "EACCES" })
      }
    },
    statSync(p: string) {
      if (missing.has(p)) {
        throw Object.assign(new Error(`ENOENT: ${p}`), { code: "ENOENT" })
      }
      const isDir =
        p.endsWith("/pool") || p === "/" || p.endsWith("/firecracker")
      return {
        isFile: () => !isDir,
        isDirectory: () => isDir,
        size: emptyFiles.has(p) ? 0 : 4096,
      }
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  envState.RUNNER_BACKENDS = "docker"
  clearWarmupReservations()
  setHostMemoryReader(() => ({ memTotalMb: 32_768, memAvailableMb: 28_672 }))
})

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe("firecracker/FirecrackerBackend health & registry wiring", () => {
  it("exposes name='firecracker' and supportedRuntimes=['linux-systemd', 'k8s-cluster'] with zero sidecar methods", () => {
    const backend: RuntimeBackend = new FirecrackerBackend()
    expect(backend.name).toBe("firecracker")
    expect(backend.supportedRuntimes).toEqual(FIRECRACKER_SUPPORTED_RUNTIMES)
    expect(backend.supportedRuntimes).toEqual(["linux-systemd", "k8s-cluster"])
    expect(backend.startSidecar).toBeUndefined()
    expect(backend.verifySidecar).toBeUndefined()
  })

  it("checkHealth succeeds without /dev/vhost-vsock (zero Docker calls) and reports missing prerequisites clearly", async () => {
    // Firecracker uses userspace hybrid vsock — /dev/vhost-vsock is NOT required!
    const healthyWithoutVhostVsock = new FirecrackerBackend({
      healthFs: makeFakeHealthFs({
        missing: new Set(["/dev/vhost-vsock"]),
      }),
    })
    await expect(
      healthyWithoutVhostVsock.checkHealth(),
    ).resolves.toBeUndefined()

    const missingPrereqs = new FirecrackerBackend({
      healthFs: makeFakeHealthFs({
        missing: new Set([
          "/dev/kvm",
          "/usr/local/bin/jailer",
          "/var/lib/easyshell-runner/firecracker/vmlinux",
          "/var/lib/easyshell-runner/firecracker/agent.ext4",
        ]),
        unwritable: new Set(["/var/lib/easyshell-runner/firecracker/pool"]),
      }),
    })

    let errMsg = ""
    try {
      await missingPrereqs.checkHealth()
    } catch (err: unknown) {
      errMsg = err instanceof Error ? err.message : String(err)
    }
    expect(errMsg).toContain("/dev/kvm")
    expect(errMsg).not.toContain("/dev/vhost-vsock")
    expect(errMsg).toContain("jailer binary")
    expect(errMsg).toContain("kernel image")
    expect(errMsg).toContain("agent.ext4")
    expect(errMsg).toContain("pool directory")
  })

  it("wires RuntimeRegistry for RUNNER_BACKENDS=firecracker (no Docker!), docker+firecracker, and default docker", () => {
    // Default ("docker") -> DockerBackend only (zero change for existing deployments)
    const defaultReg = createDefaultRuntimeRegistry()
    expect(defaultReg.getBackends().map((b) => b.name)).toEqual(["docker"])
    expect(defaultReg.getSupportedRuntimes()).toEqual([
      "alpine-shell",
      "linux-container",
    ])

    // Firecracker-only runner -> ZERO Docker backend registered
    envState.RUNNER_BACKENDS = "firecracker"
    const fcOnly = createDefaultRuntimeRegistry()
    expect(fcOnly.getBackends().map((b) => b.name)).toEqual(["firecracker"])
    expect(fcOnly.getSupportedRuntimes()).toEqual([
      "linux-systemd",
      "k8s-cluster",
    ])
    expect(fcOnly.getBackend("linux-systemd").name).toBe("firecracker")
    expect(fcOnly.getBackend("k8s-cluster").name).toBe("firecracker")
    expect(() => fcOnly.getBackend("alpine-shell")).toThrow(
      UnsupportedRuntimeError,
    )

    // Dual-backend runner -> both docker and firecracker
    const dual = createDefaultRuntimeRegistry({
      backends: "docker,firecracker",
    })
    expect(dual.getBackends().map((b) => b.name)).toEqual([
      "docker",
      "firecracker",
    ])
    expect(dual.getSupportedRuntimes()).toEqual([
      "alpine-shell",
      "linux-container",
      "linux-systemd",
      "k8s-cluster",
    ])

    // Invalid RUNNER_BACKENDS fails clearly
    expect(() => parseRunnerBackends("podman")).toThrow(
      /Invalid RUNNER_BACKENDS entry/,
    )
    expect(() => parseRunnerBackends(" , , ")).toThrow(/at least one backend/)
  })
})

describe("firecracker/FirecrackerBackend lifecycle, verifyLive fail-closed, snapshot, exec, and recovery", () => {
  function createWiredBackend() {
    const dir = makeTempDir("fc-be")
    const poolDir = path.join(dir, "pool")
    const chrootBaseDir = path.join(dir, "jailer")
    const workDir = path.join(dir, "work")
    const agentDiskPath = path.join(dir, "agent.ext4")
    const kernelPath = path.join(dir, "vmlinux")
    const cachedExt4 = path.join(dir, "base.ext4")
    fs.writeFileSync(agentDiskPath, "agent-disk")
    fs.writeFileSync(kernelPath, "vmlinux")
    fs.writeFileSync(cachedExt4, "base-ext4")

    const sampleMeta: VmInstanceMetadata = {
      id: "vm-sess-1",
      pid: 9001,
      cid: 42,
      mode: "session",
      runtime: "linux-systemd",
      image: "easyshell-problems/systemd-1",
      createdAtMs: Date.now(),
      expiresAtMs: Date.now() + 60_000,
      chrootDir: path.join(chrootBaseDir, "firecracker", "vm-sess-1"),
      chrootRoot: path.join(chrootBaseDir, "firecracker", "vm-sess-1", "root"),
      apiSocketPath: "/tmp/api.sock",
      vsockPath: "/tmp/v.sock",
      vsockPort: 10789,
      vcpus: 2,
      memMib: 512,
    }

    const imageCache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath,
    })
    vi.spyOn(imageCache, "prepareImage").mockResolvedValue({
      imageRef: "easyshell-problems/systemd-1",
      fullImageRef: "easyshell-problems/systemd-1",
      digest: "a".repeat(64),
      ext4Path: cachedExt4,
      cached: true,
    })

    const jailer = new FirecrackerJailer(
      {
        firecrackerBin: "/usr/local/bin/firecracker",
        jailerBin: "/usr/local/bin/jailer",
        kernelPath,
        agentDiskPath,
        poolDir,
        chrootBaseDir,
        jailerUid: 1000,
        jailerGid: 1000,
        vsockPort: 10789,
        bootTimeoutMs: 15_000,
        k8sBootTimeoutMs: 45_000,
        defaultVcpus: 2,
        defaultMemMib: 512,
        reflinkMode: "auto",
        bootArgs: "console=ttyS0",
        rootfsSizeMb: 1,
        k8sRootfsSizeMb: 4096,
        maxExtraDisks: 4,
        maxExtraDiskMb: 1024,
        maxRootfsSizeMb: 8192,
        pidsMax: 64,
        newPidNs: true,
        snapshotEnabled: false,
        snapshotRuntimes: ["k8s-cluster"],
        snapshotMaxEntries: 12,
        snapshotMaxConcurrentBuilds: 1,
        snapshotDir: path.join(poolDir, "snapshots"),
        workingDir: workDir,
      },
      imageCache,
    )

    vi.spyOn(jailer, "launchVm").mockResolvedValue(sampleMeta)
    vi.spyOn(jailer, "getVmMetadata").mockReturnValue(sampleMeta)
    vi.spyOn(jailer, "inspectVm").mockReturnValue({
      exists: true,
      running: true,
    })
    vi.spyOn(jailer, "isVmOomKilled").mockReturnValue(false)
    vi.spyOn(jailer, "killVm").mockResolvedValue({ ok: true })
    vi.spyOn(jailer, "destroyVm").mockResolvedValue(undefined)
    vi.spyOn(jailer, "listExpiredSessions").mockReturnValue(["vm-expired-1"])
    vi.spyOn(jailer, "reapOrphans").mockResolvedValue(1)

    const clientMock: VmAgentClientLike = {
      exec: vi.fn().mockResolvedValue({
        stdout: "ok\n",
        stderr: "",
        exitCode: 0,
        timedOut: false,
        truncated: false,
        pid: 100,
      }),
      verify: vi.fn().mockResolvedValue({
        stdout: JSON.stringify({
          passed: true,
          score: 1,
          max_score: 1,
          checks: [{ name: "service-active", passed: true }],
        }),
        stderr: "",
        exitCode: 0,
        timedOut: false,
        truncated: false,
        pid: 101,
      }),
      snapshot: vi.fn().mockResolvedValue({
        snapshot: JSON.stringify({ "out.txt": "done\n" }),
        fileCount: 1,
        rawBytes: 5,
      }),
      attachPty: vi.fn().mockResolvedValue({
        stream: {} as never,
        writeInput: () => true,
        resize: () => true,
        close: () => undefined,
      }),
    }

    const backend = new FirecrackerBackend({
      poolDir,
      chrootBaseDir,
      kernelPath,
      agentDiskPath,
      workingDir: workDir,
      imageCache,
      jailer,
      createVmAgentClient: () => clientMock,
    })

    return { dir, workDir, backend, imageCache, jailer, clientMock, sampleMeta }
  }

  it("handles init, prepareImage, startInstance (session & submission with /input.sh staging), exec, and execSessionCommand", async () => {
    const { dir, backend, clientMock, jailer } = createWiredBackend()

    await backend.init()
    await backend.prepareImage("easyshell-problems/systemd-1")

    // Session start
    const sessRes = await backend.startInstance({
      mode: "session",
      instanceName: "vm-sess-1",
      image: "easyshell-problems/systemd-1",
      runtime: "linux-systemd",
      limits: { memoryMb: 512, cpus: 2, networkMode: "none" },
      sessionDir: path.join(dir, "sess"),
      expiresAtMs: Date.now() + 60_000,
    })
    expect(sessRes.exitCode).toBe(0)
    expect(sessRes.hasTrustedShell).toBe(true)

    // Submission start stages /input.sh over vsock
    const inputPath = path.join(dir, "input.sh")
    fs.writeFileSync(inputPath, "echo hello\n")
    const subRes = await backend.startInstance({
      mode: "submission",
      instanceName: "vm-sub-1",
      image: "easyshell-problems/systemd-1",
      runtime: "linux-systemd",
      limits: { memoryMb: 256, cpus: 1, networkMode: "none" },
      inputPath,
    })
    expect(subRes.exitCode).toBe(0)
    expect(clientMock.exec).toHaveBeenCalledWith(
      expect.objectContaining({
        command: "/bin/sh",
        args: ["-c", "cat > /input.sh && chmod 0444 /input.sh"],
      }),
      Buffer.from("echo hello\n"),
    )

    // Exec parses numeric uid:gid
    const execRes = await backend.exec({
      instanceName: "vm-sess-1",
      command: ["systemctl", "status", "nginx"],
      workdir: "/home",
      user: "1000:1000",
      timeoutMs: 5_000,
    })
    expect(execRes).toEqual({ stdout: "ok\n", stderr: "", exitCode: 0 })
    expect(clientMock.exec).toHaveBeenLastCalledWith(
      expect.objectContaining({
        command: "systemctl",
        args: ["status", "nginx"],
        uid: 1000,
        gid: 1000,
        closeStdin: true,
      }),
      undefined,
    )

    // execSessionCommand success & timeout
    expect(
      await backend.execSessionCommand({
        instanceName: "vm-sess-1",
        command: "whoami",
        timeoutMs: 2_000,
      }),
    ).toEqual({ status: "success", stdout: "ok\n", stderr: "" })

    vi.mocked(clientMock.exec).mockRejectedValueOnce(
      new VmAgentTimeoutError("timed out"),
    )
    expect(
      await backend.execSessionCommand({
        instanceName: "vm-sess-1",
        command: "sleep 10",
        timeoutMs: 100,
      }),
    ).toMatchObject({ status: "error", type: "took_too_long" })

    // Not running returns session_not_running and attachPty returns null
    vi.mocked(jailer.inspectVm).mockReturnValueOnce({
      exists: false,
      running: false,
    })
    expect(
      await backend.execSessionCommand({
        instanceName: "vm-gone",
        command: "pwd",
        timeoutMs: 1_000,
      }),
    ).toMatchObject({ status: "error", type: "session_not_running" })

    vi.mocked(jailer.inspectVm).mockReturnValueOnce({
      exists: false,
      running: false,
    })
    expect(await backend.attachPty({ instanceName: "vm-gone" })).toBeNull()
  })

  it("verifyLive validates LiveVerifyResultSchema and fails closed on invalid JSON, RPC error, timeout, or bad command", async () => {
    const { backend, clientMock } = createWiredBackend()

    // 1. Valid JSON -> exec_result
    const okOutcome = await backend.verifyLive({
      kind: "script",
      instanceName: "vm-sess-1",
      verifyScript: "echo valid",
      timeoutMs: 5_000,
    })
    expect(okOutcome.status).toBe("exec_result")
    expect(clientMock.verify).toHaveBeenCalledWith(
      "echo valid",
      expect.objectContaining({ cwd: "/home", timeoutMs: 5_000 }),
    )

    // 2. Garbage stdout with exitCode=0 -> MUST fail closed (integrity_error with passed: false)!
    vi.mocked(clientMock.verify).mockResolvedValueOnce({
      stdout: "totally not valid json",
      stderr: "",
      exitCode: 0,
      timedOut: false,
      truncated: false,
      pid: 102,
    })
    const badJsonOutcome = await backend.verifyLive({
      kind: "script",
      instanceName: "vm-sess-1",
      verifyScript: "echo garbage",
      timeoutMs: 5_000,
    })
    expect(badJsonOutcome.status).toBe("integrity_error")
    if (badJsonOutcome.status === "integrity_error") {
      expect(badJsonOutcome.result.passed).toBe(false)
      expect(badJsonOutcome.result.score).toBe(0)
    }

    // 3. RPC exception -> fail closed!
    vi.mocked(clientMock.verify).mockRejectedValueOnce(
      new Error("vsock connection reset"),
    )
    const rpcErrOutcome = await backend.verifyLive({
      kind: "script",
      instanceName: "vm-sess-1",
      verifyScript: "echo fail",
      timeoutMs: 5_000,
    })
    expect(rpcErrOutcome.status).toBe("integrity_error")
    if (rpcErrOutcome.status === "integrity_error") {
      expect(rpcErrOutcome.result.passed).toBe(false)
      expect(rpcErrOutcome.error).toContain("vsock connection reset")
    }

    // 4. Timeout -> timedOut=true exec_result
    vi.mocked(clientMock.verify).mockResolvedValueOnce({
      stdout: "",
      stderr: "",
      exitCode: 137,
      timedOut: true,
      truncated: false,
      pid: 103,
    })
    const timeoutOutcome = await backend.verifyLive({
      kind: "script",
      instanceName: "vm-sess-1",
      verifyScript: "sleep 60",
      timeoutMs: 1_000,
    })
    expect(timeoutOutcome).toMatchObject({
      status: "exec_result",
      execResult: { timedOut: true },
    })

    // 5. Unsafe verify_command rejected fail-closed
    const unsafeCmd = await backend.verifyLive({
      kind: "command",
      instanceName: "vm-sess-1",
      verifyCommand: "/verify.sh; rm -rf /",
      timeoutMs: 1_000,
    })
    expect(unsafeCmd.status).toBe("integrity_error")

    // 6. Valid trailing JSON line + kind="command" + VmAgentTimeoutError + truncation + missing VM
    vi.mocked(clientMock.verify).mockResolvedValueOnce({
      stdout:
        'running checks...\n{"passed":true,"score":1,"max_score":1,"checks":[{"name":"ok","passed":true}]}\n',
      stderr: "",
      exitCode: 0,
      timedOut: false,
      truncated: false,
      pid: 104,
    })
    expect(
      (
        await backend.verifyLive({
          kind: "script",
          instanceName: "vm-sess-1",
          verifyScript: "echo ok",
          timeoutMs: 5_000,
        })
      ).status,
    ).toBe("exec_result")

    vi.mocked(clientMock.exec).mockResolvedValueOnce({
      stdout: JSON.stringify({
        passed: true,
        score: 1,
        max_score: 1,
        checks: [{ name: "cmd", passed: true }],
      }),
      stderr: "",
      exitCode: 0,
      timedOut: false,
      truncated: false,
      pid: 105,
    })
    expect(
      (
        await backend.verifyLive({
          kind: "command",
          instanceName: "vm-sess-1",
          verifyCommand: "/verify.sh",
          timeoutMs: 5_000,
        })
      ).status,
    ).toBe("exec_result")

    vi.mocked(clientMock.verify).mockRejectedValueOnce(
      new VmAgentTimeoutError("rpc timed out"),
    )
    expect(
      await backend.verifyLive({
        kind: "script",
        instanceName: "vm-sess-1",
        verifyScript: "sleep 99",
        timeoutMs: 100,
      }),
    ).toMatchObject({ status: "exec_result", execResult: { timedOut: true } })
  })

  it("handles startInstance errors, exec timeouts, attachPty success/failure, inspect/oom/kill, and strict destroyInstance", async () => {
    const { dir, workDir, backend, clientMock, jailer } = createWiredBackend()

    // inspectInstance, isOomKilled, killInstance
    expect(await backend.inspectInstance("vm-sess-1")).toEqual({
      exists: true,
      running: true,
    })
    expect(await backend.isOomKilled("vm-sess-1")).toBe(false)
    expect(await backend.killInstance("vm-sess-1")).toEqual({ ok: true })

    // attachPty success & error fallback to null
    expect(
      await backend.attachPty({ instanceName: "vm-sess-1" }),
    ).not.toBeNull()
    vi.mocked(clientMock.attachPty).mockRejectedValueOnce(new Error("refused"))
    expect(await backend.attachPty({ instanceName: "vm-sess-1" })).toBeNull()

    // exec empty command error & VmAgentTimeoutError
    await expect(
      backend.exec({ instanceName: "vm-sess-1", command: [] }),
    ).rejects.toThrow(/non-empty command/)
    vi.mocked(clientMock.exec).mockRejectedValueOnce(
      new VmAgentTimeoutError("exec timeout"),
    )
    expect(
      await backend.exec({
        instanceName: "vm-sess-1",
        command: ["sleep", "5"],
      }),
    ).toMatchObject({ timedOut: true, exitCode: -1 })

    // execSessionCommand ECONNREFUSED & generic error
    vi.mocked(clientMock.exec).mockRejectedValueOnce(
      Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
    )
    expect(
      await backend.execSessionCommand({
        instanceName: "vm-sess-1",
        command: "id",
        timeoutMs: 1_000,
      }),
    ).toMatchObject({ status: "error", type: "session_not_running" })

    vi.mocked(clientMock.exec).mockRejectedValueOnce(new Error("rpc oops"))
    expect(
      await backend.execSessionCommand({
        instanceName: "vm-sess-1",
        command: "id",
        timeoutMs: 1_000,
      }),
    ).toMatchObject({ status: "error", type: "session_error" })

    // startInstance failure returns exitCode 1
    vi.mocked(jailer.launchVm).mockRejectedValueOnce(new Error("kvm busy"))
    const failedStart = await backend.startInstance({
      mode: "session",
      instanceName: "vm-fail",
      image: "easyshell-problems/systemd-1",
      limits: { memoryMb: 512, cpus: 2, networkMode: "none" },
      sessionDir: path.join(dir, "s"),
      expiresAtMs: Date.now() + 10_000,
    })
    expect(failedStart.exitCode).toBe(1)
    expect(failedStart.stderr).toContain("kvm busy")

    // Submission /input.sh staging failure tears down VM
    const inputPath = path.join(dir, "input-fail.sh")
    fs.writeFileSync(inputPath, "echo hi")
    vi.mocked(clientMock.exec).mockResolvedValueOnce({
      stdout: "",
      stderr: "disk full",
      exitCode: 1,
      timedOut: false,
      truncated: false,
      pid: 200,
    })
    const stageFail = await backend.startInstance({
      mode: "submission",
      instanceName: "vm-stage-fail",
      image: "easyshell-problems/systemd-1",
      limits: { memoryMb: 512, cpus: 2, networkMode: "none" },
      inputPath,
    })
    expect(stageFail.exitCode).toBe(1)
    expect(jailer.destroyVm).toHaveBeenCalledWith("vm-stage-fail")

    // snapshotHome invalid JSON returns error
    vi.mocked(clientMock.snapshot).mockResolvedValueOnce({
      snapshot: "{bad-json",
      fileCount: 0,
      rawBytes: 0,
    })
    expect(await backend.snapshotHome("vm-sess-1")).toMatchObject({
      status: "error",
    })

    // destroyInstance bestEffort=false propagates error and removes session/sidecar dirs
    const sessDir = path.join(workDir, "sessions", "vm-sess-1")
    const scDir = path.join(workDir, "sidecars", "vm-sess-1")
    fs.mkdirSync(sessDir, { recursive: true })
    fs.mkdirSync(scDir, { recursive: true })
    await backend.destroyInstance({
      instanceName: "vm-sess-1",
      cleanupDirs: ["session", "sidecar"],
      bestEffort: false,
    })
    expect(fs.existsSync(sessDir)).toBe(false)
    expect(fs.existsSync(scDir)).toBe(false)

    vi.mocked(jailer.destroyVm).mockRejectedValueOnce(new Error("busy"))
    await expect(
      backend.destroyInstance({
        instanceName: "vm-sess-1",
        bestEffort: false,
      }),
    ).rejects.toThrow("busy")
  })

  it("handles snapshotHome (ok, too_large, timeout), destroyInstance, listExpiredSessions, and recoverOrphans", async () => {
    const { workDir, backend, clientMock, jailer } = createWiredBackend()

    // snapshotHome ok / too_large / timeout
    expect(await backend.snapshotHome("vm-sess-1")).toEqual({
      status: "ok",
      fs: { "out.txt": "done\n" },
    })
    vi.mocked(clientMock.snapshot).mockRejectedValueOnce(
      new VmAgentRpcError("too big", "snapshot_too_large"),
    )
    expect(await backend.snapshotHome("vm-sess-1")).toEqual({
      status: "too_large",
    })
    vi.mocked(clientMock.snapshot).mockRejectedValueOnce(
      new VmAgentTimeoutError("timeout"),
    )
    expect(await backend.snapshotHome("vm-sess-1")).toEqual({
      status: "timeout",
    })

    // destroyInstance cleans VM and host working dirs
    const subDir = path.join(workDir, "submissions", "vm-sess-1")
    fs.mkdirSync(subDir, { recursive: true })
    const dRes = await backend.destroyInstance({
      instanceName: "vm-sess-1",
      cleanupDirs: ["submission"],
    })
    expect(dRes).toEqual({ networkRemoved: true })
    expect(jailer.destroyVm).toHaveBeenCalledWith("vm-sess-1")
    expect(fs.existsSync(subDir)).toBe(false)

    // listExpiredSessions
    expect(await backend.listExpiredSessions()).toEqual(["vm-expired-1"])

    // recoverOrphans checks SQLite active jobs + in-flight status
    const db = new Database(":memory:")
    migrate(db)
    db.prepare(
      `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at)
       VALUES (?,?,?,?,?,?)`,
    ).run("job-1", "vm-active", "img", "session", "running", Date.now())

    let observedActiveCheck: ((id: string) => boolean) | undefined
    vi.mocked(jailer.reapOrphans).mockImplementationOnce(async (isActive) => {
      observedActiveCheck = isActive
      return 1
    })

    const rec = await backend.recoverOrphans({
      db,
      isJobInFlight: () => false,
    })
    expect(rec).toEqual({ removedNetworks: 0 })
    expect(observedActiveCheck?.("vm-active")).toBe(true)
    expect(observedActiveCheck?.("vm-orphan")).toBe(false)
    db.close()
  })

  it("applies per-runtime rootfsSizeMb / bootTimeoutMs defaults, per-problem overrides, and extraDisks forwarding", async () => {
    const { dir, backend, imageCache, jailer } = createWiredBackend()

    // 1. k8s-cluster defaults: rootfsSizeMb=4096, bootTimeoutMs=45_000
    await backend.startInstance({
      mode: "session",
      instanceName: "vm-k8s-1",
      image: "easyshell-problems/ckad-pod-1",
      runtime: "k8s-cluster",
      limits: { memoryMb: 768, cpus: 2, networkMode: "none" },
      sessionDir: path.join(dir, "k8s-sess"),
      expiresAtMs: Date.now() + 60_000,
    })

    expect(imageCache.prepareImage).toHaveBeenLastCalledWith(
      "easyshell-problems/ckad-pod-1",
      expect.objectContaining({ runtime: "k8s-cluster", rootfsSizeMb: 4096 }),
    )
    expect(jailer.launchVm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "vm-k8s-1",
        runtime: "k8s-cluster",
        vcpus: 2,
        memMib: 768,
        bootTimeoutMs: 45_000,
      }),
    )

    // 2. linux-systemd with extraDisks + per-problem rootfsSizeMb override (3072) + bootTimeoutMs=15_000
    await backend.startInstance({
      mode: "session",
      instanceName: "vm-lvm-2",
      image: "easyshell-problems/lfcs-lvm-1",
      runtime: "linux-systemd",
      limits: {
        memoryMb: 384,
        cpus: 1,
        networkMode: "none",
        extraDisks: [{ size_mb: 256 }, { size_mb: 256 }],
        rootfsSizeMb: 3072,
      },
      sessionDir: path.join(dir, "lvm-sess"),
      expiresAtMs: Date.now() + 60_000,
    })

    expect(imageCache.prepareImage).toHaveBeenLastCalledWith(
      "easyshell-problems/lfcs-lvm-1",
      expect.objectContaining({ runtime: "linux-systemd", rootfsSizeMb: 3072 }),
    )
    expect(jailer.launchVm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "vm-lvm-2",
        runtime: "linux-systemd",
        extraDisks: [{ size_mb: 256 }, { size_mb: 256 }],
        bootTimeoutMs: 15_000,
      }),
    )

    // 3. prepareImage forwards runtime-appropriate rootfsSizeMb
    await backend.prepareImage("easyshell-problems/ckad-netpol-1", {
      runtime: "k8s-cluster",
    })
    expect(imageCache.prepareImage).toHaveBeenLastCalledWith(
      "easyshell-problems/ckad-netpol-1",
      expect.objectContaining({ runtime: "k8s-cluster", rootfsSizeMb: 4096 }),
    )
  })

  it("uses snapshot restore for eligible runtimes, falls back gracefully to cold boot on error, bypasses extraDisks, and protects active builder VMs from orphan reaping", async () => {
    const { dir, workDir, imageCache, jailer, clientMock, sampleMeta } =
      createWiredBackend()
    const poolDir = path.join(dir, "pool")
    const chrootBaseDir = path.join(dir, "jailer")
    const kernelPath = path.join(dir, "vmlinux")
    const agentDiskPath = path.join(dir, "agent.ext4")
    const snapDir = path.join(poolDir, "snapshots")

    const snapshotCache = new FirecrackerSnapshotCache(
      {
        kernelPath,
        agentDiskPath,
        bootArgs: "console=ttyS0",
        vsockPort: 10789,
      },
      jailer,
      { snapshotsDir: snapDir, maxEntries: 12 },
    )

    const fakeSnapshot = {
      cacheKey: "b".repeat(64),
      dirPath: path.join(snapDir, "b".repeat(64)),
      vmstatePath: path.join(snapDir, "b".repeat(64), "snapshot.vmstate"),
      memPath: path.join(snapDir, "b".repeat(64), "snapshot.mem"),
      rootfsPath: path.join(snapDir, "b".repeat(64), "rootfs.ext4"),
      metaPath: path.join(snapDir, "b".repeat(64), "meta.json"),
      vcpus: 2,
      memMib: 768,
      cid: 3,
      metadata: {
        key: "b".repeat(64),
        digest: "a".repeat(64),
        runtime: "k8s-cluster" as const,
        image: "easyshell-problems/ckad-pod-1",
        createdAt: new Date().toISOString(),
        vcpus: 2,
        memMib: 768,
        rootfsSizeMb: 4096,
        cid: 3,
      },
      cached: true,
    }

    const ensureSnapshotSpy = vi
      .spyOn(snapshotCache, "ensureSnapshot")
      .mockResolvedValue(fakeSnapshot)
    const isActiveBuilderSpy = vi
      .spyOn(snapshotCache, "isActiveBuilderVm")
      .mockImplementation((id) => id === "snap-builder-live")
    const restoreVmSpy = vi
      .spyOn(jailer, "restoreVm")
      .mockResolvedValue({ ...sampleMeta, id: "vm-k8s-snap", cid: 3 })
    vi.mocked(jailer.launchVm).mockClear()

    const backend = new FirecrackerBackend({
      poolDir,
      chrootBaseDir,
      kernelPath,
      agentDiskPath,
      workingDir: workDir,
      snapshotEnabled: true,
      snapshotRuntimes: ["k8s-cluster"],
      snapshotDir: snapDir,
      imageCache,
      jailer,
      snapshotCache,
      createVmAgentClient: () => clientMock,
    })

    await backend.init()
    expect(fs.existsSync(snapDir)).toBe(true)

    // 1. Eligible k8s-cluster VM restores from snapshot without calling launchVm
    const snapRes = await backend.startInstance({
      mode: "session",
      instanceName: "vm-k8s-snap",
      image: "easyshell-problems/ckad-pod-1",
      runtime: "k8s-cluster",
      limits: { memoryMb: 768, cpus: 2, networkMode: "none" },
      sessionDir: path.join(dir, "k8s-snap-sess"),
      expiresAtMs: Date.now() + 60_000,
    })
    expect(snapRes.exitCode).toBe(0)
    expect(ensureSnapshotSpy).toHaveBeenCalledTimes(1)
    expect(restoreVmSpy).toHaveBeenCalledTimes(1)
    expect(jailer.launchVm).not.toHaveBeenCalled()

    // 2. Snapshot restore failure falls back cleanly to normal cold boot (launchVm)
    restoreVmSpy.mockRejectedValueOnce(new Error("corrupt vmstate CRC"))
    const fallbackRes = await backend.startInstance({
      mode: "session",
      instanceName: "vm-k8s-fallback",
      image: "easyshell-problems/ckad-pod-1",
      runtime: "k8s-cluster",
      limits: { memoryMb: 768, cpus: 2, networkMode: "none" },
      sessionDir: path.join(dir, "k8s-fb-sess"),
      expiresAtMs: Date.now() + 60_000,
    })
    expect(fallbackRes.exitCode).toBe(0)
    expect(jailer.launchVm).toHaveBeenCalledTimes(1)

    // 3. extraDisks bypasses snapshot cleanly even on eligible runtime
    ensureSnapshotSpy.mockClear()
    restoreVmSpy.mockClear()
    vi.mocked(jailer.launchVm).mockClear()
    await backend.startInstance({
      mode: "session",
      instanceName: "vm-k8s-disks",
      image: "easyshell-problems/ckad-pod-1",
      runtime: "k8s-cluster",
      limits: {
        memoryMb: 768,
        cpus: 2,
        networkMode: "none",
        extraDisks: [{ size_mb: 128 }],
      },
      sessionDir: path.join(dir, "k8s-disk-sess"),
      expiresAtMs: Date.now() + 60_000,
    })
    expect(ensureSnapshotSpy).not.toHaveBeenCalled()
    expect(restoreVmSpy).not.toHaveBeenCalled()
    expect(jailer.launchVm).toHaveBeenCalledTimes(1)

    // 4. Non-listed runtime (linux-systemd) bypasses snapshot cleanly
    vi.mocked(jailer.launchVm).mockClear()
    await backend.startInstance({
      mode: "session",
      instanceName: "vm-systemd-nosnap",
      image: "easyshell-problems/systemd-1",
      runtime: "linux-systemd",
      limits: { memoryMb: 512, cpus: 2, networkMode: "none" },
      sessionDir: path.join(dir, "sd-sess"),
      expiresAtMs: Date.now() + 60_000,
    })
    expect(ensureSnapshotSpy).not.toHaveBeenCalled()
    expect(jailer.launchVm).toHaveBeenCalledTimes(1)

    // 5. recoverOrphans protects active snapshot builder VMs from reaping
    const db = new Database(":memory:")
    migrate(db)
    let observedActiveCheck: ((id: string) => boolean) | undefined
    vi.mocked(jailer.reapOrphans).mockImplementationOnce(async (isActive) => {
      observedActiveCheck = isActive
      return 0
    })
    await backend.recoverOrphans({ db, isJobInFlight: () => false })
    expect(observedActiveCheck?.("snap-builder-live")).toBe(true)
    expect(observedActiveCheck?.("snap-builder-crashed")).toBe(false)
    expect(isActiveBuilderSpy).toHaveBeenCalled()
    db.close()
  })
})

describe("firecracker/FirecrackerBackend start-time memory admission (#692)", () => {
  const KEY = "job-1"

  function createSnapshotBackend() {
    const dir = makeTempDir("fc-mem")
    const image = "easyshell-problems/ckad-pod-1"
    const kernelPath = path.join(dir, "vmlinux")
    const agentDiskPath = path.join(dir, "agent.ext4")
    const inputPath = path.join(dir, "input.sh")
    for (const file of [kernelPath, agentDiskPath, inputPath]) {
      fs.writeFileSync(file, "x")
    }
    const backend = new FirecrackerBackend({
      poolDir: path.join(dir, "pool"),
      chrootBaseDir: path.join(dir, "jailer"),
      kernelPath,
      agentDiskPath,
      workingDir: path.join(dir, "work"),
      snapshotEnabled: true,
      snapshotRuntimes: ["k8s-cluster"],
      createVmAgentClient: () =>
        ({
          exec: vi.fn().mockResolvedValue({
            stdout: "",
            stderr: "",
            exitCode: 0,
            timedOut: false,
            truncated: false,
            pid: 1,
          }),
        }) as unknown as VmAgentClientLike,
    })
    const internals = backend as unknown as {
      imageCache: InstanceType<typeof FirecrackerImageCache>
      jailer: InstanceType<typeof FirecrackerJailer>
      snapshotCache: InstanceType<typeof FirecrackerSnapshotCache>
    }
    vi.spyOn(internals.imageCache, "getPreparedImageForRef").mockReturnValue({
      imageRef: image,
      fullImageRef: image,
      digest: "a".repeat(64),
      ext4Path: path.join(dir, "base.ext4"),
      cached: true,
    })
    const vm = { id: "vm-1" } as VmInstanceMetadata
    const launchVm = vi
      .spyOn(internals.jailer, "launchVm")
      .mockResolvedValue(vm)
    const restoreVm = vi
      .spyOn(internals.jailer, "restoreVm")
      .mockResolvedValue(vm)
    const ensureSnapshot = vi
      .spyOn(internals.snapshotCache, "ensureSnapshot")
      .mockResolvedValue({} as never)

    const limits = { memoryMb: 768, cpus: 2, networkMode: "none" as const }
    const startSubmission = () =>
      backend.startInstance({
        mode: "submission",
        instanceName: "vm-1",
        image,
        runtime: "k8s-cluster",
        limits,
        inputPath,
        memoryReservationKey: KEY,
      })
    const startSession = (startDeadlineAtMs: number) =>
      backend.startInstance({
        mode: "session",
        instanceName: "vm-1",
        image,
        runtime: "k8s-cluster",
        limits,
        sessionDir: dir,
        expiresAtMs: Date.now() + 60_000,
        startDeadlineAtMs,
      })
    return {
      launchVm,
      restoreVm,
      ensureSnapshot,
      startSubmission,
      startSession,
    }
  }

  const refuseBuild = () =>
    new SnapshotUnavailableError("insufficient_memory", "no memory")

  it("raises the workload's own 256 MiB reservation to the real cold-boot cost instead of charging both", async () => {
    const { ensureSnapshot, launchVm, startSubmission } =
      createSnapshotBackend()
    ensureSnapshot.mockRejectedValue(new Error("builder crashed"))
    // Exactly 832 MiB schedulable (768 + 64), 256 of it already held by the job.
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 1_344 }))
    reserveWarmupMemory(KEY, 256)
    launchVm.mockImplementation(async () => {
      expect(getPendingWarmupMemoryMb(Date.now() + 60 * 60_000)).toBe(832)
      return { id: "vm-1" } as VmInstanceMetadata
    })

    const result = await startSubmission()

    expect(result.exitCode).toBe(0)
    expect(launchVm).toHaveBeenCalledTimes(1)
    expect(getPendingWarmupMemoryMb()).toBe(832)
    // Once booted it decays like any other warmup reservation.
    expect(getPendingWarmupMemoryMb(Date.now() + 15_001)).toBe(0)
  })

  it("cold-boots when only the build is refused, and reports at-capacity when the cold boot does not fit either", async () => {
    const { ensureSnapshot, launchVm, startSubmission } =
      createSnapshotBackend()
    ensureSnapshot.mockRejectedValue(refuseBuild())
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 1_344 }))
    expect((await startSubmission()).exitCode).toBe(0)
    expect(launchVm).toHaveBeenCalledTimes(1)

    clearWarmupReservations()
    launchVm.mockClear()
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 1_343 }))
    reserveWarmupMemory(KEY, 256)
    expect(await startSubmission()).toMatchObject({
      exitCode: 1,
      atCapacity: true,
      stderr: "runner insufficient free memory",
    })
    expect(launchVm).not.toHaveBeenCalled()
    expect(getPendingWarmupMemoryMb()).toBe(0)
  })

  it("re-checks memory before a restore whose admission reservation expired during the build", async () => {
    const { restoreVm, launchVm, startSubmission } = createSnapshotBackend()
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 700 }))
    expect(await startSubmission()).toMatchObject({ atCapacity: true })
    expect(restoreVm).not.toHaveBeenCalled()
    expect(launchVm).not.toHaveBeenCalled()

    // Still within its admission reservation: not charged or refused again.
    reserveWarmupMemory(KEY, 256)
    expect((await startSubmission()).exitCode).toBe(0)
    expect(getPendingWarmupMemoryMb()).toBe(256)
  })

  it("never cold-boots around a busy build queue or a draining runner", async () => {
    const { ensureSnapshot, launchVm, startSubmission } =
      createSnapshotBackend()
    for (const reason of [
      "queue_timeout",
      "wait_timeout",
      "draining",
    ] as const) {
      ensureSnapshot.mockRejectedValueOnce(
        new SnapshotUnavailableError(reason, reason),
      )
      expect(await startSubmission()).toMatchObject({
        exitCode: 1,
        atCapacity: true,
        stderr: reason,
      })
    }
    expect(launchVm).not.toHaveBeenCalled()
    expect(getPendingWarmupMemoryMb()).toBe(0)
  })

  it("keeps boot failures distinct from capacity and releases their reservation", async () => {
    const { restoreVm, launchVm, startSubmission } = createSnapshotBackend()
    restoreVm.mockRejectedValue(new Error("corrupt vmstate"))
    launchVm.mockRejectedValue(new Error("kvm busy"))
    const result = await startSubmission()
    expect(result).toMatchObject({ exitCode: 1, stderr: "kvm busy" })
    expect(result.atCapacity).toBeUndefined()
    expect(getPendingWarmupMemoryMb()).toBe(0)
  })

  it("limits only sessions, whose create call is synchronous, to the time left before their deadline", async () => {
    const { ensureSnapshot, startSession, startSubmission } =
      createSnapshotBackend()
    await startSession(Date.now() + 120_000)
    const waitTimeoutMs = ensureSnapshot.mock.calls[0]![0].waitTimeoutMs!
    expect(waitTimeoutMs).toBeLessThanOrEqual(75_000)
    expect(waitTimeoutMs).toBeGreaterThan(70_000)

    await startSubmission()
    expect(ensureSnapshot.mock.calls[1]![0]).not.toHaveProperty("waitTimeoutMs")
  })
})
