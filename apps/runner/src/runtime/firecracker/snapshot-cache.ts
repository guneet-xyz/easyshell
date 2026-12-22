// ==========================================
// Per-image Firecracker Full Snapshot Cache (`PUT /snapshot/create`).
//
// Directory layout under `<snapshotsDir>` (default `<poolDir>/snapshots`):
//   <snapshotsDir>/<cacheKey>/snapshot.vmstate  (0o444, root:root)
//   <snapshotsDir>/<cacheKey>/snapshot.mem      (0o444, root:root, mapped MAP_PRIVATE)
//   <snapshotsDir>/<cacheKey>/rootfs.ext4       (0o444, root:root, reflink-cloned per VM)
//   <snapshotsDir>/<cacheKey>/meta.json         (0o444, root:root, mtime tracks LRU)
//   <snapshotsDir>/.<cacheKey>.lock             Cross-process build lockfile
//
// Security invariants:
//   - Published snapshot assets are strictly `0o444` and owned `root:root`
//     (NEVER `chown`ed to `jailerUid`) so a compromised VMM can never modify
//     shared guest RAM pages or device state across concurrent learners.
//   - Cache keys hash `(imageDigest, kernelSha256, agentDiskSha256, runtime,
//     vcpus, memMib, rootfsSizeMb, bootArgs, vsockPort)` so any kernel, agent
//     disk, OCI image, or VM resource change automatically invalidates stale
//     snapshots.
//   - Atomic `.build-<key>-<nonce>` staging + `renameSync` guarantees readers
//     never observe half-written snapshot files.
//   - Bounded disk usage via configurable LRU eviction (`maxEntries`, default 12).
//   - At most `maxConcurrentBuilds` (default 1) builder VMs run at once across
//     all images, each holding a host RAM reservation for its full footprint.
// ==========================================

import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import { createLogger } from "@easyshell/logger"
import type { ProblemRuntime } from "@easyshell/problems/schema"

import { isDraining } from "../../services/capacity"
import {
  estimateSnapshotBuildMemoryMb,
  INSUFFICIENT_MEMORY_MESSAGE,
  releaseWarmupMemory,
  SNAPSHOT_BUILD_OVERHEAD_MEM_MB,
  tryReserveMemory,
} from "../../services/host-memory"
import {
  DEFAULT_FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS,
  DEFAULT_FIRECRACKER_SNAPSHOT_MAX_ENTRIES,
  type FirecrackerConfig,
} from "./config"
import type {
  CachedSnapshotInfo,
  ChownFn,
  FirecrackerJailer,
  VmInstanceMetadata,
} from "./jailer"
import {
  VmAgentClient,
  type VmAgentExecRequest,
  type VmAgentExecResult,
} from "./vm-agent-client"

const log = createLogger("runner:firecracker:snapshot-cache")

export const SNAPSHOT_DEFAULT_CID = 3
const SAFE_SNAPSHOT_KEY_RE = /^[a-f0-9]{64}$/
const DEFAULT_LOCK_TIMEOUT_MS = 180_000
const DEFAULT_LOCK_POLL_MS = 50
const DEFAULT_BUILD_QUEUE_TIMEOUT_MS = 5 * 60 * 1000 // 5 minutes
const DEFAULT_STALE_LOCK_TTL_MS = 10 * 60 * 1000 // 10 minutes
const UNPARSEABLE_LOCK_GRACE_MS = 5_000
const DEFAULT_BUILDER_DESTROY_RETRY_MS = 10_000
const DEFAULT_STUCK_BUILDER_SLOT_HOLD_MS = 5 * 60 * 1000 // 5 minutes
const DEFAULT_READINESS_POLL_MS = 250
const DEFAULT_K8S_READINESS_TIMEOUT_MS = 60_000
const DEFAULT_SYSTEMD_READINESS_TIMEOUT_MS = 30_000
const PROBE_EXEC_TIMEOUT_MS = 5_000

function defaultIsPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err: unknown) {
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export type SnapshotUnavailableReason =
  "insufficient_memory" | "queue_timeout" | "wait_timeout" | "draining"

/**
 * The snapshot could not be provided right now because of runner load, not
 * because the image or its build is broken. Always safe to retry.
 */
export class SnapshotUnavailableError extends Error {
  constructor(
    readonly reason: SnapshotUnavailableReason,
    message: string,
  ) {
    super(message)
    this.name = "SnapshotUnavailableError"
  }
}

export interface SnapshotMetadata {
  key: string
  digest: string
  runtime: ProblemRuntime
  image: string
  createdAt: string
  vcpus: number
  memMib: number
  rootfsSizeMb: number
  cid: number
}

export interface CachedSnapshot extends CachedSnapshotInfo {
  metadata: SnapshotMetadata
  cached: boolean
}

export interface SnapshotCacheKeyInput {
  imageDigest: string
  kernelFingerprint: string
  agentDiskFingerprint: string
  runtime: ProblemRuntime
  vcpus: number
  memMib: number
  rootfsSizeMb: number
  bootArgs: string
  vsockPort: number
}

export interface EnsureSnapshotParams {
  image: string
  imageDigest: string
  baseExt4Path: string
  runtime: ProblemRuntime
  vcpus: number
  memMib: number
  rootfsSizeMb: number
  bootTimeoutMs?: number
  readinessTimeoutMs?: number
  /**
   * How long this caller waits for the build. The build itself keeps going
   * after the caller gives up, so a retry can use the finished snapshot.
   */
  waitTimeoutMs?: number
}

export interface SnapshotExecClientLike {
  exec(
    req: VmAgentExecRequest,
    stdin?: string | Buffer,
  ): Promise<VmAgentExecResult>
}

export interface SnapshotJailerLike {
  launchVm: FirecrackerJailer["launchVm"]
  pauseAndCreateSnapshot: FirecrackerJailer["pauseAndCreateSnapshot"]
  killVm: FirecrackerJailer["killVm"]
  destroyVm: FirecrackerJailer["destroyVm"]
}

export interface FirecrackerSnapshotCacheOptions {
  snapshotsDir: string
  maxEntries?: number
  maxConcurrentBuilds?: number
  buildQueueTimeoutMs?: number
  /** Delay between attempts to destroy a builder VM that would not shut down. */
  builderDestroyRetryMs?: number
  /** How long such a builder may keep its build slot (never its memory). */
  stuckBuilderSlotHoldMs?: number
  chownFn?: ChownFn
  createExecClient?: (meta: VmInstanceMetadata) => SnapshotExecClientLike
  lockTimeoutMs?: number
  lockPollMs?: number
  staleLockTtlMs?: number
  readinessPollMs?: number
  readinessTimeoutMs?: number
  isPidAlive?: (pid: number) => boolean
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

/**
 * Computes a deterministic SHA-256 cache key over all inputs that determine a
 * Firecracker snapshot's validity (OCI image digest, kernel & agent disk
 * fingerprints, runtime, vCPU/RAM/rootfs sizing, kernel boot args, vsock port).
 */
export function computeSnapshotCacheKey(input: SnapshotCacheKeyInput): string {
  const canonical = JSON.stringify({
    v: 1,
    imageDigest: input.imageDigest,
    kernelFingerprint: input.kernelFingerprint,
    agentDiskFingerprint: input.agentDiskFingerprint,
    runtime: input.runtime,
    vcpus: input.vcpus,
    memMib: input.memMib,
    rootfsSizeMb: input.rootfsSizeMb,
    bootArgs: input.bootArgs,
    vsockPort: input.vsockPort,
  })
  return crypto.createHash("sha256").update(canonical).digest("hex")
}

/**
 * Builds the in-guest shell probe executed over `vm-agent` `exec` before
 * pausing the builder VM to create the warm snapshot.
 *
 * - For `k8s-cluster`: waits until `kubectl get nodes` reports a `Ready` node
 *   AND `easyshell-lab-init.service` (if loaded) has completed cleanly
 *   (`ActiveState=active`, `SubState=exited`), then runs `sync`.
 * - For `linux-systemd` (and other runtimes): waits until
 *   `easyshell-lab-init.service` (if loaded) has completed cleanly, then runs
 *   `sync`.
 *
 * Exit codes:
 *   0 = workload ready for snapshot
 *   1 = still starting (keep polling)
 *   2 = permanent failure (e.g. `easyshell-lab-init.service` failed; abort early)
 */
export function buildReadinessProbeScript(runtime: ProblemRuntime): string {
  const labInitCheck = [
    "load=$(systemctl show -p LoadState --value easyshell-lab-init.service 2>/dev/null || echo not-found)",
    'if [ "$load" = "loaded" ]; then',
    "  active=$(systemctl show -p ActiveState --value easyshell-lab-init.service 2>/dev/null || true)",
    "  sub=$(systemctl show -p SubState --value easyshell-lab-init.service 2>/dev/null || true)",
    '  if [ "$active" = "failed" ]; then echo "failed:easyshell-lab-init"; exit 2; fi',
    '  if [ "$active" != "active" ] || [ "$sub" != "exited" ]; then echo "waiting:lab-init:$active/$sub"; exit 1; fi',
    "fi",
  ]

  if (runtime === "k8s-cluster") {
    return [
      "export KUBECONFIG=/etc/rancher/k3s/k3s.yaml",
      'nodes=$(kubectl get nodes --no-headers 2>/dev/null) || { echo "waiting:kubectl"; exit 1; }',
      "printf '%s\\n' \"$nodes\" | awk '$2 ~ /^Ready(,|$)/ { ok=1 } END { exit (ok ? 0 : 1) }' || { echo \"waiting:node-not-ready\"; exit 1; }",
      ...labInitCheck,
      "sync",
      'echo "ready"',
    ].join("\n")
  }

  return [...labInitCheck, "sync", 'echo "ready"'].join("\n")
}

function isNonEmptyRegularFile(filePath: string): boolean {
  try {
    const st = fs.statSync(filePath)
    return st.isFile() && st.size > 0
  } catch {
    return false
  }
}

function moveOrCopyFile(src: string, dst: string): void {
  try {
    fs.renameSync(src, dst)
    return
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code
    if (code !== "EXDEV") {
      throw err
    }
  }
  fs.copyFileSync(src, dst)
}

export class FirecrackerSnapshotCache {
  readonly snapshotsDir: string
  readonly maxEntries: number
  readonly maxConcurrentBuilds: number

  private readonly config: Pick<
    FirecrackerConfig,
    "kernelPath" | "agentDiskPath" | "bootArgs" | "vsockPort"
  >
  private readonly jailer: SnapshotJailerLike
  private readonly chownFn: ChownFn
  private readonly createExecClient: (
    meta: VmInstanceMetadata,
  ) => SnapshotExecClientLike
  private readonly buildQueueTimeoutMs: number
  private readonly builderDestroyRetryMs: number
  private readonly stuckBuilderSlotHoldMs: number
  private readonly lockTimeoutMs: number
  private readonly lockPollMs: number
  private readonly staleLockTtlMs: number
  private readonly readinessPollMs: number
  private readonly readinessTimeoutMs?: number
  private readonly isPidAlive: (pid: number) => boolean
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number

  private readonly inFlightBuilds = new Map<string, Promise<CachedSnapshot>>()
  private readonly buildQueue: symbol[] = []
  private activeBuilds = 0
  /** Builder VMs not yet confirmed gone; each holds its memory reservation. */
  private readonly activeBuilderVmIds = new Set<string>()
  private readonly fileHashMemo = new Map<string, string>()

  constructor(
    config: Pick<
      FirecrackerConfig,
      "kernelPath" | "agentDiskPath" | "bootArgs" | "vsockPort"
    >,
    jailer: SnapshotJailerLike,
    opts: FirecrackerSnapshotCacheOptions,
  ) {
    this.config = config
    this.jailer = jailer
    this.snapshotsDir = opts.snapshotsDir
    this.maxEntries = Math.max(
      1,
      Math.floor(opts.maxEntries ?? DEFAULT_FIRECRACKER_SNAPSHOT_MAX_ENTRIES),
    )
    this.maxConcurrentBuilds = Math.max(
      1,
      Math.floor(
        opts.maxConcurrentBuilds ??
          DEFAULT_FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS,
      ),
    )
    this.buildQueueTimeoutMs =
      opts.buildQueueTimeoutMs ?? DEFAULT_BUILD_QUEUE_TIMEOUT_MS
    this.builderDestroyRetryMs =
      opts.builderDestroyRetryMs ?? DEFAULT_BUILDER_DESTROY_RETRY_MS
    this.stuckBuilderSlotHoldMs =
      opts.stuckBuilderSlotHoldMs ?? DEFAULT_STUCK_BUILDER_SLOT_HOLD_MS
    this.chownFn = opts.chownFn ?? fs.chownSync
    this.createExecClient =
      opts.createExecClient ??
      ((meta) =>
        new VmAgentClient({
          kind: "vsock",
          socketPath: meta.vsockPath,
          port: meta.vsockPort,
        }))
    this.lockTimeoutMs = opts.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
    this.lockPollMs = opts.lockPollMs ?? DEFAULT_LOCK_POLL_MS
    this.staleLockTtlMs = opts.staleLockTtlMs ?? DEFAULT_STALE_LOCK_TTL_MS
    this.readinessPollMs = opts.readinessPollMs ?? DEFAULT_READINESS_POLL_MS
    this.readinessTimeoutMs = opts.readinessTimeoutMs
    this.isPidAlive = opts.isPidAlive ?? defaultIsPidAlive
    this.sleep = opts.sleep ?? defaultSleep
    this.now = opts.now ?? (() => Date.now())
  }

  ensureDirectories(): void {
    fs.mkdirSync(this.snapshotsDir, { recursive: true, mode: 0o755 })
  }

  isActiveBuilderVm(vmId: string): boolean {
    return this.activeBuilderVmIds.has(vmId)
  }

  /**
   * Computes a content-addressed SHA-256 fingerprint for a host asset
   * (`vmlinux`, `agent.ext4`), memoized per `(path, ino, size, mtimeMs)` so
   * hot calls incur only a single `statSync` while any content modification
   * immediately invalidates the snapshot cache key.
   */
  fingerprintFile(filePath: string): string {
    const st = fs.statSync(filePath)
    if (!st.isFile() || st.size === 0) {
      throw new Error(
        `Snapshot dependency "${filePath}" must be a non-empty regular file`,
      )
    }
    const memoKey = `${filePath}:${st.ino}:${st.size}:${Math.trunc(st.mtimeMs)}`
    const cached = this.fileHashMemo.get(memoKey)
    if (cached) return cached

    const hash = crypto.createHash("sha256")
    const buf = fs.readFileSync(filePath)
    hash.update(buf)
    const digest = hash.digest("hex")

    // Keep memo bounded if paths rotate frequently.
    if (this.fileHashMemo.size > 64) {
      this.fileHashMemo.clear()
    }
    this.fileHashMemo.set(memoKey, digest)
    return digest
  }

  computeCacheKey(params: {
    imageDigest: string
    runtime: ProblemRuntime
    vcpus: number
    memMib: number
    rootfsSizeMb: number
  }): string {
    return computeSnapshotCacheKey({
      imageDigest: params.imageDigest,
      kernelFingerprint: this.fingerprintFile(this.config.kernelPath),
      agentDiskFingerprint: this.fingerprintFile(this.config.agentDiskPath),
      runtime: params.runtime,
      vcpus: params.vcpus,
      memMib: params.memMib,
      rootfsSizeMb: params.rootfsSizeMb,
      bootArgs: this.config.bootArgs,
      vsockPort: this.config.vsockPort,
    })
  }

  getCachedSnapshot(cacheKey: string): CachedSnapshot | null {
    if (!SAFE_SNAPSHOT_KEY_RE.test(cacheKey)) return null
    const dirPath = path.join(this.snapshotsDir, cacheKey)
    const vmstatePath = path.join(dirPath, "snapshot.vmstate")
    const memPath = path.join(dirPath, "snapshot.mem")
    const rootfsPath = path.join(dirPath, "rootfs.ext4")
    const metaPath = path.join(dirPath, "meta.json")

    if (
      !isNonEmptyRegularFile(vmstatePath) ||
      !isNonEmptyRegularFile(memPath) ||
      !isNonEmptyRegularFile(rootfsPath) ||
      !isNonEmptyRegularFile(metaPath)
    ) {
      return null
    }

    let metadata: SnapshotMetadata
    try {
      const parsed = JSON.parse(
        fs.readFileSync(metaPath, "utf8"),
      ) as Partial<SnapshotMetadata>
      if (
        parsed.key !== cacheKey ||
        typeof parsed.digest !== "string" ||
        typeof parsed.runtime !== "string" ||
        typeof parsed.image !== "string" ||
        typeof parsed.createdAt !== "string" ||
        typeof parsed.vcpus !== "number" ||
        typeof parsed.memMib !== "number" ||
        typeof parsed.rootfsSizeMb !== "number" ||
        typeof parsed.cid !== "number" ||
        parsed.cid < 3
      ) {
        return null
      }
      metadata = parsed as SnapshotMetadata
    } catch {
      return null
    }

    return {
      cacheKey,
      dirPath,
      vmstatePath,
      memPath,
      rootfsPath,
      metaPath,
      vcpus: metadata.vcpus,
      memMib: metadata.memMib,
      cid: metadata.cid,
      metadata,
      cached: true,
    }
  }

  /**
   * Returns a cached warm snapshot for the given `(imageDigest, kernel,
   * agentDisk, runtime, vcpus, memMib, rootfsSizeMb)`, building it once via a
   * singleflight + global build slot + cross-process lockfile if absent.
   *
   * Rejects with `SnapshotUnavailableError` when runner load (memory, a full
   * build queue, draining) prevents serving the snapshot now.
   */
  async ensureSnapshot(params: EnsureSnapshotParams): Promise<CachedSnapshot> {
    this.ensureDirectories()

    const cacheKey = this.computeCacheKey({
      imageDigest: params.imageDigest,
      runtime: params.runtime,
      vcpus: params.vcpus,
      memMib: params.memMib,
      rootfsSizeMb: params.rootfsSizeMb,
    })

    const hit = this.getCachedSnapshot(cacheKey)
    if (hit) {
      this.touchSnapshotMeta(hit.metaPath)
      return hit
    }

    const existingBuild = this.inFlightBuilds.get(cacheKey)
    if (existingBuild) {
      const built = await this.waitForBuild(existingBuild, params.waitTimeoutMs)
      this.touchSnapshotMeta(built.metaPath)
      return { ...built, cached: true }
    }

    // Cleared when the build settles rather than when its first caller returns:
    // that caller may give up while the build is still running.
    const build = this.buildSnapshotWithSlot(cacheKey, params).finally(() => {
      this.inFlightBuilds.delete(cacheKey)
    })
    this.inFlightBuilds.set(cacheKey, build)
    return this.waitForBuild(build, params.waitTimeoutMs)
  }

  private async waitForBuild(
    build: Promise<CachedSnapshot>,
    waitTimeoutMs = Number.POSITIVE_INFINITY,
  ): Promise<CachedSnapshot> {
    const deadline = this.now() + waitTimeoutMs
    let settled = false
    const result = build.finally(() => {
      settled = true
    })
    const giveUp = async (): Promise<CachedSnapshot> => {
      while (!settled) {
        this.throwIfDraining()
        if (this.now() >= deadline) {
          throw new SnapshotUnavailableError(
            "wait_timeout",
            `snapshot was not ready within ${waitTimeoutMs}ms`,
          )
        }
        await this.sleep(this.lockPollMs)
      }
      return result
    }
    return Promise.race([result, giveUp()])
  }

  private throwIfDraining(): void {
    if (isDraining()) {
      throw new SnapshotUnavailableError("draining", "runner is draining")
    }
  }

  private async buildSnapshotWithSlot(
    cacheKey: string,
    params: EnsureSnapshotParams,
  ): Promise<CachedSnapshot> {
    await this.acquireBuildSlot()
    const builderId = `snap-${cacheKey.slice(0, 12)}-${crypto.randomBytes(4).toString("hex")}`
    try {
      return await this.buildSnapshotWithLock(cacheKey, builderId, params)
    } finally {
      if (this.isActiveBuilderVm(builderId)) {
        void this.recoverStuckBuilder(builderId)
      } else {
        this.activeBuilds -= 1
      }
    }
  }

  /**
   * Takes over the slot and memory of a builder VM that could not be destroyed
   * and retries until it is gone. The memory stays reserved for as long as the
   * VM may be using it. The slot is given up after `stuckBuilderSlotHoldMs` so
   * that one unkillable process cannot stop every later build; those builds
   * still have to fit next to the stuck builder's reservation.
   */
  private async recoverStuckBuilder(builderId: string): Promise<void> {
    const slotDeadline = this.now() + this.stuckBuilderSlotHoldMs
    let holdsSlot = true
    let gone = false
    while (!gone) {
      await this.sleep(this.builderDestroyRetryMs)
      gone = await this.destroyBuilder(builderId)
      if (holdsSlot && (gone || this.now() >= slotDeadline)) {
        holdsSlot = false
        this.activeBuilds -= 1
        if (!gone) {
          log.error(
            { builder_vm_id: builderId },
            "firecracker.snapshot-cache.stuck-builder-slot-released",
          )
        }
      }
    }
    log.info(
      { builder_vm_id: builderId },
      "firecracker.snapshot-cache.stuck-builder-recovered",
    )
  }

  /** Returns whether the VM is gone; only then is its memory released. */
  private async destroyBuilder(builderId: string): Promise<boolean> {
    try {
      await this.jailer.destroyVm(builderId)
    } catch (err: unknown) {
      log.warn(
        {
          builder_vm_id: builderId,
          error: err instanceof Error ? err.message : String(err),
        },
        "firecracker.snapshot-cache.builder-cleanup-failed",
      )
      return false
    }
    this.activeBuilderVmIds.delete(builderId)
    releaseWarmupMemory(builderId)
    return true
  }

  /**
   * Waits in FIFO order for one of `maxConcurrentBuilds` slots. Taken before the
   * per-key lockfile so a queued build never ages a lock towards its stale TTL.
   */
  private async acquireBuildSlot(): Promise<void> {
    const deadline = this.now() + this.buildQueueTimeoutMs
    const ticket = Symbol("snapshot-build")
    this.buildQueue.push(ticket)
    try {
      while (true) {
        this.throwIfDraining()
        if (
          this.buildQueue[0] === ticket &&
          this.activeBuilds < this.maxConcurrentBuilds
        ) {
          this.activeBuilds += 1
          return
        }
        if (this.now() >= deadline) {
          throw new SnapshotUnavailableError(
            "queue_timeout",
            `no snapshot build slot became free within ${this.buildQueueTimeoutMs}ms`,
          )
        }
        await this.sleep(this.lockPollMs)
      }
    } finally {
      this.buildQueue.splice(this.buildQueue.indexOf(ticket), 1)
    }
  }

  private touchSnapshotMeta(metaPath: string): void {
    try {
      const nowDate = new Date(this.now())
      fs.utimesSync(metaPath, nowDate, nowDate)
    } catch {
      // Best-effort LRU timestamp update.
    }
  }

  private tryChownRoot(filePath: string): void {
    try {
      this.chownFn(filePath, 0, 0)
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code
      // Non-root test environments cannot chown to UID 0; production root
      // runners enforce `root:root` ownership on all shared snapshot assets.
      if (code !== "EPERM" && code !== "EACCES") {
        throw err
      }
    }
  }

  private async buildSnapshotWithLock(
    cacheKey: string,
    builderId: string,
    params: EnsureSnapshotParams,
  ): Promise<CachedSnapshot> {
    const lockPath = path.join(this.snapshotsDir, `.${cacheKey}.lock`)
    const deadline = this.now() + this.lockTimeoutMs
    let acquiredLock = false

    while (!acquiredLock) {
      const hit = this.getCachedSnapshot(cacheKey)
      if (hit) {
        this.touchSnapshotMeta(hit.metaPath)
        return hit
      }

      try {
        const fd = fs.openSync(lockPath, "wx", 0o600)
        try {
          fs.writeSync(fd, `${process.pid}\n`)
        } finally {
          fs.closeSync(fd)
        }
        acquiredLock = true
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code
        if (code !== "EEXIST") {
          throw err
        }
        if (this.tryReclaimStaleLock(lockPath)) {
          continue
        }
        if (this.now() >= deadline) {
          throw new Error(
            `Timed out waiting for snapshot build lock "${lockPath}" after ${this.lockTimeoutMs}ms`,
          )
        }
        await this.sleep(this.lockPollMs)
      }
    }

    try {
      const hitAfterLock = this.getCachedSnapshot(cacheKey)
      if (hitAfterLock) {
        this.touchSnapshotMeta(hitAfterLock.metaPath)
        return hitAfterLock
      }

      this.reserveBuilderMemory(cacheKey, builderId, params)
      return await this.buildSnapshotAtomically(cacheKey, builderId, params)
    } finally {
      try {
        fs.unlinkSync(lockPath)
      } catch {
        // Ignore lock cleanup failure.
      }
    }
  }

  /**
   * Reserves the builder's full footprint until `destroyBuilder` confirms the VM
   * is gone. The reservation is not reduced as guest pages fault in, so
   * `MemAvailable` and the reservation overlap mid-build: other admissions see
   * less free RAM than there is, never more.
   */
  private reserveBuilderMemory(
    cacheKey: string,
    builderId: string,
    params: EnsureSnapshotParams,
  ): void {
    const requiredMb = estimateSnapshotBuildMemoryMb(params.memMib)
    if (!tryReserveMemory(builderId, requiredMb, Number.POSITIVE_INFINITY)) {
      log.warn(
        { cache_key: cacheKey, image: params.image, required_mb: requiredMb },
        "firecracker.snapshot-cache.insufficient-memory",
      )
      throw new SnapshotUnavailableError(
        "insufficient_memory",
        INSUFFICIENT_MEMORY_MESSAGE,
      )
    }
    this.activeBuilderVmIds.add(builderId)
  }

  private tryReclaimStaleLock(lockPath: string): boolean {
    let st1: fs.Stats
    try {
      st1 = fs.statSync(lockPath)
    } catch (err: unknown) {
      return (err as NodeJS.ErrnoException).code === "ENOENT"
    }

    let raw = ""
    try {
      raw = fs.readFileSync(lockPath, "utf8").trim()
    } catch {
      return false
    }

    const ageMs = this.now() - st1.mtimeMs
    const parsedPid = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null
    const isExpired = ageMs >= this.staleLockTtlMs
    const isPidDead = parsedPid !== null && !this.isPidAlive(parsedPid)
    const isUnparseableStale =
      parsedPid === null &&
      ageMs >= Math.min(this.staleLockTtlMs, UNPARSEABLE_LOCK_GRACE_MS)

    if (!isPidDead && !isExpired && !isUnparseableStale) {
      return false
    }

    try {
      const st2 = fs.statSync(lockPath)
      if (st2.ino !== st1.ino || st2.mtimeMs !== st1.mtimeMs) {
        return false
      }
      fs.unlinkSync(lockPath)
      log.warn(
        {
          lock_path: lockPath,
          owner_pid: parsedPid,
          age_ms: Math.max(0, Math.round(ageMs)),
          reason: isPidDead
            ? "dead_pid"
            : isExpired
              ? "ttl_expired"
              : "unparseable",
        },
        "firecracker.snapshot-cache.stale-lock-reclaimed",
      )
      return true
    } catch {
      return false
    }
  }

  private async buildSnapshotAtomically(
    cacheKey: string,
    builderId: string,
    params: EnsureSnapshotParams,
  ): Promise<CachedSnapshot> {
    const nonce = `${process.pid}-${crypto.randomBytes(4).toString("hex")}`
    const buildDir = path.join(this.snapshotsDir, `.build-${cacheKey}-${nonce}`)
    const finalDir = path.join(this.snapshotsDir, cacheKey)
    let renamed = false
    const startMs = this.now()

    log.info(
      {
        cache_key: cacheKey,
        builder_vm_id: builderId,
        image: params.image,
        runtime: params.runtime,
        vcpus: params.vcpus,
        mem_mib: params.memMib,
        rootfs_size_mb: params.rootfsSizeMb,
      },
      "firecracker.snapshot-cache.build-start",
    )

    try {
      // 1. Boot builder VM once with deterministic CID=3 and fixed chroot paths.
      //    During `PUT /snapshot/create`, Firecracker holds `~memMib` guest anon
      //    RAM while writing `memMib` dirty page-cache folios to `/snapshot.mem`,
      //    both charged to this memcg. Raise `memory.max` to `2 * memMib + 128 MiB`
      //    strictly for this trusted host-internal snapshot builder VM.
      const meta = await this.jailer.launchVm({
        id: builderId,
        mode: "submission",
        runtime: params.runtime,
        image: params.image,
        baseExt4Path: params.baseExt4Path,
        vcpus: params.vcpus,
        cpusQuota: params.vcpus,
        memMib: params.memMib,
        cgroupMemoryOverheadMib: params.memMib + SNAPSHOT_BUILD_OVERHEAD_MEM_MB,
        ...(params.bootTimeoutMs !== undefined
          ? { bootTimeoutMs: params.bootTimeoutMs }
          : {}),
        fixedCid: SNAPSHOT_DEFAULT_CID,
      })

      // 2. Wait for runtime workload readiness (`kubectl` Ready + `easyshell-lab-init.service`)
      const readinessTimeoutMs =
        params.readinessTimeoutMs ??
        this.readinessTimeoutMs ??
        (params.runtime === "k8s-cluster"
          ? Math.max(
              params.bootTimeoutMs ?? 0,
              DEFAULT_K8S_READINESS_TIMEOUT_MS,
            )
          : Math.max(
              params.bootTimeoutMs ?? 0,
              DEFAULT_SYSTEMD_READINESS_TIMEOUT_MS,
            ))
      await this.waitForWorkloadReady(meta, params.runtime, readinessTimeoutMs)

      // 3. Pause builder VM and take Full snapshot inside chroot
      await this.jailer.pauseAndCreateSnapshot(builderId, {
        snapshotPath: "/snapshot.vmstate",
        memFilePath: "/snapshot.mem",
      })

      // 4. Stop the paused VMM so block/snapshot file descriptors are released
      //    while chroot files remain intact for atomic staging.
      await this.jailer.killVm(builderId)

      const srcVmstate = path.join(meta.chrootRoot, "snapshot.vmstate")
      const srcMem = path.join(meta.chrootRoot, "snapshot.mem")
      const srcRootfs = path.join(meta.chrootRoot, "rootfs.ext4")

      for (const [label, filePath] of [
        ["snapshot.vmstate", srcVmstate],
        ["snapshot.mem", srcMem],
        ["rootfs.ext4", srcRootfs],
      ] as const) {
        if (!isNonEmptyRegularFile(filePath)) {
          throw new Error(
            `Builder VM "${builderId}" did not produce non-empty ${label} at "${filePath}"`,
          )
        }
      }

      // 5. Stage read-only (`root:root 0o444`) files atomically into `.build-*`
      fs.mkdirSync(buildDir, { recursive: true, mode: 0o755 })

      const stagedVmstate = path.join(buildDir, "snapshot.vmstate")
      const stagedMem = path.join(buildDir, "snapshot.mem")
      const stagedRootfs = path.join(buildDir, "rootfs.ext4")
      const stagedMeta = path.join(buildDir, "meta.json")

      moveOrCopyFile(srcVmstate, stagedVmstate)
      moveOrCopyFile(srcMem, stagedMem)
      moveOrCopyFile(srcRootfs, stagedRootfs)

      const metadata: SnapshotMetadata = {
        key: cacheKey,
        digest: params.imageDigest,
        runtime: params.runtime,
        image: params.image,
        createdAt: new Date(this.now()).toISOString(),
        vcpus: params.vcpus,
        memMib: params.memMib,
        rootfsSizeMb: params.rootfsSizeMb,
        cid: SNAPSHOT_DEFAULT_CID,
      }
      fs.writeFileSync(stagedMeta, JSON.stringify(metadata, null, 2), {
        mode: 0o444,
      })

      for (const assetPath of [
        stagedVmstate,
        stagedMem,
        stagedRootfs,
        stagedMeta,
      ]) {
        this.tryChownRoot(assetPath)
        fs.chmodSync(assetPath, 0o444)
      }
      this.touchSnapshotMeta(stagedMeta)
      this.tryChownRoot(buildDir)
      fs.chmodSync(buildDir, 0o755)

      // 6. Atomically publish `<snapshotsDir>/<cacheKey>`
      if (fs.existsSync(finalDir)) {
        const existingValid = this.getCachedSnapshot(cacheKey)
        if (existingValid) {
          this.touchSnapshotMeta(existingValid.metaPath)
          return existingValid
        }
        fs.rmSync(finalDir, { recursive: true, force: true })
      }
      fs.renameSync(buildDir, finalDir)
      renamed = true

      // 7. Enforce bounded disk usage via LRU eviction
      this.evictIfNeeded(cacheKey)

      const published = this.getCachedSnapshot(cacheKey)
      if (!published) {
        throw new Error(
          `Published snapshot "${cacheKey}" failed post-rename validation`,
        )
      }

      log.info(
        {
          cache_key: cacheKey,
          image: params.image,
          runtime: params.runtime,
          duration_ms: Math.max(0, this.now() - startMs),
        },
        "firecracker.snapshot-cache.build-complete",
      )

      return { ...published, cached: false }
    } finally {
      if (!renamed) {
        try {
          fs.rmSync(buildDir, { recursive: true, force: true })
        } catch {
          // Best-effort temp build directory cleanup.
        }
      }
      await this.destroyBuilder(builderId)
    }
  }

  private async waitForWorkloadReady(
    meta: VmInstanceMetadata,
    runtime: ProblemRuntime,
    timeoutMs: number,
  ): Promise<void> {
    const client = this.createExecClient(meta)
    const probeScript = buildReadinessProbeScript(runtime)
    const deadline = this.now() + timeoutMs
    let lastStatus = "probe did not complete"

    while (this.now() < deadline) {
      const remaining = Math.max(1, deadline - this.now())
      try {
        const res = await client.exec({
          command: "/bin/sh",
          args: ["-c", probeScript],
          cwd: "/",
          timeoutMs: Math.min(PROBE_EXEC_TIMEOUT_MS, remaining),
          closeStdin: true,
        })
        if (res.exitCode === 0) {
          return
        }
        const detail = (res.stdout || res.stderr).trim()
        if (res.exitCode === 2) {
          throw new Error(
            `Guest lab initialization failed before snapshot (${detail || "exit 2"})`,
          )
        }
        lastStatus = detail || `exit ${res.exitCode}`
      } catch (err: unknown) {
        if (
          err instanceof Error &&
          err.message.startsWith("Guest lab initialization failed")
        ) {
          throw err
        }
        lastStatus = err instanceof Error ? err.message : String(err)
      }

      const left = deadline - this.now()
      if (left <= 0) break
      await this.sleep(Math.min(this.readinessPollMs, left))
    }

    throw new Error(
      `Snapshot builder VM "${meta.id}" (${runtime}) did not become workload-ready within ${timeoutMs}ms: ${lastStatus}`,
    )
  }

  private evictIfNeeded(protectedKey: string): void {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(this.snapshotsDir, { withFileTypes: true })
    } catch {
      return
    }

    const candidates: Array<{ key: string; dirPath: string; mtimeMs: number }> =
      []
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_SNAPSHOT_KEY_RE.test(entry.name)) {
        continue
      }
      const dirPath = path.join(this.snapshotsDir, entry.name)
      const metaPath = path.join(dirPath, "meta.json")
      let mtimeMs = 0
      try {
        mtimeMs = fs.statSync(metaPath).mtimeMs
      } catch {
        try {
          mtimeMs = fs.statSync(dirPath).mtimeMs
        } catch {
          mtimeMs = 0
        }
      }
      candidates.push({ key: entry.name, dirPath, mtimeMs })
    }

    if (candidates.length <= this.maxEntries) {
      return
    }

    // Oldest-used first (ascending meta.json mtime, deterministic tie-breaker).
    candidates.sort(
      (a, b) => a.mtimeMs - b.mtimeMs || a.key.localeCompare(b.key),
    )

    let remaining = candidates.length
    for (const candidate of candidates) {
      if (remaining <= this.maxEntries) break
      if (candidate.key === protectedKey) continue
      try {
        fs.rmSync(candidate.dirPath, { recursive: true, force: true })
        remaining -= 1
        log.info(
          {
            evicted_key: candidate.key,
            max_entries: this.maxEntries,
            remaining_entries: remaining,
          },
          "firecracker.snapshot-cache.evicted",
        )
      } catch (err: unknown) {
        log.warn(
          {
            evicted_key: candidate.key,
            error: err instanceof Error ? err.message : String(err),
          },
          "firecracker.snapshot-cache.evict-failed",
        )
      }
    }
  }
}
