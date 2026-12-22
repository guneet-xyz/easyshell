import path from "node:path"

import type { ProblemRuntime } from "@easyshell/problems/schema"

import { env, parseSnapshotRuntimesEnv } from "../../env"

export const RUNNER_BACKEND_NAMES = ["docker", "firecracker"] as const
export type RunnerBackendName = (typeof RUNNER_BACKEND_NAMES)[number]

export type FirecrackerReflinkMode = "always" | "auto"

export const DEFAULT_FIRECRACKER_BIN = "/usr/local/bin/firecracker"
export const DEFAULT_FIRECRACKER_JAILER_BIN = "/usr/local/bin/jailer"
export const DEFAULT_FIRECRACKER_KERNEL_PATH =
  "/var/lib/easyshell-runner/firecracker/vmlinux"
export const DEFAULT_FIRECRACKER_AGENT_DISK_PATH =
  "/var/lib/easyshell-runner/firecracker/agent.ext4"
export const DEFAULT_FIRECRACKER_POOL_DIR =
  "/var/lib/easyshell-runner/firecracker/pool"
export const DEFAULT_FIRECRACKER_CHROOT_BASE_DIR = "/srv/jailer"
export const DEFAULT_FIRECRACKER_JAILER_UID = 1000
export const DEFAULT_FIRECRACKER_JAILER_GID = 1000
export const DEFAULT_FIRECRACKER_VSOCK_PORT = 10789
export const DEFAULT_FIRECRACKER_BOOT_TIMEOUT_MS = 15_000
export const DEFAULT_FIRECRACKER_K8S_BOOT_TIMEOUT_MS = 45_000
export const DEFAULT_FIRECRACKER_DEFAULT_VCPUS = 2
export const DEFAULT_FIRECRACKER_DEFAULT_MEM_MIB = 512
export const DEFAULT_FIRECRACKER_REFLINK_MODE: FirecrackerReflinkMode = "always"
export const DEFAULT_FIRECRACKER_BOOT_ARGS =
  "console=ttyS0 reboot=k panic=1 pci=off init=/sbin/init"
export const DEFAULT_FIRECRACKER_ROOTFS_SIZE_MB = 2048
export const DEFAULT_FIRECRACKER_K8S_ROOTFS_SIZE_MB = 4096
export const DEFAULT_FIRECRACKER_MAX_EXTRA_DISKS = 4
export const DEFAULT_FIRECRACKER_MAX_EXTRA_DISK_MB = 1024
export const DEFAULT_FIRECRACKER_MAX_ROOTFS_SIZE_MB = 8192
export const MIN_FIRECRACKER_ROOTFS_SIZE_MB = 512
export const DEFAULT_FIRECRACKER_PIDS_MAX = 64
export const DEFAULT_FIRECRACKER_SNAPSHOT_ENABLED = false
export const DEFAULT_FIRECRACKER_SNAPSHOT_RUNTIMES: readonly ProblemRuntime[] =
  ["k8s-cluster"] as const
export const DEFAULT_FIRECRACKER_SNAPSHOT_MAX_ENTRIES = 12
export const DEFAULT_FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS = 1

export interface FirecrackerConfig {
  firecrackerBin: string
  jailerBin: string
  kernelPath: string
  agentDiskPath: string
  poolDir: string
  chrootBaseDir: string
  jailerUid: number
  jailerGid: number
  vsockPort: number
  bootTimeoutMs: number
  k8sBootTimeoutMs: number
  defaultVcpus: number
  defaultMemMib: number
  reflinkMode: FirecrackerReflinkMode
  bootArgs: string
  rootfsSizeMb: number
  k8sRootfsSizeMb: number
  maxExtraDisks: number
  maxExtraDiskMb: number
  maxRootfsSizeMb: number
  pidsMax: number
  newPidNs: boolean
  snapshotEnabled: boolean
  snapshotRuntimes: readonly ProblemRuntime[]
  snapshotMaxEntries: number
  snapshotMaxConcurrentBuilds: number
  snapshotDir: string
  dockerRegistry?: string
  workingDir: string
}

/**
 * Parses a comma-separated `RUNNER_BACKENDS` string (default `"docker"`) into
 * a deduplicated list of validated backend names.
 */
export function parseRunnerBackends(raw?: string): RunnerBackendName[] {
  const input = raw?.trim()
  if (!input) {
    return ["docker"]
  }

  const seen = new Set<RunnerBackendName>()
  const result: RunnerBackendName[] = []

  for (const part of input.split(",")) {
    const token = part.trim().toLowerCase()
    if (!token) continue
    if (token !== "docker" && token !== "firecracker") {
      throw new Error(
        `Invalid RUNNER_BACKENDS entry "${part.trim()}": expected "docker" or "firecracker"`,
      )
    }
    if (!seen.has(token)) {
      seen.add(token)
      result.push(token)
    }
  }

  if (result.length === 0) {
    throw new Error(
      'RUNNER_BACKENDS must specify at least one backend ("docker" and/or "firecracker")',
    )
  }

  return result
}

type PartialRunnerEnv = Partial<typeof env>

/**
 * Resolves `FirecrackerConfig` from `env` (falling back safely to defaults when
 * tests provide a partial `env` mock) plus optional explicit overrides.
 */
export function resolveFirecrackerConfig(
  overrides: Partial<FirecrackerConfig> = {},
): FirecrackerConfig {
  const e = env as PartialRunnerEnv
  const poolDir =
    overrides.poolDir ?? e.FIRECRACKER_POOL_DIR ?? DEFAULT_FIRECRACKER_POOL_DIR
  const rawSnapshotRuntimes = e.FIRECRACKER_SNAPSHOT_RUNTIMES as
    readonly ProblemRuntime[] | string | undefined
  const resolvedSnapshotRuntimes: readonly ProblemRuntime[] =
    overrides.snapshotRuntimes ??
    (Array.isArray(rawSnapshotRuntimes)
      ? rawSnapshotRuntimes
      : typeof rawSnapshotRuntimes === "string"
        ? parseSnapshotRuntimesEnv(rawSnapshotRuntimes)
        : DEFAULT_FIRECRACKER_SNAPSHOT_RUNTIMES)

  return {
    firecrackerBin:
      overrides.firecrackerBin ?? e.FIRECRACKER_BIN ?? DEFAULT_FIRECRACKER_BIN,
    jailerBin:
      overrides.jailerBin ??
      e.FIRECRACKER_JAILER_BIN ??
      DEFAULT_FIRECRACKER_JAILER_BIN,
    kernelPath:
      overrides.kernelPath ??
      e.FIRECRACKER_KERNEL_PATH ??
      DEFAULT_FIRECRACKER_KERNEL_PATH,
    agentDiskPath:
      overrides.agentDiskPath ??
      e.FIRECRACKER_AGENT_DISK_PATH ??
      DEFAULT_FIRECRACKER_AGENT_DISK_PATH,
    poolDir,
    chrootBaseDir:
      overrides.chrootBaseDir ??
      e.FIRECRACKER_CHROOT_BASE_DIR ??
      DEFAULT_FIRECRACKER_CHROOT_BASE_DIR,
    jailerUid:
      overrides.jailerUid ??
      e.FIRECRACKER_JAILER_UID ??
      DEFAULT_FIRECRACKER_JAILER_UID,
    jailerGid:
      overrides.jailerGid ??
      e.FIRECRACKER_JAILER_GID ??
      DEFAULT_FIRECRACKER_JAILER_GID,
    vsockPort:
      overrides.vsockPort ??
      e.FIRECRACKER_VSOCK_PORT ??
      DEFAULT_FIRECRACKER_VSOCK_PORT,
    bootTimeoutMs:
      overrides.bootTimeoutMs ??
      e.FIRECRACKER_BOOT_TIMEOUT_MS ??
      DEFAULT_FIRECRACKER_BOOT_TIMEOUT_MS,
    k8sBootTimeoutMs:
      overrides.k8sBootTimeoutMs ??
      e.FIRECRACKER_K8S_BOOT_TIMEOUT_MS ??
      DEFAULT_FIRECRACKER_K8S_BOOT_TIMEOUT_MS,
    defaultVcpus:
      overrides.defaultVcpus ??
      e.FIRECRACKER_DEFAULT_VCPUS ??
      DEFAULT_FIRECRACKER_DEFAULT_VCPUS,
    defaultMemMib:
      overrides.defaultMemMib ??
      e.FIRECRACKER_DEFAULT_MEM_MIB ??
      DEFAULT_FIRECRACKER_DEFAULT_MEM_MIB,
    reflinkMode:
      overrides.reflinkMode ??
      e.FIRECRACKER_REFLINK_MODE ??
      DEFAULT_FIRECRACKER_REFLINK_MODE,
    bootArgs: overrides.bootArgs ?? DEFAULT_FIRECRACKER_BOOT_ARGS,
    rootfsSizeMb:
      overrides.rootfsSizeMb ??
      e.FIRECRACKER_ROOTFS_SIZE_MB ??
      DEFAULT_FIRECRACKER_ROOTFS_SIZE_MB,
    k8sRootfsSizeMb:
      overrides.k8sRootfsSizeMb ??
      e.FIRECRACKER_K8S_ROOTFS_SIZE_MB ??
      DEFAULT_FIRECRACKER_K8S_ROOTFS_SIZE_MB,
    maxExtraDisks:
      overrides.maxExtraDisks ??
      e.FIRECRACKER_MAX_EXTRA_DISKS ??
      DEFAULT_FIRECRACKER_MAX_EXTRA_DISKS,
    maxExtraDiskMb:
      overrides.maxExtraDiskMb ??
      e.FIRECRACKER_MAX_EXTRA_DISK_MB ??
      DEFAULT_FIRECRACKER_MAX_EXTRA_DISK_MB,
    maxRootfsSizeMb:
      overrides.maxRootfsSizeMb ??
      e.FIRECRACKER_MAX_ROOTFS_SIZE_MB ??
      DEFAULT_FIRECRACKER_MAX_ROOTFS_SIZE_MB,
    pidsMax: overrides.pidsMax ?? DEFAULT_FIRECRACKER_PIDS_MAX,
    newPidNs: overrides.newPidNs ?? true,
    snapshotEnabled:
      overrides.snapshotEnabled ??
      e.FIRECRACKER_SNAPSHOT_ENABLED ??
      DEFAULT_FIRECRACKER_SNAPSHOT_ENABLED,
    snapshotRuntimes: resolvedSnapshotRuntimes,
    snapshotMaxEntries:
      overrides.snapshotMaxEntries ??
      e.FIRECRACKER_SNAPSHOT_MAX_ENTRIES ??
      DEFAULT_FIRECRACKER_SNAPSHOT_MAX_ENTRIES,
    snapshotMaxConcurrentBuilds:
      overrides.snapshotMaxConcurrentBuilds ??
      e.FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS ??
      DEFAULT_FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS,
    snapshotDir:
      overrides.snapshotDir ??
      e.FIRECRACKER_SNAPSHOT_DIR ??
      path.join(poolDir, "snapshots"),
    ...(overrides.dockerRegistry !== undefined
      ? { dockerRegistry: overrides.dockerRegistry }
      : e.DOCKER_REGISTRY !== undefined
        ? { dockerRegistry: e.DOCKER_REGISTRY }
        : {}),
    workingDir: overrides.workingDir ?? e.WORKING_DIR ?? "/tmp/easyshell",
  }
}

/**
 * Resolves the sparse ext4 rootfs size (in MiB) for a Firecracker runtime and
 * optional per-problem override, clamped to runner safety bounds.
 */
export function resolveRootfsSizeMbForRuntime(
  config: Pick<
    FirecrackerConfig,
    "rootfsSizeMb" | "k8sRootfsSizeMb" | "maxRootfsSizeMb"
  >,
  runtime?: ProblemRuntime,
  requestedSizeMb?: number,
): number {
  const defaultSize =
    runtime === "k8s-cluster" ? config.k8sRootfsSizeMb : config.rootfsSizeMb
  const rawSize = requestedSizeMb ?? defaultSize
  const rounded = Math.round(rawSize)
  const effectiveMax = Math.max(
    MIN_FIRECRACKER_ROOTFS_SIZE_MB,
    config.maxRootfsSizeMb,
  )
  return Math.min(
    Math.max(rounded, MIN_FIRECRACKER_ROOTFS_SIZE_MB),
    effectiveMax,
  )
}

/**
 * Resolves the guest boot-to-ready timeout (in ms) for a Firecracker runtime
 * (`k8s-cluster` gets `k8sBootTimeoutMs`, while `linux-systemd` keeps
 * `bootTimeoutMs`), bounded by an optional caller timeout.
 */
export function resolveBootTimeoutMsForRuntime(
  config: Pick<FirecrackerConfig, "bootTimeoutMs" | "k8sBootTimeoutMs">,
  runtime?: ProblemRuntime,
  requestedTimeoutMs?: number,
): number {
  const runtimeBootTimeoutMs =
    runtime === "k8s-cluster" ? config.k8sBootTimeoutMs : config.bootTimeoutMs
  return requestedTimeoutMs !== undefined
    ? Math.min(requestedTimeoutMs, runtimeBootTimeoutMs)
    : runtimeBootTimeoutMs
}
