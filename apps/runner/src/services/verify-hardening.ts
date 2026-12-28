// ==========================================
// Verification hardening against container binary tampering (#601).
//
// In `linux-container` (LFCS / SRE) labs, learners legitimately run as uid 0
// inside a writable container rootfs. Without host-side hardening, a learner
// could overwrite `/bin/sh` or core system binaries to:
//   1. Forge a passing `LiveVerifyResult` JSON payload, and/or
//   2. Exfiltrate the hidden `verify_script` piped over stdin into `checks[0].message`.
//
// Defense-in-depth layers:
//   1. Top-level `:ro` bind mount (`/.easyshell-ro:ro`) containing a statically
//      linked host-owned BusyBox binary (`/.easyshell-ro/busybox`). Because
//      `/.easyshell-ro` is a direct child of `/` and Docker drops `CAP_SYS_ADMIN`,
//      even uid 0 inside the container cannot overwrite, unlink, rename, or
//      unmount it, and static linking makes it immune to `/lib` or `LD_PRELOAD`.
//   2. Pre-verify host-side `docker diff` integrity check: inspects overlayfs
//      changes without running anything inside the container and refuses to
//      pipe `verify_script` if any system binary, shared library, dynamic
//      linker config, or `/entrypoint` was modified (stopping both forgery
//      and hidden verifier exfiltration).
//   3. Clean `docker exec` environment (`PATH=/usr/sbin:/usr/bin:/sbin:/bin`,
//      excluding `/usr/local/bin` and `/usr/local/sbin`, and clearing `ENV`,
//      `BASH_ENV`, `LD_PRELOAD`, `LD_LIBRARY_PATH`, `CDPATH`).
//   4. Post-verify host-side `docker diff` integrity check: defeats TOCTOU
//      background-process races by discarding verifier output if any system
//      path was touched during verification (in overlayfs, copy-up entries
//      remain permanently visible in `docker diff` for the container's life).
// ==========================================

import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"

import { createLogger } from "@easyshell/logger"
import type { LiveVerifyResult } from "@easyshell/problems/schema"

import {
  dockerDiff,
  dockerExec,
  type DockerDiffEntry,
  type DockerRunResult,
} from "../docker/cli"
import { env } from "../env"

const log = createLogger("runner:verify-hardening")

/** Top-level read-only mountpoint inside containers (direct child of `/`). */
export const TRUSTED_SHELL_MOUNT_DIR = "/.easyshell-ro"
/** Path to the statically-linked host-owned BusyBox inside containers. */
export const TRUSTED_SHELL_BIN_PATH = `${TRUSTED_SHELL_MOUNT_DIR}/busybox`
/** Host subdirectory under `WORKING_DIR` staged for `:ro` bind mounting. */
const STAGED_SHELL_DIR_NAME = ".easyshell-ro"
const STAGED_SHELL_BIN_NAME = "busybox"
const DEFAULT_STATIC_BUSYBOX_PATH = "/bin/busybox.static"

/** Clean environment passed to every `docker exec` verification invocation. */
export const VERIFY_EXEC_ENV: readonly string[] = [
  "PATH=/usr/sbin:/usr/bin:/sbin:/bin",
  "ENV=",
  "BASH_ENV=",
  "LD_PRELOAD=",
  "LD_LIBRARY_PATH=",
  "CDPATH=",
  "PYTHONPATH=",
  "PYTHONNOUSERSITE=1",
  "PYTHONSAFEPATH=1",
  "OPENSSL_CONF=",
  "OPENSSL_MODULES=",
]

/**
 * Exact system paths and directory prefixes that learners must never modify
 * in any EasyShell problem. Matches both Alpine and Ubuntu 24.04 (usrmerge),
 * including `/etc/alternatives` (target of `/usr/bin/awk`, `/usr/bin/vim`,
 * `/usr/bin/nc`, etc.), `/etc/pam.d` + `/etc/pam.conf` (`pam_exec.so` hooks),
 * and `/etc/ssl/openssl.cnf` (dynamic engine/provider loading), while
 * intentionally permitting `/usr` (parent dir mtime), `/usr/local/bin/*`,
 * `/usr/local/lib/inventory/*`, `/etc/security/limits.d/*`, `/etc/ssl/certs/*`,
 * `/etc/ssl/private/*`, `/var/lib/*`, `/etc/nginx/*`, `/etc/hosts`, `/etc/passwd`,
 * etc.
 */
const PROTECTED_SYSTEM_PREFIXES: readonly string[] = [
  "/entrypoint",
  "/bin",
  "/sbin",
  "/usr/bin",
  "/usr/sbin",
  "/usr/libexec",
  "/lib",
  "/lib32",
  "/lib64",
  "/libx32",
  "/usr/lib",
  "/usr/lib32",
  "/usr/lib64",
  "/usr/libx32",
  "/etc/alternatives",
  "/etc/pam.d",
  "/etc/pam.conf",
  "/etc/ssl/openssl.cnf",
  "/etc/ld.so.preload",
  "/etc/ld.so.conf",
  "/etc/ld.so.conf.d",
  "/etc/ld.so.cache",
]

/**
 * Protects local Python dist-packages (`sitecustomize.py`, shadowed stdlib/yaml)
 * without interfering with non-Python `/usr/local/lib/*` lab assets (such as
 * `/usr/local/lib/inventory/preflight-check.sh`).
 */
const PROTECTED_PYTHON_SITE_RE = /^\/usr\/local\/lib\/python[^/]*(?:\/|$)/

export const TAMPER_REJECTED_MESSAGE =
  "Verification rejected: system binaries or libraries were modified inside the container."

export const INTEGRITY_CHECK_FAILED_MESSAGE =
  "Verification failed: unable to verify container filesystem integrity."

export interface TrustedShellMount {
  hostDir: string
  hostBinPath: string
  volumeMount: string
}

interface FileFingerprint {
  dev: bigint
  ino: bigint
  size: bigint
  mtimeNs: bigint
  ctimeNs: bigint
  mode: bigint
}

interface CachedTrustedShell {
  configuredPath: string | undefined
  sourcePath: string
  src: FileFingerprint
  dst: FileFingerprint
  mount: TrustedShellMount
}

const MAX_STAGED_SHELL_CACHE_ENTRIES = 32
const stagedShellCache = new Map<string, CachedTrustedShell>()
const inFlightPrepares = new Map<string, Promise<TrustedShellMount | null>>()
let missingShellWarned = false

function toFingerprint(stat: {
  dev: bigint
  ino: bigint
  size: bigint
  mtimeNs: bigint
  ctimeNs: bigint
  mode: bigint
}): FileFingerprint {
  return {
    dev: stat.dev,
    ino: stat.ino,
    size: stat.size,
    mtimeNs: stat.mtimeNs,
    ctimeNs: stat.ctimeNs,
    mode: stat.mode,
  }
}

function fingerprintMatches(
  stat: {
    dev: bigint
    ino: bigint
    size: bigint
    mtimeNs: bigint
    ctimeNs: bigint
    mode: bigint
  },
  expected: FileFingerprint,
): boolean {
  return (
    stat.dev === expected.dev &&
    stat.ino === expected.ino &&
    stat.size === expected.size &&
    stat.mtimeNs === expected.mtimeNs &&
    stat.ctimeNs === expected.ctimeNs &&
    stat.mode === expected.mode
  )
}

async function isElfExecutableFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fsp.stat(filePath)
    if (!stat.isFile() || stat.size < 4) return false
    await fsp.access(filePath, fsp.constants.R_OK | fsp.constants.X_OK)
    const handle = await fsp.open(filePath, "r")
    try {
      const magic = Buffer.alloc(4)
      const { bytesRead } = await handle.read(magic, 0, 4, 0)
      return (
        bytesRead === 4 &&
        magic[0] === 0x7f &&
        magic[1] === 0x45 && // E
        magic[2] === 0x4c && // L
        magic[3] === 0x46 // F
      )
    } finally {
      await handle.close()
    }
  } catch {
    return false
  }
}

async function resolveHostStaticShellSource(): Promise<string | null> {
  const candidates = [
    ...(env.TRUSTED_SHELL_PATH ? [env.TRUSTED_SHELL_PATH] : []),
    DEFAULT_STATIC_BUSYBOX_PATH,
  ]
  for (const candidate of candidates) {
    if (await isElfExecutableFile(candidate)) {
      return candidate
    }
  }
  return null
}

function warnMissingTrustedShellOnce(configuredPath: string | undefined): void {
  if (!missingShellWarned) {
    missingShellWarned = true
    log.warn(
      {
        configured_path: configuredPath ?? null,
        default_path: DEFAULT_STATIC_BUSYBOX_PATH,
      },
      "verify-hardening.trusted-shell-unavailable",
    )
  }
}

function hasCandidateSourceFile(configuredPath: string | undefined): boolean {
  const candidates = [
    ...(configuredPath ? [configuredPath] : []),
    DEFAULT_STATIC_BUSYBOX_PATH,
  ]
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate)
      if (stat.isFile() && stat.size >= 4) {
        return true
      }
    } catch {
      // Candidate absent or inaccessible; try next.
    }
  }
  return false
}

function isCachedTrustedShellValidSync(cached: CachedTrustedShell): boolean {
  if (cached.configuredPath !== env.TRUSTED_SHELL_PATH) {
    return false
  }
  try {
    const srcStat = fs.statSync(cached.sourcePath, { bigint: true })
    const dirStat = fs.statSync(cached.mount.hostDir, { bigint: true })
    const dstStat = fs.statSync(cached.mount.hostBinPath, { bigint: true })
    return (
      srcStat.isFile() &&
      fingerprintMatches(srcStat, cached.src) &&
      dirStat.isDirectory() &&
      (Number(dirStat.mode) & 0o777) === 0o755 &&
      dstStat.isFile() &&
      (Number(dstStat.mode) & 0o777) === 0o555 &&
      fingerprintMatches(dstStat, cached.dst)
    )
  } catch {
    return false
  }
}

async function stageTrustedShellDir(
  workingDir: string,
  configuredPath: string | undefined,
): Promise<TrustedShellMount | null> {
  const sourcePath = await resolveHostStaticShellSource()
  if (!sourcePath) {
    warnMissingTrustedShellOnce(configuredPath)
    return null
  }

  const hostDir = path.join(workingDir, STAGED_SHELL_DIR_NAME)
  const hostBinPath = path.join(hostDir, STAGED_SHELL_BIN_NAME)

  try {
    await fsp.mkdir(hostDir, { recursive: true })
    await fsp.chmod(hostDir, 0o755)

    const srcStat = await fsp.stat(sourcePath, { bigint: true })
    let needsCopy = true
    let existingDstMode: number | null = null
    try {
      const dstStat = await fsp.stat(hostBinPath, { bigint: true })
      if (dstStat.isFile() && dstStat.size === srcStat.size) {
        const [srcBuf, dstBuf] = await Promise.all([
          fsp.readFile(sourcePath),
          fsp.readFile(hostBinPath),
        ])
        if (srcBuf.equals(dstBuf)) {
          needsCopy = false
          existingDstMode = Number(dstStat.mode) & 0o777
        }
      }
    } catch {
      needsCopy = true
    }

    if (needsCopy) {
      const tmpPath = `${hostBinPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      try {
        await fsp.copyFile(sourcePath, tmpPath)
        await fsp.chmod(tmpPath, 0o555)
        await fsp.rename(tmpPath, hostBinPath)
      } catch (stageErr: unknown) {
        await fsp.unlink(tmpPath).catch(() => undefined)
        throw stageErr
      }
    } else if (existingDstMode !== 0o555) {
      await fsp.chmod(hostBinPath, 0o555)
    }

    const [finalSrcStat, finalDstStat] = await Promise.all([
      fsp.stat(sourcePath, { bigint: true }),
      fsp.stat(hostBinPath, { bigint: true }),
    ])

    const mount: TrustedShellMount = {
      hostDir,
      hostBinPath,
      volumeMount: `${hostDir}:${TRUSTED_SHELL_MOUNT_DIR}:ro`,
    }

    if (
      !stagedShellCache.has(workingDir) &&
      stagedShellCache.size >= MAX_STAGED_SHELL_CACHE_ENTRIES
    ) {
      const oldestKey = stagedShellCache.keys().next().value
      if (oldestKey !== undefined) {
        stagedShellCache.delete(oldestKey)
      }
    }
    stagedShellCache.set(workingDir, {
      configuredPath,
      sourcePath,
      src: toFingerprint(finalSrcStat),
      dst: toFingerprint(finalDstStat),
      mount,
    })

    return mount
  } catch (err: unknown) {
    stagedShellCache.delete(workingDir)
    log.warn(
      {
        source_path: sourcePath,
        host_dir: hostDir,
        error: err instanceof Error ? err.message : String(err),
      },
      "verify-hardening.stage-failed",
    )
    return null
  }
}

/**
 * Stages the host's statically-linked BusyBox binary under
 * `{workingDir}/.easyshell-ro/busybox` (so it is visible to both local and
 * DinD Docker daemons sharing `WORKING_DIR`) and returns the `:ro` bind-mount
 * specification. Returns `null` when no static binary is installed on the host.
 *
 * Uses async `fs.promises` I/O and lightweight stat-validated memoization so
 * repeated container starts never block the event loop with full-file binary
 * reads while automatically re-staging if the staged or source binary drifts.
 */
export async function prepareTrustedShellDir(
  workingDir: string,
): Promise<TrustedShellMount | null> {
  const cached = stagedShellCache.get(workingDir)
  if (cached) {
    if (isCachedTrustedShellValidSync(cached)) {
      return cached.mount
    }
    stagedShellCache.delete(workingDir)
  }

  const configuredPath = env.TRUSTED_SHELL_PATH
  if (!hasCandidateSourceFile(configuredPath)) {
    warnMissingTrustedShellOnce(configuredPath)
    return null
  }

  const inFlightKey = `${workingDir}\0${configuredPath ?? ""}`
  const existing = inFlightPrepares.get(inFlightKey)
  if (existing) {
    return existing
  }

  const pending = stageTrustedShellDir(workingDir, configuredPath).finally(
    () => {
      if (inFlightPrepares.get(inFlightKey) === pending) {
        inFlightPrepares.delete(inFlightKey)
      }
    },
  )
  inFlightPrepares.set(inFlightKey, pending)
  return pending
}

/** Reset staged-shell cache for unit tests. */
export function _resetTrustedShellCacheForTests(): void {
  stagedShellCache.clear()
  inFlightPrepares.clear()
}

/** Reset warning gate and staged-shell cache for unit tests. */
export function _resetTrustedShellWarningForTests(): void {
  missingShellWarned = false
  _resetTrustedShellCacheForTests()
}

function normalizeDiffPath(rawPath: string): string {
  const cleaned = path.posix.normalize(
    rawPath.startsWith("/") ? rawPath : `/${rawPath}`,
  )
  return cleaned.length > 1 && cleaned.endsWith("/")
    ? cleaned.slice(0, -1)
    : cleaned
}

function matchesProtectedPrefix(targetPath: string, prefix: string): boolean {
  return targetPath === prefix || targetPath.startsWith(`${prefix}/`)
}

/**
 * Inspects `docker diff` entries and returns every modified/added/deleted path
 * that intersects protected system binary/library/linker paths or optional
 * extra protected paths (such as an in-container `verify_command`).
 */
export function findTamperedSystemPaths(
  entries: readonly DockerDiffEntry[],
  extraProtectedPaths: readonly string[] = [],
): string[] {
  const prefixes = protectedPrefixes(extraProtectedPaths)
  const tampered = new Set<string>()

  for (const entry of entries) {
    const normalized = normalizeDiffPath(entry.path)
    if (protectedAreaOf(normalized, prefixes) !== undefined) {
      tampered.add(normalized)
    }
  }

  return Array.from(tampered).sort()
}

function protectedPrefixes(extraProtectedPaths: readonly string[]): string[] {
  return [
    ...PROTECTED_SYSTEM_PREFIXES,
    ...extraProtectedPaths.filter((p) => p.length > 0).map(normalizeDiffPath),
  ]
}

/** The protected path that a changed path is, or is inside. */
function protectedAreaOf(
  normalized: string,
  prefixes: readonly string[],
): string | undefined {
  return (
    prefixes.find((prefix) => matchesProtectedPrefix(normalized, prefix)) ??
    (PROTECTED_PYTHON_SITE_RE.test(normalized)
      ? "/usr/local/lib/python*"
      : undefined)
  )
}

function protectedAreasOf(
  tamperedPaths: readonly string[],
  extraProtectedPaths: readonly string[],
): string[] {
  const prefixes = protectedPrefixes(extraProtectedPaths)
  return [
    ...new Set(
      tamperedPaths.flatMap((p) => protectedAreaOf(p, prefixes) ?? []),
    ),
  ]
}

export function buildTamperRejectedResult(
  message = TAMPER_REJECTED_MESSAGE,
): LiveVerifyResult {
  return {
    passed: false,
    score: 0,
    max_score: 1,
    checks: [
      {
        name: "Container Integrity",
        passed: false,
        message,
      },
    ],
  }
}

export type HardenedVerifyOutcome =
  | { status: "exec_result"; execResult: DockerRunResult }
  | { status: "tampered"; tamperedPaths: string[]; result: LiveVerifyResult }
  | { status: "integrity_error"; error: string; result: LiveVerifyResult }

async function checkIntegrityPhase(
  containerName: string,
  phase: "pre" | "post",
  extraProtectedPaths: readonly string[] = [],
): Promise<
  | { ok: true }
  | { status: "tampered"; tamperedPaths: string[]; result: LiveVerifyResult }
  | { status: "integrity_error"; error: string; result: LiveVerifyResult }
> {
  const diff = await dockerDiff(containerName)
  if (!diff.ok) {
    log.warn(
      { container_name: containerName, phase },
      "verify-hardening.diff-failed",
    )
    return {
      status: "integrity_error",
      error: diff.error,
      result: buildTamperRejectedResult(INTEGRITY_CHECK_FAILED_MESSAGE),
    }
  }

  const tamperedPaths = findTamperedSystemPaths(
    diff.entries,
    extraProtectedPaths,
  )
  if (tamperedPaths.length > 0) {
    log.warn(
      {
        container_name: containerName,
        phase,
        // Not the paths themselves: learners choose their files' names.
        tampered_areas: protectedAreasOf(tamperedPaths, extraProtectedPaths),
        tampered_count: tamperedPaths.length,
      },
      "verify-hardening.tamper-detected",
    )
    return {
      status: "tampered",
      tamperedPaths,
      result: buildTamperRejectedResult(TAMPER_REJECTED_MESSAGE),
    }
  }

  return { ok: true }
}

/**
 * Runs a host-piped stdin `verify_script` with pre- and post-execution
 * `docker diff` integrity checks, clean `PATH`/linker env, and (when mounted)
 * the `:ro` statically-linked host BusyBox shell.
 */
export async function runHardenedVerifyScript(args: {
  containerName: string
  verifyScript: string
  timeoutMs: number
  maxOutputBytes?: number
  useTrustedShell: boolean
}): Promise<HardenedVerifyOutcome> {
  const preCheck = await checkIntegrityPhase(args.containerName, "pre")
  if (!("ok" in preCheck)) {
    return preCheck
  }

  const command = args.useTrustedShell
    ? [TRUSTED_SHELL_BIN_PATH, "sh", "-s"]
    : ["/bin/sh", "-s"]

  const execResult = await dockerExec({
    containerName: args.containerName,
    command,
    env: [...VERIFY_EXEC_ENV],
    stdin: args.verifyScript,
    timeoutMs: args.timeoutMs,
    ...(args.maxOutputBytes !== undefined
      ? { maxOutputBytes: args.maxOutputBytes }
      : {}),
  })

  if (
    execResult.timedOut ||
    execResult.outputTooLarge ||
    execResult.oomKilled
  ) {
    return { status: "exec_result", execResult }
  }

  const postCheck = await checkIntegrityPhase(args.containerName, "post")
  if (!("ok" in postCheck)) {
    return postCheck
  }

  return { status: "exec_result", execResult }
}

/**
 * Runs an in-container `verify_command` with pre- and post-execution
 * `docker diff` integrity checks (protecting both system paths and the
 * `verifyCommand` binary itself) plus clean `PATH`/linker env.
 */
export async function runHardenedVerifyCommand(args: {
  containerName: string
  verifyCommand: string
  timeoutMs: number
  maxOutputBytes?: number
}): Promise<HardenedVerifyOutcome> {
  const preCheck = await checkIntegrityPhase(args.containerName, "pre", [
    args.verifyCommand,
  ])
  if (!("ok" in preCheck)) {
    return preCheck
  }

  const execResult = await dockerExec({
    containerName: args.containerName,
    command: [args.verifyCommand],
    env: [...VERIFY_EXEC_ENV],
    timeoutMs: args.timeoutMs,
    ...(args.maxOutputBytes !== undefined
      ? { maxOutputBytes: args.maxOutputBytes }
      : {}),
  })

  if (
    execResult.timedOut ||
    execResult.outputTooLarge ||
    execResult.oomKilled
  ) {
    return { status: "exec_result", execResult }
  }

  const postCheck = await checkIntegrityPhase(args.containerName, "post", [
    args.verifyCommand,
  ])
  if (!("ok" in postCheck)) {
    return postCheck
  }

  return { status: "exec_result", execResult }
}
