import { once } from "node:events"
import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

import { createLogger } from "@easyshell/logger"
import type { ProblemRuntime } from "@easyshell/problems/schema"

import {
  dockerExec,
  dockerHasReadOnlyMount,
  dockerInspect,
  dockerIsOomKilled,
  dockerKill,
  dockerNetworkCreateInternal,
  dockerNetworkListManaged,
  dockerNetworkRm,
  dockerPing,
  dockerRm,
  dockerRun,
  ensureImageAvailable,
  listExpiredSessions as listExpiredDockerSessions,
  MANAGED_LABEL,
  OWNER_LABEL,
  SESSION_EXPIRES_LABEL,
} from "../docker/cli"
import { env } from "../env"
import {
  snapshotContainerHome,
  type HomeSnapshotResult,
} from "../services/home-snapshot"
import { waitForSidecarReady } from "../services/sidecar-lifecycle"
import {
  SIDECAR_ADMIN_MOUNT_PATH,
  sidecarAdminSocketPath,
  sidecarSocketDir,
  verifyViaAdminSocket,
  type SidecarVerifyOutcome,
} from "../services/sidecar-verify"
import {
  prepareTrustedShellDir,
  runHardenedVerifyCommand,
  runHardenedVerifyScript,
  TRUSTED_SHELL_MOUNT_DIR,
  type HardenedVerifyOutcome,
} from "../services/verify-hardening"
import {
  PtyReplacedError,
  type AttachPtyParams,
  type DestroyInstanceParams,
  type DestroyInstanceResult,
  type ExecParams,
  type ExecResult,
  type ExecSessionCommandParams,
  type HealthCheckOptions,
  type InstanceInspectResult,
  type KillInstanceResult,
  type PrepareImageOptions,
  type PtyAttachment,
  type RecoverOrphansContext,
  type RecoverOrphansResult,
  type RuntimeBackend,
  type SessionExecResult,
  type SnapshotHomeOptions,
  type StartInstanceParams,
  type StartInstanceResult,
  type StartSidecarParams,
  type StartSidecarResult,
  type VerifyLiveParams,
  type VerifySidecarParams,
  type WorkingDirKind,
} from "./types"

const log = createLogger("runner:docker-backend")

/** Upper bound for one exec response from a session daemon over `main.sock`. */
const MAX_EXEC_RESPONSE_BYTES = 1024 * 1024
/** How long an attach waits for a starting container to accept PTY connections. */
const PTY_READY_TIMEOUT_MS = 10_000
const PTY_READY_POLL_MS = 50
/** Pause between checks that a container with a waiting attach still runs. */
const PTY_CONTAINER_CHECK_INTERVAL_MS = 1_000
// Linux O_PATH (not exported by node:fs); same value on x86_64 and arm64.
const O_PATH = 0o10000000
/** Safe single-path-segment instance/container name regex (mirrors docker/cli.ts). */
const SAFE_INSTANCE_NAME = /^[a-z0-9][a-z0-9_.-]{0,127}$/

function isSafeInstanceName(name: string): boolean {
  return SAFE_INSTANCE_NAME.test(name)
}

export const DOCKER_SUPPORTED_RUNTIMES: readonly ProblemRuntime[] = [
  "alpine-shell",
  "linux-container",
] as const

export interface DockerBackendOptions {
  /** Override `env.WORKING_DIR` (primarily for isolated tests). */
  workingDir?: string
}

/**
 * Opens a Unix domain socket without following symlinks (`O_PATH | O_NOFOLLOW`)
 * and verifies that the target inode is actually a socket. The caller connects
 * via `/proc/self/fd/${fd}` so a TOCTOU swap cannot redirect the runner.
 */
function openUnixSocketNoFollow(socketPath: string): number | null {
  let fd: number
  try {
    fd = fs.openSync(socketPath, O_PATH | fs.constants.O_NOFOLLOW)
  } catch {
    return null
  }
  try {
    if (!fs.fstatSync(fd).isSocket()) {
      fs.closeSync(fd)
      return null
    }
    return fd
  } catch {
    try {
      fs.closeSync(fd)
    } catch {
      // Ignore close error on failed fstat.
    }
    return null
  }
}

/**
 * Connects to a container's PTY socket, or returns `null` while the socket is
 * missing or bound but not listening yet. A refused connection never reaches
 * the PTY server, so retrying cannot replace another client.
 */
async function connectPtySocket(
  socketPath: string,
): Promise<net.Socket | null> {
  const fd = openUnixSocketNoFollow(socketPath)
  if (fd === null) return null
  const conn = net.createConnection({ path: `/proc/self/fd/${fd}` })
  try {
    await once(conn, "connect")
    return conn
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ECONNREFUSED") return null
    throw err
  } finally {
    fs.closeSync(fd)
  }
}

function execViaSessionSocket(
  socketPath: string,
  command: string,
  timeoutMs: number,
): Promise<SessionExecResult> {
  return new Promise<SessionExecResult>((resolve) => {
    const fd = openUnixSocketNoFollow(socketPath)
    if (fd === null) {
      resolve({
        status: "error",
        type: "session_not_running",
        message: "session socket unavailable",
      })
      return
    }
    let settled = false
    // Absolute deadline: an idle timeout alone lets a daemon replaced by user
    // code hold the request open by trickling bytes.
    let deadline: NodeJS.Timeout | undefined
    const settle = (result: SessionExecResult): void => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      fs.closeSync(fd)
      resolve(result)
    }

    const req = http.request(
      { socketPath: `/proc/self/fd/${fd}`, path: "/", method: "POST" },
      (res) => {
        const chunks: Buffer[] = []
        let received = 0
        res.on("data", (chunk: Buffer) => {
          received += chunk.length
          if (received > MAX_EXEC_RESPONSE_BYTES) {
            req.destroy()
            settle({
              status: "error",
              type: "session_error",
              message: "session response too large",
            })
            return
          }
          chunks.push(chunk)
        })
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8")
          if (res.statusCode === 423) {
            settle({
              status: "error",
              type: "container_locked",
              message: "session is locked",
            })
            return
          }
          if (res.statusCode !== 200) {
            settle({
              status: "error",
              type: "session_error",
              message:
                body || `container error (status ${res.statusCode ?? "?"})`,
            })
            return
          }
          try {
            const parsed = JSON.parse(body) as {
              stdout?: unknown
              stderr?: unknown
            }
            const stdout =
              typeof parsed.stdout === "string" ? parsed.stdout : ""
            const stderr =
              typeof parsed.stderr === "string" ? parsed.stderr : ""
            settle({ status: "success", stdout, stderr })
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err)
            settle({
              status: "error",
              type: "session_error",
              message: `failed to parse response: ${msg}`,
            })
          }
        })
        res.on("error", (err) => {
          settle({
            status: "error",
            type: "session_error",
            message: `response stream error: ${err.message}`,
          })
        })
      },
    )

    deadline = setTimeout(() => {
      req.destroy()
      settle({
        status: "error",
        type: "took_too_long",
        message: "command timed out",
      })
    }, timeoutMs)

    req.on("error", (err) => {
      // ENOENT / ECONNREFUSED — the socket file isn't there or the
      // entrypoint daemon hasn't bound it yet. Either way the session is
      // not reachable.
      settle({
        status: "error",
        type: "session_not_running",
        message: err.message,
      })
    })

    req.write(command)
    req.end()
  })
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

/**
 * Docker container implementation of `RuntimeBackend` supporting
 * `alpine-shell` and `linux-container` labs.
 *
 * Delegates directly to `docker/cli.ts`, `services/home-snapshot.ts`,
 * `services/verify-hardening.ts`, `services/sidecar-lifecycle.ts`, and
 * `services/sidecar-verify.ts`, preserving all hardening invariants
 * (`#311`, `#584`, `#585`, `#598`, `#601`).
 */
export class DockerBackend implements RuntimeBackend {
  readonly name = "docker"
  readonly supportedRuntimes: readonly ProblemRuntime[] =
    DOCKER_SUPPORTED_RUNTIMES

  private readonly workingDirOverride?: string
  /** The one attach per container that is still connecting to its PTY. */
  private readonly ptyWaits = new Map<
    string,
    { replaced: AbortController; connecting: Promise<net.Socket | null> }
  >()
  /** Container checks that are running or happened within the last interval. */
  private readonly ptyContainerChecks = new Map<string, { stopped: boolean }>()

  constructor(opts: DockerBackendOptions = {}) {
    this.workingDirOverride = opts.workingDir
  }

  private getWorkingDir(): string {
    return this.workingDirOverride ?? env.WORKING_DIR
  }

  async init(): Promise<void> {
    await prepareTrustedShellDir(this.getWorkingDir())
  }

  async checkHealth(opts?: HealthCheckOptions): Promise<void> {
    const result = await dockerPing(opts?.timeoutMs)
    if (!result.ok) {
      throw new Error(result.error ?? "docker daemon unreachable")
    }
  }

  async prepareImage(image: string, opts?: PrepareImageOptions): Promise<void> {
    if (opts) {
      await ensureImageAvailable(image, opts)
    } else {
      await ensureImageAvailable(image)
    }
  }

  async startSidecar(params: StartSidecarParams): Promise<StartSidecarResult> {
    const workingDir = this.getWorkingDir()
    const sidecarDir = sidecarSocketDir(workingDir, params.ownerInstanceName)
    let networkCreated = false
    let sidecarAttempted = false

    if (params.isCancelled?.()) {
      return { status: "cancelled", networkCreated, sidecarAttempted }
    }

    const netRes = await dockerNetworkCreateInternal(
      params.networkName,
      params.ownerInstanceName,
    )
    if (!netRes.ok) {
      return {
        status: "error",
        stage: "network",
        message: netRes.error ?? "unknown error",
        networkCreated,
        sidecarAttempted,
      }
    }
    networkCreated = true

    fs.mkdirSync(sidecarDir, { recursive: true })
    // Runner-only sidecar socket dir — NEVER mounted into the learner container.
    fs.chmodSync(sidecarDir, 0o777)

    sidecarAttempted = true
    let sidecarStart: Awaited<ReturnType<typeof dockerRun>>
    try {
      sidecarStart = await dockerRun({
        containerName: params.sidecarName,
        image: params.spec.image,
        mode: "sidecar",
        passEntrypointMode: false,
        autoRemove: false,
        detach: true,
        managedNetwork: params.networkName,
        networkAlias: params.spec.alias,
        memoryMb: params.spec.memoryMb,
        cpus: params.spec.cpus,
        pidsLimit: params.spec.pidsLimit,
        readOnly: params.spec.readOnly,
        extraVolumes: [`${sidecarDir}:${SIDECAR_ADMIN_MOUNT_PATH}`],
        labels: {
          [MANAGED_LABEL]: "true",
          [OWNER_LABEL]: params.ownerInstanceName,
        },
        ...(params.timeoutMs !== undefined
          ? { timeoutMs: params.timeoutMs }
          : {}),
        pull: false,
      })
    } catch (err: unknown) {
      return {
        status: "error",
        stage: "run",
        message: err instanceof Error ? err.message : String(err),
        networkCreated,
        sidecarAttempted,
      }
    }

    if (params.isCancelled?.()) {
      return { status: "cancelled", networkCreated, sidecarAttempted }
    }

    if (sidecarStart.exitCode !== 0) {
      return {
        status: "error",
        stage: "run",
        message: sidecarStart.stderr,
        exitCode: sidecarStart.exitCode,
        stderr: sidecarStart.stderr,
        networkCreated,
        sidecarAttempted,
      }
    }

    try {
      await waitForSidecarReady({
        containerName: params.ownerInstanceName,
        sidecarName: params.sidecarName,
        workingDir,
        verifyViaAdminSock: params.spec.verifyViaAdminSock,
      })
    } catch (err: unknown) {
      return {
        status: "error",
        stage: "ready",
        message: err instanceof Error ? err.message : String(err),
        networkCreated,
        sidecarAttempted,
      }
    }

    return { status: "ready", networkCreated, sidecarAttempted }
  }

  async verifySidecar(
    params: VerifySidecarParams,
  ): Promise<SidecarVerifyOutcome> {
    const socketPath = sidecarAdminSocketPath(
      this.getWorkingDir(),
      params.instanceName,
    )
    return verifyViaAdminSocket(
      socketPath,
      params.timeoutMs !== undefined
        ? { timeoutMs: params.timeoutMs }
        : undefined,
    )
  }

  async startInstance(
    params: StartInstanceParams,
  ): Promise<StartInstanceResult> {
    const trustedShellMount = await prepareTrustedShellDir(this.getWorkingDir())

    if (params.mode === "submission") {
      const extraVolumes = [`${params.inputPath}:/input.sh:ro`]
      if (trustedShellMount) {
        extraVolumes.push(trustedShellMount.volumeMount)
      }
      const result = await dockerRun({
        containerName: params.instanceName,
        image: params.image,
        mode: "submission",
        entrypointMode: "hold",
        detach: true,
        autoRemove: false,
        memoryMb: params.limits.memoryMb,
        cpus: params.limits.cpus,
        ...(params.managedNetwork
          ? { managedNetwork: params.managedNetwork }
          : { networkMode: params.limits.networkMode }),
        labels: params.runtime
          ? { "easyshell.runtime": params.runtime }
          : undefined,
        extraVolumes,
        ...(params.timeoutMs !== undefined
          ? { timeoutMs: params.timeoutMs }
          : {}),
        pull: false,
      })
      return {
        ...result,
        hasTrustedShell: trustedShellMount !== null,
      }
    }

    const extraVolumes = [`${params.sessionDir}:/tmp/easyshell`]
    if (trustedShellMount) {
      extraVolumes.push(trustedShellMount.volumeMount)
    }
    const result = await dockerRun({
      containerName: params.instanceName,
      image: params.image,
      mode: "session",
      memoryMb: params.limits.memoryMb,
      cpus: params.limits.cpus,
      ...(params.managedNetwork
        ? { managedNetwork: params.managedNetwork }
        : { networkMode: params.limits.networkMode }),
      extraVolumes,
      detach: true,
      labels: {
        [SESSION_EXPIRES_LABEL]: String(Math.floor(params.expiresAtMs / 1000)),
        ...(params.runtime ? { "easyshell.runtime": params.runtime } : {}),
      },
      ...(params.timeoutMs !== undefined
        ? { timeoutMs: params.timeoutMs }
        : {}),
      pull: false,
    })
    return {
      ...result,
      hasTrustedShell: trustedShellMount !== null,
    }
  }

  async exec(params: ExecParams): Promise<ExecResult> {
    return dockerExec({
      containerName: params.instanceName,
      command: params.command,
      ...(params.workdir !== undefined ? { workdir: params.workdir } : {}),
      ...(params.user !== undefined ? { user: params.user } : {}),
      ...(params.env !== undefined ? { env: params.env } : {}),
      ...(params.stdin !== undefined ? { stdin: params.stdin } : {}),
      ...(params.timeoutMs !== undefined
        ? { timeoutMs: params.timeoutMs }
        : {}),
      ...(params.maxOutputBytes !== undefined
        ? { maxOutputBytes: params.maxOutputBytes }
        : {}),
    })
  }

  async execSessionCommand(
    params: ExecSessionCommandParams,
  ): Promise<SessionExecResult> {
    const socketPath =
      params.sessionSocketPath ??
      path.join(
        this.getWorkingDir(),
        "sessions",
        params.instanceName,
        "main.sock",
      )
    return execViaSessionSocket(socketPath, params.command, params.timeoutMs)
  }

  async attachPty(params: AttachPtyParams): Promise<PtyAttachment | null> {
    const ptySocketPath = params.sessionSocketPath
      ? path.join(path.dirname(params.sessionSocketPath), "pty.sock")
      : path.join(
          this.getWorkingDir(),
          "sessions",
          params.instanceName,
          "pty.sock",
        )
    const stream = await this.waitForPtySocket(ptySocketPath, params)
    if (stream === null) return null

    let closed = false
    // Prevent uncaught 'error' events before a caller attaches its own listener
    // or after close() tears down the stream. While active, genuine runtime
    // errors still propagate to bridgePtyStreams.
    const onStreamErrorGuard = (): void => {}
    stream.on("error", onStreamErrorGuard)

    return {
      stream,
      writeInput(data: string): boolean {
        if (closed || stream.destroyed) return false
        return stream.write(`${JSON.stringify({ type: "input", data })}\n`)
      },
      resize(cols: number, rows: number): boolean {
        if (closed || stream.destroyed) return false
        return stream.write(
          `${JSON.stringify({
            type: "resize",
            cols: Math.trunc(cols),
            rows: Math.trunc(rows),
          })}\n`,
        )
      },
      close(): void {
        if (closed) return
        closed = true
        if (stream.listenerCount("error") === 0) {
          stream.on("error", onStreamErrorGuard)
        }
        if (!stream.destroyed) {
          stream.destroy()
        }
      },
    }
  }

  /**
   * `docker run -d` returns before the entrypoint has run the lab's boot
   * scripts and bound pty.sock, so an attach right after create has to wait.
   *
   * The PTY server gives the terminal to its newest client, so a newer attach
   * also takes over from one that is still waiting. It starts only once the
   * older one has let go, otherwise the older one could connect last and win.
   */
  private async waitForPtySocket(
    socketPath: string,
    { instanceName, signal }: AttachPtyParams,
  ): Promise<net.Socket | null> {
    const older = this.ptyWaits.get(instanceName)
    older?.replaced.abort()

    const replaced = new AbortController()
    const stop = signal
      ? AbortSignal.any([signal, replaced.signal])
      : replaced.signal
    const connecting = (async () => {
      await older?.connecting.catch(() => {})
      return this.pollPtySocket(socketPath, instanceName, stop)
    })()
    const wait = { replaced, connecting }
    this.ptyWaits.set(instanceName, wait)

    try {
      const conn = await connecting
      if (conn === null && replaced.signal.aborted) throw new PtyReplacedError()
      return conn
    } finally {
      if (this.ptyWaits.get(instanceName) === wait) {
        this.ptyWaits.delete(instanceName)
      }
    }
  }

  private async pollPtySocket(
    socketPath: string,
    instanceName: string,
    stop: AbortSignal,
  ): Promise<net.Socket | null> {
    const deadline = Date.now() + PTY_READY_TIMEOUT_MS
    while (!stop.aborted) {
      const conn = await connectPtySocket(socketPath)
      if (conn !== null) {
        if (!stop.aborted) return conn
        conn.destroy()
        return null
      }
      if (Date.now() >= deadline || this.hasContainerStopped(instanceName)) {
        return null
      }
      await sleep(PTY_READY_POLL_MS, undefined, { signal: stop }).catch(
        () => {},
      )
    }
    return null
  }

  /**
   * Reports the last known answer without waiting for Docker. Each check starts
   * a `docker` process, so its result is kept for the whole interval, even if
   * the attach that asked is gone: reconnecting cannot cause more checks.
   */
  private hasContainerStopped(instanceName: string): boolean {
    const known = this.ptyContainerChecks.get(instanceName)
    if (known) return known.stopped

    const check = { stopped: false }
    this.ptyContainerChecks.set(instanceName, check)
    void dockerInspect(instanceName)
      .then(
        ({ running }) => {
          check.stopped = !running
        },
        (err: unknown) => {
          // Docker did not answer, which says nothing about the container.
          log.warn(
            {
              container_name: instanceName,
              error: err instanceof Error ? err.message : String(err),
            },
            "docker.pty-container-check-failed",
          )
        },
      )
      .then(() => {
        setTimeout(
          () => this.ptyContainerChecks.delete(instanceName),
          PTY_CONTAINER_CHECK_INTERVAL_MS,
        ).unref()
      })
    return false
  }

  async inspectInstance(instanceName: string): Promise<InstanceInspectResult> {
    return dockerInspect(instanceName)
  }

  async isOomKilled(instanceName: string): Promise<boolean> {
    return dockerIsOomKilled(instanceName)
  }

  async snapshotHome(
    instanceName: string,
    opts?: SnapshotHomeOptions,
  ): Promise<HomeSnapshotResult> {
    return snapshotContainerHome(instanceName, opts)
  }

  async verifyLive(params: VerifyLiveParams): Promise<HardenedVerifyOutcome> {
    if (params.kind === "script") {
      const useTrustedShell =
        params.useTrustedShell ??
        (await dockerHasReadOnlyMount(
          params.instanceName,
          TRUSTED_SHELL_MOUNT_DIR,
        ))
      return runHardenedVerifyScript({
        containerName: params.instanceName,
        verifyScript: params.verifyScript,
        timeoutMs: params.timeoutMs,
        ...(params.maxOutputBytes !== undefined
          ? { maxOutputBytes: params.maxOutputBytes }
          : {}),
        useTrustedShell,
      })
    }

    return runHardenedVerifyCommand({
      containerName: params.instanceName,
      verifyCommand: params.verifyCommand,
      timeoutMs: params.timeoutMs,
      ...(params.maxOutputBytes !== undefined
        ? { maxOutputBytes: params.maxOutputBytes }
        : {}),
    })
  }

  async killInstance(instanceName: string): Promise<KillInstanceResult> {
    return dockerKill(instanceName)
  }

  async destroyInstance(
    params: DestroyInstanceParams,
  ): Promise<DestroyInstanceResult> {
    const bestEffort = params.bestEffort ?? true
    const workingDir = this.getWorkingDir()

    // Strict teardown order: remove learner + sidecar containers BEFORE
    // removing the managed `--internal` network and host working directories.
    if (params.instanceName) {
      if (bestEffort) {
        if (isSafeInstanceName(params.instanceName)) {
          try {
            await dockerRm(params.instanceName)
          } catch {
            // Best-effort; cleanup_pending handles retries.
          }
        }
      } else {
        await dockerRm(params.instanceName)
      }
    }

    if (params.sidecarName) {
      if (bestEffort) {
        if (isSafeInstanceName(params.sidecarName)) {
          try {
            await dockerRm(params.sidecarName)
          } catch {
            // Best-effort; cleanup_pending handles retries.
          }
        }
      } else {
        await dockerRm(params.sidecarName)
      }
    }

    let networkRemoved = true
    let networkError: string | undefined
    if (params.networkName) {
      if (bestEffort) {
        try {
          const res = await dockerNetworkRm(params.networkName)
          networkRemoved = res.ok
          if (!res.ok) {
            networkError = res.error
          }
        } catch (err: unknown) {
          networkRemoved = false
          networkError = err instanceof Error ? err.message : String(err)
        }
      } else {
        const res = await dockerNetworkRm(params.networkName)
        if (!res.ok) {
          throw new Error(
            `failed to remove managed network ${params.networkName}: ${res.error ?? "unknown error"}`,
          )
        }
      }
    }

    const dirOwner = params.workingDirOwner ?? params.instanceName
    if (
      dirOwner &&
      params.cleanupDirs &&
      params.cleanupDirs.length > 0 &&
      isSafeInstanceName(dirOwner)
    ) {
      for (const kind of params.cleanupDirs) {
        const dirPath = resolveWorkingDirPath(workingDir, dirOwner, kind)
        if (bestEffort) {
          try {
            if (fs.existsSync(dirPath)) {
              fs.rmSync(dirPath, { recursive: true, force: true })
            }
          } catch {
            // Best-effort; cleanup_pending retries directory GC.
          }
        } else if (fs.existsSync(dirPath)) {
          fs.rmSync(dirPath, { recursive: true, force: true })
        }
      }
    }

    return {
      networkRemoved,
      ...(networkError !== undefined ? { networkError } : {}),
    }
  }

  async listExpiredSessions(nowMs?: number): Promise<string[]> {
    return listExpiredDockerSessions(nowMs)
  }

  async recoverOrphans(
    ctx: RecoverOrphansContext,
  ): Promise<RecoverOrphansResult> {
    let networks
    try {
      networks = await dockerNetworkListManaged()
    } catch (err: unknown) {
      log.warn(
        { error: err instanceof Error ? err.message : String(err) },
        "runner.recovery.network-sweep-list-failed",
      )
      return { removedNetworks: 0 }
    }

    let removedNetworks = 0
    for (const netInfo of networks) {
      if (netInfo.containerCount > 0) continue

      const owningJobs = ctx.db
        .prepare(
          `SELECT job_id, status FROM accepted_job
            WHERE network_name = ? OR (? IS NOT NULL AND container_name = ?)`,
        )
        .all(
          netInfo.name,
          netInfo.owner ?? null,
          netInfo.owner ?? null,
        ) as Array<{
        job_id: string
        status: string
      }>

      const isActivelyOwned = owningJobs.some(
        (job) =>
          ctx.isJobInFlight(job.job_id) ||
          job.status === "accepted" ||
          job.status === "starting" ||
          job.status === "running",
      )
      if (isActivelyOwned) continue

      const res = await dockerNetworkRm(netInfo.name)
      if (res.ok) {
        removedNetworks++
        log.info(
          { network_name: netInfo.name, owner: netInfo.owner },
          "runner.recovery.orphan-network-removed",
        )
      }
    }

    return { removedNetworks }
  }
}
