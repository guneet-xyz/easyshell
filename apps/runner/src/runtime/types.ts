import type { Duplex } from "node:stream"
import type Database from "better-sqlite3"

import type { ExtraDiskSpec, ProblemRuntime } from "@easyshell/problems/schema"

import type {
  HomeSnapshotResult,
  SnapshotContainerHomeOptions,
} from "../services/home-snapshot"
import type { NetworkMode } from "../services/resource-limits"
import type { ValidatedSidecarSpec } from "../services/sidecar-lifecycle"
import type { SidecarVerifyOutcome } from "../services/sidecar-verify"
import type { HardenedVerifyOutcome } from "../services/verify-hardening"

export interface HealthCheckOptions {
  timeoutMs?: number
}

export interface PrepareImageOptions {
  coldPullTimeoutMs?: number
  cachedPullTimeoutMs?: number
  runtime?: ProblemRuntime
  rootfsSizeMb?: number
}

export interface InstanceResourceLimits {
  memoryMb: number
  cpus: number
  networkMode: NetworkMode
  extraDisks?: readonly ExtraDiskSpec[]
  rootfsSizeMb?: number
}

export interface StartSubmissionInstanceParams {
  mode: "submission"
  instanceName: string
  image: string
  runtime?: ProblemRuntime
  limits: InstanceResourceLimits
  /** Host path to the read-only learner script mounted as `/input.sh:ro`. */
  inputPath: string
  /** Optional runner-managed isolated network (when a sidecar is active). */
  managedNetwork?: string | null
  timeoutMs?: number
  /** Host memory reservation held by the caller (defaults to `instanceName`). */
  memoryReservationKey?: string
}

export interface StartSessionInstanceParams {
  mode: "session"
  instanceName: string
  image: string
  runtime?: ProblemRuntime
  limits: InstanceResourceLimits
  /** Host directory mounted into the session instance for control/PTY sockets. */
  sessionDir: string
  /** Session expiry timestamp in epoch milliseconds. */
  expiresAtMs: number
  /** Optional runner-managed isolated network (when a sidecar is active). */
  managedNetwork?: string | null
  timeoutMs?: number
  /** Host memory reservation held by the caller (defaults to `instanceName`). */
  memoryReservationKey?: string
  /** Epoch milliseconds by which the synchronous create call must answer. */
  startDeadlineAtMs?: number
}

export type StartInstanceParams =
  StartSubmissionInstanceParams | StartSessionInstanceParams

export interface StartInstanceResult {
  stdout: string
  stderr: string
  exitCode: number
  timedOut?: boolean
  outputTooLarge?: boolean
  oomKilled?: boolean
  /**
   * The start failed only because the runner is out of capacity right now;
   * the workload never ran and must be retried, not reported as a failure.
   * Set only by host admission code, never from anything a guest returned.
   */
  atCapacity?: boolean
  /** Whether a host-staged `:ro` trusted shell was mounted into this instance. */
  hasTrustedShell: boolean
}

export interface StartSidecarParams {
  ownerInstanceName: string
  sidecarName: string
  networkName: string
  spec: ValidatedSidecarSpec
  timeoutMs?: number
  /** Optional cancellation check polled between setup stages. */
  isCancelled?: () => boolean
}

export type StartSidecarResult =
  | {
      status: "ready"
      networkCreated: boolean
      sidecarAttempted: boolean
    }
  | {
      status: "cancelled"
      networkCreated: boolean
      sidecarAttempted: boolean
    }
  | {
      status: "error"
      stage: "network" | "run" | "ready"
      message: string
      exitCode?: number
      stderr?: string
      networkCreated: boolean
      sidecarAttempted: boolean
    }

export interface VerifySidecarParams {
  instanceName: string
  timeoutMs?: number
}

export interface ExecParams {
  instanceName: string
  command: string[]
  workdir?: string
  user?: string
  env?: string[]
  stdin?: string
  timeoutMs?: number
  maxOutputBytes?: number
}

export interface ExecResult {
  stdout: string
  stderr: string
  exitCode: number
  timedOut?: boolean
  outputTooLarge?: boolean
  oomKilled?: boolean
}

export interface ExecSessionCommandParams {
  instanceName: string
  command: string
  timeoutMs: number
  /** Session control socket path from SQLite (used by DockerBackend). */
  sessionSocketPath?: string
}

export type SessionExecResult =
  | { status: "success"; stdout: string; stderr: string }
  | {
      status: "error"
      type:
        | "took_too_long"
        | "session_not_running"
        | "session_error"
        | "container_locked"
      message: string
    }

export interface AttachPtyParams {
  instanceName: string
  /** Session control socket path from SQLite (used by DockerBackend to locate sibling `pty.sock`). */
  sessionSocketPath?: string
  /** Stops waiting for a PTY that is still starting. */
  signal?: AbortSignal
}

/** A newer client took over the terminal before this attach was connected. */
export class PtyReplacedError extends Error {
  constructor() {
    super("replaced by a newer terminal connection")
    this.name = "PtyReplacedError"
  }
}

export interface PtyAttachment {
  /** Bidirectional stream speaking newline-delimited EasyShell PTY JSON frames. */
  readonly stream: Duplex
  /** Writes terminal input data into the attached PTY. */
  writeInput(data: string): boolean
  /** Sends a terminal resize event to the attached PTY. */
  resize(cols: number, rows: number): boolean
  /**
   * Idempotently destroys the underlying PTY stream and releases any
   * associated backend resources without emitting unhandled stream errors.
   */
  close(): void
}

export interface InstanceInspectResult {
  exists: boolean
  running: boolean
}

export type SnapshotHomeOptions = SnapshotContainerHomeOptions

export type VerifyLiveParams =
  | {
      kind: "script"
      instanceName: string
      verifyScript: string
      timeoutMs: number
      maxOutputBytes?: number
      /**
       * Optional hint from `startInstance().hasTrustedShell`; when omitted
       * (e.g. long-lived sessions), the backend detects trusted shell presence.
       */
      useTrustedShell?: boolean
    }
  | {
      kind: "command"
      instanceName: string
      verifyCommand: string
      timeoutMs: number
      maxOutputBytes?: number
    }

export interface KillInstanceResult {
  ok: boolean
  error?: string
}

export type WorkingDirKind = "submission" | "session" | "sidecar"

export interface DestroyInstanceParams {
  /** Primary learner instance name to remove, if startup was attempted. */
  instanceName?: string
  /** Optional sidecar instance name to remove. */
  sidecarName?: string | null
  /** Optional runner-managed isolated network name to remove. */
  networkName?: string | null
  /**
   * Instance name whose host working directories should be removed. Defaults
   * to `instanceName` when `cleanupDirs` is specified.
   */
  workingDirOwner?: string
  /** Host working directory categories to remove after instance teardown. */
  cleanupDirs?: readonly WorkingDirKind[]
  /**
   * When `true` (default), swallows instance-removal errors and returns
   * `{ networkRemoved, networkError }` without throwing. Set `false` in
   * retryable cleanup queues so failures propagate and increment attempts.
   */
  bestEffort?: boolean
}

export interface DestroyInstanceResult {
  networkRemoved: boolean
  networkError?: string
}

export interface RecoverOrphansContext {
  db: Database.Database
  isJobInFlight: (jobId: string) => boolean
}

export interface RecoverOrphansResult {
  removedNetworks: number
}

/**
 * Pluggable execution backend contract for EasyShell runner labs.
 *
 * Implementations encapsulate the runtime transport (Docker containers today,
 * Firecracker KVM microVMs in future PRs) while keeping routers, workers,
 * SQLite state transitions, and capacity accounting runtime-agnostic.
 */
export interface RuntimeBackend {
  readonly name: string
  readonly supportedRuntimes: readonly ProblemRuntime[]

  /** One-time boot initialization (e.g. staging host-side read-only tooling). */
  init(): Promise<void>

  /**
   * Verifies backend readiness during runner boot (`#311`). Throws a descriptive
   * Error if the backend cannot accept workloads.
   */
  checkHealth(opts?: HealthCheckOptions): Promise<void>

  /** Ensures an image or VM artifact is available locally before launch. */
  prepareImage(image: string, opts?: PrepareImageOptions): Promise<void>

  /** Starts a detached submission or interactive session instance. */
  startInstance(params: StartInstanceParams): Promise<StartInstanceResult>

  /**
   * Optional isolated sidecar + per-instance `--internal` network startup
   * (`#584`). Backends that do not support sidecars may omit this method.
   */
  startSidecar?(params: StartSidecarParams): Promise<StartSidecarResult>

  /**
   * Optional runner-only sidecar `admin.sock` verification (`#584`).
   */
  verifySidecar?(params: VerifySidecarParams): Promise<SidecarVerifyOutcome>

  /** Runs a bounded command inside a running instance (`#585`). */
  exec(params: ExecParams): Promise<ExecResult>

  /** Executes a line-mode shell command against a running interactive session. */
  execSessionCommand(
    params: ExecSessionCommandParams,
  ): Promise<SessionExecResult>

  /**
   * Attaches a bidirectional PTY stream to a running interactive session for
   * WebSocket bridging, waiting for an instance that is still starting, or
   * returns `null` if the PTY endpoint is unavailable. The stream is connected.
   * Throws `PtyReplacedError` if a newer attach took over while waiting.
   */
  attachPty(params: AttachPtyParams): Promise<PtyAttachment | null>

  /** Inspects whether an instance exists and is currently running. */
  inspectInstance(instanceName: string): Promise<InstanceInspectResult>

  /** Reports whether the runtime recorded an OOM kill for the instance. */
  isOomKilled(instanceName: string): Promise<boolean>

  /** Extracts `/home` regular files from the instance without running guest code (`#601`). */
  snapshotHome(
    instanceName: string,
    opts?: SnapshotHomeOptions,
  ): Promise<HomeSnapshotResult>

  /** Runs hardened live verification against an instance (`#601`). */
  verifyLive(params: VerifyLiveParams): Promise<HardenedVerifyOutcome>

  /** Force-kills a running instance (idempotent if already stopped/missing). */
  killInstance(instanceName: string): Promise<KillInstanceResult>

  /**
   * Tears down instance, optional sidecar, optional managed network, and
   * optional host working directories in strict dependency order.
   */
  destroyInstance(params: DestroyInstanceParams): Promise<DestroyInstanceResult>

  /** Lists running session instances whose lifetime has expired. */
  listExpiredSessions(nowMs?: number): Promise<string[]>

  /** Sweeps backend-owned orphaned resources (e.g. leaked managed networks). */
  recoverOrphans(ctx: RecoverOrphansContext): Promise<RecoverOrphansResult>
}
