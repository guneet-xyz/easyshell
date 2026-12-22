import fs from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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
const {
  clearWarmupReservations,
  getPendingWarmupMemoryMb,
  setHostMemoryReader,
} = await import("../../../src/services/host-memory")
const { setDraining } = await import("../../../src/services/capacity")

const tempDirs: string[] = []

beforeEach(() => {
  setDraining(false)
  clearWarmupReservations()
  setHostMemoryReader(() => ({ memTotalMb: 32_768, memAvailableMb: 28_672 }))
})

function buildParams(baseExt4Path: string, hexChar: string) {
  return {
    image: `easyshell-problems/lab-${hexChar}`,
    imageDigest: hexChar.repeat(64),
    baseExt4Path,
    runtime: "k8s-cluster" as const,
    vcpus: 2,
    memMib: 768,
    rootfsSizeMb: 4096,
  }
}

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

const READY = {
  stdout: "ready\n",
  stderr: "",
  exitCode: 0,
  timedOut: false,
  truncated: false,
  pid: 610,
}

/** Blocks every readiness probe until `open()`, keeping builds in flight. */
function gateReadiness(client: SnapshotExecClientLike) {
  let open!: () => void
  const gate = new Promise<void>((resolve) => {
    open = resolve
  })
  vi.mocked(client.exec).mockImplementation(async () => {
    await gate
    return READY
  })
  return { open }
}

function setupCacheFixture(opts?: {
  maxEntries?: number
  maxConcurrentBuilds?: number
  buildQueueTimeoutMs?: number
  stuckBuilderSlotHoldMs?: number
}) {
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
    ...(opts?.maxConcurrentBuilds !== undefined
      ? { maxConcurrentBuilds: opts.maxConcurrentBuilds }
      : {}),
    ...(opts?.buildQueueTimeoutMs !== undefined
      ? { buildQueueTimeoutMs: opts.buildQueueTimeoutMs }
      : {}),
    ...(opts?.stuckBuilderSlotHoldMs !== undefined
      ? { stuckBuilderSlotHoldMs: opts.stuckBuilderSlotHoldMs }
      : {}),
    builderDestroyRetryMs: 5,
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

  it("never runs more than one builder VM at once across distinct uncached images (#692)", async () => {
    const { cache, baseExt4Path, jailerMock, execClientMock } =
      setupCacheFixture()
    // 2,560 MiB schedulable after the 512 MiB floor: room for one 768 MiB
    // builder (2 * 768 + 128 = 1,664 MiB), never for two.
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 3_072 }))

    let active = 0
    let peak = 0
    const launch = vi.mocked(jailerMock.launchVm).getMockImplementation()!
    vi.mocked(jailerMock.launchVm).mockImplementation(async (params) => {
      active += 1
      peak = Math.max(peak, active)
      return launch(params)
    })
    const destroy = vi.mocked(jailerMock.destroyVm).getMockImplementation()!
    vi.mocked(jailerMock.destroyVm).mockImplementation(async (id) => {
      await destroy(id)
      active -= 1
    })
    vi.mocked(execClientMock.exec).mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20))
      return {
        stdout: "ready\n",
        stderr: "",
        exitCode: 0,
        timedOut: false,
        truncated: false,
        pid: 610,
      }
    })

    const results = await Promise.all(
      ["1", "2", "3", "4"].map((hexChar) =>
        cache.ensureSnapshot(buildParams(baseExt4Path, hexChar)),
      ),
    )

    expect(new Set(results.map((r) => r.cacheKey)).size).toBe(4)
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(4)
    expect(peak).toBe(1)
    expect(peak * (2 * 768 + 128)).toBeLessThanOrEqual(3_072 - 512)
  })

  it("honours a higher configured build limit and keeps sharing same-image builds", async () => {
    const { cache, baseExt4Path, jailerMock, execClientMock } =
      setupCacheFixture({ maxConcurrentBuilds: 2 })
    const gate = gateReadiness(execClientMock)

    const pending = ["1", "1", "2", "3", "3"].map((hexChar) =>
      cache.ensureSnapshot(buildParams(baseExt4Path, hexChar)),
    )
    await vi.waitFor(() => expect(jailerMock.launchVm).toHaveBeenCalledTimes(2))
    await new Promise((r) => setTimeout(r, 30))
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(2)
    expect(getPendingWarmupMemoryMb()).toBe(2 * 1_664)

    gate.open()
    const results = await Promise.all(pending)
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(3)
    expect(results.map((r) => r.cached)).toEqual([
      false,
      true,
      false,
      false,
      true,
    ])
    expect(getPendingWarmupMemoryMb()).toBe(0)
  })

  it("holds the full builder footprint past the 15s warmup TTL and releases it on success, failure, and timeout", async () => {
    const { cache, baseExt4Path, jailerMock, execClientMock, advanceNow } =
      setupCacheFixture()
    const longAfter = () => Date.now() + 60 * 60_000

    const gate = gateReadiness(execClientMock)
    const ok = cache.ensureSnapshot(buildParams(baseExt4Path, "1"))
    await vi.waitFor(() => expect(execClientMock.exec).toHaveBeenCalled())
    expect(getPendingWarmupMemoryMb(longAfter())).toBe(2 * 768 + 128)
    gate.open()
    await ok
    expect(getPendingWarmupMemoryMb()).toBe(0)

    vi.mocked(jailerMock.launchVm).mockRejectedValueOnce(new Error("kvm busy"))
    await expect(
      cache.ensureSnapshot(buildParams(baseExt4Path, "2")),
    ).rejects.toThrow("kvm busy")
    expect(getPendingWarmupMemoryMb()).toBe(0)

    vi.mocked(execClientMock.exec).mockImplementation(async () => {
      expect(getPendingWarmupMemoryMb(longAfter())).toBe(1_664)
      advanceNow(1_000)
      return { ...READY, stdout: "waiting:kubectl\n", exitCode: 1 }
    })
    await expect(
      cache.ensureSnapshot(buildParams(baseExt4Path, "3")),
    ).rejects.toThrow(/did not become workload-ready/)
    expect(getPendingWarmupMemoryMb()).toBe(0)

    // None of the exits above leaked the only build slot.
    vi.mocked(execClientMock.exec).mockResolvedValue(READY)
    await expect(
      cache.ensureSnapshot(buildParams(baseExt4Path, "4")),
    ).resolves.toMatchObject({ cached: false })
  })

  it("refuses to start a builder that does not fit in free memory, then recovers", async () => {
    const { cache, snapshotsDir, baseExt4Path, jailerMock } =
      setupCacheFixture()
    // 1,663 MiB schedulable: one MiB short of the 1,664 MiB footprint.
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 2_175 }))

    await expect(
      cache.ensureSnapshot(buildParams(baseExt4Path, "1")),
    ).rejects.toMatchObject({
      name: "SnapshotUnavailableError",
      reason: "insufficient_memory",
    })
    expect(jailerMock.launchVm).not.toHaveBeenCalled()
    expect(getPendingWarmupMemoryMb()).toBe(0)
    expect(fs.readdirSync(snapshotsDir)).toEqual([])

    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 2_176 }))
    await expect(
      cache.ensureSnapshot(buildParams(baseExt4Path, "1")),
    ).resolves.toMatchObject({ cached: false })
  })

  it("lets a caller stop waiting without cancelling the build, so a retry hits the cache", async () => {
    const {
      cache,
      baseExt4Path,
      jailerMock,
      execClientMock,
      destroyedIds,
      advanceNow,
    } = setupCacheFixture()
    const gate = gateReadiness(execClientMock)
    const params = buildParams(baseExt4Path, "1")

    const session = cache.ensureSnapshot({ ...params, waitTimeoutMs: 400 })
    const submission = cache.ensureSnapshot(params)
    await vi.waitFor(() => expect(execClientMock.exec).toHaveBeenCalled())
    advanceNow(401)
    await expect(session).rejects.toMatchObject({ reason: "wait_timeout" })

    gate.open()
    await expect(submission).resolves.toMatchObject({ cached: true })
    await vi.waitFor(() => expect(destroyedIds).toHaveLength(1))
    await expect(cache.ensureSnapshot(params)).resolves.toMatchObject({
      cached: true,
    })
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)
  })

  it("bounds the time a build may queue for a slot and does not leak its place", async () => {
    const { cache, baseExt4Path, jailerMock, execClientMock, advanceNow } =
      setupCacheFixture({ buildQueueTimeoutMs: 300 })
    const gate = gateReadiness(execClientMock)

    const running = cache.ensureSnapshot(buildParams(baseExt4Path, "1"))
    const queued = cache.ensureSnapshot(buildParams(baseExt4Path, "2"))
    await vi.waitFor(() => expect(execClientMock.exec).toHaveBeenCalled())
    advanceNow(301)
    await expect(queued).rejects.toMatchObject({ reason: "queue_timeout" })
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)

    gate.open()
    await running
    await expect(
      cache.ensureSnapshot(buildParams(baseExt4Path, "2")),
    ).resolves.toMatchObject({ cached: false })
  })

  it("starts queued builds in the order they were requested", async () => {
    const { cache, baseExt4Path, jailerMock, execClientMock } =
      setupCacheFixture()
    const gate = gateReadiness(execClientMock)
    const order = ["3", "1", "4", "2"]

    const pending = order.map((hexChar) =>
      cache.ensureSnapshot(buildParams(baseExt4Path, hexChar)),
    )
    await vi.waitFor(() => expect(execClientMock.exec).toHaveBeenCalled())
    gate.open()
    await Promise.all(pending)

    expect(
      vi.mocked(jailerMock.launchVm).mock.calls.map(([params]) => params.image),
    ).toEqual(order.map((hexChar) => `easyshell-problems/lab-${hexChar}`))
  })

  it("frees the build slot when a build times out waiting for another process's lock", async () => {
    const { cache, snapshotsDir, baseExt4Path, jailerMock, advanceNow } =
      setupCacheFixture()
    cache.ensureDirectories()
    const locked = buildParams(baseExt4Path, "1")
    const lockPath = path.join(
      snapshotsDir,
      `.${cache.computeCacheKey(locked)}.lock`,
    )
    fs.writeFileSync(lockPath, `${process.pid}\n`)

    const blocked = cache.ensureSnapshot(locked)
    const queued = cache.ensureSnapshot(buildParams(baseExt4Path, "2"))
    await new Promise((r) => setTimeout(r, 20))
    expect(jailerMock.launchVm).not.toHaveBeenCalled()
    advanceNow(1_001)

    await expect(blocked).rejects.toThrow(
      /Timed out waiting for snapshot build lock/,
    )
    await expect(queued).resolves.toMatchObject({ cached: false })
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)
    expect(getPendingWarmupMemoryMb()).toBe(0)
    expect(fs.existsSync(lockPath)).toBe(true)
  })

  it.each(["succeeds", "fails"])(
    "keeps the slot and memory of a builder that will not shut down until it is gone, when the build %s",
    async (outcome) => {
      const { cache, baseExt4Path, jailerMock, launchedIds } =
        setupCacheFixture()
      const destroy = vi.mocked(jailerMock.destroyVm).getMockImplementation()!
      let stuck = true
      vi.mocked(jailerMock.destroyVm).mockImplementation(async (id) => {
        if (stuck) throw new Error("still running after SIGKILL")
        await destroy(id)
      })
      if (outcome === "fails") {
        vi.mocked(jailerMock.pauseAndCreateSnapshot).mockRejectedValueOnce(
          new Error("snapshot failed"),
        )
      }

      const first = cache.ensureSnapshot(buildParams(baseExt4Path, "1"))
      if (outcome === "fails") {
        await expect(first).rejects.toThrow("snapshot failed")
      } else {
        await expect(first).resolves.toMatchObject({ cached: false })
      }

      const second = cache.ensureSnapshot(buildParams(baseExt4Path, "2"))
      await vi.waitFor(() =>
        expect(
          vi.mocked(jailerMock.destroyVm).mock.calls.length,
        ).toBeGreaterThan(2),
      )
      expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)
      expect(getPendingWarmupMemoryMb(Date.now() + 60 * 60_000)).toBe(1_664)
      expect(cache.isActiveBuilderVm(launchedIds[0]!)).toBe(true)

      stuck = false
      await expect(second).resolves.toMatchObject({ cached: false })
      expect(getPendingWarmupMemoryMb()).toBe(0)
      expect(cache.isActiveBuilderVm(launchedIds[0]!)).toBe(false)
    },
  )

  it("gives up the slot, but not the memory, of a builder that never shuts down", async () => {
    const {
      cache,
      baseExt4Path,
      jailerMock,
      execClientMock,
      launchedIds,
      advanceNow,
    } = setupCacheFixture({ stuckBuilderSlotHoldMs: 300 })
    const destroy = vi.mocked(jailerMock.destroyVm).getMockImplementation()!
    let stuck = true
    vi.mocked(jailerMock.destroyVm).mockImplementation(async (id) => {
      if (stuck && id === launchedIds[0]) throw new Error("unkillable")
      await destroy(id)
    })
    await cache.ensureSnapshot(buildParams(baseExt4Path, "1"))

    const gate = gateReadiness(execClientMock)
    const second = cache.ensureSnapshot(buildParams(baseExt4Path, "2"))
    const third = cache.ensureSnapshot(buildParams(baseExt4Path, "3"))
    advanceNow(301)
    await vi.waitFor(() => expect(jailerMock.launchVm).toHaveBeenCalledTimes(2))
    expect(getPendingWarmupMemoryMb()).toBe(2 * 1_664)

    // The slot is handed back exactly once: the third build still queues.
    await new Promise((r) => setTimeout(r, 30))
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(2)
    gate.open()
    await Promise.all([second, third])
    expect(getPendingWarmupMemoryMb()).toBe(1_664)

    // A build that does not fit next to the stuck builder is still refused.
    setHostMemoryReader(() => ({ memTotalMb: 8_192, memAvailableMb: 3_072 }))
    await expect(
      cache.ensureSnapshot(buildParams(baseExt4Path, "4")),
    ).rejects.toMatchObject({ reason: "insufficient_memory" })

    stuck = false
    await vi.waitFor(() => expect(getPendingWarmupMemoryMb()).toBe(0))
  })

  it("releases queued and waiting callers as soon as the runner drains", async () => {
    const { cache, baseExt4Path, jailerMock, execClientMock } =
      setupCacheFixture()
    const gate = gateReadiness(execClientMock)

    const building = cache.ensureSnapshot(buildParams(baseExt4Path, "1"))
    const queued = cache.ensureSnapshot(buildParams(baseExt4Path, "2"))
    const outcomes = Promise.allSettled([building, queued])
    await vi.waitFor(() => expect(execClientMock.exec).toHaveBeenCalled())

    setDraining(true)
    expect(await outcomes).toEqual([
      {
        status: "rejected",
        reason: expect.objectContaining({ reason: "draining" }),
      },
      {
        status: "rejected",
        reason: expect.objectContaining({ reason: "draining" }),
      },
    ])
    expect(jailerMock.launchVm).toHaveBeenCalledTimes(1)

    gate.open()
    await vi.waitFor(() => expect(getPendingWarmupMemoryMb()).toBe(0))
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
