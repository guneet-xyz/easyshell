import type { ChildProcess } from "node:child_process"
import { EventEmitter } from "node:events"
import fs from "node:fs"
import path from "node:path"
import { PassThrough } from "node:stream"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { FirecrackerApiLike } from "../../../src/runtime/firecracker/jailer"

vi.mock("../../../src/env", () => ({
  env: {
    WORKING_DIR: "/tmp/opencode/easyshell-fc-jailer-test",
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
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

const { resolveFirecrackerConfig } =
  await import("../../../src/runtime/firecracker/config")
const { FirecrackerImageCache } =
  await import("../../../src/runtime/firecracker/image-cache")
const {
  allocateGuestCid,
  buildJailerArgs,
  clampExtraDisks,
  FirecrackerJailer,
  isOwnedFirecrackerProcess,
  isSafeJailerId,
  validateJailerId,
} = await import("../../../src/runtime/firecracker/jailer")

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  const dir = fs.mkdtempSync(`/tmp/opencode/${prefix}-`)
  tempDirs.push(dir)
  return dir
}

function writeFakeProcCmdline(
  procDir: string,
  pid: number,
  argv: string[],
): void {
  const pidDir = path.join(procDir, String(pid))
  fs.mkdirSync(pidDir, { recursive: true })
  fs.writeFileSync(path.join(pidDir, "cmdline"), `${argv.join("\0")}\0`)
}

function makeFakeChild(
  pid: number,
): ChildProcess & EventEmitter & { stderr: PassThrough; stdout: PassThrough } {
  const ee = new EventEmitter() as ChildProcess &
    EventEmitter & { stderr: PassThrough; stdout: PassThrough }
  Object.defineProperty(ee, "pid", { value: pid })
  ee.stdout = new PassThrough()
  ee.stderr = new PassThrough()
  ee.unref = vi.fn(() => ee)
  return ee
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe("firecracker/jailer ID validation, args, CID, and /proc safety", () => {
  it("sanitizes VM IDs and blocks underscores and path traversal", () => {
    expect(
      isSafeJailerId("easyshell-550e8400-e29b-41d4-a716-446655440000"),
    ).toBe(true)
    expect(isSafeJailerId("vm-123-ABC")).toBe(true)

    for (const bad of [
      "",
      "vm_123-ABC",
      "../escape",
      "a/b",
      "vm.with.dot",
      "vm with space",
      "vm\0nul",
      "a".repeat(65),
    ]) {
      expect(isSafeJailerId(bad)).toBe(false)
      expect(() => validateJailerId(bad)).toThrow(/Invalid Firecracker VM id/)
    }
  })

  it("builds jailer CLI arguments with cgroup v2 limits, short /fc.sock, and optional --new-pid-ns", () => {
    const args = buildJailerArgs({
      id: "vm-01",
      firecrackerBin: "/usr/local/bin/firecracker",
      uid: 1001,
      gid: 1002,
      chrootBaseDir: "/srv/jailer",
      cpusQuota: 1.5,
      memMib: 512,
      pidsMax: 64,
      newPidNs: true,
    })

    expect(args).toEqual([
      "--id",
      "vm-01",
      "--exec-file",
      "/usr/local/bin/firecracker",
      "--uid",
      "1001",
      "--gid",
      "1002",
      "--chroot-base-dir",
      "/srv/jailer",
      "--cgroup-version",
      "2",
      "--cgroup",
      "cpu.max=150000 100000",
      "--cgroup",
      `memory.max=${(512 + 64) * 1024 * 1024}`,
      "--cgroup",
      "pids.max=64",
      "--new-pid-ns",
      "--",
      "--api-sock",
      "/fc.sock",
    ])

    const noPidNs = buildJailerArgs({
      id: "vm-02",
      firecrackerBin: "/usr/local/bin/firecracker",
      uid: 1000,
      gid: 1000,
      chrootBaseDir: "/srv/jailer",
      cpusQuota: 0.05,
      memMib: 256,
      pidsMax: 32,
      newPidNs: false,
    })
    expect(noPidNs).not.toContain("--new-pid-ns")
    expect(noPidNs).toContain("cpu.max=10000 100000")
    expect(noPidNs).toContain(`memory.max=${(256 + 64) * 1024 * 1024}`)

    // Snapshot builder override raises cgroup memory.max to 2 * memMib + 128 MiB
    // while learner VMs omitting cgroupMemoryOverheadMib stay strictly at memMib + 64 MiB.
    const builderArgs = buildJailerArgs({
      id: "snap-builder-01",
      firecrackerBin: "/usr/local/bin/firecracker",
      uid: 1000,
      gid: 1000,
      chrootBaseDir: "/srv/jailer",
      cpusQuota: 2,
      memMib: 1024,
      cgroupMemoryOverheadMib: 1024 + 128,
      pidsMax: 64,
      newPidNs: true,
    })
    expect(builderArgs).toContain(
      `memory.max=${(2 * 1024 + 128) * 1024 * 1024}`,
    )
  })

  it("verifies /proc/<pid>/cmdline before signaling so recycled PIDs are never killed", () => {
    const procDir = makeTempDir("fc-proc")

    writeFakeProcCmdline(procDir, 4201, [
      "/usr/local/bin/firecracker",
      "--id",
      "vm-alpha",
      "--api-sock",
      "/run/firecracker.socket",
    ])
    writeFakeProcCmdline(procDir, 4202, [
      "/usr/sbin/nginx",
      "-g",
      "daemon off;",
    ])
    writeFakeProcCmdline(procDir, 4203, [
      "/usr/local/bin/firecracker",
      "--id",
      "vm-other",
    ])

    expect(isOwnedFirecrackerProcess(4201, "vm-alpha", { procDir })).toBe(true)
    // Recycled PID running nginx MUST return false!
    expect(isOwnedFirecrackerProcess(4202, "vm-alpha", { procDir })).toBe(false)
    // Firecracker belonging to a different VM ID MUST return false!
    expect(isOwnedFirecrackerProcess(4203, "vm-alpha", { procDir })).toBe(false)
    // Missing PID returns false
    expect(isOwnedFirecrackerProcess(99999, "vm-alpha", { procDir })).toBe(
      false,
    )

    // Inline --id= syntax matches and rejects mismatches
    writeFakeProcCmdline(procDir, 4204, [
      "/usr/local/bin/jailer",
      "--id=vm-inline",
    ])
    expect(isOwnedFirecrackerProcess(4204, "vm-inline", { procDir })).toBe(true)
    expect(isOwnedFirecrackerProcess(4204, "vm-wrong", { procDir })).toBe(false)
  })

  it("allocates guest CIDs >= 3 avoiding collisions", () => {
    const cid1 = allocateGuestCid("vm-a", new Set())
    expect(cid1).toBeGreaterThanOrEqual(3)
    const cid2 = allocateGuestCid("vm-a", new Set([cid1]))
    expect(cid2).toBe(cid1 + 1)
  })

  it("clamps extra_disks count and size_mb against runner ceilings and rejects invalid sizes", () => {
    expect(clampExtraDisks(undefined, 4, 1024)).toEqual([])
    expect(clampExtraDisks([], 4, 1024)).toEqual([])
    expect(
      clampExtraDisks(
        [
          { size_mb: 8 },
          { size_mb: 256 },
          { size_mb: 4096 },
          { size_mb: 512 },
          { size_mb: 128 },
        ],
        3,
        1024,
      ),
    ).toEqual([{ size_mb: 16 }, { size_mb: 256 }, { size_mb: 1024 }])
    expect(() => clampExtraDisks([{ size_mb: 0 }], 4, 1024)).toThrow(
      /Invalid Firecracker extra disk/,
    )
    expect(() => clampExtraDisks([{ size_mb: -32 }], 4, 1024)).toThrow(
      /Invalid Firecracker extra disk/,
    )
  })
})

describe("firecracker/jailer launch, kill, OOM check, and orphan reaping", () => {
  function setupHarness() {
    const root = makeTempDir("fc-jailer")
    const poolDir = path.join(root, "pool")
    const chrootBaseDir = path.join(root, "jailer")
    const procDir = path.join(root, "proc")
    const cgroupRootDir = path.join(root, "cgroup")
    const kernelPath = path.join(root, "vmlinux")
    const agentDiskPath = path.join(root, "agent.ext4")
    const baseExt4Path = path.join(root, "base.ext4")

    fs.mkdirSync(procDir, { recursive: true })
    fs.mkdirSync(cgroupRootDir, { recursive: true })
    fs.writeFileSync(kernelPath, "fake-vmlinux")
    fs.writeFileSync(agentDiskPath, "fake-agent-ext4")
    fs.writeFileSync(baseExt4Path, "fake-rootfs-ext4")

    const config = resolveFirecrackerConfig({
      poolDir,
      chrootBaseDir,
      kernelPath,
      agentDiskPath,
      bootTimeoutMs: 2_000,
      reflinkMode: "auto",
    })

    const imageCache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath,
      reflinkMode: "auto",
      commandRunner: async (file, args) => {
        if (file === "cp") {
          fs.copyFileSync(args[args.length - 2]!, args[args.length - 1]!)
          return { stdout: "", stderr: "", exitCode: 0 }
        }
        return { stdout: "", stderr: "", exitCode: 1 }
      },
    })

    return { root, config, imageCache, procDir, cgroupRootDir, baseExt4Path }
  }

  it("handles --new-pid-ns parent exit 0, tracks real VMM PID from .pid file, never chowns shared kernel/agent, and cleans up cgroup dir", async () => {
    const { config, imageCache, procDir, cgroupRootDir, baseExt4Path } =
      setupHarness()

    const apiCalls: string[] = []
    const apiMock: FirecrackerApiLike = {
      putMachineConfig: vi.fn(async () => {
        apiCalls.push("machine-config")
      }),
      putBootSource: vi.fn(async () => {
        apiCalls.push("boot-source")
      }),
      putDrive: vi.fn(async (d) => {
        apiCalls.push(`drive:${d.drive_id}:ro=${String(d.is_read_only)}`)
      }),
      putVsock: vi.fn(async (v) => {
        apiCalls.push(`vsock:${v.uds_path}`)
      }),
      startInstance: vi.fn(async () => {
        apiCalls.push("start")
      }),
    }

    let healthAttempts = 0
    const healthMock = {
      health: vi.fn(async () => {
        healthAttempts++
        if (healthAttempts === 1) {
          return {
            ok: true as const,
            agentVersion: "0.1.0",
            pid: 12,
            uptimeMs: 100,
            systemdState: "starting",
            ready: false,
          }
        }
        return {
          ok: true as const,
          agentVersion: "0.1.0",
          pid: 12,
          uptimeMs: 250,
          systemdState: "running",
          ready: true,
        }
      }),
    }

    const signalsSent: Array<{ pid: number; signal: NodeJS.Signals | 0 }> = []
    const killProcess = vi.fn((pid: number, signal: NodeJS.Signals | 0) => {
      signalsSent.push({ pid, signal })
      // Simulate process exiting on SIGTERM by removing fake /proc/<pid>
      if (signal === "SIGTERM" || signal === "SIGKILL") {
        fs.rmSync(path.join(procDir, String(pid)), {
          recursive: true,
          force: true,
        })
      }
    })

    const chownedPaths: string[] = []
    const chownFn = vi.fn((filePath: string) => {
      chownedPaths.push(filePath)
    })

    const spawnProcess = vi.fn((_cmd: string, args: readonly string[]) => {
      const idIdx = args.indexOf("--id")
      const vmId = args[idIdx + 1]!
      // Parent jailer runs as PID 5099, clones real Firecracker VMM as PID 5100,
      // writes `<chrootRoot>/firecracker.pid`, and immediately exits with code 0!
      const child = makeFakeChild(5099)
      const chrootRoot = path.join(
        config.chrootBaseDir,
        "firecracker",
        vmId,
        "root",
      )
      writeFakeProcCmdline(procDir, 5100, [
        "/usr/local/bin/firecracker",
        "--id",
        vmId,
      ])
      fs.writeFileSync(path.join(chrootRoot, "firecracker.pid"), "5100\n")
      fs.writeFileSync(path.join(chrootRoot, "fc.sock"), "")
      setImmediate(() => child.emit("exit", 0, null))
      return child
    })

    const jailer = new FirecrackerJailer(config, imageCache, {
      spawnProcess,
      killProcess,
      chownFn,
      createApiClient: () => apiMock,
      createHealthClient: () => healthMock,
      procDir,
      cgroupRootDir,
      apiSocketPollMs: 5,
      healthPollMs: 5,
      killGraceMs: 50,
    })

    const meta = await jailer.launchVm({
      id: "vm-live-1",
      mode: "session",
      runtime: "linux-systemd",
      image: "easyshell-problems/systemd-1",
      baseExt4Path,
      vcpus: 2,
      cpusQuota: 2,
      memMib: 512,
      expiresAtMs: 1_000_000,
    })

    // Recorded PID MUST be the real Firecracker VMM host PID (5100), not exited parent jailer (5099)!
    expect(meta.pid).toBe(5100)
    expect(meta.cid).toBeGreaterThanOrEqual(3)
    expect(meta.apiSocketPath).toBe(path.join(meta.chrootRoot, "fc.sock"))
    expect(meta.vsockPath).toBe(path.join(meta.chrootRoot, "v.sock"))
    expect(apiCalls).toEqual([
      "machine-config",
      "boot-source",
      "drive:rootfs:ro=false",
      "drive:agent:ro=true",
      "vsock:/v.sock",
      "start",
    ])
    expect(healthAttempts).toBe(2)

    // CRITICAL security invariant: shared vmlinux and agent.ext4 MUST NEVER be chowned!
    expect(chownedPaths).toContain(meta.chrootRoot)
    expect(chownedPaths).toContain(path.join(meta.chrootRoot, "rootfs.ext4"))
    expect(chownedPaths).not.toContain(path.join(meta.chrootRoot, "vmlinux"))
    expect(chownedPaths).not.toContain(path.join(meta.chrootRoot, "agent.ext4"))

    // Staged files exist inside chroot root
    expect(fs.existsSync(path.join(meta.chrootRoot, "vmlinux"))).toBe(true)
    expect(fs.existsSync(path.join(meta.chrootRoot, "rootfs.ext4"))).toBe(true)
    expect(fs.existsSync(path.join(meta.chrootRoot, "agent.ext4"))).toBe(true)
    expect(jailer.inspectVm("vm-live-1")).toEqual({
      exists: true,
      running: true,
    })
    expect(jailer.listExpiredSessions(1_500_000)).toEqual(["vm-live-1"])
    expect(jailer.listExpiredSessions(500_000)).toEqual([])

    // Cgroup v2 OOM detection
    expect(jailer.isVmOomKilled("vm-live-1")).toBe(false)
    const cgDir = path.join(cgroupRootDir, "firecracker", "vm-live-1")
    fs.mkdirSync(cgDir, { recursive: true })
    const memEvents = path.join(cgDir, "memory.events")
    fs.writeFileSync(memEvents, "low 0\noom_kill 1\n")
    expect(jailer.isVmOomKilled("vm-live-1")).toBe(true)
    fs.unlinkSync(memEvents) // make empty so rmdirSync removes it on destroy

    // Destroy kills real VMM PID (5100) and removes chroot, instance, and empty cgroup dirs
    await jailer.destroyVm("vm-live-1")
    expect(signalsSent).toEqual([{ pid: 5100, signal: "SIGTERM" }])
    expect(fs.existsSync(meta.chrootDir)).toBe(false)
    expect(fs.existsSync(cgDir)).toBe(false)
    expect(jailer.inspectVm("vm-live-1")).toEqual({
      exists: false,
      running: false,
    })
  })

  it("resolves symlinked firecrackerBin via fs.realpathSync and reserves unique CIDs across concurrent launches", async () => {
    const { root, config, imageCache, procDir, baseExt4Path } = setupHarness()

    const realBin = path.join(root, "firecracker-v1.18.0-x86_64")
    const symlinkBin = path.join(root, "firecracker")
    fs.writeFileSync(realBin, "elf")
    fs.symlinkSync(realBin, symlinkBin)

    const symlinkConfig = {
      ...config,
      firecrackerBin: symlinkBin,
    }

    // Slow down cloneRootfs so two concurrent launchVm calls overlap before instance.json exists
    const slowImageCache = new FirecrackerImageCache({
      poolDir: symlinkConfig.poolDir,
      agentDiskPath: symlinkConfig.agentDiskPath,
      reflinkMode: "auto",
      commandRunner: async (file, args) => {
        if (file === "cp") {
          await new Promise((r) => setTimeout(r, 30))
          fs.copyFileSync(args[args.length - 2]!, args[args.length - 1]!)
          return { stdout: "", stderr: "", exitCode: 0 }
        }
        return { stdout: "", stderr: "", exitCode: 1 }
      },
    })

    let nextPid = 9100
    const jailer = new FirecrackerJailer(symlinkConfig, slowImageCache, {
      spawnProcess: (_cmd, args) => {
        const vmId = args[args.indexOf("--id") + 1]!
        const pid = nextPid++
        const child = makeFakeChild(pid - 100)
        const chrootRoot = path.join(
          symlinkConfig.chrootBaseDir,
          "firecracker-v1.18.0-x86_64",
          vmId,
          "root",
        )
        writeFakeProcCmdline(procDir, pid, [realBin, "--id", vmId])
        fs.writeFileSync(
          path.join(chrootRoot, "firecracker-v1.18.0-x86_64.pid"),
          `${pid}\n`,
        )
        fs.writeFileSync(path.join(chrootRoot, "fc.sock"), "")
        setImmediate(() => child.emit("exit", 0, null))
        return child
      },
      createApiClient: () => ({
        putMachineConfig: vi.fn().mockResolvedValue(undefined),
        putBootSource: vi.fn().mockResolvedValue(undefined),
        putDrive: vi.fn().mockResolvedValue(undefined),
        putVsock: vi.fn().mockResolvedValue(undefined),
        startInstance: vi.fn().mockResolvedValue(undefined),
      }),
      createHealthClient: () => ({
        health: vi.fn().mockResolvedValue({
          ok: true,
          agentVersion: "0.1.0",
          pid: 1,
          uptimeMs: 10,
          ready: true,
        }),
      }),
      procDir,
      apiSocketPollMs: 5,
      healthPollMs: 5,
    })

    expect(jailer.getExecBasename()).toBe("firecracker-v1.18.0-x86_64")
    expect(jailer.getChrootDir("vm-sym-1")).toBe(
      path.join(
        symlinkConfig.chrootBaseDir,
        "firecracker-v1.18.0-x86_64",
        "vm-sym-1",
      ),
    )

    const [m1, m2] = await Promise.all([
      jailer.launchVm({
        id: "vm-sym-1",
        mode: "session",
        runtime: "linux-systemd",
        image: "img",
        baseExt4Path,
        vcpus: 1,
        cpusQuota: 1,
        memMib: 256,
      }),
      jailer.launchVm({
        id: "vm-sym-2",
        mode: "session",
        runtime: "linux-systemd",
        image: "img",
        baseExt4Path,
        vcpus: 1,
        cpusQuota: 1,
        memMib: 256,
      }),
    ])
    expect(m1.cid).not.toBe(m2.cid)
    expect(m1.chrootDir).toContain("firecracker-v1.18.0-x86_64")
  })

  it("rolls back chroot/rootfs and escalates SIGTERM -> SIGKILL on boot failure", async () => {
    const { config, imageCache, procDir, baseExt4Path } = setupHarness()
    const signals: Array<NodeJS.Signals | 0> = []

    const jailer = new FirecrackerJailer(config, imageCache, {
      spawnProcess: (_cmd, args) => {
        const vmId = args[args.indexOf("--id") + 1]!
        const child = makeFakeChild(6199)
        const chrootRoot = path.join(
          config.chrootBaseDir,
          "firecracker",
          vmId,
          "root",
        )
        writeFakeProcCmdline(procDir, 6200, [
          "/usr/local/bin/firecracker",
          "--id",
          vmId,
        ])
        fs.writeFileSync(path.join(chrootRoot, "firecracker.pid"), "6200\n")
        fs.writeFileSync(path.join(chrootRoot, "fc.sock"), "")
        setImmediate(() => child.emit("exit", 0, null))
        return child
      },
      killProcess: (_pid, sig) => {
        signals.push(sig)
        // Ignore SIGTERM; exit only on SIGKILL
        if (sig === "SIGKILL") {
          fs.rmSync(path.join(procDir, "6200"), {
            recursive: true,
            force: true,
          })
        }
      },
      createApiClient: () => ({
        putMachineConfig: vi.fn().mockRejectedValue(new Error("API fault")),
        putBootSource: vi.fn(),
        putDrive: vi.fn(),
        putVsock: vi.fn(),
        startInstance: vi.fn(),
      }),
      procDir,
      killGraceMs: 25,
      apiSocketPollMs: 5,
    })

    await expect(
      jailer.launchVm({
        id: "vm-fail-rollback",
        mode: "submission",
        runtime: "linux-systemd",
        image: "img",
        baseExt4Path,
        vcpus: 1,
        cpusQuota: 1,
        memMib: 256,
      }),
    ).rejects.toThrow(/API fault/)

    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(fs.existsSync(jailer.getChrootDir("vm-fail-rollback"))).toBe(false)
    expect(fs.existsSync(jailer.getInstanceDir("vm-fail-rollback"))).toBe(false)
  })

  it("reapOrphans sweeps unowned VMs without touching active VMs or recycled non-Firecracker PIDs", async () => {
    const { config, imageCache, procDir } = setupHarness()
    const killedPids: number[] = []

    const jailer = new FirecrackerJailer(config, imageCache, {
      killProcess: (pid, sig) => {
        killedPids.push(pid)
        if (sig === "SIGTERM" || sig === "SIGKILL") {
          fs.rmSync(path.join(procDir, String(pid)), {
            recursive: true,
            force: true,
          })
        }
      },
      procDir,
      killGraceMs: 20,
    })
    jailer.ensureDirectories()

    // 1. Active VM (must NOT be touched)
    const activeDir = jailer.getInstanceDir("vm-active")
    fs.mkdirSync(activeDir, { recursive: true })
    fs.writeFileSync(
      path.join(activeDir, "instance.json"),
      JSON.stringify({
        id: "vm-active",
        pid: 7001,
        cid: 10,
        mode: "session",
        runtime: "linux-systemd",
        image: "img",
        createdAtMs: 1,
        chrootDir: jailer.getChrootDir("vm-active"),
        chrootRoot: path.join(jailer.getChrootDir("vm-active"), "root"),
        apiSocketPath: "/a",
        vsockPath: "/v",
        vsockPort: 10789,
        vcpus: 2,
        memMib: 512,
      }),
    )
    writeFakeProcCmdline(procDir, 7001, ["firecracker", "--id", "vm-active"])

    // 2. Orphaned Firecracker VM (must be killed + removed)
    const orphanDir = jailer.getInstanceDir("vm-orphan")
    fs.mkdirSync(orphanDir, { recursive: true })
    fs.mkdirSync(jailer.getChrootDir("vm-orphan"), { recursive: true })
    fs.writeFileSync(
      path.join(orphanDir, "instance.json"),
      JSON.stringify({
        id: "vm-orphan",
        pid: 7002,
        cid: 11,
        mode: "submission",
        runtime: "linux-systemd",
        image: "img",
        createdAtMs: 1,
        chrootDir: jailer.getChrootDir("vm-orphan"),
        chrootRoot: path.join(jailer.getChrootDir("vm-orphan"), "root"),
        apiSocketPath: "/a",
        vsockPath: "/v",
        vsockPort: 10789,
        vcpus: 2,
        memMib: 512,
      }),
    )
    writeFakeProcCmdline(procDir, 7002, ["firecracker", "--id", "vm-orphan"])

    // 3. Orphaned VM whose PID was recycled by postgres (dir removed, PID NEVER killed!)
    const recycledDir = jailer.getInstanceDir("vm-recycled")
    fs.mkdirSync(recycledDir, { recursive: true })
    fs.writeFileSync(
      path.join(recycledDir, "instance.json"),
      JSON.stringify({
        id: "vm-recycled",
        pid: 7003,
        cid: 12,
        mode: "session",
        runtime: "linux-systemd",
        image: "img",
        createdAtMs: 1,
        chrootDir: jailer.getChrootDir("vm-recycled"),
        chrootRoot: path.join(jailer.getChrootDir("vm-recycled"), "root"),
        apiSocketPath: "/a",
        vsockPath: "/v",
        vsockPort: 10789,
        vcpus: 2,
        memMib: 512,
      }),
    )
    writeFakeProcCmdline(procDir, 7003, ["/usr/bin/postgres", "-D", "/var/lib"])

    const reaped = await jailer.reapOrphans((id) => id === "vm-active")
    expect(reaped).toBe(2)
    expect(killedPids).toEqual([7002]) // 7001 active, 7003 recycled postgres -> NOT killed!
    expect(fs.existsSync(activeDir)).toBe(true)
    expect(fs.existsSync(orphanDir)).toBe(false)
    expect(fs.existsSync(jailer.getChrootDir("vm-orphan"))).toBe(false)
    expect(fs.existsSync(recycledDir)).toBe(false)
  })

  it("handles early jailer exit, health boot timeout, and idempotent killVm", async () => {
    const { config, imageCache, procDir, baseExt4Path } = setupHarness()

    // 1. Early exit before API socket appears
    const earlyExitJailer = new FirecrackerJailer(config, imageCache, {
      spawnProcess: () => {
        const child = makeFakeChild(8101)
        setTimeout(() => {
          child.stderr?.write("kvm permission denied")
          child.emit("exit", 1, null)
        }, 10)
        return child
      },
      procDir,
      apiSocketPollMs: 5,
    })

    await expect(
      earlyExitJailer.launchVm({
        id: "vm-early-exit",
        mode: "submission",
        runtime: "linux-systemd",
        image: "img",
        baseExt4Path,
        vcpus: 1,
        cpusQuota: 1,
        memMib: 256,
        bootTimeoutMs: 500,
      }),
    ).rejects.toThrow(
      /exited before API socket appeared.*kvm permission denied/,
    )
    expect(fs.existsSync(earlyExitJailer.getChrootDir("vm-early-exit"))).toBe(
      false,
    )

    // 2. Boot health timeout cleans up cleanly
    const healthTimeoutJailer = new FirecrackerJailer(config, imageCache, {
      spawnProcess: (_cmd, args) => {
        const vmId = args[args.indexOf("--id") + 1]!
        const child = makeFakeChild(8101)
        const chrootRoot = path.join(
          config.chrootBaseDir,
          "firecracker",
          vmId,
          "root",
        )
        writeFakeProcCmdline(procDir, 8102, [
          "/usr/local/bin/firecracker",
          "--id",
          vmId,
        ])
        fs.writeFileSync(path.join(chrootRoot, "firecracker.pid"), "8102\n")
        fs.writeFileSync(path.join(chrootRoot, "fc.sock"), "")
        setImmediate(() => child.emit("exit", 0, null))
        return child
      },
      killProcess: (pid) => {
        fs.rmSync(path.join(procDir, String(pid)), {
          recursive: true,
          force: true,
        })
      },
      createApiClient: () => ({
        putMachineConfig: vi.fn().mockResolvedValue(undefined),
        putBootSource: vi.fn().mockResolvedValue(undefined),
        putDrive: vi.fn().mockResolvedValue(undefined),
        putVsock: vi.fn().mockResolvedValue(undefined),
        startInstance: vi.fn().mockResolvedValue(undefined),
      }),
      createHealthClient: () => ({
        health: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      }),
      procDir,
      apiSocketPollMs: 5,
      healthPollMs: 10,
    })

    await expect(
      healthTimeoutJailer.launchVm({
        id: "vm-health-timeout",
        mode: "session",
        runtime: "linux-systemd",
        image: "img",
        baseExt4Path,
        vcpus: 1,
        cpusQuota: 1,
        memMib: 256,
        bootTimeoutMs: 250,
      }),
    ).rejects.toThrow(/failed to become ready.*ECONNREFUSED/)

    // 3. killVm on invalid id and missing VM
    expect(await healthTimeoutJailer.killVm("../bad")).toMatchObject({
      ok: false,
    })
    expect(await healthTimeoutJailer.killVm("vm-missing")).toEqual({ ok: true })
  })

  it("refuses to report a VM destroyed while its process survives SIGKILL, and finishes on a later attempt", async () => {
    const { config, imageCache, procDir } = setupHarness()
    const signals: string[] = []
    const jailer = new FirecrackerJailer(config, imageCache, {
      killProcess: (_pid, sig) => {
        signals.push(String(sig))
      },
      procDir,
      killGraceMs: 10,
    })
    jailer.ensureDirectories()

    // Only the jailer's PID file exists: the launch failed before metadata.
    const chrootDir = jailer.getChrootDir("vm-stuck")
    fs.mkdirSync(path.join(chrootDir, "root"), { recursive: true })
    fs.writeFileSync(
      path.join(chrootDir, "root", `${jailer.getExecBasename()}.pid`),
      "8301",
    )
    writeFakeProcCmdline(procDir, 8301, ["firecracker", "--id", "vm-stuck"])

    await expect(jailer.destroyVm("vm-stuck")).rejects.toThrow(
      /pid=8301\) is still running after SIGKILL/,
    )
    expect(signals).toEqual(["SIGTERM", "SIGKILL"])
    expect(fs.existsSync(chrootDir)).toBe(true)

    fs.rmSync(path.join(procDir, "8301"), { recursive: true })
    await jailer.destroyVm("vm-stuck")
    expect(fs.existsSync(chrootDir)).toBe(false)
  })

  it("waits for kernel reaping after SIGKILL and retries EBUSY when removing cgroup v2 directory", async () => {
    const { config, imageCache, procDir, cgroupRootDir } = setupHarness()
    const vmId = "vm-reap-cgroup"
    const vmmPid = 7788

    // Seed metadata + fake /proc entry + cgroup dir
    imageCache.ensureDirectories()
    const instanceDir = path.join(imageCache.instancesDir, vmId)
    const chrootDir = path.join(config.chrootBaseDir, "firecracker", vmId)
    const cgDir = path.join(cgroupRootDir, "firecracker", vmId)
    fs.mkdirSync(instanceDir, { recursive: true })
    fs.mkdirSync(path.join(chrootDir, "root"), { recursive: true })
    fs.mkdirSync(cgDir, { recursive: true })
    fs.writeFileSync(
      path.join(instanceDir, "instance.json"),
      JSON.stringify({
        id: vmId,
        pid: vmmPid,
        cid: 4242,
        mode: "session",
        runtime: "linux-systemd",
        image: "img",
        createdAtMs: 1_000,
        chrootDir,
        chrootRoot: path.join(chrootDir, "root"),
        apiSocketPath: path.join(chrootDir, "root", "fc.sock"),
        vsockPath: path.join(chrootDir, "root", "v.sock"),
        vsockPort: 10789,
        vcpus: 1,
        memMib: 256,
      }),
    )

    const procPidDir = path.join(procDir, String(vmmPid))
    fs.mkdirSync(procPidDir, { recursive: true })
    fs.writeFileSync(
      path.join(procPidDir, "cmdline"),
      `/usr/local/bin/firecracker\0--id\0${vmId}\0`,
    )

    const signals: string[] = []
    let sleepCalls = 0
    let sigkillSent = false
    let rmdirAttempts = 0
    const origRmdirSync = fs.rmdirSync.bind(fs)
    const rmdirSpy = vi.spyOn(fs, "rmdirSync").mockImplementation((p) => {
      if (String(p) === cgDir) {
        rmdirAttempts += 1
        if (rmdirAttempts <= 2) {
          const err = new Error("EBUSY") as NodeJS.ErrnoException
          err.code = "EBUSY"
          throw err
        }
      }
      return origRmdirSync(p)
    })

    try {
      let nowMs = 1_000
      const jailer = new FirecrackerJailer(config, imageCache, {
        procDir,
        cgroupRootDir,
        killGraceMs: 50,
        now: () => nowMs,
        sleep: async (ms) => {
          nowMs += ms
          sleepCalls += 1
          // Simulate kernel taking 2 polls after SIGKILL to reap zombie /proc/<pid>
          if (sigkillSent && sleepCalls >= 4 && fs.existsSync(procPidDir)) {
            fs.rmSync(procPidDir, { recursive: true, force: true })
          }
        },
        killProcess: (_pid, sig) => {
          signals.push(String(sig))
          if (sig === "SIGKILL") {
            sigkillSent = true
            // Zombie state: cmdline becomes empty before /proc/<pid> vanishes
            fs.writeFileSync(path.join(procPidDir, "cmdline"), "")
          }
        },
      })

      await jailer.destroyVm(vmId)
      expect(signals).toEqual(["SIGTERM", "SIGKILL"])
      expect(fs.existsSync(procPidDir)).toBe(false)
      expect(rmdirAttempts).toBe(3)
      expect(fs.existsSync(cgDir)).toBe(false)
    } finally {
      rmdirSpy.mockRestore()
    }
  })

  it("stages sparse extra_disks (disk-0.raw, disk-1.raw) owned by jailerUid:jailerGid, attaches via PUT /drives/disk-*, and removes them with chroot", async () => {
    const { config, imageCache, procDir, baseExt4Path } = setupHarness()
    const cappedConfig = {
      ...config,
      maxExtraDisks: 2,
      maxExtraDiskMb: 256,
    }

    const drivesPut: Array<{
      drive_id: string
      path_on_host: string
      is_root_device: boolean
      is_read_only: boolean
    }> = []
    const chownedPaths: string[] = []

    const jailer = new FirecrackerJailer(cappedConfig, imageCache, {
      chownFn: (filePath) => {
        chownedPaths.push(filePath)
      },
      spawnProcess: (_cmd, args) => {
        const vmId = args[args.indexOf("--id") + 1]!
        const child = makeFakeChild(9200)
        const chrootRoot = path.join(
          cappedConfig.chrootBaseDir,
          "firecracker",
          vmId,
          "root",
        )
        writeFakeProcCmdline(procDir, 9201, [
          "/usr/local/bin/firecracker",
          "--id",
          vmId,
        ])
        fs.writeFileSync(path.join(chrootRoot, "firecracker.pid"), "9201\n")
        fs.writeFileSync(path.join(chrootRoot, "fc.sock"), "")
        setImmediate(() => child.emit("exit", 0, null))
        return child
      },
      killProcess: (pid) => {
        fs.rmSync(path.join(procDir, String(pid)), {
          recursive: true,
          force: true,
        })
      },
      createApiClient: () => ({
        putMachineConfig: vi.fn().mockResolvedValue(undefined),
        putBootSource: vi.fn().mockResolvedValue(undefined),
        putDrive: vi.fn(async (drive) => {
          drivesPut.push(drive)
        }),
        putVsock: vi.fn().mockResolvedValue(undefined),
        startInstance: vi.fn().mockResolvedValue(undefined),
      }),
      createHealthClient: () => ({
        health: vi.fn().mockResolvedValue({
          ok: true,
          agentVersion: "0.1.0",
          pid: 12,
          uptimeMs: 50,
          systemdState: "running",
          ready: true,
        }),
      }),
      procDir,
      apiSocketPollMs: 5,
      healthPollMs: 5,
    })

    const meta = await jailer.launchVm({
      id: "vm-lvm-1",
      mode: "session",
      runtime: "linux-systemd",
      image: "easyshell-problems/lvm-lab-1",
      baseExt4Path,
      vcpus: 1,
      cpusQuota: 1,
      memMib: 384,
      // 3rd disk exceeds maxExtraDisks=2, 2nd disk exceeds maxExtraDiskMb=256
      extraDisks: [{ size_mb: 128 }, { size_mb: 512 }, { size_mb: 64 }],
    })

    const disk0 = path.join(meta.chrootRoot, "disk-0.raw")
    const disk1 = path.join(meta.chrootRoot, "disk-1.raw")
    const disk2 = path.join(meta.chrootRoot, "disk-2.raw")

    expect(fs.statSync(disk0).size).toBe(128 * 1024 * 1024)
    expect(fs.statSync(disk1).size).toBe(256 * 1024 * 1024)
    expect(fs.existsSync(disk2)).toBe(false)

    // Extra disks are chowned to jailerUid:jailerGid; shared kernel/agent remain untouched
    expect(chownedPaths).toContain(disk0)
    expect(chownedPaths).toContain(disk1)
    expect(chownedPaths).not.toContain(path.join(meta.chrootRoot, "vmlinux"))
    expect(chownedPaths).not.toContain(path.join(meta.chrootRoot, "agent.ext4"))

    expect(drivesPut).toEqual([
      {
        drive_id: "rootfs",
        path_on_host: "/rootfs.ext4",
        is_root_device: true,
        is_read_only: false,
      },
      {
        drive_id: "agent",
        path_on_host: "/agent.ext4",
        is_root_device: false,
        is_read_only: true,
      },
      {
        drive_id: "disk_0",
        path_on_host: "/disk-0.raw",
        is_root_device: false,
        is_read_only: false,
      },
      {
        drive_id: "disk_1",
        path_on_host: "/disk-1.raw",
        is_root_device: false,
        is_read_only: false,
      },
    ])

    await jailer.destroyVm("vm-lvm-1")
    expect(fs.existsSync(disk0)).toBe(false)
    expect(fs.existsSync(disk1)).toBe(false)
    expect(fs.existsSync(meta.chrootDir)).toBe(false)
  })

  it("restores from cached snapshot via PUT /snapshot/load, syncs wall clock, never chowns shared snapshot.mem/vmstate/agent, and cleans up on load failure", async () => {
    const { root, config, imageCache, procDir, baseExt4Path } = setupHarness()

    const snapDir = path.join(root, "snap-1")
    fs.mkdirSync(snapDir, { recursive: true })
    const vmstatePath = path.join(snapDir, "snapshot.vmstate")
    const memPath = path.join(snapDir, "snapshot.mem")
    const rootfsPath = path.join(snapDir, "rootfs.ext4")
    const metaPath = path.join(snapDir, "meta.json")
    fs.writeFileSync(vmstatePath, "vmstate-content")
    fs.writeFileSync(memPath, "mem-content")
    fs.writeFileSync(rootfsPath, "warm-rootfs-content")
    fs.writeFileSync(metaPath, "{}")
    for (const f of [vmstatePath, memPath, rootfsPath, metaPath]) {
      fs.chmodSync(f, 0o444)
    }

    const chownedPaths: string[] = []
    const apiCalls: Array<{ op: string; payload: unknown }> = []
    const execCalls: Array<{ command: string; args?: readonly string[] }> = []

    const apiMock: FirecrackerApiLike = {
      putMachineConfig: vi.fn(async () => {
        apiCalls.push({ op: "putMachineConfig", payload: null })
      }),
      putBootSource: vi.fn(async () => {
        apiCalls.push({ op: "putBootSource", payload: null })
      }),
      putDrive: vi.fn(async () => {
        apiCalls.push({ op: "putDrive", payload: null })
      }),
      putVsock: vi.fn(async () => {
        apiCalls.push({ op: "putVsock", payload: null })
      }),
      startInstance: vi.fn(async () => {
        apiCalls.push({ op: "startInstance", payload: null })
      }),
      patchVmState: vi.fn(async (state) => {
        apiCalls.push({ op: "patchVmState", payload: state })
      }),
      createSnapshot: vi.fn(async (params) => {
        apiCalls.push({ op: "createSnapshot", payload: params })
      }),
      loadSnapshot: vi.fn(async (params) => {
        apiCalls.push({ op: "loadSnapshot", payload: params })
      }),
    }

    const spawnedArgsById = new Map<string, readonly string[]>()
    let nextPid = 9400
    const jailer = new FirecrackerJailer(config, imageCache, {
      chownFn: (filePath) => {
        chownedPaths.push(filePath)
      },
      spawnProcess: (_cmd, args) => {
        const vmId = args[args.indexOf("--id") + 1]!
        spawnedArgsById.set(vmId, args)
        const vmmPid = nextPid++
        const child = makeFakeChild(vmmPid + 1000)
        const chrootRoot = path.join(
          config.chrootBaseDir,
          "firecracker",
          vmId,
          "root",
        )
        writeFakeProcCmdline(procDir, vmmPid, [
          "/usr/local/bin/firecracker",
          "--id",
          vmId,
        ])
        fs.writeFileSync(
          path.join(chrootRoot, "firecracker.pid"),
          `${vmmPid}\n`,
        )
        fs.writeFileSync(path.join(chrootRoot, "fc.sock"), "")
        setImmediate(() => child.emit("exit", 0, null))
        return child
      },
      killProcess: (pid) => {
        fs.rmSync(path.join(procDir, String(pid)), {
          recursive: true,
          force: true,
        })
      },
      createApiClient: () => apiMock,
      createHealthClient: () => ({
        health: vi.fn().mockResolvedValue({
          ok: true,
          agentVersion: "0.1.0",
          pid: 12,
          uptimeMs: 5000,
          systemdState: "running",
          ready: true,
        }),
        exec: vi.fn(async (req) => {
          execCalls.push({ command: req.command, args: req.args })
          return {
            stdout: "",
            stderr: "",
            exitCode: 0,
            timedOut: false,
            truncated: false,
            pid: 99,
          }
        }),
      }),
      now: () => 1_750_000_000_500,
      procDir,
      apiSocketPollMs: 5,
      healthPollMs: 5,
    })

    const snapshot = {
      cacheKey: "a".repeat(64),
      dirPath: snapDir,
      vmstatePath,
      memPath,
      rootfsPath,
      metaPath,
      vcpus: 2,
      memMib: 1024,
      cid: 3,
    }

    const meta = await jailer.restoreVm({
      id: "vm-snap-restore-1",
      mode: "session",
      runtime: "k8s-cluster",
      image: "easyshell-problems/ckad-pod-1",
      snapshot,
      cpusQuota: 2,
      expiresAtMs: 1_800_000_000_000,
    })

    expect(meta.cid).toBe(3)
    expect(meta.vcpus).toBe(2)
    expect(meta.memMib).toBe(1024)

    // ONLY PUT /snapshot/load was called (no cold-boot machine-config/boot-source/startInstance)
    expect(apiCalls).toEqual([
      {
        op: "loadSnapshot",
        payload: {
          snapshot_path: "/snapshot.vmstate",
          mem_backend: {
            backend_type: "File",
            backend_path: "/snapshot.mem",
          },
          resume_vm: true,
        },
      },
    ])

    // Wall clock sync ran `date -u -s @1750000000`
    expect(execCalls).toEqual([
      { command: "date", args: ["-u", "-s", "@1750000000"] },
    ])

    // CRITICAL security invariant: ONLY chrootRoot and per-VM rootfs.ext4 are chowned;
    // shared snapshot.mem, snapshot.vmstate, and agent.ext4 are NEVER chowned!
    expect(chownedPaths).toContain(meta.chrootRoot)
    expect(chownedPaths).toContain(path.join(meta.chrootRoot, "rootfs.ext4"))
    expect(chownedPaths).not.toContain(
      path.join(meta.chrootRoot, "snapshot.mem"),
    )
    expect(chownedPaths).not.toContain(
      path.join(meta.chrootRoot, "snapshot.vmstate"),
    )
    expect(chownedPaths).not.toContain(path.join(meta.chrootRoot, "agent.ext4"))
    expect(fs.existsSync(path.join(meta.chrootRoot, "snapshot.mem"))).toBe(true)
    expect(fs.existsSync(path.join(meta.chrootRoot, "snapshot.vmstate"))).toBe(
      true,
    )

    // pauseAndCreateSnapshot pauses then creates a Full snapshot
    apiCalls.length = 0
    await jailer.pauseAndCreateSnapshot("vm-snap-restore-1")
    expect(apiCalls).toEqual([
      { op: "patchVmState", payload: "Paused" },
      {
        op: "createSnapshot",
        payload: {
          snapshot_type: "Full",
          snapshot_path: "/snapshot.vmstate",
          mem_file_path: "/snapshot.mem",
        },
      },
    ])

    // Rollback cleans up chroot/instance on loadSnapshot failure
    vi.mocked(apiMock.loadSnapshot!).mockRejectedValueOnce(
      new Error("snapshot version mismatch"),
    )
    await expect(
      jailer.restoreVm({
        id: "vm-snap-fail",
        mode: "submission",
        runtime: "k8s-cluster",
        image: "easyshell-problems/ckad-pod-1",
        snapshot,
        cpusQuota: 2,
      }),
    ).rejects.toThrow(/snapshot version mismatch/)
    expect(fs.existsSync(jailer.getChrootDir("vm-snap-fail"))).toBe(false)
    expect(fs.existsSync(jailer.getInstanceDir("vm-snap-fail"))).toBe(false)

    // Restored learner VM keeps strict memMib + 64 MiB cgroup memory ceiling
    expect(spawnedArgsById.get("vm-snap-restore-1")).toContain(
      `memory.max=${(1024 + 64) * 1024 * 1024}`,
    )

    // launchVm with fixedCid=3 + cgroupMemoryOverheadMib=memMib+128 uses CID 3
    // and raises cgroup memory.max to 2 * memMib + 128 MiB for snapshot builds
    const builderMeta = await jailer.launchVm({
      id: "snap-builder-1",
      mode: "submission",
      runtime: "k8s-cluster",
      image: "easyshell-problems/ckad-pod-1",
      baseExt4Path,
      vcpus: 2,
      cpusQuota: 2,
      memMib: 1024,
      cgroupMemoryOverheadMib: 1024 + 128,
      fixedCid: 3,
    })
    expect(builderMeta.cid).toBe(3)
    expect(spawnedArgsById.get("snap-builder-1")).toContain(
      `memory.max=${(2 * 1024 + 128) * 1024 * 1024}`,
    )

    // Normal learner launchVm without cgroupMemoryOverheadMib keeps strict memMib + 64 MiB
    await jailer.launchVm({
      id: "vm-learner-cold",
      mode: "session",
      runtime: "k8s-cluster",
      image: "easyshell-problems/ckad-pod-1",
      baseExt4Path,
      vcpus: 2,
      cpusQuota: 2,
      memMib: 1024,
    })
    expect(spawnedArgsById.get("vm-learner-cold")).toContain(
      `memory.max=${(1024 + 64) * 1024 * 1024}`,
    )

    await expect(
      jailer.launchVm({
        id: "snap-builder-bad-cid",
        mode: "submission",
        runtime: "k8s-cluster",
        image: "img",
        baseExt4Path,
        vcpus: 1,
        cpusQuota: 1,
        memMib: 256,
        fixedCid: 2,
      }),
    ).rejects.toThrow(/Invalid Firecracker fixedCid/)
  })
})
