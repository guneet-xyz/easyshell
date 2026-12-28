// ==========================================
// Firecracker KVM MicroVM implementation of `RuntimeBackend` (`linux-systemd`).
//
// Zero Docker daemon dependency during `checkHealth()` or VM execution when
// running on a Firecracker-only runner host. All guest communication flows
// strictly over Firecracker's host `v.sock` AF_VSOCK Unix socket via
// `VmAgentClient` (`docs/protocol/vm-agent.md`).
// ==========================================

import fs from "node:fs"
import path from "node:path"

import { createLogger } from "@easyshell/logger"
import {
  LiveVerifyResultSchema,
  type LiveVerifyResult,
  type ProblemRuntime,
} from "@easyshell/problems/schema"

import { isSafeVerifyCommand } from "../../docker/cli"
import { describeError } from "../../services/error-details"
import type { HomeSnapshotResult } from "../../services/home-snapshot"
import {
  estimateRuntimeMemoryMb,
  getHostMemoryStats,
  INSUFFICIENT_MEMORY_MESSAGE,
  releaseWarmupMemory,
  tryReserveMemory,
} from "../../services/host-memory"
import { parseLiveVerifyOutput } from "../../services/live-verify"
import { sidecarSocketDir } from "../../services/sidecar-verify"
import {
  VERIFY_EXEC_ENV,
  type HardenedVerifyOutcome,
} from "../../services/verify-hardening"
import type {
  AttachPtyParams,
  DestroyInstanceParams,
  DestroyInstanceResult,
  ExecParams,
  ExecResult,
  ExecSessionCommandParams,
  HealthCheckOptions,
  InstanceInspectResult,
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
  VerifyLiveParams,
  WorkingDirKind,
} from "../types"
import {
  resolveBootTimeoutMsForRuntime,
  resolveFirecrackerConfig,
  resolveRootfsSizeMbForRuntime,
  type FirecrackerConfig,
} from "./config"
import { FirecrackerImageCache } from "./image-cache"
import {
  FirecrackerJailer,
  isSafeJailerId,
  type VmInstanceMetadata,
} from "./jailer"
import {
  FirecrackerSnapshotCache,
  SnapshotUnavailableError,
} from "./snapshot-cache"
import {
  VmAgentClient,
  VmAgentRpcError,
  VmAgentTimeoutError,
  type VmAgentExecRequest,
  type VmAgentExecResult,
  type VmAgentPtyRequest,
  type VmAgentSnapshotOptions,
  type VmAgentSnapshotResponse,
  type VmAgentVerifyOptions,
} from "./vm-agent-client"

const log = createLogger("runner:firecracker-backend")

export const FIRECRACKER_SUPPORTED_RUNTIMES: readonly ProblemRuntime[] = [
  "linux-systemd",
  "k8s-cluster",
] as const

const MIN_VM_MEMORY_MIB = 128
const DEFAULT_VERIFY_FAIL_MESSAGE =
  "Verification failed: guest verifier did not return a valid LiveVerifyResult payload."

export interface HealthFs {
  accessSync(filePath: string, mode: number): void
  statSync(filePath: string): {
    isFile(): boolean
    isDirectory(): boolean
    size: number
  }
  existsSync(filePath: string): boolean
}

export interface VmAgentClientLike {
  exec(
    req: VmAgentExecRequest,
    stdin?: string | Buffer,
  ): Promise<VmAgentExecResult>
  verify(
    verifyScript: string,
    opts?: VmAgentVerifyOptions,
  ): Promise<VmAgentExecResult>
  snapshot(opts?: VmAgentSnapshotOptions): Promise<VmAgentSnapshotResponse>
  attachPty(req?: VmAgentPtyRequest): Promise<PtyAttachment>
}

export interface FirecrackerBackendOptions extends Partial<FirecrackerConfig> {
  imageCache?: FirecrackerImageCache
  jailer?: FirecrackerJailer
  snapshotCache?: FirecrackerSnapshotCache
  healthFs?: HealthFs
  createVmAgentClient?: (meta: VmInstanceMetadata) => VmAgentClientLike
}

function parseNumericUserSpec(user?: string): { uid?: number; gid?: number } {
  if (!user) return {}
  const trimmed = user.trim()
  const match = /^(\d+)(?::(\d+))?$/.exec(trimmed)
  if (!match) return {}
  const uid = Number.parseInt(match[1]!, 10)
  const gid = match[2] !== undefined ? Number.parseInt(match[2], 10) : undefined
  return {
    ...(Number.isSafeInteger(uid) ? { uid } : {}),
    ...(gid !== undefined && Number.isSafeInteger(gid) ? { gid } : {}),
  }
}

function resolveWorkingDirPath(
  workingDir: string,
  owner: string,
  kind: WorkingDirKind,
): string {
  switch (kind) {
    case "submission":
      return path.join(workingDir, "submissions", owner)
    case "session":
      return path.join(workingDir, "sessions", owner)
    case "sidecar":
      return sidecarSocketDir(workingDir, owner)
  }
}

function buildFailClosedVerifyResult(message: string): LiveVerifyResult {
  return {
    passed: false,
    score: 0,
    max_score: 1,
    checks: [
      {
        name: "Verification",
        passed: false,
        message,
      },
    ],
  }
}

/**
 * Checks whether `stdout` contains a valid `LiveVerifyResultSchema` JSON
 * payload (either as the full trimmed output or as a trailing JSON line,
 * matching `parseLiveVerifyOutput` semantics) without allowing exit-code-0
 * garbage output to pass.
 */
function hasValidLiveVerifyJson(stdout: string): boolean {
  const trimmed = stdout.trim()
  if (!trimmed) return false

  const tryValidate = (candidate: string): boolean => {
    try {
      const parsed: unknown = JSON.parse(candidate)
      return LiveVerifyResultSchema.safeParse(parsed).success
    } catch {
      return false
    }
  }

  if (tryValidate(trimmed)) return true

  const lines = trimmed.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]?.trim() ?? ""
    if (!line.startsWith("{")) continue
    if (tryValidate(line)) return true
  }
  return false
}

function parseSnapshotJson(raw: string): Record<string, string> {
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("snapshot payload must be a JSON object")
  }
  const out: Record<string, string> = {}
  for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof val !== "string") {
      throw new Error(`snapshot entry "${key}" must be a string`)
    }
    Object.defineProperty(out, key, {
      value: val,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return out
}

function atCapacityResult(message: string): StartInstanceResult {
  return {
    stdout: "",
    stderr: message,
    exitCode: 1,
    atCapacity: true,
    hasTrustedShell: false,
  }
}

function findNearestExistingDir(
  targetPath: string,
  hfs: HealthFs,
): string | null {
  let current = path.resolve(targetPath)
  while (true) {
    if (hfs.existsSync(current)) return current
    const parent = path.dirname(current)
    if (parent === current) return null
    current = parent
  }
}

export class FirecrackerBackend implements RuntimeBackend {
  readonly name = "firecracker"
  readonly supportedRuntimes: readonly ProblemRuntime[] =
    FIRECRACKER_SUPPORTED_RUNTIMES

  readonly config: FirecrackerConfig
  private readonly imageCache: FirecrackerImageCache
  private readonly jailer: FirecrackerJailer
  private readonly snapshotCache: FirecrackerSnapshotCache
  private readonly healthFs: HealthFs
  private readonly createVmAgentClient: (
    meta: VmInstanceMetadata,
  ) => VmAgentClientLike

  constructor(opts: FirecrackerBackendOptions = {}) {
    this.config = resolveFirecrackerConfig(opts)
    this.imageCache =
      opts.imageCache ??
      new FirecrackerImageCache({
        poolDir: this.config.poolDir,
        agentDiskPath: this.config.agentDiskPath,
        dockerRegistry: this.config.dockerRegistry,
        reflinkMode: this.config.reflinkMode,
        rootfsSizeMb: this.config.rootfsSizeMb,
        vsockPort: this.config.vsockPort,
      })
    this.jailer =
      opts.jailer ?? new FirecrackerJailer(this.config, this.imageCache)
    this.healthFs = opts.healthFs ?? fs
    this.createVmAgentClient =
      opts.createVmAgentClient ??
      ((meta) =>
        new VmAgentClient({
          kind: "vsock",
          socketPath: meta.vsockPath,
          port: meta.vsockPort,
        }))
    this.snapshotCache =
      opts.snapshotCache ??
      new FirecrackerSnapshotCache(this.config, this.jailer, {
        snapshotsDir: this.config.snapshotDir,
        maxEntries: this.config.snapshotMaxEntries,
        maxConcurrentBuilds: this.config.snapshotMaxConcurrentBuilds,
        createExecClient: this.createVmAgentClient,
      })
  }

  async init(): Promise<void> {
    this.jailer.ensureDirectories()
    if (this.config.snapshotEnabled) {
      this.snapshotCache.ensureDirectories()
    }
    this.imageCache.ensureAgentDisk()
  }

  /**
   * Verifies Firecracker KVM host prerequisites without touching Docker:
   * `/dev/kvm`, `firecracker` & `jailer` executables, `vmlinux` kernel,
   * `agent.ext4`, and writable pool directory.
   *
   * Note: Firecracker implements userspace hybrid vsock over Unix sockets
   * (`uds_path`) and does NOT require `/dev/vhost-vsock` on the host.
   */
  async checkHealth(_opts?: HealthCheckOptions): Promise<void> {
    const problems: string[] = []
    const hfs = this.healthFs

    const checkAccess = (
      targetPath: string,
      mode: number,
      label: string,
    ): void => {
      try {
        hfs.accessSync(targetPath, mode)
      } catch {
        problems.push(`${label} ("${targetPath}") is missing or inaccessible`)
      }
    }

    checkAccess("/dev/kvm", fs.constants.R_OK | fs.constants.W_OK, "/dev/kvm")
    checkAccess(
      this.config.firecrackerBin,
      fs.constants.X_OK,
      "firecracker binary",
    )
    checkAccess(this.config.jailerBin, fs.constants.X_OK, "jailer binary")

    try {
      const kernelStat = hfs.statSync(this.config.kernelPath)
      if (!kernelStat.isFile() || kernelStat.size <= 0) {
        problems.push(
          `kernel image ("${this.config.kernelPath}") is not a non-empty regular file`,
        )
      } else {
        hfs.accessSync(this.config.kernelPath, fs.constants.R_OK)
      }
    } catch {
      problems.push(
        `kernel image ("${this.config.kernelPath}") is missing or unreadable`,
      )
    }

    try {
      const agentStat = hfs.statSync(this.config.agentDiskPath)
      if (!agentStat.isFile() || agentStat.size <= 0) {
        problems.push(
          `agent.ext4 ("${this.config.agentDiskPath}") is not a non-empty regular file`,
        )
      } else {
        hfs.accessSync(this.config.agentDiskPath, fs.constants.R_OK)
      }
    } catch {
      problems.push(
        `agent.ext4 ("${this.config.agentDiskPath}") is missing or unreadable`,
      )
    }

    const poolProbe = findNearestExistingDir(this.config.poolDir, hfs)
    if (!poolProbe) {
      problems.push(
        `pool directory ("${this.config.poolDir}") has no existing parent directory`,
      )
    } else {
      try {
        const poolStat = hfs.statSync(poolProbe)
        if (!poolStat.isDirectory()) {
          problems.push(`pool path ("${poolProbe}") is not a directory`)
        } else {
          hfs.accessSync(poolProbe, fs.constants.W_OK)
        }
      } catch {
        problems.push(
          `pool directory ("${this.config.poolDir}") is not writable`,
        )
      }
    }

    if (problems.length > 0) {
      throw new Error(
        `Firecracker host health check failed: ${problems.join("; ")}`,
      )
    }
  }

  async prepareImage(image: string, opts?: PrepareImageOptions): Promise<void> {
    const rootfsSizeMb = resolveRootfsSizeMbForRuntime(
      this.config,
      opts?.runtime,
      opts?.rootfsSizeMb,
    )
    const needsSizeArg =
      opts?.runtime !== undefined || opts?.rootfsSizeMb !== undefined
    await this.imageCache.prepareImage(
      image,
      needsSizeArg ? { ...opts, rootfsSizeMb } : opts,
    )
  }

  async startInstance(
    params: StartInstanceParams,
  ): Promise<StartInstanceResult> {
    const reservationKey = params.memoryReservationKey ?? params.instanceName
    let started = false
    try {
      const runtime = params.runtime ?? "linux-systemd"
      const rootfsSizeMb = resolveRootfsSizeMbForRuntime(
        this.config,
        runtime,
        params.limits.rootfsSizeMb,
      )
      const prepared =
        this.imageCache.getPreparedImageForRef(params.image, rootfsSizeMb) ??
        (await this.imageCache.prepareImage(params.image, {
          runtime,
          rootfsSizeMb,
        }))

      const vcpus = Math.max(
        1,
        Math.ceil(
          params.limits.cpus > 0
            ? params.limits.cpus
            : this.config.defaultVcpus,
        ),
      )
      const memMib = Math.max(
        MIN_VM_MEMORY_MIB,
        Math.round(
          params.limits.memoryMb > 0
            ? params.limits.memoryMb
            : this.config.defaultMemMib,
        ),
      )

      const bootTimeoutMs = resolveBootTimeoutMsForRuntime(
        this.config,
        runtime,
        params.timeoutMs,
      )
      const cpusQuota =
        params.limits.cpus > 0 ? params.limits.cpus : this.config.defaultVcpus
      const hasExtraDisks =
        params.limits.extraDisks !== undefined &&
        params.limits.extraDisks.length > 0
      const useSnapshot =
        this.config.snapshotEnabled &&
        this.config.snapshotRuntimes.includes(runtime) &&
        !hasExtraDisks

      // Admission may have charged this workload at its warm-restore estimate,
      // and that short reservation may have expired during an image pull or
      // snapshot build. Re-check the real cost right before each VM start.
      const reserveForStart = (snapshotEnabled: boolean): boolean => {
        const requiredMb = estimateRuntimeMemoryMb(runtime, memMib, {
          snapshotEnabled,
        })
        if (
          tryReserveMemory(reservationKey, requiredMb, Number.POSITIVE_INFINITY)
        ) {
          return true
        }
        const hostMemory = getHostMemoryStats()
        log.warn(
          {
            instance_name: params.instanceName,
            runtime,
            required_mb: requiredMb,
            ...(hostMemory ? { host_memory: hostMemory } : {}),
          },
          "firecracker.start-instance.insufficient-memory",
        )
        return false
      }

      let meta: VmInstanceMetadata | undefined
      if (useSnapshot) {
        try {
          const snapshot = await this.snapshotCache.ensureSnapshot({
            image: params.image,
            imageDigest: prepared.digest,
            baseExt4Path: prepared.ext4Path,
            runtime,
            vcpus,
            memMib,
            rootfsSizeMb,
            bootTimeoutMs,
            // Leave room for the restore (or cold boot) that still follows.
            ...(params.mode === "session" &&
            params.startDeadlineAtMs !== undefined
              ? {
                  waitTimeoutMs: Math.max(
                    0,
                    params.startDeadlineAtMs - Date.now() - bootTimeoutMs,
                  ),
                }
              : {}),
          })
          if (!reserveForStart(true)) {
            return atCapacityResult(INSUFFICIENT_MEMORY_MESSAGE)
          }
          meta = await this.jailer.restoreVm({
            id: params.instanceName,
            mode: params.mode,
            runtime,
            image: params.image,
            snapshot,
            cpusQuota,
            ...(params.mode === "session"
              ? { expiresAtMs: params.expiresAtMs }
              : {}),
            bootTimeoutMs,
          })
        } catch (snapshotErr: unknown) {
          // A build refused for memory may still fit as a (smaller) cold boot;
          // the other reasons mean "retry later".
          if (
            snapshotErr instanceof SnapshotUnavailableError &&
            snapshotErr.reason !== "insufficient_memory"
          ) {
            log.warn(
              {
                instance_name: params.instanceName,
                runtime,
                image: params.image,
                reason: snapshotErr.reason,
              },
              "firecracker.snapshot.unavailable",
            )
            return atCapacityResult(snapshotErr.message)
          }
          log.warn(
            {
              instance_name: params.instanceName,
              runtime,
              image: params.image,
              error:
                snapshotErr instanceof Error
                  ? snapshotErr.message
                  : String(snapshotErr),
            },
            "firecracker.snapshot.fallback-cold-boot",
          )
        }
      }

      if (!meta) {
        if (!reserveForStart(false)) {
          return atCapacityResult(INSUFFICIENT_MEMORY_MESSAGE)
        }
        meta = await this.jailer.launchVm({
          id: params.instanceName,
          mode: params.mode,
          runtime,
          image: params.image,
          baseExt4Path: prepared.ext4Path,
          vcpus,
          cpusQuota,
          memMib,
          ...(params.limits.extraDisks !== undefined
            ? { extraDisks: params.limits.extraDisks }
            : {}),
          ...(params.mode === "session"
            ? { expiresAtMs: params.expiresAtMs }
            : {}),
          bootTimeoutMs,
        })
      }

      if (params.mode === "submission") {
        // Stage host learner script into guest `/input.sh` (0444) over vsock
        // so the standard submission pipeline (`sh /input.sh`) works with zero
        // host filesystem bind mounts.
        const inputContent = fs.readFileSync(params.inputPath)
        const client = this.createVmAgentClient(meta)
        const stageRes = await client.exec(
          {
            command: "/bin/sh",
            args: ["-c", "cat > /input.sh && chmod 0444 /input.sh"],
            cwd: "/",
            timeoutMs: 10_000,
            closeStdin: false,
          },
          inputContent,
        )
        if (stageRes.exitCode !== 0 || stageRes.timedOut) {
          await this.jailer.destroyVm(params.instanceName)
          return {
            stdout: "",
            stderr: `failed to stage /input.sh inside microVM (exit ${stageRes.exitCode}): ${stageRes.stderr}`,
            exitCode: 1,
            hasTrustedShell: false,
          }
        }
      }

      // The VM is up: keep the reservation only while its pages fault in.
      tryReserveMemory(reservationKey, 0)
      started = true
      return {
        stdout: "",
        stderr: "",
        exitCode: 0,
        // Hypervisor-enforced read-only `/dev/vdb` (`agent.ext4`) always
        // supplies the static trusted BusyBox verifier shell.
        hasTrustedShell: true,
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      log.warn(
        { instance_name: params.instanceName, error: message },
        "firecracker.start-instance.failed",
      )
      return {
        stdout: "",
        stderr: message,
        exitCode: 1,
        hasTrustedShell: false,
      }
    } finally {
      if (!started) {
        releaseWarmupMemory(reservationKey)
      }
    }
  }

  async inspectInstance(instanceName: string): Promise<InstanceInspectResult> {
    return this.jailer.inspectVm(instanceName)
  }

  async isOomKilled(instanceName: string): Promise<boolean> {
    return this.jailer.isVmOomKilled(instanceName)
  }

  async exec(params: ExecParams): Promise<ExecResult> {
    const meta = this.requireRunningVm(params.instanceName)
    if (params.command.length === 0 || !params.command[0]) {
      throw new Error("exec requires a non-empty command")
    }

    const { uid, gid } = parseNumericUserSpec(params.user)
    const client = this.createVmAgentClient(meta)

    try {
      const res = await client.exec(
        {
          command: params.command[0],
          args: params.command.slice(1),
          ...(params.workdir !== undefined ? { cwd: params.workdir } : {}),
          ...(params.env !== undefined ? { env: params.env } : {}),
          ...(uid !== undefined ? { uid } : {}),
          ...(gid !== undefined ? { gid } : {}),
          ...(params.timeoutMs !== undefined
            ? { timeoutMs: params.timeoutMs }
            : {}),
          ...(params.maxOutputBytes !== undefined
            ? { maxOutputBytes: params.maxOutputBytes }
            : {}),
          closeStdin: params.stdin === undefined,
        },
        params.stdin,
      )
      return {
        stdout: res.stdout,
        stderr: res.stderr,
        exitCode: res.exitCode,
        ...(res.timedOut ? { timedOut: true } : {}),
        ...(res.truncated ? { outputTooLarge: true } : {}),
      }
    } catch (err: unknown) {
      if (err instanceof VmAgentTimeoutError) {
        return {
          stdout: "",
          stderr: err.message,
          exitCode: -1,
          timedOut: true,
        }
      }
      throw err
    }
  }

  async execSessionCommand(
    params: ExecSessionCommandParams,
  ): Promise<SessionExecResult> {
    const meta = this.jailer.getVmMetadata(params.instanceName)
    const inspect = this.jailer.inspectVm(params.instanceName)
    if (!meta || !inspect.running) {
      return {
        status: "error",
        type: "session_not_running",
        message: "microVM session is not running",
      }
    }

    const client = this.createVmAgentClient(meta)
    try {
      const res = await client.exec({
        command: "/bin/sh",
        args: ["-c", params.command],
        cwd: "/home",
        timeoutMs: params.timeoutMs,
        closeStdin: true,
      })
      if (res.timedOut) {
        return {
          status: "error",
          type: "took_too_long",
          message: "command timed out",
        }
      }
      return {
        status: "success",
        stdout: res.stdout,
        stderr: res.stderr,
      }
    } catch (err: unknown) {
      if (err instanceof VmAgentTimeoutError) {
        return {
          status: "error",
          type: "took_too_long",
          message: "command timed out",
        }
      }
      const code = (err as NodeJS.ErrnoException).code
      if (code === "ENOENT" || code === "ECONNREFUSED") {
        return {
          status: "error",
          type: "session_not_running",
          message: err instanceof Error ? err.message : String(err),
        }
      }
      return {
        status: "error",
        type: "session_error",
        message: err instanceof Error ? err.message : String(err),
      }
    }
  }

  async attachPty(params: AttachPtyParams): Promise<PtyAttachment | null> {
    const meta = this.jailer.getVmMetadata(params.instanceName)
    const inspect = this.jailer.inspectVm(params.instanceName)
    if (!meta || !inspect.running) {
      return null
    }
    const client = this.createVmAgentClient(meta)
    try {
      return await client.attachPty({ cwd: "/home" })
    } catch (err: unknown) {
      log.warn(
        { instance_name: params.instanceName, ...describeError(err) },
        "firecracker.attach-pty.failed",
      )
      return null
    }
  }

  async snapshotHome(
    instanceName: string,
    opts?: SnapshotHomeOptions,
  ): Promise<HomeSnapshotResult> {
    const meta = this.jailer.getVmMetadata(instanceName)
    if (!meta) {
      return {
        status: "error",
        message: `microVM "${instanceName}" not found`,
        details: { error_type: "vm_not_found" },
      }
    }
    const client = this.createVmAgentClient(meta)
    try {
      const resp = await client.snapshot({
        path: "/home",
        ...(opts?.maxBytes !== undefined ? { maxBytes: opts.maxBytes } : {}),
        ...(opts?.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      })
      const fsMap = parseSnapshotJson(resp.snapshot)
      return { status: "ok", fs: fsMap }
    } catch (err: unknown) {
      if (
        err instanceof VmAgentRpcError &&
        err.errorCode === "snapshot_too_large"
      ) {
        return { status: "too_large" }
      }
      if (err instanceof VmAgentTimeoutError) {
        return { status: "timeout" }
      }
      return {
        status: "error",
        message: err instanceof Error ? err.message : String(err),
        details: describeError(err),
      }
    }
  }

  /**
   * Streams `verify_script` strictly over `vm-agent` `verify` RPC stdin frames
   * (zero guest disk writes), validates stdout against `LiveVerifyResultSchema`
   * + `parseLiveVerifyOutput`, and fails closed on RPC, timeout, truncation,
   * or JSON parse/schema errors.
   */
  async verifyLive(params: VerifyLiveParams): Promise<HardenedVerifyOutcome> {
    const meta = this.jailer.getVmMetadata(params.instanceName)
    if (!meta) {
      const error = `microVM "${params.instanceName}" is not running`
      return {
        status: "integrity_error",
        error,
        result: buildFailClosedVerifyResult(error),
      }
    }

    const client = this.createVmAgentClient(meta)

    let res: VmAgentExecResult
    try {
      if (params.kind === "script") {
        res = await client.verify(params.verifyScript, {
          cwd: "/home",
          timeoutMs: params.timeoutMs,
          ...(params.maxOutputBytes !== undefined
            ? { maxOutputBytes: params.maxOutputBytes }
            : {}),
        })
      } else {
        if (!isSafeVerifyCommand(params.verifyCommand)) {
          const error = `invalid verify command "${params.verifyCommand}"`
          return {
            status: "integrity_error",
            error,
            result: buildFailClosedVerifyResult(error),
          }
        }
        res = await client.exec({
          command: params.verifyCommand,
          cwd: "/home",
          env: [...VERIFY_EXEC_ENV],
          timeoutMs: params.timeoutMs,
          ...(params.maxOutputBytes !== undefined
            ? { maxOutputBytes: params.maxOutputBytes }
            : {}),
          closeStdin: true,
        })
      }
    } catch (err: unknown) {
      if (err instanceof VmAgentTimeoutError) {
        return {
          status: "exec_result",
          execResult: {
            stdout: "",
            stderr: err.message,
            exitCode: -1,
            timedOut: true,
          },
        }
      }
      const error = err instanceof Error ? err.message : String(err)
      log.warn(
        { instance_name: params.instanceName, ...describeError(err) },
        "firecracker.verify.rpc-failed",
      )
      return {
        status: "integrity_error",
        error,
        result: buildFailClosedVerifyResult(`Verification failed: ${error}`),
      }
    }

    if (res.timedOut || res.truncated) {
      return {
        status: "exec_result",
        execResult: {
          stdout: res.stdout,
          stderr: res.stderr,
          exitCode: res.exitCode,
          ...(res.timedOut ? { timedOut: true } : {}),
          ...(res.truncated ? { outputTooLarge: true } : {}),
        },
      }
    }

    if (!hasValidLiveVerifyJson(res.stdout)) {
      const error =
        "verifier output did not contain a valid LiveVerifyResult JSON payload"
      log.warn(
        {
          instance_name: params.instanceName,
          exit_code: res.exitCode,
          stdout_length: res.stdout.length,
          stderr_length: res.stderr.length,
        },
        "firecracker.verify.invalid-json",
      )
      return {
        status: "integrity_error",
        error,
        result: buildFailClosedVerifyResult(DEFAULT_VERIFY_FAIL_MESSAGE),
      }
    }

    // Confirm parseLiveVerifyOutput yields a schema-validated LiveVerifyResult.
    const validated = LiveVerifyResultSchema.safeParse(
      parseLiveVerifyOutput({
        stdout: res.stdout,
        stderr: res.stderr,
        exitCode: res.exitCode,
      }),
    )
    if (!validated.success) {
      const error = "LiveVerifyResult validation failed"
      return {
        status: "integrity_error",
        error,
        result: buildFailClosedVerifyResult(DEFAULT_VERIFY_FAIL_MESSAGE),
      }
    }

    return {
      status: "exec_result",
      execResult: {
        stdout: res.stdout,
        stderr: res.stderr,
        exitCode: res.exitCode,
      },
    }
  }

  async killInstance(instanceName: string): Promise<KillInstanceResult> {
    return this.jailer.killVm(instanceName)
  }

  async destroyInstance(
    params: DestroyInstanceParams,
  ): Promise<DestroyInstanceResult> {
    const bestEffort = params.bestEffort ?? true

    if (params.instanceName) {
      if (bestEffort) {
        if (isSafeJailerId(params.instanceName)) {
          try {
            await this.jailer.destroyVm(params.instanceName)
          } catch {
            // Best-effort; retryable cleanup queue sweeps failures.
          }
        }
      } else {
        await this.jailer.destroyVm(params.instanceName)
      }
    }

    const dirOwner = params.workingDirOwner ?? params.instanceName
    if (
      dirOwner &&
      params.cleanupDirs &&
      params.cleanupDirs.length > 0 &&
      isSafeJailerId(dirOwner)
    ) {
      for (const kind of params.cleanupDirs) {
        const dirPath = resolveWorkingDirPath(
          this.config.workingDir,
          dirOwner,
          kind,
        )
        if (bestEffort) {
          try {
            if (fs.existsSync(dirPath)) {
              fs.rmSync(dirPath, { recursive: true, force: true })
            }
          } catch {
            // Best-effort directory cleanup.
          }
        } else if (fs.existsSync(dirPath)) {
          fs.rmSync(dirPath, { recursive: true, force: true })
        }
      }
    }

    return { networkRemoved: true }
  }

  async listExpiredSessions(nowMs?: number): Promise<string[]> {
    return this.jailer.listExpiredSessions(nowMs)
  }

  async recoverOrphans(
    ctx: RecoverOrphansContext,
  ): Promise<RecoverOrphansResult> {
    await this.jailer.reapOrphans((vmId) => {
      if (this.snapshotCache.isActiveBuilderVm(vmId)) {
        return true
      }
      const rows = ctx.db
        .prepare(
          `SELECT job_id, status FROM accepted_job WHERE container_name = ?`,
        )
        .all(vmId) as Array<{ job_id: string; status: string }>

      return rows.some(
        (job) =>
          ctx.isJobInFlight(job.job_id) ||
          job.status === "accepted" ||
          job.status === "starting" ||
          job.status === "running",
      )
    })

    return { removedNetworks: 0 }
  }

  private requireRunningVm(instanceName: string): VmInstanceMetadata {
    const meta = this.jailer.getVmMetadata(instanceName)
    if (!meta) {
      throw new Error(`Firecracker microVM "${instanceName}" not found`)
    }
    return meta
  }
}
