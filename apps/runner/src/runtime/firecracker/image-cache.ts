// ==========================================
// OCI -> sparse ext4 digest cache + XFS `reflink` CoW clones.
//
// Directory layout under `<poolDir>`:
//   <poolDir>/images/<sha256>.ext4        Read-only cached sparse ext4 base images
//   <poolDir>/images/.<sha256>.lock       Cross-process build lockfile
//   <poolDir>/instances/<id>/instance.json Per-VM runtime metadata
//
// Guest Contract (`linux-systemd`):
//   Firecracker attaches two virtio-blk drives:
//     - `/dev/vda` (`drive_id: "rootfs"`, `is_root_device: true`, `is_read_only: false`):
//       Per-VM CoW clone of `<poolDir>/images/<sha256>.ext4`.
//     - `/dev/vdb` (`drive_id: "agent"`, `is_root_device: false`, `is_read_only: true`):
//       Shared hypervisor-enforced read-only `agent.ext4` containing the static
//       host-owned `/entrypoint` (`-mode vm-agent`) and `/busybox` (`busybox.static`).
//
//   During OCI -> ext4 staging, `ensureGuestVmAgentContract()` guarantees:
//     1. `/.easyshell-ro` mountpoint directory exists (`0755`).
//     2. `/etc/systemd/system/easyshell-vm-agent.service` (if not already baked
//        into the OCI image) mounts `/dev/vdb` read-only at `/.easyshell-ro`
//        and starts `/.easyshell-ro/entrypoint -mode vm-agent` over AF_VSOCK
//        using `/.easyshell-ro/busybox` as the trusted verifier shell.
//     3. The unit is enabled via `multi-user.target.wants` so PID 1 `systemd`
//        starts the agent automatically on every microVM boot.
// ==========================================

import { execFile } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import { createLogger } from "@easyshell/logger"

import { isSafeImage } from "../../docker/cli"
import type { PrepareImageOptions } from "../types"
import {
  DEFAULT_FIRECRACKER_REFLINK_MODE,
  DEFAULT_FIRECRACKER_ROOTFS_SIZE_MB,
  DEFAULT_FIRECRACKER_VSOCK_PORT,
  type FirecrackerReflinkMode,
} from "./config"

const log = createLogger("runner:firecracker:image-cache")

const SHA256_DIGEST_RE = /^(?:sha256:)?([a-f0-9]{64})$/
const SAFE_HEX_DIGEST_RE = /^[a-f0-9]{64}$/
const DEFAULT_COLD_PULL_TIMEOUT_MS = 120_000
const DEFAULT_INSPECT_TIMEOUT_MS = 10_000
const DEFAULT_BUILD_CMD_TIMEOUT_MS = 180_000
const DEFAULT_CLONE_TIMEOUT_MS = 15_000
const DEFAULT_LOCK_TIMEOUT_MS = 180_000
const DEFAULT_LOCK_POLL_MS = 50
const DEFAULT_STALE_LOCK_TTL_MS = 10 * 60 * 1000 // 10 minutes
const UNPARSEABLE_LOCK_GRACE_MS = 5_000
const MAX_CLI_BUFFER_BYTES = 4 * 1024 * 1024

function defaultIsPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err: unknown) {
    // EPERM means the process exists under another UID; ESRCH means dead.
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
}

export interface CommandRunResult {
  stdout: string
  stderr: string
  exitCode: number
}

export type CommandRunner = (
  file: string,
  args: readonly string[],
  opts?: { timeoutMs?: number },
) => Promise<CommandRunResult>

export const defaultCommandRunner: CommandRunner = (
  file,
  args,
  opts = {},
): Promise<CommandRunResult> => {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        timeout: opts.timeoutMs ?? DEFAULT_BUILD_CMD_TIMEOUT_MS,
        maxBuffer: MAX_CLI_BUFFER_BYTES,
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({
            stdout: String(stdout),
            stderr: String(stderr),
            exitCode: 0,
          })
          return
        }
        const execErr = err as NodeJS.ErrnoException & {
          code?: string | number
          killed?: boolean
        }
        if (execErr.code === "ENOENT" || execErr.code === "EACCES") {
          reject(new Error(`failed to execute "${file}": ${execErr.message}`))
          return
        }
        const exitCode = typeof execErr.code === "number" ? execErr.code : 1
        resolve({
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? execErr.message),
          exitCode,
        })
      },
    )
  })
}

export interface PreparedImage {
  imageRef: string
  fullImageRef: string
  digest: string
  ext4Path: string
  cached: boolean
}

export interface FirecrackerImageCacheOptions {
  poolDir: string
  agentDiskPath: string
  dockerRegistry?: string
  reflinkMode?: FirecrackerReflinkMode
  rootfsSizeMb?: number
  vsockPort?: number
  commandRunner?: CommandRunner
  lockTimeoutMs?: number
  lockPollMs?: number
  staleLockTtlMs?: number
  isPidAlive?: (pid: number) => boolean
}

export function buildGuestVmAgentUnit(vsockPort: number): string {
  return [
    "[Unit]",
    "Description=EasyShell Guest VM Agent",
    "After=local-fs.target",
    "",
    "[Service]",
    "Type=simple",
    "ExecStartPre=/bin/sh -c 'mkdir -p /.easyshell-ro && (mountpoint -q /.easyshell-ro || mount -t ext4 -o ro,noload,noatime,nosuid,nodev /dev/vdb /.easyshell-ro)'",
    `ExecStart=/.easyshell-ro/entrypoint -mode vm-agent -vm-agent-listen vsock://:${vsockPort} -verify-shell /.easyshell-ro/busybox -verify-shell-args sh,-s`,
    "Restart=always",
    "RestartSec=1",
    "KillMode=process",
    "",
    "[Install]",
    "WantedBy=multi-user.target",
    "",
  ].join("\n")
}

/**
 * Ensures the staged guest rootfs contains the `/.easyshell-ro` mountpoint
 * and enabled `easyshell-vm-agent.service` unit (without overwriting an
 * existing image-baked unit).
 */
export function ensureGuestVmAgentContract(
  stageDir: string,
  vsockPort = DEFAULT_FIRECRACKER_VSOCK_PORT,
): void {
  const roMountDir = path.join(stageDir, ".easyshell-ro")
  fs.mkdirSync(roMountDir, { recursive: true })
  fs.chmodSync(roMountDir, 0o755)

  const systemdDir = path.join(stageDir, "etc", "systemd", "system")
  const wantsDir = path.join(systemdDir, "multi-user.target.wants")
  fs.mkdirSync(wantsDir, { recursive: true })

  const unitPath = path.join(systemdDir, "easyshell-vm-agent.service")
  if (!fs.existsSync(unitPath)) {
    fs.writeFileSync(unitPath, buildGuestVmAgentUnit(vsockPort), {
      mode: 0o644,
    })
  }

  const wantsLink = path.join(wantsDir, "easyshell-vm-agent.service")
  try {
    fs.lstatSync(wantsLink)
  } catch {
    fs.symlinkSync("/etc/systemd/system/easyshell-vm-agent.service", wantsLink)
  }
}

export class FirecrackerImageCache {
  readonly poolDir: string
  readonly imagesDir: string
  readonly instancesDir: string
  readonly agentDiskPath: string
  private readonly dockerRegistry?: string
  private readonly reflinkMode: FirecrackerReflinkMode
  private readonly rootfsSizeMb: number
  private readonly vsockPort: number
  private readonly runCmd: CommandRunner
  private readonly lockTimeoutMs: number
  private readonly lockPollMs: number
  private readonly staleLockTtlMs: number
  private readonly isPidAlive: (pid: number) => boolean

  private readonly inFlightResolves = new Map<
    string,
    Promise<{ fullImageRef: string; digest: string }>
  >()
  private readonly inFlightBuilds = new Map<string, Promise<PreparedImage>>()
  private readonly resolvedRefCache = new Map<string, PreparedImage>()

  constructor(opts: FirecrackerImageCacheOptions) {
    this.poolDir = opts.poolDir
    this.imagesDir = path.join(opts.poolDir, "images")
    this.instancesDir = path.join(opts.poolDir, "instances")
    this.agentDiskPath = opts.agentDiskPath
    this.dockerRegistry = opts.dockerRegistry
    this.reflinkMode = opts.reflinkMode ?? DEFAULT_FIRECRACKER_REFLINK_MODE
    this.rootfsSizeMb = opts.rootfsSizeMb ?? DEFAULT_FIRECRACKER_ROOTFS_SIZE_MB
    this.vsockPort = opts.vsockPort ?? DEFAULT_FIRECRACKER_VSOCK_PORT
    this.runCmd = opts.commandRunner ?? defaultCommandRunner
    this.lockTimeoutMs = opts.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
    this.lockPollMs = opts.lockPollMs ?? DEFAULT_LOCK_POLL_MS
    this.staleLockTtlMs = opts.staleLockTtlMs ?? DEFAULT_STALE_LOCK_TTL_MS
    this.isPidAlive = opts.isPidAlive ?? defaultIsPidAlive
  }

  ensureDirectories(): void {
    fs.mkdirSync(this.imagesDir, { recursive: true, mode: 0o755 })
    fs.mkdirSync(this.instancesDir, { recursive: true, mode: 0o755 })
  }

  /**
   * Validates that the shared hypervisor-enforced read-only `agent.ext4`
   * image exists, is a non-empty regular file, and is readable.
   */
  ensureAgentDisk(diskPath = this.agentDiskPath): string {
    let stat: fs.Stats
    try {
      stat = fs.statSync(diskPath)
    } catch {
      throw new Error(`Firecracker agent disk image not found at "${diskPath}"`)
    }
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(
        `Firecracker agent disk "${diskPath}" must be a non-empty regular ext4 file`,
      )
    }
    try {
      fs.accessSync(diskPath, fs.constants.R_OK)
    } catch {
      throw new Error(`Firecracker agent disk "${diskPath}" is not readable`)
    }
    return diskPath
  }

  expandImageRef(imageRef: string): string {
    if (!isSafeImage(imageRef)) {
      throw new Error(`Invalid OCI image reference "${imageRef}"`)
    }
    if (!this.dockerRegistry) return imageRef
    const registry = this.dockerRegistry.replace(/\/+$/, "")
    if (imageRef.startsWith(`${registry}/`)) {
      return imageRef
    }
    return `${registry}/${imageRef}`
  }

  private resolveEffectiveRootfsSizeMb(requestedSizeMb?: number): number {
    if (requestedSizeMb === undefined) {
      return this.rootfsSizeMb
    }
    if (
      !Number.isFinite(requestedSizeMb) ||
      !Number.isInteger(requestedSizeMb) ||
      requestedSizeMb < 1
    ) {
      throw new Error(
        `Invalid Firecracker rootfsSizeMb "${String(requestedSizeMb)}": must be a positive integer`,
      )
    }
    return requestedSizeMb
  }

  private buildCacheKey(digestHex: string, rootfsSizeMb?: number): string {
    if (!SAFE_HEX_DIGEST_RE.test(digestHex)) {
      throw new Error(`Invalid SHA-256 image digest "${digestHex}"`)
    }
    const effectiveSizeMb = this.resolveEffectiveRootfsSizeMb(rootfsSizeMb)
    return effectiveSizeMb === this.rootfsSizeMb
      ? digestHex
      : `${digestHex}-${effectiveSizeMb}m`
  }

  private buildRefCacheKey(imageRef: string, rootfsSizeMb?: number): string {
    const effectiveSizeMb = this.resolveEffectiveRootfsSizeMb(rootfsSizeMb)
    return `${imageRef}::${effectiveSizeMb}`
  }

  getCachedImagePath(digestHex: string, rootfsSizeMb?: number): string {
    const cacheKey = this.buildCacheKey(digestHex, rootfsSizeMb)
    return path.join(this.imagesDir, `${cacheKey}.ext4`)
  }

  getPreparedImageForRef(
    imageRef: string,
    rootfsSizeMb?: number,
  ): PreparedImage | undefined {
    const cached = this.resolvedRefCache.get(
      this.buildRefCacheKey(imageRef, rootfsSizeMb),
    )
    if (cached && this.isValidExt4File(cached.ext4Path)) {
      return cached
    }
    return undefined
  }

  async resolveImageDigest(
    imageRef: string,
    opts?: PrepareImageOptions,
  ): Promise<{ fullImageRef: string; digest: string }> {
    const fullImageRef = this.expandImageRef(imageRef)
    const existing = this.inFlightResolves.get(fullImageRef)
    if (existing) {
      return existing
    }

    const resolvePromise = this.resolveImageDigestUncached(fullImageRef, opts)
    this.inFlightResolves.set(fullImageRef, resolvePromise)
    try {
      return await resolvePromise
    } finally {
      if (this.inFlightResolves.get(fullImageRef) === resolvePromise) {
        this.inFlightResolves.delete(fullImageRef)
      }
    }
  }

  private async resolveImageDigestUncached(
    fullImageRef: string,
    opts?: PrepareImageOptions,
  ): Promise<{ fullImageRef: string; digest: string }> {
    const inspectLocal = await this.runCmd(
      "docker",
      ["image", "inspect", "--format", "{{.Id}}", fullImageRef],
      { timeoutMs: DEFAULT_INSPECT_TIMEOUT_MS },
    )

    let rawId = inspectLocal.exitCode === 0 ? inspectLocal.stdout.trim() : ""

    if (!rawId) {
      const pullRes = await this.runCmd("docker", ["pull", fullImageRef], {
        timeoutMs: opts?.coldPullTimeoutMs ?? DEFAULT_COLD_PULL_TIMEOUT_MS,
      })
      if (pullRes.exitCode !== 0) {
        throw new Error(
          `docker pull "${fullImageRef}" failed (exit ${pullRes.exitCode}): ${pullRes.stderr.trim() || "unknown error"}`,
        )
      }

      const inspectAfterPull = await this.runCmd(
        "docker",
        ["image", "inspect", "--format", "{{.Id}}", fullImageRef],
        { timeoutMs: DEFAULT_INSPECT_TIMEOUT_MS },
      )
      if (inspectAfterPull.exitCode !== 0) {
        throw new Error(
          `docker image inspect "${fullImageRef}" failed after pull: ${inspectAfterPull.stderr.trim() || "unknown error"}`,
        )
      }
      rawId = inspectAfterPull.stdout.trim()
    }

    const match = SHA256_DIGEST_RE.exec(rawId)
    if (!match?.[1]) {
      throw new Error(
        `Unexpected OCI image digest for "${fullImageRef}": ${JSON.stringify(rawId)}`,
      )
    }

    return { fullImageRef, digest: match[1] }
  }

  /**
   * Resolves an OCI image to its SHA-256 digest and returns the path to its
   * cached sparse ext4 base image (`<poolDir>/images/<sha256>[-<size>m].ext4`),
   * building it atomically on cache miss with in-process singleflight +
   * lockfile coalescing. Cache keys incorporate non-default `rootfsSizeMb` so
   * differing ext4 sizes for the same digest never collide.
   */
  async prepareImage(
    imageRef: string,
    opts?: PrepareImageOptions,
  ): Promise<PreparedImage> {
    this.ensureDirectories()
    const effectiveSizeMb = this.resolveEffectiveRootfsSizeMb(
      opts?.rootfsSizeMb,
    )
    const refCacheKey = this.buildRefCacheKey(imageRef, effectiveSizeMb)
    const { fullImageRef, digest } = await this.resolveImageDigest(
      imageRef,
      opts,
    )
    const cacheKey = this.buildCacheKey(digest, effectiveSizeMb)
    const ext4Path = this.getCachedImagePath(digest, effectiveSizeMb)

    if (this.isValidExt4File(ext4Path)) {
      const hit: PreparedImage = {
        imageRef,
        fullImageRef,
        digest,
        ext4Path,
        cached: true,
      }
      this.resolvedRefCache.set(refCacheKey, hit)
      return hit
    }

    const existingBuild = this.inFlightBuilds.get(cacheKey)
    if (existingBuild) {
      const built = await existingBuild
      const result: PreparedImage = {
        ...built,
        imageRef,
        fullImageRef,
      }
      this.resolvedRefCache.set(refCacheKey, result)
      return result
    }

    const buildPromise = this.buildImageWithLock(
      imageRef,
      fullImageRef,
      digest,
      cacheKey,
      effectiveSizeMb,
      ext4Path,
    )
    this.inFlightBuilds.set(cacheKey, buildPromise)
    try {
      const built = await buildPromise
      this.resolvedRefCache.set(refCacheKey, built)
      return built
    } finally {
      if (this.inFlightBuilds.get(cacheKey) === buildPromise) {
        this.inFlightBuilds.delete(cacheKey)
      }
    }
  }

  /**
   * Creates an instant Copy-on-Write clone of a cached base ext4 image using
   * `cp --reflink=<mode> --sparse=auto` (GNU coreutils `cp` requires
   * `--sparse=auto` when `--reflink` is set; XFS `FICLONE` preserves sparse
   * extents in O(1) metadata time).
   */
  async cloneRootfs(basePath: string, destPath: string): Promise<void> {
    if (!this.isValidExt4File(basePath)) {
      throw new Error(
        `Base ext4 rootfs image does not exist or is empty: "${basePath}"`,
      )
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true })

    const res = await this.runCmd(
      "cp",
      [
        `--reflink=${this.reflinkMode}`,
        "--sparse=auto",
        "--",
        basePath,
        destPath,
      ],
      { timeoutMs: DEFAULT_CLONE_TIMEOUT_MS },
    )
    if (res.exitCode !== 0) {
      try {
        fs.rmSync(destPath, { force: true })
      } catch {
        // Ignore cleanup failure on aborted clone.
      }
      throw new Error(
        `CoW rootfs clone failed (cp --reflink=${this.reflinkMode}, exit ${res.exitCode}): ${res.stderr.trim() || "unknown error"}`,
      )
    }
    fs.chmodSync(destPath, 0o640)
  }

  private isValidExt4File(filePath: string): boolean {
    try {
      const st = fs.statSync(filePath)
      return st.isFile() && st.size > 0
    } catch {
      return false
    }
  }

  private async buildImageWithLock(
    imageRef: string,
    fullImageRef: string,
    digest: string,
    cacheKey: string,
    rootfsSizeMb: number,
    finalExt4Path: string,
  ): Promise<PreparedImage> {
    const lockPath = path.join(this.imagesDir, `.${cacheKey}.lock`)
    const deadline = Date.now() + this.lockTimeoutMs
    let acquiredLock = false

    while (!acquiredLock) {
      if (this.isValidExt4File(finalExt4Path)) {
        return {
          imageRef,
          fullImageRef,
          digest,
          ext4Path: finalExt4Path,
          cached: true,
        }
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
        if (Date.now() >= deadline) {
          throw new Error(
            `Timed out waiting for image build lock "${lockPath}" after ${this.lockTimeoutMs}ms`,
          )
        }
        await new Promise((r) => setTimeout(r, this.lockPollMs))
      }
    }

    try {
      if (this.isValidExt4File(finalExt4Path)) {
        return {
          imageRef,
          fullImageRef,
          digest,
          ext4Path: finalExt4Path,
          cached: true,
        }
      }

      await this.buildExt4Atomically(
        fullImageRef,
        digest,
        cacheKey,
        rootfsSizeMb,
        finalExt4Path,
      )
      return {
        imageRef,
        fullImageRef,
        digest,
        ext4Path: finalExt4Path,
        cached: false,
      }
    } finally {
      try {
        fs.unlinkSync(lockPath)
      } catch {
        // Ignore lock cleanup failure.
      }
    }
  }

  private tryReclaimStaleLock(lockPath: string): boolean {
    let st1: fs.Stats
    try {
      st1 = fs.statSync(lockPath)
    } catch (err: unknown) {
      // Lock was already released by the owner; retry acquisition immediately.
      return (err as NodeJS.ErrnoException).code === "ENOENT"
    }

    let raw = ""
    try {
      raw = fs.readFileSync(lockPath, "utf8").trim()
    } catch {
      return false
    }

    const ageMs = Date.now() - st1.mtimeMs
    const parsedPid = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null
    const isExpired = ageMs >= this.staleLockTtlMs
    const isPidDead = parsedPid !== null && !this.isPidAlive(parsedPid)
    const isUnparseableStale =
      parsedPid === null &&
      ageMs >= Math.min(this.staleLockTtlMs, UNPARSEABLE_LOCK_GRACE_MS)

    if (!isPidDead && !isExpired && !isUnparseableStale) {
      return false
    }

    // Race-safe reclaim: re-stat and verify inode + mtime still match before unlinking.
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
        "firecracker.image-cache.stale-lock-reclaimed",
      )
      return true
    } catch {
      return false
    }
  }

  private async buildExt4Atomically(
    fullImageRef: string,
    digest: string,
    cacheKey: string,
    rootfsSizeMb: number,
    finalExt4Path: string,
  ): Promise<void> {
    const nonce = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`
    const stageDir = path.join(this.imagesDir, `.stage-${cacheKey}-${nonce}`)
    const tarPath = path.join(
      this.imagesDir,
      `.export-${cacheKey}-${nonce}.tar`,
    )
    const tmpExt4Path = path.join(
      this.imagesDir,
      `.build-${cacheKey}-${nonce}.ext4`,
    )
    let tempContainerId: string | null = null
    let renamed = false

    log.info(
      { image: fullImageRef, digest, rootfs_size_mb: rootfsSizeMb },
      "firecracker.image-cache.build-start",
    )

    try {
      fs.mkdirSync(stageDir, { recursive: true, mode: 0o755 })

      const createRes = await this.runCmd("docker", ["create", fullImageRef], {
        timeoutMs: DEFAULT_BUILD_CMD_TIMEOUT_MS,
      })
      if (createRes.exitCode !== 0 || !createRes.stdout.trim()) {
        throw new Error(
          `docker create "${fullImageRef}" failed (exit ${createRes.exitCode}): ${createRes.stderr.trim() || "empty container id"}`,
        )
      }
      tempContainerId = createRes.stdout.trim()

      const exportRes = await this.runCmd(
        "docker",
        ["export", "-o", tarPath, tempContainerId],
        { timeoutMs: DEFAULT_BUILD_CMD_TIMEOUT_MS },
      )
      if (exportRes.exitCode !== 0) {
        throw new Error(
          `docker export "${fullImageRef}" failed (exit ${exportRes.exitCode}): ${exportRes.stderr.trim() || "unknown error"}`,
        )
      }

      const tarRes = await this.runCmd(
        "tar",
        ["--numeric-owner", "-xpf", tarPath, "-C", stageDir],
        { timeoutMs: DEFAULT_BUILD_CMD_TIMEOUT_MS },
      )
      if (tarRes.exitCode !== 0) {
        throw new Error(
          `tar extract failed for "${fullImageRef}" (exit ${tarRes.exitCode}): ${tarRes.stderr.trim() || "unknown error"}`,
        )
      }

      ensureGuestVmAgentContract(stageDir, this.vsockPort)

      fs.writeFileSync(tmpExt4Path, Buffer.alloc(0))
      fs.truncateSync(tmpExt4Path, rootfsSizeMb * 1024 * 1024)

      const mkfsRes = await this.runCmd(
        "mkfs.ext4",
        ["-F", "-q", "-d", stageDir, "-L", "easyshell-rootfs", tmpExt4Path],
        { timeoutMs: DEFAULT_BUILD_CMD_TIMEOUT_MS },
      )
      if (mkfsRes.exitCode !== 0) {
        throw new Error(
          `mkfs.ext4 failed for "${fullImageRef}" (exit ${mkfsRes.exitCode}): ${mkfsRes.stderr.trim() || "unknown error"}`,
        )
      }

      fs.chmodSync(tmpExt4Path, 0o444)
      fs.renameSync(tmpExt4Path, finalExt4Path)
      renamed = true

      log.info(
        { image: fullImageRef, digest, ext4_path: finalExt4Path },
        "firecracker.image-cache.build-complete",
      )
    } finally {
      if (tempContainerId) {
        try {
          await this.runCmd("docker", ["rm", "-f", tempContainerId], {
            timeoutMs: DEFAULT_INSPECT_TIMEOUT_MS,
          })
        } catch {
          // Best-effort temp container cleanup.
        }
      }
      for (const cleanupPath of [
        stageDir,
        tarPath,
        ...(renamed ? [] : [tmpExt4Path]),
      ]) {
        try {
          fs.rmSync(cleanupPath, { recursive: true, force: true })
        } catch {
          // Best-effort temp artifact cleanup.
        }
      }
    }
  }
}
