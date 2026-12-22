// ==========================================
// Firecracker `jailer` Process Manager & Orphan Reaper.
//
// Security invariants:
//   - Strict jailer ID validation (`^[a-zA-Z0-9-]{1,64}$`, matching Firecracker's
//     `validate_instance_id`) blocks underscores, dots, slashes, and traversal.
//   - Resolves symlinked `firecrackerBin` via `fs.realpathSync` to match
//     `jailer`'s `canonicalize(exec_file)` chroot directory naming.
//   - Configures cgroup v2 limits (`cpu.max`, `memory.max`, `pids.max`) and
//     optional `--new-pid-ns` isolation via `jailer`, tracking the real VMM
//     host PID from `<chrootRoot>/<execBasename>.pid`.
//   - Never `chown`s shared read-only `vmlinux` or `agent.ext4` hardlinks to
//     `jailerUid` (prevents a compromised VMM from `chmod`ing/modifying shared
//     host assets); only the per-VM CoW `rootfs.ext4` is owned by `jailerUid`.
//   - Uses short in-chroot socket paths (`/fc.sock`, `/v.sock`) combined with
//     host `O_PATH | O_NOFOLLOW` + `/proc/self/fd` dialing to avoid Linux's
//     108-byte `sun_path` limit.
//   - Verifies `/proc/<pid>/cmdline` belongs to Firecracker/jailer (and matches
//     `--id <id>` when present) BEFORE signaling any PID so recycled OS PIDs
//     are NEVER killed.
// ==========================================

import { spawn, type ChildProcess } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import { createLogger } from "@easyshell/logger"
import type { ExtraDiskSpec, ProblemRuntime } from "@easyshell/problems/schema"

import type { FirecrackerConfig } from "./config"
import {
  FirecrackerApiClient,
  type FirecrackerSnapshotCreateParams,
  type FirecrackerSnapshotLoadParams,
  type FirecrackerVmState,
} from "./firecracker-api"
import type { FirecrackerImageCache } from "./image-cache"
import {
  VmAgentClient,
  type VmAgentExecRequest,
  type VmAgentExecResult,
  type VmAgentHealthResponse,
} from "./vm-agent-client"

const log = createLogger("runner:firecracker:jailer")

/**
 * Strict Firecracker `jailer --id` allowlist matching Firecracker's
 * `validate_instance_id` (`[a-zA-Z0-9-]{1,64}` — rejects `_`, `.`, `/`, etc.).
 */
export const SAFE_JAILER_ID_RE = /^[a-zA-Z0-9-]{1,64}$/

const API_SOCKET_POLL_MS = 25
const API_SOCKET_WAIT_MAX_MS = 5_000
const HEALTH_POLL_MS = 100
const KILL_GRACE_MS = 1_000
const KILL_POLL_MS = 25
const VMM_MEMORY_OVERHEAD_MIB = 64
const CPU_PERIOD_US = 100_000
const MIN_CPU_QUOTA_US = 10_000
const MIN_EXTRA_DISK_MB = 16
const MAX_JAILER_STDERR_BYTES = 8 * 1024
const CLOCK_SYNC_TIMEOUT_MS = 3_000

/**
 * Validates and clamps requested extra virtio-blk disks against runner-side
 * Firecracker ceilings (`FIRECRACKER_MAX_EXTRA_DISKS`,
 * `FIRECRACKER_MAX_EXTRA_DISK_MB`).
 */
export function clampExtraDisks(
  disks: readonly ExtraDiskSpec[] | undefined,
  maxDisks: number,
  maxDiskMb: number,
): ExtraDiskSpec[] {
  if (!disks || disks.length === 0) return []
  const effectiveMaxDisks = Math.max(0, Math.floor(maxDisks))
  const effectiveMaxDiskMb = Math.max(MIN_EXTRA_DISK_MB, Math.round(maxDiskMb))
  const sliced = disks.slice(0, effectiveMaxDisks)
  return sliced.map((disk, idx) => {
    if (
      !disk ||
      typeof disk.size_mb !== "number" ||
      !Number.isFinite(disk.size_mb) ||
      disk.size_mb <= 0
    ) {
      throw new Error(
        `Invalid Firecracker extra disk [${idx}] size_mb: ${String(disk?.size_mb)}`,
      )
    }
    const clampedSizeMb = Math.min(
      Math.max(Math.round(disk.size_mb), MIN_EXTRA_DISK_MB),
      effectiveMaxDiskMb,
    )
    return { size_mb: clampedSizeMb }
  })
}

export function isSafeJailerId(id: string): boolean {
  return SAFE_JAILER_ID_RE.test(id)
}

export function validateJailerId(id: string): string {
  if (!isSafeJailerId(id)) {
    throw new Error(
      `Invalid Firecracker VM id "${id}": must match ${SAFE_JAILER_ID_RE.source}`,
    )
  }
  return id
}

/**
 * Resolves the canonical basename of `execFile` using `fs.realpathSync`,
 * matching Firecracker `jailer`'s `canonicalize(exec_file)` chroot directory
 * naming (e.g. `/usr/local/bin/firecracker -> firecracker-v1.18.0-x86_64`).
 * Falls back to `execFile` when the binary is absent (e.g. unit tests).
 */
export function resolveExecBasename(execFile: string): string {
  let canonical = execFile
  try {
    canonical = fs.realpathSync(execFile)
  } catch {
    // Binary may not exist on disk in isolated test environments.
  }
  return path.basename(canonical) || "firecracker"
}

export interface VmInstanceMetadata {
  id: string
  pid: number
  cid: number
  mode: "submission" | "session"
  runtime: ProblemRuntime
  image: string
  createdAtMs: number
  expiresAtMs?: number
  chrootDir: string
  chrootRoot: string
  apiSocketPath: string
  vsockPath: string
  vsockPort: number
  vcpus: number
  memMib: number
}

export interface CachedSnapshotInfo {
  cacheKey: string
  dirPath: string
  vmstatePath: string
  memPath: string
  rootfsPath: string
  metaPath: string
  vcpus: number
  memMib: number
  cid: number
}

export interface LaunchVmParams {
  id: string
  mode: "submission" | "session"
  runtime: ProblemRuntime
  image: string
  baseExt4Path: string
  vcpus: number
  cpusQuota: number
  memMib: number
  extraDisks?: readonly ExtraDiskSpec[]
  expiresAtMs?: number
  bootTimeoutMs?: number
  /** Optional fixed guest CID (>= 3), used for deterministic snapshot builds. */
  fixedCid?: number
  /**
   * Optional override for cgroup v2 `memory.max` overhead above `memMib`
   * (defaults to `VMM_MEMORY_OVERHEAD_MIB = 64` MiB for learner VMs).
   * Trusted snapshot builder VMs raise this so guest anon RAM + dirty
   * `/snapshot.mem` page-cache writeback do not trigger memcg OOM.
   */
  cgroupMemoryOverheadMib?: number
}

export interface RestoreVmParams {
  id: string
  mode: "submission" | "session"
  runtime: ProblemRuntime
  image: string
  snapshot: CachedSnapshotInfo
  cpusQuota: number
  expiresAtMs?: number
  bootTimeoutMs?: number
}

export interface FirecrackerApiLike {
  putMachineConfig(config: {
    vcpu_count: number
    mem_size_mib: number
    smt?: boolean
  }): Promise<void>
  putBootSource(bootSource: {
    kernel_image_path: string
    boot_args: string
  }): Promise<void>
  putDrive(drive: {
    drive_id: string
    path_on_host: string
    is_root_device: boolean
    is_read_only: boolean
  }): Promise<void>
  putVsock(vsock: { guest_cid: number; uds_path: string }): Promise<void>
  startInstance(): Promise<void>
  patchVmState?(state: FirecrackerVmState, timeoutMs?: number): Promise<void>
  createSnapshot?(
    params: FirecrackerSnapshotCreateParams,
    timeoutMs?: number,
  ): Promise<void>
  loadSnapshot?(
    params: FirecrackerSnapshotLoadParams,
    timeoutMs?: number,
  ): Promise<void>
}

export interface VmAgentHealthClientLike {
  health(opts?: { timeoutMs?: number }): Promise<VmAgentHealthResponse>
  exec?(
    req: VmAgentExecRequest,
    stdin?: string | Buffer,
  ): Promise<VmAgentExecResult>
}

export type JailerSpawnFn = (
  command: string,
  args: readonly string[],
) => ChildProcess

export type ProcessKillFn = (pid: number, signal: NodeJS.Signals | 0) => void

export type ChownFn = (filePath: string, uid: number, gid: number) => void

export interface FirecrackerJailerDeps {
  spawnProcess?: JailerSpawnFn
  killProcess?: ProcessKillFn
  chownFn?: ChownFn
  createApiClient?: (socketPath: string) => FirecrackerApiLike
  createHealthClient?: (
    vsockPath: string,
    port: number,
  ) => VmAgentHealthClientLike
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  procDir?: string
  cgroupRootDir?: string
  killGraceMs?: number
  apiSocketPollMs?: number
  healthPollMs?: number
}

/**
 * Builds the argv list for Firecracker's `jailer` binary with cgroup v2
 * resource constraints, short `/fc.sock` API path, and optional `--new-pid-ns`.
 */
export function buildJailerArgs(args: {
  id: string
  firecrackerBin: string
  uid: number
  gid: number
  chrootBaseDir: string
  cpusQuota: number
  memMib: number
  cgroupMemoryOverheadMib?: number
  pidsMax: number
  newPidNs: boolean
}): string[] {
  const safeId = validateJailerId(args.id)
  const cpuQuotaUs = Math.max(
    MIN_CPU_QUOTA_US,
    Math.round(args.cpusQuota * CPU_PERIOD_US),
  )
  const overheadMib = Math.max(
    0,
    Math.round(args.cgroupMemoryOverheadMib ?? VMM_MEMORY_OVERHEAD_MIB),
  )
  const memoryMaxBytes = (args.memMib + overheadMib) * 1024 * 1024

  const argv = [
    "--id",
    safeId,
    "--exec-file",
    args.firecrackerBin,
    "--uid",
    String(args.uid),
    "--gid",
    String(args.gid),
    "--chroot-base-dir",
    args.chrootBaseDir,
    "--cgroup-version",
    "2",
    "--cgroup",
    `cpu.max=${cpuQuotaUs} ${CPU_PERIOD_US}`,
    "--cgroup",
    `memory.max=${memoryMaxBytes}`,
    "--cgroup",
    `pids.max=${args.pidsMax}`,
  ]

  if (args.newPidNs) {
    argv.push("--new-pid-ns")
  }

  argv.push("--", "--api-sock", "/fc.sock")
  return argv
}

/**
 * Verifies `/proc/<pid>/cmdline` belongs to Firecracker or `jailer` (and, when
 * `--id` is present in cmdline, matches `expectedId`) so recycled OS PIDs
 * belonging to unrelated host processes are NEVER killed.
 */
export function isOwnedFirecrackerProcess(
  pid: number,
  expectedId: string,
  opts: {
    procDir?: string
    firecrackerBin?: string
    jailerBin?: string
  } = {},
): boolean {
  if (!Number.isInteger(pid) || pid <= 1) return false
  const procDir = opts.procDir ?? "/proc"
  const cmdlinePath = path.join(procDir, String(pid), "cmdline")

  let raw: Buffer
  try {
    raw = fs.readFileSync(cmdlinePath)
  } catch {
    return false
  }
  if (raw.length === 0) return false

  const parts = raw
    .toString("utf8")
    .split("\0")
    .filter((s) => s.length > 0)
  if (parts.length === 0) return false

  const exeName = path.basename(parts[0]!)
  const allowedBins = new Set<string>([
    "firecracker",
    "jailer",
    ...(opts.firecrackerBin
      ? [
          path.basename(opts.firecrackerBin),
          resolveExecBasename(opts.firecrackerBin),
        ]
      : []),
    ...(opts.jailerBin ? [path.basename(opts.jailerBin)] : []),
  ])

  const matchesBin =
    allowedBins.has(exeName) ||
    exeName.includes("firecracker") ||
    exeName.includes("jailer")
  if (!matchesBin) return false

  const idFlagIdx = parts.indexOf("--id")
  if (idFlagIdx !== -1 && idFlagIdx + 1 < parts.length) {
    if (parts[idFlagIdx + 1] !== expectedId) {
      return false
    }
  } else {
    const inlineId = parts.find((p) => p.startsWith("--id="))
    if (inlineId && inlineId.slice("--id=".length) !== expectedId) {
      return false
    }
  }

  return true
}

/**
 * Derives a deterministic guest CID in `[3, 2^31 - 1]` from the VM id while
 * avoiding reserved AF_VSOCK CIDs (`0`, `1`, `2`).
 */
export function allocateGuestCid(
  id: string,
  usedCids: ReadonlySet<number>,
): number {
  const hash = crypto.createHash("sha256").update(id).digest()
  let candidate = (hash.readUInt32BE(0) & 0x7fff_ffff) % 1_000_000_000
  if (candidate < 3) candidate += 3
  while (usedCids.has(candidate) || candidate < 3) {
    candidate = candidate >= 2_000_000_000 ? 3 : candidate + 1
  }
  return candidate
}

function defaultSpawnProcess(
  command: string,
  args: readonly string[],
): ChildProcess {
  return spawn(command, [...args], {
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  })
}

function defaultKillProcess(pid: number, signal: NodeJS.Signals | 0): void {
  process.kill(pid, signal)
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function readPidFile(pidFilePath: string): number | null {
  try {
    const raw = fs.readFileSync(pidFilePath, "utf8").trim()
    if (!/^\d+$/.test(raw)) return null
    const parsed = Number.parseInt(raw, 10)
    return Number.isSafeInteger(parsed) && parsed > 1 ? parsed : null
  } catch {
    return null
  }
}

/**
 * Hardlinks a shared read-only host asset (`vmlinux` or `agent.ext4`) into the
 * chroot without mutating the shared host inode's owner or mode. Falls back to
 * a read-only (`0o444`) copy on cross-device (`EXDEV`) or permission errors.
 */
function hardlinkOrCopyReadOnly(src: string, dst: string): void {
  try {
    fs.rmSync(dst, { force: true })
  } catch {
    // Ignore missing target.
  }
  try {
    fs.linkSync(src, dst)
    // Shared inode: NEVER chown or mutate permissions on an existing hardlink.
    return
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code
    if (code !== "EXDEV" && code !== "EPERM" && code !== "EACCES") {
      throw err
    }
  }
  fs.copyFileSync(src, dst)
  fs.chmodSync(dst, 0o444)
}

export class FirecrackerJailer {
  private readonly config: FirecrackerConfig
  private readonly imageCache: FirecrackerImageCache
  private readonly execBasename: string
  private readonly spawnProcess: JailerSpawnFn
  private readonly killProcess: ProcessKillFn
  private readonly chownFn: ChownFn
  private readonly createApiClient: (socketPath: string) => FirecrackerApiLike
  private readonly createHealthClient: (
    vsockPath: string,
    port: number,
  ) => VmAgentHealthClientLike
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number
  private readonly procDir: string
  private readonly cgroupRootDir: string
  private readonly killGraceMs: number
  private readonly apiSocketPollMs: number
  private readonly healthPollMs: number
  private readonly reservedCids = new Set<number>()

  constructor(
    config: FirecrackerConfig,
    imageCache: FirecrackerImageCache,
    deps: FirecrackerJailerDeps = {},
  ) {
    this.config = config
    this.imageCache = imageCache
    this.execBasename = resolveExecBasename(config.firecrackerBin)
    this.spawnProcess = deps.spawnProcess ?? defaultSpawnProcess
    this.killProcess = deps.killProcess ?? defaultKillProcess
    this.chownFn = deps.chownFn ?? fs.chownSync
    this.createApiClient =
      deps.createApiClient ??
      ((socketPath) => new FirecrackerApiClient({ socketPath }))
    this.createHealthClient =
      deps.createHealthClient ??
      ((vsockPath, port) =>
        new VmAgentClient({ kind: "vsock", socketPath: vsockPath, port }))
    this.sleep = deps.sleep ?? defaultSleep
    this.now = deps.now ?? (() => Date.now())
    this.procDir = deps.procDir ?? "/proc"
    this.cgroupRootDir = deps.cgroupRootDir ?? "/sys/fs/cgroup"
    this.killGraceMs = deps.killGraceMs ?? KILL_GRACE_MS
    this.apiSocketPollMs = deps.apiSocketPollMs ?? API_SOCKET_POLL_MS
    this.healthPollMs = deps.healthPollMs ?? HEALTH_POLL_MS
  }

  getExecBasename(): string {
    return this.execBasename
  }

  ensureDirectories(): void {
    this.imageCache.ensureDirectories()
    fs.mkdirSync(path.join(this.config.chrootBaseDir, this.execBasename), {
      recursive: true,
      mode: 0o755,
    })
  }

  getInstanceDir(id: string): string {
    const safeId = validateJailerId(id)
    return path.join(this.imageCache.instancesDir, safeId)
  }

  getMetadataPath(id: string): string {
    return path.join(this.getInstanceDir(id), "instance.json")
  }

  getChrootDir(id: string): string {
    const safeId = validateJailerId(id)
    return path.join(this.config.chrootBaseDir, this.execBasename, safeId)
  }

  getVmMetadata(id: string): VmInstanceMetadata | null {
    if (!isSafeJailerId(id)) return null
    const metaPath = this.getMetadataPath(id)
    try {
      const raw = fs.readFileSync(metaPath, "utf8")
      const parsed = JSON.parse(raw) as Partial<VmInstanceMetadata>
      if (
        typeof parsed.id !== "string" ||
        typeof parsed.pid !== "number" ||
        typeof parsed.vsockPath !== "string" ||
        typeof parsed.vsockPort !== "number"
      ) {
        return null
      }
      return parsed as VmInstanceMetadata
    } catch {
      return null
    }
  }

  listInstances(): VmInstanceMetadata[] {
    if (!fs.existsSync(this.imageCache.instancesDir)) return []
    const results: VmInstanceMetadata[] = []
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(this.imageCache.instancesDir, {
        withFileTypes: true,
      })
    } catch {
      return []
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !isSafeJailerId(entry.name)) continue
      const meta = this.getVmMetadata(entry.name)
      if (meta) results.push(meta)
    }
    return results
  }

  inspectVm(id: string): { exists: boolean; running: boolean } {
    const meta = this.getVmMetadata(id)
    if (!meta) return { exists: false, running: false }
    const running = isOwnedFirecrackerProcess(meta.pid, meta.id, {
      procDir: this.procDir,
      firecrackerBin: this.config.firecrackerBin,
      jailerBin: this.config.jailerBin,
    })
    return { exists: true, running }
  }

  /**
   * Checks cgroup v2 `memory.events` for an `oom_kill > 0` counter on this VM.
   */
  isVmOomKilled(id: string): boolean {
    if (!isSafeJailerId(id)) return false
    const candidates = [
      path.join(this.cgroupRootDir, this.execBasename, id, "memory.events"),
      path.join(this.cgroupRootDir, "firecracker", id, "memory.events"),
    ]
    for (const eventsPath of candidates) {
      try {
        const content = fs.readFileSync(eventsPath, "utf8")
        const match = /^oom_kill\s+(\d+)/m.exec(content)
        if (match?.[1] && Number.parseInt(match[1], 10) > 0) {
          return true
        }
      } catch {
        // Cgroup file absent or inaccessible.
      }
    }
    return false
  }

  /**
   * Stages kernel, CoW rootfs, and read-only `agent.ext4`, spawns `jailer`,
   * resolves the real VMM host PID from `<chrootRoot>/<execBasename>.pid`,
   * configures the VM over Firecracker's REST API, boots it, and waits for
   * `vm-agent` `health` readiness over vsock. Cleans up everything on failure.
   */
  async launchVm(params: LaunchVmParams): Promise<VmInstanceMetadata> {
    const safeId = validateJailerId(params.id)
    const bootTimeoutMs = params.bootTimeoutMs ?? this.config.bootTimeoutMs
    const deadline = this.now() + bootTimeoutMs

    this.ensureDirectories()
    const agentDiskPath = this.imageCache.ensureAgentDisk()

    const instanceDir = this.getInstanceDir(safeId)
    const chrootDir = this.getChrootDir(safeId)
    const chrootRoot = path.join(chrootDir, "root")
    const pidFilePath = path.join(chrootRoot, `${this.execBasename}.pid`)
    const apiSocketPath = path.join(chrootRoot, "fc.sock")
    const vsockPath = path.join(chrootRoot, "v.sock")

    // Synchronously reserve CID BEFORE any `await` (e.g. `cloneRootfs`) so
    // concurrent `launchVm` calls can never allocate the same guest CID.
    let cid: number
    let reservedCid = false
    if (params.fixedCid !== undefined) {
      if (!Number.isInteger(params.fixedCid) || params.fixedCid < 3) {
        throw new Error(
          `Invalid Firecracker fixedCid "${String(params.fixedCid)}": must be an integer >= 3`,
        )
      }
      cid = params.fixedCid
    } else {
      const usedCids = new Set<number>([
        ...this.reservedCids,
        ...this.listInstances().map((m) => m.cid),
      ])
      cid = allocateGuestCid(safeId, usedCids)
      this.reservedCids.add(cid)
      reservedCid = true
    }

    let childPid: number | undefined
    let vmmPid: number | undefined

    try {
      fs.mkdirSync(instanceDir, { recursive: true, mode: 0o755 })
      fs.mkdirSync(chrootRoot, { recursive: true, mode: 0o755 })
      // Allow jailerUid to create `/fc.sock` and `/v.sock` inside chrootRoot.
      this.tryChown(chrootRoot, this.config.jailerUid, this.config.jailerGid)

      // 1. Stage shared read-only kernel (NEVER chown shared host inode!).
      const stagedKernel = path.join(chrootRoot, "vmlinux")
      hardlinkOrCopyReadOnly(this.config.kernelPath, stagedKernel)

      // 2. Stage per-VM CoW rootfs clone (writable by jailer UID/GID).
      const stagedRootfs = path.join(chrootRoot, "rootfs.ext4")
      await this.imageCache.cloneRootfs(params.baseExt4Path, stagedRootfs)
      this.tryChown(stagedRootfs, this.config.jailerUid, this.config.jailerGid)

      // 3. Stage shared read-only agent disk (NEVER chown shared host inode!).
      const stagedAgent = path.join(chrootRoot, "agent.ext4")
      hardlinkOrCopyReadOnly(agentDiskPath, stagedAgent)

      // 3b. Stage optional per-VM sparse raw extra disks (`disk-0.raw`,
      //     `disk-1.raw`, ... -> guest `/dev/vdc`, `/dev/vdd`, ...), clamped
      //     against runner ceilings and owned by jailerUid:jailerGid.
      const extraDisks = clampExtraDisks(
        params.extraDisks,
        this.config.maxExtraDisks,
        this.config.maxExtraDiskMb,
      )
      const stagedExtraDisks: Array<{
        driveId: string
        inChrootPath: string
      }> = []
      for (let i = 0; i < extraDisks.length; i++) {
        const disk = extraDisks[i]!
        // Firecracker API drive_id allows only `[a-zA-Z0-9_]` (no hyphens).
        const driveId = `disk_${i}`
        const fileName = `disk-${i}.raw`
        const hostPath = path.join(chrootRoot, fileName)
        fs.writeFileSync(hostPath, Buffer.alloc(0))
        fs.truncateSync(hostPath, disk.size_mb * 1024 * 1024)
        fs.chmodSync(hostPath, 0o640)
        this.tryChown(hostPath, this.config.jailerUid, this.config.jailerGid)
        stagedExtraDisks.push({
          driveId,
          inChrootPath: `/${fileName}`,
        })
      }

      // 4 & 5. Spawn jailer and wait for Firecracker API socket + VMM PID
      const spawned = await this.spawnAndWaitForApiSocket({
        safeId,
        cpusQuota: params.cpusQuota,
        memMib: params.memMib,
        ...(params.cgroupMemoryOverheadMib !== undefined
          ? { cgroupMemoryOverheadMib: params.cgroupMemoryOverheadMib }
          : {}),
        pidFilePath,
        apiSocketPath,
        deadline,
        onChildPid: (pid) => {
          childPid = pid
        },
        onVmmPid: (pid) => {
          vmmPid = pid
        },
      })
      const resolvedVmmPid = spawned.vmmPid

      const metadata: VmInstanceMetadata = {
        id: safeId,
        pid: resolvedVmmPid,
        cid,
        mode: params.mode,
        runtime: params.runtime,
        image: params.image,
        createdAtMs: this.now(),
        ...(params.expiresAtMs !== undefined
          ? { expiresAtMs: params.expiresAtMs }
          : {}),
        chrootDir,
        chrootRoot,
        apiSocketPath,
        vsockPath,
        vsockPort: this.config.vsockPort,
        vcpus: params.vcpus,
        memMib: params.memMib,
      }
      this.writeMetadataAtomic(safeId, metadata)

      // 6. Configure VM over Firecracker REST API (strictly vsock-only, ZERO NIC)
      const api = this.createApiClient(apiSocketPath)
      await api.putMachineConfig({
        vcpu_count: params.vcpus,
        mem_size_mib: params.memMib,
        smt: false,
      })
      await api.putBootSource({
        kernel_image_path: "/vmlinux",
        boot_args: this.config.bootArgs,
      })
      await api.putDrive({
        drive_id: "rootfs",
        path_on_host: "/rootfs.ext4",
        is_root_device: true,
        is_read_only: false,
      })
      await api.putDrive({
        drive_id: "agent",
        path_on_host: "/agent.ext4",
        is_root_device: false,
        is_read_only: true,
      })
      for (const extra of stagedExtraDisks) {
        await api.putDrive({
          drive_id: extra.driveId,
          path_on_host: extra.inChrootPath,
          is_root_device: false,
          is_read_only: false,
        })
      }
      await api.putVsock({
        guest_cid: cid,
        uds_path: "/v.sock",
      })
      await api.startInstance()

      // 7. Poll guest `vm-agent` health until `ready === true` within bootTimeoutMs
      const healthClient = this.createHealthClient(
        vsockPath,
        this.config.vsockPort,
      )
      await this.waitForAgentReady({
        safeId,
        resolvedVmmPid,
        cid,
        healthClient,
        deadline,
        bootTimeoutMs,
        stderrChunks: spawned.stderrChunks,
        checkJailerExitFatal: spawned.checkJailerExitFatal,
        restored: false,
      })

      if (typeof spawned.child.unref === "function") {
        spawned.child.unref()
      }

      return metadata
    } catch (err: unknown) {
      if (reservedCid) {
        this.reservedCids.delete(cid)
      }
      const finalVmmPid = vmmPid ?? readPidFile(pidFilePath) ?? undefined
      if (finalVmmPid !== undefined) {
        await this.terminatePidSafely(finalVmmPid, safeId)
      }
      if (childPid !== undefined && childPid !== finalVmmPid) {
        await this.terminatePidSafely(childPid, safeId)
      }
      await this.removeVmDirectories(safeId)
      throw err
    }
  }

  /**
   * Restores a microVM from a warm cached Firecracker full snapshot:
   *  - Reflink-clones `<snapshot>/rootfs.ext4` into `<chrootRoot>/rootfs.ext4`
   *    (`chown`ed to `jailerUid:jailerGid`).
   *  - Hardlinks (or copies) read-only (`root:root 0o444`, NEVER `chown`ed)
   *    `snapshot.vmstate`, `snapshot.mem`, and `agent.ext4` into `<chrootRoot>`.
   *  - Spawns jailed `firecracker` under identical isolation (`--new-pid-ns`,
   *    cgroup v2 limits) and loads the snapshot via `PUT /snapshot/load` with
   *    `resume_vm: true` so guest RAM is mapped `MAP_PRIVATE` on-demand.
   *  - Waits for `vm-agent` `health` over `/v.sock` and syncs the guest
   *    wall clock via best-effort `date -u -s @<epoch>` (bounded 3s timeout).
   */
  async restoreVm(params: RestoreVmParams): Promise<VmInstanceMetadata> {
    const safeId = validateJailerId(params.id)
    const bootTimeoutMs = params.bootTimeoutMs ?? this.config.bootTimeoutMs
    const deadline = this.now() + bootTimeoutMs

    if (!Number.isInteger(params.snapshot.cid) || params.snapshot.cid < 3) {
      throw new Error(
        `Invalid snapshot guest CID "${String(params.snapshot.cid)}": must be an integer >= 3`,
      )
    }

    this.ensureDirectories()
    const agentDiskPath = this.imageCache.ensureAgentDisk()

    const instanceDir = this.getInstanceDir(safeId)
    const chrootDir = this.getChrootDir(safeId)
    const chrootRoot = path.join(chrootDir, "root")
    const pidFilePath = path.join(chrootRoot, `${this.execBasename}.pid`)
    const apiSocketPath = path.join(chrootRoot, "fc.sock")
    const vsockPath = path.join(chrootRoot, "v.sock")
    const cid = params.snapshot.cid

    let childPid: number | undefined
    let vmmPid: number | undefined

    try {
      fs.mkdirSync(instanceDir, { recursive: true, mode: 0o755 })
      fs.mkdirSync(chrootRoot, { recursive: true, mode: 0o755 })
      this.tryChown(chrootRoot, this.config.jailerUid, this.config.jailerGid)

      // 1. Stage per-VM CoW clone of the warm snapshot rootfs (owned by jailerUid:jailerGid).
      const stagedRootfs = path.join(chrootRoot, "rootfs.ext4")
      await this.imageCache.cloneRootfs(
        params.snapshot.rootfsPath,
        stagedRootfs,
      )
      this.tryChown(stagedRootfs, this.config.jailerUid, this.config.jailerGid)

      // 2. Stage shared read-only assets (NEVER chown shared host inodes!).
      hardlinkOrCopyReadOnly(agentDiskPath, path.join(chrootRoot, "agent.ext4"))
      hardlinkOrCopyReadOnly(
        params.snapshot.vmstatePath,
        path.join(chrootRoot, "snapshot.vmstate"),
      )
      hardlinkOrCopyReadOnly(
        params.snapshot.memPath,
        path.join(chrootRoot, "snapshot.mem"),
      )

      // 3. Spawn jailed Firecracker and wait for API socket + VMM PID
      const spawned = await this.spawnAndWaitForApiSocket({
        safeId,
        cpusQuota: params.cpusQuota,
        memMib: params.snapshot.memMib,
        pidFilePath,
        apiSocketPath,
        deadline,
        onChildPid: (pid) => {
          childPid = pid
        },
        onVmmPid: (pid) => {
          vmmPid = pid
        },
      })
      const resolvedVmmPid = spawned.vmmPid

      const metadata: VmInstanceMetadata = {
        id: safeId,
        pid: resolvedVmmPid,
        cid,
        mode: params.mode,
        runtime: params.runtime,
        image: params.image,
        createdAtMs: this.now(),
        ...(params.expiresAtMs !== undefined
          ? { expiresAtMs: params.expiresAtMs }
          : {}),
        chrootDir,
        chrootRoot,
        apiSocketPath,
        vsockPath,
        vsockPort: this.config.vsockPort,
        vcpus: params.snapshot.vcpus,
        memMib: params.snapshot.memMib,
      }
      this.writeMetadataAtomic(safeId, metadata)

      // 4. Load snapshot and resume immediately (`MAP_PRIVATE` file-backed guest RAM)
      const api = this.createApiClient(apiSocketPath)
      if (!api.loadSnapshot) {
        throw new Error(
          "Firecracker API client does not support loadSnapshot()",
        )
      }
      await api.loadSnapshot({
        snapshot_path: "/snapshot.vmstate",
        mem_backend: {
          backend_type: "File",
          backend_path: "/snapshot.mem",
        },
        resume_vm: true,
      })

      // 5. Wait for guest `vm-agent` health over isolated per-VM `/v.sock`
      const healthClient = this.createHealthClient(
        vsockPath,
        this.config.vsockPort,
      )
      await this.waitForAgentReady({
        safeId,
        resolvedVmmPid,
        cid,
        healthClient,
        deadline,
        bootTimeoutMs,
        stderrChunks: spawned.stderrChunks,
        checkJailerExitFatal: spawned.checkJailerExitFatal,
        restored: true,
      })

      // 6. Best-effort bounded wall-clock sync so TLS certs / k3s leases / CronJobs
      //    remain accurate when restoring from an older snapshot.
      await this.syncRestoredClock(safeId, healthClient, deadline)

      if (typeof spawned.child.unref === "function") {
        spawned.child.unref()
      }

      return metadata
    } catch (err: unknown) {
      const finalVmmPid = vmmPid ?? readPidFile(pidFilePath) ?? undefined
      if (finalVmmPid !== undefined) {
        await this.terminatePidSafely(finalVmmPid, safeId)
      }
      if (childPid !== undefined && childPid !== finalVmmPid) {
        await this.terminatePidSafely(childPid, safeId)
      }
      await this.removeVmDirectories(safeId)
      throw err
    }
  }

  /**
   * Pauses a running microVM via `PATCH /vm { state: "Paused" }` and writes a
   * Full Firecracker snapshot (`PUT /snapshot/create`) inside its chroot.
   */
  async pauseAndCreateSnapshot(
    id: string,
    opts?: {
      snapshotPath?: string
      memFilePath?: string
      timeoutMs?: number
    },
  ): Promise<void> {
    const safeId = validateJailerId(id)
    const meta = this.getVmMetadata(safeId)
    if (!meta) {
      throw new Error(`Firecracker microVM "${safeId}" not found for snapshot`)
    }
    const api = this.createApiClient(meta.apiSocketPath)
    if (!api.patchVmState || !api.createSnapshot) {
      throw new Error(
        "Firecracker API client does not support snapshot creation",
      )
    }
    await api.patchVmState("Paused")
    await api.createSnapshot(
      {
        snapshot_type: "Full",
        snapshot_path: opts?.snapshotPath ?? "/snapshot.vmstate",
        mem_file_path: opts?.memFilePath ?? "/snapshot.mem",
      },
      opts?.timeoutMs,
    )
  }

  private async spawnAndWaitForApiSocket(args: {
    safeId: string
    cpusQuota: number
    memMib: number
    cgroupMemoryOverheadMib?: number
    pidFilePath: string
    apiSocketPath: string
    deadline: number
    onChildPid: (pid: number) => void
    onVmmPid: (pid: number) => void
  }): Promise<{
    child: ChildProcess
    childPid: number
    vmmPid: number
    stderrChunks: Buffer[]
    checkJailerExitFatal: (phase: string) => void
  }> {
    const jailerArgs = buildJailerArgs({
      id: args.safeId,
      firecrackerBin: this.config.firecrackerBin,
      uid: this.config.jailerUid,
      gid: this.config.jailerGid,
      chrootBaseDir: this.config.chrootBaseDir,
      cpusQuota: args.cpusQuota,
      memMib: args.memMib,
      ...(args.cgroupMemoryOverheadMib !== undefined
        ? { cgroupMemoryOverheadMib: args.cgroupMemoryOverheadMib }
        : {}),
      pidsMax: this.config.pidsMax,
      newPidNs: this.config.newPidNs,
    })

    const child = this.spawnProcess(this.config.jailerBin, jailerArgs)
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    let earlyExit: {
      code: number | null
      signal: NodeJS.Signals | null
    } | null = null
    let spawnError: Error | null = null

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBytes >= MAX_JAILER_STDERR_BYTES) return
      const remaining = MAX_JAILER_STDERR_BYTES - stderrBytes
      const slice =
        chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stderrChunks.push(slice)
      stderrBytes += slice.length
    })
    child.stdout?.resume()
    child.on("error", (err) => {
      spawnError = err
    })
    child.on("exit", (code, signal) => {
      earlyExit = { code, signal }
    })

    if (!child.pid) {
      await this.sleep(10)
      throw (
        spawnError ??
        new Error(`jailer failed to start for VM "${args.safeId}" (no PID)`)
      )
    }
    const childPid = child.pid
    args.onChildPid(childPid)

    const checkJailerExitFatal = (phase: string): void => {
      if (!earlyExit) return
      const exitInfo = earlyExit as {
        code: number | null
        signal: NodeJS.Signals | null
      }
      // With `--new-pid-ns`, Firecracker's `jailer` clones into a new PID
      // namespace, writes the Firecracker child's host PID to
      // `<chrootRoot>/<execBasename>.pid`, and the parent exits `0`.
      if (
        this.config.newPidNs &&
        exitInfo.code === 0 &&
        exitInfo.signal === null
      ) {
        return
      }
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim()
      const detail = stderr ? `: ${stderr}` : ""
      throw new Error(
        `jailer exited ${phase} (code=${String(exitInfo.code)}, signal=${String(exitInfo.signal)})${detail}`,
      )
    }

    let vmmPid: number | undefined
    const apiDeadline = Math.min(
      args.deadline,
      this.now() + API_SOCKET_WAIT_MAX_MS,
    )
    while (true) {
      if (spawnError) {
        throw new Error(`jailer spawn error: ${(spawnError as Error).message}`)
      }
      checkJailerExitFatal("before API socket appeared")

      const parsedPid = readPidFile(args.pidFilePath)
      if (parsedPid !== null) {
        vmmPid = parsedPid
        args.onVmmPid(parsedPid)
      }
      const hasSocket = fs.existsSync(args.apiSocketPath)
      const hasResolvedPid = this.config.newPidNs ? vmmPid !== undefined : true

      if (hasSocket && hasResolvedPid) {
        break
      }
      if (this.now() >= apiDeadline) {
        if (!hasSocket) {
          throw new Error(
            `Firecracker API socket "${args.apiSocketPath}" did not appear within ${API_SOCKET_WAIT_MAX_MS}ms`,
          )
        }
        throw new Error(
          `Firecracker PID file "${args.pidFilePath}" did not appear within ${API_SOCKET_WAIT_MAX_MS}ms`,
        )
      }
      await this.sleep(this.apiSocketPollMs)
    }

    // Fall back to `child.pid` ONLY when `newPidNs` is false.
    const resolvedVmmPid = this.config.newPidNs ? vmmPid! : (vmmPid ?? childPid)
    args.onVmmPid(resolvedVmmPid)

    return {
      child,
      childPid,
      vmmPid: resolvedVmmPid,
      stderrChunks,
      checkJailerExitFatal,
    }
  }

  private async waitForAgentReady(args: {
    safeId: string
    resolvedVmmPid: number
    cid: number
    healthClient: VmAgentHealthClientLike
    deadline: number
    bootTimeoutMs: number
    stderrChunks: Buffer[]
    checkJailerExitFatal: (phase: string) => void
    restored: boolean
  }): Promise<void> {
    let lastHealthError = "vm-agent did not report ready"
    let ready = false

    while (this.now() < args.deadline) {
      args.checkJailerExitFatal(
        args.restored ? "during restore" : "during boot",
      )

      if (
        !isOwnedFirecrackerProcess(args.resolvedVmmPid, args.safeId, {
          procDir: this.procDir,
          firecrackerBin: this.config.firecrackerBin,
          jailerBin: this.config.jailerBin,
        })
      ) {
        const stderr = Buffer.concat(args.stderrChunks).toString("utf8").trim()
        const detail = stderr ? `: ${stderr}` : ""
        throw new Error(
          `Firecracker VM "${args.safeId}" process (pid=${args.resolvedVmmPid}) exited ${args.restored ? "during restore" : "during boot"}${detail}`,
        )
      }

      const remaining = Math.max(1, args.deadline - this.now())
      try {
        const health = await args.healthClient.health({
          timeoutMs: Math.min(2_000, remaining),
        })
        if (health.ok && health.ready) {
          ready = true
          log.info(
            {
              vm_id: args.safeId,
              pid: args.resolvedVmmPid,
              cid: args.cid,
              restored: args.restored,
              systemd_state: health.systemdState ?? null,
              agent_version: health.agentVersion,
            },
            args.restored ? "firecracker.vm.restored" : "firecracker.vm.ready",
          )
          break
        }
        lastHealthError = `guest systemd not ready (state=${health.systemdState ?? "unknown"})`
      } catch (err: unknown) {
        lastHealthError = err instanceof Error ? err.message : String(err)
      }

      const left = args.deadline - this.now()
      if (left <= 0) break
      await this.sleep(Math.min(this.healthPollMs, left))
    }

    if (!ready) {
      throw new Error(
        `Firecracker VM "${args.safeId}" failed to become ready within ${args.bootTimeoutMs}ms: ${lastHealthError}`,
      )
    }
  }

  private async syncRestoredClock(
    safeId: string,
    healthClient: VmAgentHealthClientLike,
    deadline: number,
  ): Promise<void> {
    if (!healthClient.exec) return
    const epochSec = Math.floor(this.now() / 1000)
    const timeoutMs = Math.min(
      CLOCK_SYNC_TIMEOUT_MS,
      Math.max(500, deadline - this.now()),
    )
    try {
      const res = await healthClient.exec({
        command: "date",
        args: ["-u", "-s", `@${epochSec}`],
        cwd: "/",
        timeoutMs,
        closeStdin: true,
      })
      if (res.exitCode !== 0 || res.timedOut) {
        log.warn(
          {
            vm_id: safeId,
            exit_code: res.exitCode,
            timed_out: res.timedOut,
            stderr: res.stderr.trim().slice(0, 200),
          },
          "firecracker.snapshot.clock-sync-nonzero",
        )
      }
    } catch (err: unknown) {
      log.warn(
        {
          vm_id: safeId,
          error: err instanceof Error ? err.message : String(err),
        },
        "firecracker.snapshot.clock-sync-failed",
      )
    }
  }

  async killVm(id: string): Promise<{ ok: boolean; error?: string }> {
    if (!isSafeJailerId(id)) {
      return { ok: false, error: `invalid VM id "${id}"` }
    }
    const meta = this.getVmMetadata(id)
    if (!meta) {
      return { ok: true }
    }
    try {
      await this.terminatePidSafely(meta.pid, meta.id)
      return { ok: true }
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async destroyVm(id: string): Promise<void> {
    const safeId = validateJailerId(id)
    const meta = this.getVmMetadata(safeId)
    if (meta) {
      this.reservedCids.delete(meta.cid)
    }
    // A launch that failed before writing metadata may still have a live VMM.
    const pid =
      meta?.pid ??
      readPidFile(
        path.join(
          this.getChrootDir(safeId),
          "root",
          `${this.execBasename}.pid`,
        ),
      )
    if (pid !== null) {
      await this.terminatePidSafely(pid, safeId)
    }
    await this.removeVmDirectories(safeId)
  }

  listExpiredSessions(nowMs = this.now()): string[] {
    const expired: string[] = []
    for (const meta of this.listInstances()) {
      if (meta.mode !== "session") continue
      if (meta.expiresAtMs === undefined || meta.expiresAtMs > nowMs) continue
      if (
        isOwnedFirecrackerProcess(meta.pid, meta.id, {
          procDir: this.procDir,
          firecrackerBin: this.config.firecrackerBin,
          jailerBin: this.config.jailerBin,
        })
      ) {
        expired.push(meta.id)
      }
    }
    return expired
  }

  /**
   * Reaps orphaned VMs and stale chroot/instance directories not owned by an
   * active or in-flight job. Verifies `/proc/<pid>/cmdline` before signaling.
   */
  async reapOrphans(isActive: (id: string) => boolean): Promise<number> {
    const candidateIds = new Set<string>()

    for (const meta of this.listInstances()) {
      candidateIds.add(meta.id)
    }

    const chrootParent = path.join(this.config.chrootBaseDir, this.execBasename)
    if (fs.existsSync(chrootParent)) {
      try {
        for (const entry of fs.readdirSync(chrootParent, {
          withFileTypes: true,
        })) {
          if (entry.isDirectory() && isSafeJailerId(entry.name)) {
            candidateIds.add(entry.name)
          }
        }
      } catch {
        // Ignore unreadable chroot parent during sweep.
      }
    }

    let reaped = 0
    for (const id of candidateIds) {
      if (isActive(id)) continue
      try {
        await this.destroyVm(id)
        reaped += 1
        log.info({ vm_id: id }, "firecracker.orphan.reaped")
      } catch (err: unknown) {
        log.warn(
          {
            vm_id: id,
            error: err instanceof Error ? err.message : String(err),
          },
          "firecracker.orphan.reap-failed",
        )
      }
    }

    return reaped
  }

  private tryChown(filePath: string, uid: number, gid: number): void {
    try {
      this.chownFn(filePath, uid, gid)
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code
      // Non-root test environments cannot chown to arbitrary UIDs; real jailer
      // deployments run with CAP_CHOWN / root and succeed.
      if (code !== "EPERM" && code !== "EACCES") {
        throw err
      }
    }
  }

  private writeMetadataAtomic(id: string, meta: VmInstanceMetadata): void {
    const metaPath = this.getMetadataPath(id)
    const tmpPath = `${metaPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`
    fs.writeFileSync(tmpPath, JSON.stringify(meta, null, 2), { mode: 0o600 })
    fs.renameSync(tmpPath, metaPath)
  }

  private async terminatePidSafely(pid: number, id: string): Promise<void> {
    const isOwned = (): boolean =>
      isOwnedFirecrackerProcess(pid, id, {
        procDir: this.procDir,
        firecrackerBin: this.config.firecrackerBin,
        jailerBin: this.config.jailerBin,
      })
    const procPath = path.join(this.procDir, String(pid))
    const isProcPresent = (): boolean => fs.existsSync(procPath)

    if (!isOwned()) {
      return
    }

    try {
      this.killProcess(pid, "SIGTERM")
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === "ESRCH") return
      throw err
    }

    const graceDeadline = this.now() + this.killGraceMs
    while (this.now() < graceDeadline) {
      if (!isProcPresent()) return
      if (!isOwned()) break
      await this.sleep(
        Math.min(KILL_POLL_MS, Math.max(1, graceDeadline - this.now())),
      )
    }

    if (isOwned()) {
      try {
        this.killProcess(pid, "SIGKILL")
      } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException).code === "ESRCH") return
        throw err
      }
    }

    // Wait briefly for the kernel / PID 1 to finish reaping the killed VMM
    // process (and releasing KVM vCPU threads from its cgroup) before
    // attempting cgroup directory removal.
    const reapDeadline = this.now() + this.killGraceMs
    let attempts = 0
    while (isProcPresent() && this.now() < reapDeadline && attempts < 40) {
      attempts += 1
      await this.sleep(
        Math.min(KILL_POLL_MS, Math.max(1, reapDeadline - this.now())),
      )
    }

    // Callers treat a normal return as "gone" and drop the VM's metadata, after
    // which nothing could find a surviving process again.
    if (isOwned()) {
      throw new Error(
        `Firecracker VM "${id}" process (pid=${pid}) is still running after SIGKILL`,
      )
    }
  }

  private async removeVmDirectories(id: string): Promise<void> {
    for (const dirPath of [this.getChrootDir(id), this.getInstanceDir(id)]) {
      try {
        if (fs.existsSync(dirPath)) {
          fs.rmSync(dirPath, { recursive: true, force: true })
        }
      } catch {
        // Best-effort removal; retryable cleanup queue will sweep if needed.
      }
    }

    // Best-effort cleanup of empty cgroup v2 directory created by jailer.
    // Retry briefly on EBUSY while the kernel finishes draining cgroup.procs
    // after VMM process termination.
    const cgroupDir = path.join(this.cgroupRootDir, this.execBasename, id)
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        fs.rmdirSync(cgroupDir)
        return
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code
        if (code !== "EBUSY") {
          return
        }
        await this.sleep(KILL_POLL_MS)
      }
    }
  }
}
