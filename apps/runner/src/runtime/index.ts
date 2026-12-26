import { env } from "../env"
import { DockerBackend, type DockerBackendOptions } from "./docker-backend"
import {
  FirecrackerBackend,
  parseRunnerBackends,
  type FirecrackerBackendOptions,
  type RunnerBackendName,
} from "./firecracker"
import { RuntimeRegistry } from "./registry"
import type { RuntimeBackend } from "./types"

export {
  DOCKER_SUPPORTED_RUNTIMES,
  DockerBackend,
  type DockerBackendOptions,
} from "./docker-backend"
export {
  allocateGuestCid,
  buildGuestVmAgentUnit,
  buildJailerArgs,
  buildReadinessProbeScript,
  clampExtraDisks,
  computeSnapshotCacheKey,
  DEFAULT_FIRECRACKER_AGENT_DISK_PATH,
  DEFAULT_FIRECRACKER_BIN,
  DEFAULT_FIRECRACKER_BOOT_ARGS,
  DEFAULT_FIRECRACKER_BOOT_TIMEOUT_MS,
  DEFAULT_FIRECRACKER_CHROOT_BASE_DIR,
  DEFAULT_FIRECRACKER_DEFAULT_MEM_MIB,
  DEFAULT_FIRECRACKER_DEFAULT_VCPUS,
  DEFAULT_FIRECRACKER_JAILER_BIN,
  DEFAULT_FIRECRACKER_JAILER_GID,
  DEFAULT_FIRECRACKER_JAILER_UID,
  DEFAULT_FIRECRACKER_K8S_BOOT_TIMEOUT_MS,
  DEFAULT_FIRECRACKER_K8S_ROOTFS_SIZE_MB,
  DEFAULT_FIRECRACKER_KERNEL_PATH,
  DEFAULT_FIRECRACKER_MAX_EXTRA_DISK_MB,
  DEFAULT_FIRECRACKER_MAX_EXTRA_DISKS,
  DEFAULT_FIRECRACKER_MAX_ROOTFS_SIZE_MB,
  DEFAULT_FIRECRACKER_PIDS_MAX,
  DEFAULT_FIRECRACKER_POOL_DIR,
  DEFAULT_FIRECRACKER_REFLINK_MODE,
  DEFAULT_FIRECRACKER_ROOTFS_SIZE_MB,
  DEFAULT_FIRECRACKER_SNAPSHOT_ENABLED,
  DEFAULT_FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS,
  DEFAULT_FIRECRACKER_SNAPSHOT_MAX_ENTRIES,
  DEFAULT_FIRECRACKER_SNAPSHOT_RUNTIMES,
  DEFAULT_FIRECRACKER_VSOCK_PORT,
  DEFAULT_VM_AGENT_VSOCK_PORT,
  defaultCommandRunner,
  encodeFrame,
  encodeJsonFrame,
  ensureGuestVmAgentContract,
  FIRECRACKER_SUPPORTED_RUNTIMES,
  FirecrackerApiClient,
  FirecrackerApiError,
  FirecrackerBackend,
  FirecrackerImageCache,
  FirecrackerJailer,
  FirecrackerSnapshotCache,
  FrameDecoder,
  FrameType,
  isOwnedFirecrackerProcess,
  isSafeJailerId,
  isValidFrameType,
  MAX_VSOCK_HANDSHAKE_LINE_BYTES,
  MIN_FIRECRACKER_ROOTFS_SIZE_MB,
  openUnixSocketNoFollow,
  parseRunnerBackends,
  resolveBootTimeoutMsForRuntime,
  resolveExecBasename,
  resolveFirecrackerConfig,
  resolveRootfsSizeMbForRuntime,
  RUNNER_BACKEND_NAMES,
  SAFE_JAILER_ID_RE,
  SNAPSHOT_DEFAULT_CID,
  validateJailerId,
  VM_AGENT_HEADER_SIZE,
  VM_AGENT_MAX_FRAME_PAYLOAD_BYTES,
  VM_AGENT_STREAM_CHUNK_SIZE,
  VmAgentClient,
  VmAgentProtocolError,
  VmAgentRpcError,
  VmAgentTimeoutError,
  type CachedSnapshot,
  type CachedSnapshotInfo,
  type ChownFn,
  type CommandRunner,
  type CommandRunResult,
  type DecodedFrame,
  type EnsureSnapshotParams,
  type FirecrackerActionType,
  type FirecrackerApiClientOptions,
  type FirecrackerApiLike,
  type FirecrackerBackendOptions,
  type FirecrackerBootSource,
  type FirecrackerConfig,
  type FirecrackerDrive,
  type FirecrackerImageCacheOptions,
  type FirecrackerInstanceInfo,
  type FirecrackerJailerDeps,
  type FirecrackerMachineConfig,
  type FirecrackerReflinkMode,
  type FirecrackerSnapshotCacheOptions,
  type FirecrackerSnapshotCreateParams,
  type FirecrackerSnapshotLoadParams,
  type FirecrackerSnapshotMemBackend,
  type FirecrackerSnapshotType,
  type FirecrackerVmState,
  type FirecrackerVsock,
  type FrameTypeValue,
  type HealthFs,
  type JailerSpawnFn,
  type LaunchVmParams,
  type OpenedUnixSocket,
  type PreparedImage,
  type ProcessKillFn,
  type RestoreVmParams,
  type RunnerBackendName,
  type SnapshotCacheKeyInput,
  type SnapshotExecClientLike,
  type SnapshotJailerLike,
  type SnapshotMetadata,
  type VmAgentClientLike,
  type VmAgentClientOptions,
  type VmAgentExecRequest,
  type VmAgentExecResult,
  type VmAgentHealthClientLike,
  type VmAgentHealthResponse,
  type VmAgentPtyRequest,
  type VmAgentSnapshotOptions,
  type VmAgentSnapshotResponse,
  type VmAgentTransport,
  type VmAgentVerifyOptions,
  type VmInstanceMetadata,
} from "./firecracker"
export {
  RuntimeRegistry,
  UnsupportedRuntimeError,
  type ExpiredSessionEntry,
} from "./registry"
export { PtyReplacedError } from "./types"
export type {
  AttachPtyParams,
  DestroyInstanceParams,
  DestroyInstanceResult,
  ExecParams,
  ExecResult,
  ExecSessionCommandParams,
  HealthCheckOptions,
  InstanceInspectResult,
  InstanceResourceLimits,
  KillInstanceResult,
  PrepareImageOptions,
  PtyAttachment,
  RecoverOrphansContext,
  RecoverOrphansResult,
  RuntimeBackend,
  SessionExecResult,
  SnapshotHomeOptions,
  StartInstanceParams,
  StartInstanceResult,
  StartSessionInstanceParams,
  StartSidecarParams,
  StartSidecarResult,
  StartSubmissionInstanceParams,
  VerifyLiveParams,
  VerifySidecarParams,
  WorkingDirKind,
} from "./types"

export interface CreateDefaultRuntimeRegistryOptions extends DockerBackendOptions {
  /** Override `env.RUNNER_BACKENDS` (defaults to `["docker"]`). */
  backends?: readonly RunnerBackendName[] | string
  /** Optional Firecracker backend overrides. */
  firecracker?: FirecrackerBackendOptions
}

/**
 * Creates the runner `RuntimeRegistry` configured from `RUNNER_BACKENDS`
 * (default `"docker"` so existing deployments have zero behavior change).
 * Supports `"docker"`, `"firecracker"`, or `"docker,firecracker"`.
 */
export function createDefaultRuntimeRegistry(
  opts: CreateDefaultRuntimeRegistryOptions = {},
): RuntimeRegistry {
  const rawBackends =
    opts.backends ?? (env as Partial<typeof env>).RUNNER_BACKENDS
  const backendNames: readonly RunnerBackendName[] =
    typeof rawBackends === "string" || rawBackends === undefined
      ? parseRunnerBackends(rawBackends)
      : rawBackends

  const backends: RuntimeBackend[] = []
  for (const name of backendNames) {
    if (name === "docker") {
      backends.push(
        new DockerBackend(
          opts.workingDir !== undefined ? { workingDir: opts.workingDir } : {},
        ),
      )
    } else if (name === "firecracker") {
      backends.push(
        new FirecrackerBackend({
          ...(opts.workingDir !== undefined
            ? { workingDir: opts.workingDir }
            : {}),
          ...opts.firecracker,
        }),
      )
    }
  }

  return new RuntimeRegistry(backends)
}
