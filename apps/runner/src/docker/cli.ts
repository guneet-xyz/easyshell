// ==========================================
// Docker CLI adapter.
//
// Typed wrapper around `child_process.execFile` that runs the Docker CLI
// using argv arrays — never `sh -c "..."` interpolation. This eliminates
// shell-injection vectors that exist in the original Go session-manager
// handlers (see apps/session-manager/handlers/{create,kill,is-running,
// run-submission}/*.go), which build a shell string with fmt.Sprintf and
// hand it to `exec.Command("sh", "-c", cmd)`.
//
// Image-name expansion & pull policy:
//   - if env.DOCKER_REGISTRY is set: `{DOCKER_REGISTRY}/{image}`, where
//     `{image}` already names its project (`easyshell-problems/...`).
//     Images are ensured via `ensureImageAvailable` (best-effort `docker pull`
//     with local-cache fallback and snappy 15s cached / 120s cold timeouts),
//     and `docker run` always gets `--pull=never` so it never makes a
//     redundant failing registry call.
//   - otherwise: `{image}` as-is, no pull policy (local-dev behavior).
//
// Every command is logged at debug level on entry. Non-zero exits are
// logged at warn level with stdout / stderr / exit_code attached.
// ==========================================

import { execFile } from "node:child_process"
import { promisify } from "node:util"

import { createLogger } from "@easyshell/logger"

import { env } from "../env"
import { describeError } from "../services/error-details"

const execFileAsync = promisify(execFile)
const log = createLogger("runner:docker")

/** Container names: also used as a single path element under WORKING_DIR. */
const SAFE_CONTAINER_NAME = /^[a-z0-9][a-z0-9_.-]{0,127}$/
/** Image references, optionally with registry host/port, tag or digest. */
const SAFE_IMAGE = /^[a-z0-9][a-z0-9._/:@-]{0,254}$/
/** Absolute path to an in-container verifier executable (no shell metachars or traversal). */
const SAFE_VERIFY_COMMAND = /^\/[a-zA-Z0-9._/@-]{1,255}$/
/** Valid `docker exec -u` user/uid[:group/gid] specification. */
const SAFE_DOCKER_USER = /^[a-z0-9_.-]+(?::[a-z0-9_.-]+)?$/i
/** Valid `docker exec -e` KEY=VALUE environment entry (no NUL bytes). */
const SAFE_DOCKER_ENV = /^[A-Za-z_][A-Za-z0-9_]*=[^\0]*$/
/** Runner-managed per-session/per-job internal Docker bridge network prefix. */
export const MANAGED_NETWORK_PREFIX = "easyshell-net-"
const SAFE_MANAGED_NETWORK_NAME = /^easyshell-net-[a-z0-9][a-z0-9_-]{0,63}$/
/** RFC 1123 lowercase DNS label for `--network-alias` (never "localhost"). */
const SAFE_NETWORK_ALIAS = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function isSafeContainerName(name: string): boolean {
  return SAFE_CONTAINER_NAME.test(name)
}

export function isSafeImage(image: string): boolean {
  return SAFE_IMAGE.test(image) && !image.includes("..")
}

export function isSafeVerifyCommand(command: string): boolean {
  return SAFE_VERIFY_COMMAND.test(command) && !command.includes("..")
}

export function isSafeManagedNetworkName(name: string): boolean {
  return SAFE_MANAGED_NETWORK_NAME.test(name)
}

export function isSafeNetworkAlias(alias: string): boolean {
  return SAFE_NETWORK_ALIAS.test(alias) && alias !== "localhost"
}

/** Largest file a user container may write. */
const MAX_FILE_SIZE_BYTES = 16 * 1024 * 1024
/** Largest output read back from the docker CLI (what the container prints). */
const MAX_CLI_OUTPUT_BYTES = 1024 * 1024
/** Default timeout for short Docker network control commands. */
const NETWORK_CLI_TIMEOUT_MS = 15_000
/** Default timeout for `docker image inspect` local-cache probes. */
const IMAGE_INSPECT_TIMEOUT_MS = 5_000
/** Default pull timeout when the image is NOT cached locally (cold pull). */
export const DEFAULT_COLD_PULL_TIMEOUT_MS = 120_000
/** Default pull timeout when the image IS cached locally (fast failover). */
export const DEFAULT_CACHED_PULL_TIMEOUT_MS = 15_000

/** Label on every session container: unix seconds after which it is reaped. */
export const SESSION_EXPIRES_LABEL = "easyshell.session-expires"
/** Label marking runner-owned Docker resources (sidecars and internal networks). */
export const MANAGED_LABEL = "easyshell.managed"
/** Label tying a sidecar or internal network back to its learner container. */
export const OWNER_LABEL = "easyshell.owner"

export interface DockerRunResult {
  stdout: string
  stderr: string
  exitCode: number
  /** The run exceeded `timeoutMs` and its container was removed. */
  timedOut?: boolean
  /** The container printed more than the output limit and was removed. */
  outputTooLarge?: boolean
  /** The container was killed by the OOM killer (`State.OOMKilled` or exit 137). */
  oomKilled?: boolean
}

/**
 * Expands an image name (`project/image`) to the full registry-prefixed name.
 * If DOCKER_REGISTRY is set: `{DOCKER_REGISTRY}/{image}`.
 * Otherwise: `{image}` as-is.
 */
export function expandImageName(image: string): string {
  if (env.DOCKER_REGISTRY) {
    return `${env.DOCKER_REGISTRY}/${image}`
  }
  return image
}

export interface EnsureImageOptions {
  coldPullTimeoutMs?: number
  cachedPullTimeoutMs?: number
}

export interface EnsureImageResult {
  source: "pulled" | "cache" | "local"
}

/**
 * Checks whether an image is present in the local Docker image cache via
 * `docker image inspect --format {{.Id}} <image>` (argv-only, bounded timeout).
 * Returns `true` iff exit code is 0 and trimmed stdout is non-empty.
 */
export async function dockerImageExists(
  image: string,
  timeoutMs = IMAGE_INSPECT_TIMEOUT_MS,
): Promise<boolean> {
  const fullImage = expandImageName(image)
  if (!isSafeImage(fullImage)) {
    return false
  }
  log.debug({ image: fullImage }, "docker.image.inspect")
  try {
    const { stdout } = await execFileAsync(
      "docker",
      ["image", "inspect", "--format", "{{.Id}}", fullImage],
      {
        timeout: timeoutMs,
        maxBuffer: 64 * 1024,
        killSignal: "SIGKILL",
      },
    )
    return stdout.trim().length > 0
  } catch {
    return false
  }
}

/**
 * Ensures an image is available locally before `docker run`:
 * - When `DOCKER_REGISTRY` is unset: skips pull and returns `{ source: "local" }`.
 * - When `DOCKER_REGISTRY` is set:
 *   1. Probes local cache with `dockerImageExists(image)`.
 *   2. Attempts `dockerPull` with a snappy `cachedPullTimeoutMs` (default 15s)
 *      when cached so a hung/unreachable registry fails over quickly, or
 *      `coldPullTimeoutMs` (default 120s) when uncached.
 *   3. Returns `{ source: "pulled" }` on pull success.
 *   4. On pull failure with a locally cached image, logs a structured warning
 *      (`runner.docker.pull-fallback-to-cache`) and returns `{ source: "cache" }`.
 *   5. On pull failure without a local cache, throws the pull error cleanly.
 */
export async function ensureImageAvailable(
  image: string,
  opts?: EnsureImageOptions,
): Promise<EnsureImageResult> {
  if (!env.DOCKER_REGISTRY) {
    return { source: "local" }
  }
  const fullImage = expandImageName(image)
  if (!isSafeImage(fullImage)) {
    throw new Error("invalid image name")
  }
  const cached = await dockerImageExists(image)
  const timeoutMs = cached
    ? (opts?.cachedPullTimeoutMs ?? DEFAULT_CACHED_PULL_TIMEOUT_MS)
    : (opts?.coldPullTimeoutMs ?? DEFAULT_COLD_PULL_TIMEOUT_MS)
  const pulled = await dockerPull(image, { timeoutMs })
  if (pulled.ok) {
    return { source: "pulled" }
  }
  const error = pulled.error ?? "image pull failed"
  if (cached) {
    log.warn(
      { image: fullImage, error, timeout_ms: timeoutMs },
      "runner.docker.pull-fallback-to-cache",
    )
    return { source: "cache" }
  }
  throw new Error(error)
}

export interface DockerRunArgs {
  containerName: string
  image: string
  mode: "session" | "submission" | "sidecar"
  /** Override the entrypoint `-mode` argument (defaults to `mode`). */
  entrypointMode?: "session" | "submission" | "hold" | "pty"
  /**
   * Whether to append `["-mode", entrypointMode]` after the image name.
   * Defaults to `true` for learner containers using `/entrypoint`.
   * Set to `false` for sidecar containers which define their own entrypoint.
   */
  passEntrypointMode?: boolean
  /** Pass `--rm` to `docker run` (default: true). */
  autoRemove?: boolean
  /** Validated memory limit in MiB (preferred over legacy `memory`). */
  memoryMb?: number
  /** Legacy Docker memory string (e.g. "64m"), used only when `memoryMb` is omitted. */
  memory?: string
  /** Validated CPU quota (number or numeric string, e.g. 0.5 or "0.1"). */
  cpus?: number | string
  /** Validated `--pids-limit` integer in `[8, 256]`. Defaults to 256. */
  pidsLimit?: number
  /** Mount the container root filesystem read-only (`--read-only`). */
  readOnly?: boolean
  /** Validated Docker network mode ("none" or "bridge"). Defaults to "none". */
  networkMode?: "none" | "bridge"
  /**
   * Runner-managed `--internal` bridge network (`easyshell-net-*`).
   * Takes precedence over `networkMode` when set and is strictly validated
   * against `isSafeManagedNetworkName`.
   */
  managedNetwork?: string
  /** Optional internal DNS alias on `managedNetwork` (`--network-alias <alias>`). */
  networkAlias?: string
  extraVolumes?: string[]
  extraEnv?: string[]
  detach?: boolean
  /** Extra `--label key=value` pairs. */
  labels?: Record<string, string>
  /** Kill and remove the container if `docker run` takes longer than this. */
  timeoutMs?: number
  /**
   * Pull the image as part of the run when a registry is configured
   * (default). Callers that pulled beforehand pass false.
   */
  pull?: boolean
}

const SAFE_MEMORY_FLAG = /^\d+[kmg]$/i
const DEFAULT_PIDS_LIMIT = 256
const MIN_PIDS_LIMIT = 8
const MAX_PIDS_LIMIT = 256

/**
 * Runs a Docker container and waits for completion.
 * Uses execFile with an argv array — no shell interpolation.
 *
 * Returns a result even on non-zero exit (caller decides what to do).
 * On spawn failure or non-zero exit, logs at warn level.
 */
export async function dockerRun(args: DockerRunArgs): Promise<DockerRunResult> {
  const {
    containerName,
    image,
    mode,
    entrypointMode = mode === "sidecar" ? "session" : mode,
    passEntrypointMode = true,
    autoRemove = true,
    memoryMb,
    memory = "64m",
    cpus = "0.1",
    pidsLimit = DEFAULT_PIDS_LIMIT,
    readOnly = false,
    networkMode = "none",
    managedNetwork,
    networkAlias,
    extraVolumes = [],
    extraEnv = [],
    detach = false,
    labels = {},
    timeoutMs,
    pull = true,
  } = args

  const fullImage = expandImageName(image)
  if (!isSafeContainerName(containerName) || !isSafeImage(fullImage)) {
    log.warn({ container_name: containerName, image }, "docker.run.refused")
    return {
      stdout: "",
      stderr: "invalid container or image name",
      exitCode: 1,
    }
  }

  let effectiveNetwork: string
  if (managedNetwork !== undefined) {
    if (!isSafeManagedNetworkName(managedNetwork)) {
      log.warn(
        { container_name: containerName, managed_network: managedNetwork },
        "docker.run.refused",
      )
      return {
        stdout: "",
        stderr: "invalid managed network name",
        exitCode: 1,
      }
    }
    if (networkAlias !== undefined && !isSafeNetworkAlias(networkAlias)) {
      log.warn(
        { container_name: containerName, network_alias: networkAlias },
        "docker.run.refused",
      )
      return {
        stdout: "",
        stderr: "invalid network alias",
        exitCode: 1,
      }
    }
    effectiveNetwork = managedNetwork
  } else {
    if (networkAlias !== undefined) {
      log.warn(
        { container_name: containerName, network_alias: networkAlias },
        "docker.run.refused",
      )
      return {
        stdout: "",
        stderr: "networkAlias requires managedNetwork",
        exitCode: 1,
      }
    }
    if (networkMode !== "none" && networkMode !== "bridge") {
      log.warn(
        { container_name: containerName, network_mode: networkMode },
        "docker.run.refused",
      )
      return {
        stdout: "",
        stderr: "invalid network mode",
        exitCode: 1,
      }
    }
    if (networkMode === "bridge" && !env.RUNNER_ALLOW_BRIDGE_NETWORK) {
      log.warn(
        { container_name: containerName, network_mode: networkMode },
        "docker.run.bridge-refused",
      )
      return {
        stdout: "",
        stderr: "bridge network mode is not allowed on this runner",
        exitCode: 1,
      }
    }
    effectiveNetwork = networkMode
  }

  const memoryFlag =
    memoryMb !== undefined ? `${Math.round(memoryMb)}m` : memory
  const cpusNumber = typeof cpus === "number" ? cpus : Number(cpus)
  if (
    !SAFE_MEMORY_FLAG.test(memoryFlag) ||
    !Number.isFinite(cpusNumber) ||
    cpusNumber <= 0 ||
    !Number.isInteger(pidsLimit) ||
    pidsLimit < MIN_PIDS_LIMIT ||
    pidsLimit > MAX_PIDS_LIMIT
  ) {
    log.warn(
      {
        container_name: containerName,
        memory: memoryFlag,
        cpus,
        pids_limit: pidsLimit,
      },
      "docker.run.invalid-limits",
    )
    return {
      stdout: "",
      stderr: "invalid resource limits",
      exitCode: 1,
    }
  }
  const cpusFlag = String(cpusNumber)

  if (pull) {
    await ensureImageAvailable(image)
  }

  const argv: string[] = [
    "run",
    ...(autoRemove ? ["--rm"] : []),
    "--name",
    containerName,
    // User code is untrusted: default no network (problem daemons use loopback)
    // or a per-session `--internal` managed network (zero internet egress, zero
    // cross-session visibility), plus bounded process count on top of memory/CPU.
    "--network",
    effectiveNetwork,
    ...(networkAlias !== undefined ? ["--network-alias", networkAlias] : []),
    "--pids-limit",
    String(pidsLimit),
    ...(readOnly ? ["--read-only"] : []),
    // Bounds each file user code writes, including bind-mounted ones in the
    // shared work directory (bytes), and disables core dumps there.
    "--ulimit",
    `fsize=${MAX_FILE_SIZE_BYTES}`,
    "--ulimit",
    "core=0",
    "-m",
    memoryFlag,
    "--cpus",
    cpusFlag,
    "--label",
    `easyshell.mode=${mode}`,
    ...Object.entries(labels).flatMap(([k, v]) => ["--label", `${k}=${v}`]),
    ...(env.DOCKER_REGISTRY || !pull ? ["--pull=never"] : []),
    ...(detach ? ["-d"] : []),
    ...extraVolumes.flatMap((v) => ["-v", v]),
    ...extraEnv.flatMap((e) => ["--env", e]),
    fullImage,
    ...(passEntrypointMode ? ["-mode", entrypointMode] : []),
  ]

  log.debug(
    { container_name: containerName, image: fullImage, argv },
    "docker.run",
  )

  try {
    const { stdout, stderr } = await execFileAsync("docker", argv, {
      timeout: timeoutMs ?? 0,
      maxBuffer: MAX_CLI_OUTPUT_BYTES,
      // The CLI forwards SIGTERM to the container instead of exiting; the
      // container itself is removed below either way.
      killSignal: "SIGKILL",
    })
    return { stdout, stderr, exitCode: 0 }
  } catch (err: unknown) {
    const e = err as {
      stdout?: string
      stderr?: string
      code?: number | string
      message?: string
      killed?: boolean
      signal?: string
    }
    if (e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      await dockerRm(containerName)
      log.warn({ container_name: containerName }, "docker.run.output-too-large")
      return {
        stdout: "",
        stderr: "output too large",
        exitCode: 1,
        outputTooLarge: true,
      }
    }
    if (e.killed || e.signal) {
      // Timeout: the CLI was killed, but the container may still be running.
      await dockerRm(containerName)
      log.warn(
        { container_name: containerName, timeout_ms: timeoutMs },
        "docker.run.timeout",
      )
      return {
        stdout: e.stdout ?? "",
        stderr: "timed out",
        exitCode: 124,
        timedOut: true,
      }
    }
    const exitCode = typeof e.code === "number" ? e.code : 1
    log.warn(
      {
        container_name: containerName,
        stdout_length: e.stdout?.length,
        // Detached, this is only Docker's own error. Otherwise it is also
        // everything the container printed.
        ...(detach
          ? { stderr: e.stderr }
          : { stderr_length: e.stderr?.length }),
        exit_code: e.code,
      },
      "docker.run.failed",
    )
    return {
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "unknown error",
      exitCode,
      ...(exitCode === 137 ? { oomKilled: true } : {}),
    }
  }
}

/**
 * Pulls an image (registry-prefixed as for `docker run`) when a registry is
 * configured; a no-op otherwise.
 */
export async function dockerPull(
  image: string,
  timeoutMsOrOpts:
    number | { timeoutMs?: number } = DEFAULT_COLD_PULL_TIMEOUT_MS,
): Promise<{ ok: boolean; error?: string }> {
  if (!env.DOCKER_REGISTRY) return { ok: true }
  const fullImage = expandImageName(image)
  if (!isSafeImage(fullImage)) return { ok: false, error: "invalid image name" }
  const timeoutMs =
    typeof timeoutMsOrOpts === "number"
      ? timeoutMsOrOpts
      : (timeoutMsOrOpts.timeoutMs ?? DEFAULT_COLD_PULL_TIMEOUT_MS)
  try {
    await execFileAsync("docker", ["pull", "--quiet", fullImage], {
      timeout: timeoutMs,
      killSignal: "SIGKILL",
    })
    return { ok: true }
  } catch (err: unknown) {
    const e = err as {
      stderr?: string
      message?: string
      killed?: boolean
      signal?: string
    }
    const error =
      e.killed || e.signal
        ? `image pull timed out after ${timeoutMs}ms`
        : (e.stderr?.trim() || e.message || "image pull failed").slice(0, 500)
    log.warn(
      { image: fullImage, timeout_ms: timeoutMs, error },
      "docker.pull.failed",
    )
    return { ok: false, error }
  }
}

export interface DockerKillResult {
  ok: boolean
  error?: string
}

function execFileWithStdin(
  file: string,
  argv: string[],
  options: {
    timeout: number
    maxBuffer: number
    killSignal: NodeJS.Signals
    stdin: string
  },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      argv,
      {
        timeout: options.timeout,
        maxBuffer: options.maxBuffer,
        killSignal: options.killSignal,
      },
      (err, stdout, stderr) => {
        if (err) {
          const enriched = err as Error & { stdout?: string; stderr?: string }
          if (enriched.stdout === undefined) enriched.stdout = stdout
          if (enriched.stderr === undefined) enriched.stderr = stderr
          reject(enriched)
          return
        }
        resolve({ stdout, stderr })
      },
    )
    if (child?.stdin) {
      // Ignore EPIPE / broken pipe if `docker exec` exits before reading all of stdin.
      child.stdin.on("error", () => {})
      child.stdin.write(options.stdin)
      child.stdin.end()
    }
  })
}

/**
 * Runs a command inside a running container via `docker exec` (argv-only, no
 * shell interpolation). Never kills or removes the container on error/timeout.
 *
 * When `stdin` is provided, passes `-i` to `docker exec`, writes `stdin` to
 * the child process's stdin stream, and closes stdin cleanly.
 */
export async function dockerExec(args: {
  containerName: string
  command: string[]
  workdir?: string
  user?: string
  env?: string[]
  stdin?: string
  timeoutMs?: number
  maxOutputBytes?: number
}): Promise<DockerRunResult> {
  const {
    containerName,
    command,
    workdir,
    user,
    env: execEnv = [],
    stdin,
    timeoutMs = 15_000,
    maxOutputBytes = MAX_CLI_OUTPUT_BYTES,
  } = args
  if (
    !isSafeContainerName(containerName) ||
    command.length === 0 ||
    (workdir !== undefined && !isSafeVerifyCommand(workdir)) ||
    (user !== undefined && !SAFE_DOCKER_USER.test(user)) ||
    execEnv.some((entry) => !SAFE_DOCKER_ENV.test(entry))
  ) {
    log.warn({ container_name: containerName }, "docker.exec.refused")
    return {
      stdout: "",
      stderr: "invalid container name or command",
      exitCode: 1,
    }
  }

  const argv = [
    "exec",
    ...(stdin !== undefined ? ["-i"] : []),
    ...(user !== undefined ? ["-u", user] : []),
    ...(workdir !== undefined ? ["-w", workdir] : []),
    ...execEnv.flatMap((entry) => ["-e", entry]),
    containerName,
    ...command,
  ]
  log.debug(
    { container_name: containerName, argv, has_stdin: stdin !== undefined },
    "docker.exec",
  )

  try {
    const { stdout, stderr } =
      stdin !== undefined
        ? await execFileWithStdin("docker", argv, {
            timeout: timeoutMs,
            maxBuffer: maxOutputBytes,
            killSignal: "SIGKILL",
            stdin,
          })
        : await execFileAsync("docker", argv, {
            timeout: timeoutMs,
            maxBuffer: maxOutputBytes,
            killSignal: "SIGKILL",
          })
    return { stdout, stderr, exitCode: 0 }
  } catch (err: unknown) {
    const e = err as {
      stdout?: string
      stderr?: string
      code?: number | string
      message?: string
      killed?: boolean
      signal?: string
    }
    if (e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      log.warn(
        { container_name: containerName },
        "docker.exec.output-too-large",
      )
      return {
        stdout: "",
        stderr: "output too large",
        exitCode: 1,
        outputTooLarge: true,
      }
    }
    if (e.killed || e.signal) {
      log.warn(
        { container_name: containerName, timeout_ms: timeoutMs },
        "docker.exec.timeout",
      )
      return {
        stdout: e.stdout ?? "",
        stderr: "timed out",
        exitCode: 124,
        timedOut: true,
      }
    }
    return {
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "unknown error",
      exitCode: typeof e.code === "number" ? e.code : 1,
    }
  }
}

/**
 * Kills a running Docker container by name.
 * Matches apps/session-manager/handlers/kill/kill.go:33.
 */
export async function dockerKill(
  containerName: string,
): Promise<DockerKillResult> {
  log.debug({ container_name: containerName }, "docker.kill")
  if (!isSafeContainerName(containerName)) {
    return { ok: false, error: "invalid container name" }
  }
  try {
    await execFileAsync("docker", ["container", "kill", containerName])
    return { ok: true }
  } catch (err: unknown) {
    const e = err as { message?: string }
    log.warn(
      { container_name: containerName, error: e.message },
      "docker.kill.failed",
    )
    return { ok: false, error: e.message }
  }
}

export interface DockerInspectResult {
  exists: boolean
  running: boolean
}

/**
 * Inspects a Docker container to check if it exists and is running.
 * Returns `{ exists: true, running: true|false }` when the container is
 * present and `{ exists: false, running: false }` when not found.
 *
 * Uses `--format {{.State.Running}}` so we get a single boolean line back
 * instead of the full inspect JSON. The original Go handler at
 * apps/session-manager/handlers/is-running/is-running.go:39-45 only treats
 * "container missing" vs "container present" — this adapter also surfaces
 * the running flag so the caller can distinguish stopped containers.
 */
export async function dockerInspect(
  containerName: string,
): Promise<DockerInspectResult> {
  log.debug({ container_name: containerName }, "docker.inspect")
  if (!isSafeContainerName(containerName))
    return { exists: false, running: false }
  try {
    const { stdout } = await execFileAsync("docker", [
      "inspect",
      "--format",
      "{{.State.Running}}",
      containerName,
    ])
    const running = stdout.trim() === "true"
    return { exists: true, running }
  } catch (err: unknown) {
    const e = err as { stderr?: string; message?: string }
    const detail = e.stderr || e.message || String(err)
    if (/no such (object|container)/i.test(detail)) {
      return { exists: false, running: false }
    }
    // The engine is unreachable or failing: the container's state is
    // unknown. Callers must not treat it as gone (that would end live
    // sessions on a daemon blip).
    throw new Error(`docker inspect failed: ${detail.slice(0, 300)}`)
  }
}

export interface DockerDiffEntry {
  kind: "A" | "C" | "D"
  path: string
}

export type DockerDiffResult =
  { ok: true; entries: DockerDiffEntry[] } | { ok: false; error: string }

/** Maximum bytes read from `docker diff` output. */
const MAX_DOCKER_DIFF_BYTES = 4 * 1024 * 1024
/** Default timeout for `docker diff`. */
const DEFAULT_DOCKER_DIFF_TIMEOUT_MS = 10_000

/**
 * Inspects host-side overlayfs filesystem changes in a container via
 * `docker diff <container>` without executing anything inside the container.
 */
export async function dockerDiff(
  containerName: string,
  timeoutMs = DEFAULT_DOCKER_DIFF_TIMEOUT_MS,
): Promise<DockerDiffResult> {
  log.debug({ container_name: containerName }, "docker.diff")
  if (!isSafeContainerName(containerName)) {
    return { ok: false, error: "invalid container name" }
  }
  try {
    const { stdout } = await execFileAsync("docker", ["diff", containerName], {
      timeout: timeoutMs,
      maxBuffer: MAX_DOCKER_DIFF_BYTES,
      killSignal: "SIGKILL",
    })
    const entries: DockerDiffEntry[] = []
    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trimEnd()
      if (!line) continue
      const match = /^([ACD])\s+(.+)$/.exec(line)
      if (!match) continue
      entries.push({
        kind: match[1] as "A" | "C" | "D",
        path: match[2]!,
      })
    }
    return { ok: true, entries }
  } catch (err: unknown) {
    const e = err as {
      stderr?: string
      message?: string
      killed?: boolean
      signal?: string
      code?: string
    }
    const detail =
      e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
        ? "docker diff output exceeded maximum size"
        : e.killed || e.signal
          ? `docker diff timed out after ${timeoutMs}ms`
          : (e.stderr?.trim() || e.message || "docker diff failed").slice(
              0,
              500,
            )
    // Docker's error can name a file in the container.
    log.warn(
      { container_name: containerName, ...describeError(err) },
      "docker.diff.failed",
    )
    return { ok: false, error: detail }
  }
}

/**
 * Checks whether a container has a read-only mount at `destination` via
 * `docker inspect --format '{{json .Mounts}}'`. Returns `false` on missing
 * mount, writable mount, unsafe inputs, or inspect errors.
 */
export async function dockerHasReadOnlyMount(
  containerName: string,
  destination: string,
): Promise<boolean> {
  log.debug(
    { container_name: containerName, destination },
    "docker.inspect.mounts",
  )
  if (
    !isSafeContainerName(containerName) ||
    !isSafeVerifyCommand(destination)
  ) {
    return false
  }
  try {
    const { stdout } = await execFileAsync(
      "docker",
      ["inspect", "--format", "{{json .Mounts}}", containerName],
      {
        timeout: IMAGE_INSPECT_TIMEOUT_MS,
        maxBuffer: 256 * 1024,
        killSignal: "SIGKILL",
      },
    )
    const parsed: unknown = JSON.parse(stdout.trim() || "[]")
    if (!Array.isArray(parsed)) return false
    return parsed.some((mount) => {
      if (!mount || typeof mount !== "object") return false
      const m = mount as { Destination?: unknown; RW?: unknown }
      return m.Destination === destination && m.RW === false
    })
  } catch {
    return false
  }
}

/**
 * Checks whether Docker recorded `State.OOMKilled=true` on a container.
 * Returns `false` if the container is missing or cannot be inspected.
 */
export async function dockerIsOomKilled(
  containerName: string,
): Promise<boolean> {
  log.debug({ container_name: containerName }, "docker.inspect.oom")
  if (!isSafeContainerName(containerName)) return false
  try {
    const { stdout } = await execFileAsync("docker", [
      "inspect",
      "--format",
      "{{.State.OOMKilled}}",
      containerName,
    ])
    return stdout.trim() === "true"
  } catch {
    return false
  }
}

/**
 * Removes a Docker container (typically already stopped via --rm).
 * Idempotent: does not throw if the container is already gone.
 */
export async function dockerRm(containerName: string): Promise<void> {
  log.debug({ container_name: containerName }, "docker.rm")
  if (!isSafeContainerName(containerName)) return
  try {
    await execFileAsync("docker", ["rm", "-f", containerName])
  } catch {
    // Ignore — container may already be gone, which is the desired terminal state.
  }
}

/**
 * Probes Docker daemon reachability via `docker version --format {{.Server.Version}}`
 * (argv-only, no shell). Honors `DOCKER_HOST` from the process environment
 * automatically and requires a non-empty server version response.
 */
export async function dockerPing(
  timeoutMs = 3_000,
): Promise<{ ok: boolean; error?: string }> {
  log.debug({ timeout_ms: timeoutMs }, "docker.ping")
  try {
    const { stdout, stderr } = await execFileAsync(
      "docker",
      ["version", "--format", "{{.Server.Version}}"],
      {
        timeout: timeoutMs,
        maxBuffer: 64 * 1024,
        killSignal: "SIGKILL",
      },
    )
    if (!stdout.trim()) {
      return {
        ok: false,
        error:
          stderr.trim() || "docker daemon returned an empty server version",
      }
    }
    return { ok: true }
  } catch (err: unknown) {
    const e = err as {
      stderr?: string
      message?: string
      killed?: boolean
      signal?: string
    }
    const detail =
      e.killed || e.signal
        ? `docker version timed out after ${timeoutMs}ms`
        : (e.stderr?.trim() || e.message || "docker version failed").slice(
            0,
            500,
          )
    return { ok: false, error: detail }
  }
}

/**
 * Names of running session containers whose expiry label is in the past.
 * Containers without a parseable label are left alone.
 */
export async function listExpiredSessions(
  nowMs = Date.now(),
): Promise<string[]> {
  const { stdout } = await execFileAsync("docker", [
    "ps",
    "--filter",
    "label=easyshell.mode=session",
    "--format",
    `{{.Names}} {{.Label "${SESSION_EXPIRES_LABEL}"}}`,
  ])
  const expired: string[] = []
  for (const line of stdout.split("\n")) {
    const [name, expires] = line.trim().split(/\s+/)
    if (!name || !isSafeContainerName(name) || !expires) continue
    const at = Number(expires)
    if (Number.isFinite(at) && at * 1000 <= nowMs) expired.push(name)
  }
  return expired
}

export interface DockerNetworkResult {
  ok: boolean
  error?: string
}

export interface ManagedNetworkInfo {
  name: string
  owner?: string
  containerCount: number
}

/**
 * Creates a per-session / per-job isolated `--internal` Docker bridge network.
 * `--internal` guarantees zero internet egress while keeping zero cross-session
 * visibility between concurrent learners.
 */
export async function dockerNetworkCreateInternal(
  networkName: string,
  ownerContainerName: string,
): Promise<DockerNetworkResult> {
  if (
    !isSafeManagedNetworkName(networkName) ||
    !isSafeContainerName(ownerContainerName)
  ) {
    log.warn(
      { network_name: networkName, owner: ownerContainerName },
      "docker.network.create.refused",
    )
    return { ok: false, error: "invalid network or owner name" }
  }

  const argv = [
    "network",
    "create",
    "--driver",
    "bridge",
    "--internal",
    "--label",
    `${MANAGED_LABEL}=true`,
    "--label",
    `${OWNER_LABEL}=${ownerContainerName}`,
    networkName,
  ]
  log.debug(
    { network_name: networkName, owner: ownerContainerName, argv },
    "docker.network.create",
  )

  try {
    await execFileAsync("docker", argv, {
      timeout: NETWORK_CLI_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
      killSignal: "SIGKILL",
    })
    return { ok: true }
  } catch (err: unknown) {
    const e = err as { stderr?: string; message?: string; killed?: boolean }
    const error = e.killed
      ? "docker network create timed out"
      : (e.stderr?.trim() || e.message || "docker network create failed").slice(
          0,
          500,
        )
    log.warn(
      { network_name: networkName, owner: ownerContainerName, error },
      "docker.network.create.failed",
    )
    return { ok: false, error }
  }
}

/**
 * Removes a runner-managed internal Docker network.
 * Idempotent: returns `{ ok: true }` if the network is already removed.
 * Refuses any network name that does not match the managed `easyshell-net-*` prefix.
 */
export async function dockerNetworkRm(
  networkName: string,
): Promise<DockerNetworkResult> {
  if (!isSafeManagedNetworkName(networkName)) {
    log.warn({ network_name: networkName }, "docker.network.rm.refused")
    return { ok: false, error: "invalid managed network name" }
  }
  log.debug({ network_name: networkName }, "docker.network.rm")
  try {
    await execFileAsync("docker", ["network", "rm", networkName], {
      timeout: NETWORK_CLI_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
      killSignal: "SIGKILL",
    })
    return { ok: true }
  } catch (err: unknown) {
    const e = err as { stderr?: string; message?: string }
    const detail = e.stderr?.trim() || e.message || String(err)
    if (/no such network|not found/i.test(detail)) {
      return { ok: true }
    }
    log.warn(
      { network_name: networkName, error: detail.slice(0, 500) },
      "docker.network.rm.failed",
    )
    return { ok: false, error: detail.slice(0, 500) }
  }
}

/**
 * Lists all runner-managed Docker networks (`easyshell.managed=true`) matching
 * the `easyshell-net-*` namespace, along with their owner container label and
 * live attached container count so reconciliation can safely prune 0-container
 * leaked networks.
 */
export async function dockerNetworkListManaged(): Promise<
  ManagedNetworkInfo[]
> {
  log.debug("docker.network.list-managed")
  const { stdout } = await execFileAsync(
    "docker",
    [
      "network",
      "ls",
      "--filter",
      `label=${MANAGED_LABEL}=true`,
      "--format",
      "{{.Name}}",
    ],
    {
      timeout: NETWORK_CLI_TIMEOUT_MS,
      maxBuffer: MAX_CLI_OUTPUT_BYTES,
      killSignal: "SIGKILL",
    },
  )

  const names = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((name) => name.length > 0 && isSafeManagedNetworkName(name))

  if (names.length === 0) return []

  const { stdout: inspectStdout } = await execFileAsync(
    "docker",
    ["network", "inspect", "--format", "{{json .}}", ...names],
    {
      timeout: NETWORK_CLI_TIMEOUT_MS,
      maxBuffer: MAX_CLI_OUTPUT_BYTES,
      killSignal: "SIGKILL",
    },
  )

  const results: ManagedNetworkInfo[] = []
  for (const line of inspectStdout.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as {
        Name?: unknown
        Labels?: Record<string, string> | null
        Containers?: Record<string, unknown> | null
      }
      if (
        typeof parsed.Name !== "string" ||
        !isSafeManagedNetworkName(parsed.Name)
      ) {
        continue
      }
      const owner =
        parsed.Labels && typeof parsed.Labels[OWNER_LABEL] === "string"
          ? parsed.Labels[OWNER_LABEL]
          : undefined
      const containerCount =
        parsed.Containers && typeof parsed.Containers === "object"
          ? Object.keys(parsed.Containers).length
          : 0
      results.push({
        name: parsed.Name,
        ...(owner ? { owner } : {}),
        containerCount,
      })
    } catch {
      // Ignore malformed lines defensively.
    }
  }
  return results
}
