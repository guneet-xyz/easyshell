import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { VmInstanceMetadata } from "../../../src/runtime/firecracker/jailer"
import type {
  SnapshotExecClientLike,
  SnapshotJailerLike,
} from "../../../src/runtime/firecracker/snapshot-cache"

vi.mock("../../../src/env", () => ({
  env: {
    WORKING_DIR: "/tmp/opencode/easyshell-fc-snap-test",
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

const {
  buildReadinessProbeScript,
  computeSnapshotCacheKey,
  FirecrackerSnapshotCache,
  SNAPSHOT_DEFAULT_CID,
} = await import("../../../src/runtime/firecracker/snapshot-cache")

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  const dir = fs.mkdtempSync(`/tmp/opencode/${prefix}-`)
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function setupCacheFixture(opts?: { maxEntries?: number }) {
  const root = makeTempDir("fc-snap-cache")
  const snapshotsDir = path.join(root, "snapshots")
  const chrootsDir = path.join(root, "chroots")
  const kernelPath = path.join(root, "vmlinux")
  const agentDiskPath = path.join(root, "agent.ext4")
  const baseExt4Path = path.join(root, "base.ext4")

  fs.mkdirSync(chrootsDir, { recursive: true })
  fs.writeFileSync(kernelPath, "kernel-v1")
  fs.writeFileSync(agentDiskPath, "agent-v1")
  fs.writeFileSync(baseExt4Path, "rootfs-base-v1")

  const chowned: Array<{ path: string; uid: number; gid: number }> = []
  const launchedIds: string[] = []
  const killedIds: string[] = []
  const destroyedIds: string[] = []
  const vmChroots = new Map<string, string>()

  const jailerMock: SnapshotJailerLike = {
    launchVm: vi.fn(async (params) => {
      launchedIds.push(params.id)
      const chrootRoot = path.join(chrootsDir, params.id, "root")
      fs.mkdirSync(chrootRoot, { recursive: true })
      fs.writeFileSync(path.join(chrootRoot, "rootfs.ext4"), "warm-rootfs-data")
      vmChroots.set(params.id, chrootRoot)
      const meta: VmInstanceMetadata = {
        id: params.id,
        pid: 4100 + launchedIds.length,
        cid: params.fixedCid ?? SNAPSHOT_DEFAULT_CID,
        mode: params.mode,
        runtime: params.runtime,
        image: params.image,
        createdAtMs: Date.now(),
        chrootDir: path.join(chrootsDir, params.id),
        chrootRoot,
        apiSocketPath: path.join(chrootRoot, "fc.sock"),
        vsockPath: path.join(chrootRoot, "v.sock"),
        vsockPort: 10789,
        vcpus: params.vcpus,
        memMib: params.memMib,
      }
      return meta
    }),
    pauseAndCreateSnapshot: vi.fn(async (id, snapOpts) => {
      const chrootRoot = vmChroots.get(id)!
      const vmstateName = (
        snapOpts?.snapshotPath ?? "/snapshot.vmstate"
      ).replace(/^\/+/, "")
      const memName = (snapOpts?.memFilePath ?? "/snapshot.mem").replace(
        /^\/+/,
        "",
      )
      fs.writeFileSync(path.join(chrootRoot, vmstateName), "vmstate-bytes")
      fs.writeFileSync(path.join(chrootRoot, memName), "guest-ram-bytes")
    }),
    killVm: vi.fn(async (id) => {
      killedIds.push(id)
      return { ok: true }
    }),
    destroyVm: vi.fn(async (id) => {
      destroyedIds.push(id)
      const chrootDir = path.join(chrootsDir, id)
      fs.rmSync(chrootDir, { recursive: true, force: true })
    }),
  }

  let execCalls = 0
  const execClientMock: SnapshotExecClientLike = {
    exec: vi.fn(async () => {
      execCalls += 1
      return {
        stdout: "ready\n",
        stderr: "",
        exitCode: 0,
        timedOut: false,
        truncated: false,
        pid: 500,
      }
    }),
  }

  const config = {
    kernelPath,
    agentDiskPath,
    bootArgs: "console=ttyS0 reboot=k panic=1 pci=off init=/sbin/init",
    vsockPort: 10789,
  }

  let nowMs = 1_700_000_000_000
  const cache = new FirecrackerSnapshotCache(config, jailerMock, {
    snapshotsDir,
    maxEntries: opts?.maxEntries ?? 12,
    chownFn: (filePath, uid, gid) => {
      chowned.push({ path: filePath, uid, gid })
    },
    createExecClient: () => execClientMock,
    readinessPollMs: 5,
    readinessTimeoutMs: 500,
    lockPollMs: 5,
    lockTimeoutMs: 1_000,
    now: () => nowMs,
  })

  return {
    root,
    snapshotsDir,
    kernelPath,
    agentDiskPath,
    baseExt4Path,
    config,
    cache,
    jailerMock,
    execClientMock,
    chowned,
    launchedIds,
    killedIds,
    destroyedIds,
    vmChroots,
    getExecCalls: () => execCalls,
    setNow: (ms: number) => {
      nowMs = ms
    },
    advanceNow: (ms: number) => {
      nowMs += ms
    },
  }
}

describe("firecracker/snapshot-cache", () => {
  it("invalidates cache key on any image digest, kernel, agent disk, runtime, vCPU, mem, or rootfsSize change", () => {
    const { cache, kernelPath, agentDiskPath } = setupCacheFixture()

    const baseParams = {
      imageDigest: "a".repeat(64),
      runtime: "k8s-cluster" as const,
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    }
    const baseKey = cache.computeCacheKey(baseParams)
    expect(baseKey).toMatch(/^[a-f0-9]{64}$/)

    // Same inputs -> identical key
    expect(cache.computeCacheKey(baseParams)).toBe(baseKey)

    // Changing imageDigest, runtime, vcpus, memMib, rootfsSizeMb -> distinct keys
    expect(
      cache.computeCacheKey({ ...baseParams, imageDigest: "b".repeat(64) }),
    ).not.toBe(baseKey)
    expect(
      cache.computeCacheKey({ ...baseParams, runtime: "linux-systemd" }),
    ).not.toBe(baseKey)
    expect(cache.computeCacheKey({ ...baseParams, vcpus: 4 })).not.toBe(baseKey)
    expect(cache.computeCacheKey({ ...baseParams, memMib: 2048 })).not.toBe(
      baseKey,
    )
    expect(
      cache.computeCacheKey({ ...baseParams, rootfsSizeMb: 6144 }),
    ).not.toBe(baseKey)

    // Modifying kernel content invalidates key immediately
    fs.writeFileSync(kernelPath, "kernel-v2-upgraded")
    const afterKernelChange = cache.computeCacheKey(baseParams)
    expect(afterKernelChange).not.toBe(baseKey)

    // Modifying agent disk content invalidates key immediately
    fs.writeFileSync(agentDiskPath, "agent-v2-upgraded")
    const afterAgentChange = cache.computeCacheKey(baseParams)
    expect(afterAgentChange).not.toBe(afterKernelChange)
    expect(afterAgentChange).not.toBe(baseKey)

    // Direct helper check for bootArgs / vsockPort sensitivity
    const k1 = computeSnapshotCacheKey({
      imageDigest: "a".repeat(64),
      kernelFingerprint: "k1",
      agentDiskFingerprint: "a1",
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
      bootArgs: "a",
      vsockPort: 10789,
    })
    const k2 = computeSnapshotCacheKey({
      imageDigest: "a".repeat(64),
      kernelFingerprint: "k1",
      agentDiskFingerprint: "a1",
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
      bootArgs: "b",
      vsockPort: 10789,
    })
    expect(k1).not.toBe(k2)
  })

  it("builds runtime-appropriate readiness probes for k8s-cluster and linux-systemd", () => {
    const k8sProbe = buildReadinessProbeScript("k8s-cluster")
    expect(k8sProbe).toContain("KUBECONFIG=/etc/rancher/k3s/k3s.yaml")
    expect(k8sProbe).toContain("kubectl get nodes --no-headers")
    expect(k8sProbe).toContain("easyshell-lab-init.service")
    expect(k8sProbe).toContain("sync")

    const systemdProbe = buildReadinessProbeScript("linux-systemd")
    expect(systemdProbe).not.toContain("kubectl")
    expect(systemdProbe).toContain("easyshell-lab-init.service")
    expect(systemdProbe).toContain("sync")
  })

  it("builds a warm snapshot atomically with root:root 0o444 assets, polls readiness, tears down builder VM, and serves subsequent hits from cache", async () => {
    const {
      cache,
      baseExt4Path,
      jailerMock,
      execClientMock,
      chowned,
      launchedIds,
      killedIds,
      destroyedIds,
      advanceNow,
    } = setupCacheFixture()

    let observedActiveDuringBuild = false
    let probeAttempt = 0
    vi.mocked(execClientMock.exec).mockImplementation(async () => {
      probeAttempt += 1
      observedActiveDuringBuild = cache.isActiveBuilderVm(launchedIds[0]!)
      if (probeAttempt === 1) {
        return {
          stdout: "waiting:node-not-ready\n",
          stderr: "",
          exitCode: 1,
          timedOut: false,
          truncated: false,
          pid: 501,
        }
      }
      return {
        stdout: "ready\n",
        stderr: "",
        exitCode: 0,
        timedOut: false,
        truncated: false,
        pid: 502,
      }
    })

    const first = await cache.ensureSnapshot({
      image: "easyshell-problems/ckad-pod-1",
      imageDigest: "c".repeat(64),
      baseExt4Path,
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
      bootTimeoutMs: 10_000,
    })

    expect(first.cached).toBe(false)
    expect(first.cid).toBe(SNAPSHOT_DEFAULT_CID)
    expect(first.vcpus).toBe(2)
    expect(first.memMib).toBe(1024)
    expect(first.metadata.digest).toBe("c".repeat(64))
    expect(observedActiveDuringBuild).toBe(true)
    expect(probeAttempt).toBe(2)

    // Builder VM launched with fixedCid=3 and cgroupMemoryOverheadMib = memMib + 128
    // (memory.max = 2 * memMib + 128 MiB), snapshotted, killed, and destroyed in finally
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)
    expect(jailerMock.launchVm).toHaveBeenCalledWith(
      expect.objectContaining({
        fixedCid: 3,
        memMib: 1024,
        cgroupMemoryOverheadMib: 1024 + 128,
      }),
    )
    expect(jailerMock.pauseAndCreateSnapshot).toHaveBeenCalledTimes(1)
    expect(killedIds).toEqual(launchedIds)
    expect(destroyedIds).toEqual(launchedIds)
    expect(cache.isActiveBuilderVm(launchedIds[0]!)).toBe(false)

    // All 4 published assets MUST be strictly 0o444 and chowned to root:root (0:0), NEVER jailerUid!
    for (const assetPath of [
      first.vmstatePath,
      first.memPath,
      first.rootfsPath,
      first.metaPath,
    ]) {
      expect(fs.statSync(assetPath).mode & 0o777).toBe(0o444)
      expect(chowned).toContainEqual({
        path: expect.stringContaining(path.basename(assetPath)),
        uid: 0,
        gid: 0,
      })
    }
    expect(chowned.every((c) => c.uid === 0 && c.gid === 0)).toBe(true)

    // Subsequent call hits cache without launching a builder VM and touches meta.json mtime
    const mtimeBefore = fs.statSync(first.metaPath).mtimeMs
    advanceNow(5_000)
    const second = await cache.ensureSnapshot({
      image: "easyshell-problems/ckad-pod-1",
      imageDigest: "c".repeat(64),
      baseExt4Path,
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    })
    expect(second.cached).toBe(true)
    expect(second.cacheKey).toBe(first.cacheKey)
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)
    expect(fs.statSync(second.metaPath).mtimeMs).toBeGreaterThan(mtimeBefore)
  })

  it("coalesces concurrent ensureSnapshot calls via singleflight so only one builder VM runs", async () => {
    const { cache, baseExt4Path, jailerMock, execClientMock } =
      setupCacheFixture()

    vi.mocked(execClientMock.exec).mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 40))
      return {
        stdout: "ready\n",
        stderr: "",
        exitCode: 0,
        timedOut: false,
        truncated: false,
        pid: 600,
      }
    })

    const params = {
      image: "easyshell-problems/ckad-netpol-1",
      imageDigest: "d".repeat(64),
      baseExt4Path,
      runtime: "k8s-cluster" as const,
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    }

    const [r1, r2, r3] = await Promise.all([
      cache.ensureSnapshot(params),
      cache.ensureSnapshot(params),
      cache.ensureSnapshot(params),
    ])

    expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)
    expect(r1.cacheKey).toBe(r2.cacheKey)
    expect(r2.cacheKey).toBe(r3.cacheKey)
    expect(r1.cached).toBe(false)
    expect(r2.cached).toBe(true)
    expect(r3.cached).toBe(true)
  })

  it("reclaims stale cross-process locks from dead PIDs and TTL-expired locks", async () => {
    const { snapshotsDir, config, jailerMock, execClientMock, baseExt4Path } =
      setupCacheFixture()

    let nowMs = 1_700_000_000_000
    const cache = new FirecrackerSnapshotCache(config, jailerMock, {
      snapshotsDir,
      createExecClient: () => execClientMock,
      isPidAlive: (pid) => pid === 424242, // 999999 is dead, 424242 is alive
      staleLockTtlMs: 1_000,
      lockPollMs: 5,
      lockTimeoutMs: 500,
      now: () => nowMs,
    })
    cache.ensureDirectories()

    // 1. Dead PID lockfile -> reclaimed immediately
    const digestDead = "1".repeat(64)
    const keyDead = cache.computeCacheKey({
      imageDigest: digestDead,
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    })
    const deadLockPath = path.join(snapshotsDir, `.${keyDead}.lock`)
    fs.writeFileSync(deadLockPath, "999999\n")

    const snap1 = await cache.ensureSnapshot({
      image: "img-dead-lock",
      imageDigest: digestDead,
      baseExt4Path,
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    })
    expect(snap1.cached).toBe(false)
    expect(fs.existsSync(deadLockPath)).toBe(false)

    // 2. Live PID lockfile whose age exceeds TTL -> reclaimed cleanly
    const digestTtl = "2".repeat(64)
    const keyTtl = cache.computeCacheKey({
      imageDigest: digestTtl,
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    })
    const ttlLockPath = path.join(snapshotsDir, `.${keyTtl}.lock`)
    fs.writeFileSync(ttlLockPath, "424242\n")
    const oldTime = new Date(nowMs - 5_000)
    fs.utimesSync(ttlLockPath, oldTime, oldTime)

    const snap2 = await cache.ensureSnapshot({
      image: "img-ttl-lock",
      imageDigest: digestTtl,
      baseExt4Path,
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    })
    expect(snap2.cached).toBe(false)
    expect(fs.existsSync(ttlLockPath)).toBe(false)

    // 3. Fresh live PID lockfile -> times out cleanly without clobbering peer lock
    const digestLive = "3".repeat(64)
    const keyLive = cache.computeCacheKey({
      imageDigest: digestLive,
      runtime: "k8s-cluster",
      vcpus: 2,
      memMib: 1024,
      rootfsSizeMb: 4096,
    })
    const liveLockPath = path.join(snapshotsDir, `.${keyLive}.lock`)
    fs.writeFileSync(liveLockPath, "424242\n")
    const freshTime = new Date(nowMs)
    fs.utimesSync(liveLockPath, freshTime, freshTime)

    // Advance virtual clock on each sleep so timeout triggers deterministically
    const timeoutCache = new FirecrackerSnapshotCache(config, jailerMock, {
      snapshotsDir,
      createExecClient: () => execClientMock,
      isPidAlive: () => true,
      staleLockTtlMs: 60_000,
      lockPollMs: 10,
      lockTimeoutMs: 30,
      now: () => nowMs,
      sleep: async (ms) => {
        nowMs += ms
      },
    })
    await expect(
      timeoutCache.ensureSnapshot({
        image: "img-live-lock",
        imageDigest: digestLive,
        baseExt4Path,
        runtime: "k8s-cluster",
        vcpus: 2,
        memMib: 1024,
        rootfsSizeMb: 4096,
      }),
    ).rejects.toThrow(/Timed out waiting for snapshot build lock/)
    expect(fs.existsSync(liveLockPath)).toBe(true)
  })

  it("cleans up .build-* temp dir and tears down builder VM when readiness or snapshot creation fails", async () => {
    const {
      cache,
      snapshotsDir,
      baseExt4Path,
      jailerMock,
      execClientMock,
      launchedIds,
      destroyedIds,
    } = setupCacheFixture()

    // 1. Permanent easyshell-lab-init.service failure (exit 2) fails fast and cleans up builder VM
    vi.mocked(execClientMock.exec).mockResolvedValueOnce({
      stdout: "failed:easyshell-lab-init\n",
      stderr: "",
      exitCode: 2,
      timedOut: false,
      truncated: false,
      pid: 700,
    })

    await expect(
      cache.ensureSnapshot({
        image: "img-init-fail",
        imageDigest: "e".repeat(64),
        baseExt4Path,
        runtime: "k8s-cluster",
        vcpus: 2,
        memMib: 1024,
        rootfsSizeMb: 4096,
      }),
    ).rejects.toThrow(/Guest lab initialization failed/)
    expect(destroyedIds).toEqual(launchedIds)
    expect(cache.isActiveBuilderVm(launchedIds[0]!)).toBe(false)

    // 2. Missing snapshot.mem after pauseAndCreateSnapshot leaves zero .build-* artifacts behind
    vi.mocked(execClientMock.exec).mockResolvedValueOnce({
      stdout: "ready\n",
      stderr: "",
      exitCode: 0,
      timedOut: false,
      truncated: false,
      pid: 701,
    })
    vi.mocked(jailerMock.pauseAndCreateSnapshot).mockResolvedValueOnce(
      undefined,
    )

    await expect(
      cache.ensureSnapshot({
        image: "img-missing-artifacts",
        imageDigest: "f".repeat(64),
        baseExt4Path,
        runtime: "k8s-cluster",
        vcpus: 2,
        memMib: 1024,
        rootfsSizeMb: 4096,
      }),
    ).rejects.toThrow(/did not produce non-empty snapshot\.vmstate/)

    const entries = fs.readdirSync(snapshotsDir)
    expect(entries.filter((e) => e.startsWith(".build-"))).toEqual([])
    expect(destroyedIds).toEqual(launchedIds)
  })

  it("evicts least-recently-used snapshots when exceeding maxEntries while keeping recently hit entries", async () => {
    const { cache, snapshotsDir, baseExt4Path, advanceNow } = setupCacheFixture(
      { maxEntries: 2 },
    )

    const buildForDigest = (hexChar: string) =>
      cache.ensureSnapshot({
        image: `img-${hexChar}`,
        imageDigest: hexChar.repeat(64),
        baseExt4Path,
        runtime: "k8s-cluster",
        vcpus: 2,
        memMib: 1024,
        rootfsSizeMb: 4096,
      })

    // Build A (t=0) and B (t=+10s)
    const snapA = await buildForDigest("a")
    advanceNow(10_000)
    const snapB = await buildForDigest("b")

    // Touch A via cache hit at t=+20s so B becomes LRU!
    advanceNow(10_000)
    const hitA = await buildForDigest("a")
    expect(hitA.cached).toBe(true)

    // Build C at t=+30s -> exceeds maxEntries=2, so LRU entry B MUST be evicted while A and C survive!
    advanceNow(10_000)
    const snapC = await buildForDigest("c")

    expect(fs.existsSync(snapA.dirPath)).toBe(true)
    expect(fs.existsSync(snapB.dirPath)).toBe(false)
    expect(fs.existsSync(snapC.dirPath)).toBe(true)

    const remainingDirs = fs
      .readdirSync(snapshotsDir)
      .filter((e) => !e.startsWith("."))
    expect(remainingDirs.sort()).toEqual(
      [snapA.cacheKey, snapC.cacheKey].sort(),
    )
  })
})
