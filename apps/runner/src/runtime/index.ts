import { DockerBackend, type DockerBackendOptions } from "./docker-backend"
import { RuntimeRegistry } from "./registry"

export {
  DOCKER_SUPPORTED_RUNTIMES,
  DockerBackend,
  type DockerBackendOptions,
} from "./docker-backend"
export {
  RuntimeRegistry,
  UnsupportedRuntimeError,
  type ExpiredSessionEntry,
} from "./registry"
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

/**
 * Creates the default runner `RuntimeRegistry` with `DockerBackend` registered
 * for `alpine-shell` and `linux-container`.
 */
export function createDefaultRuntimeRegistry(
  opts?: DockerBackendOptions,
): RuntimeRegistry {
  return new RuntimeRegistry([new DockerBackend(opts)])
}
