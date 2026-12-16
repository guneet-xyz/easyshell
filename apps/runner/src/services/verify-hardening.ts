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

let missingShellWarned = false

function isElfExecutableFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile() || stat.size < 4) return false
    fs.accessSync(filePath, fs.constants.R_OK | fs.constants.X_OK)
    const fd = fs.openSync(filePath, "r")
    try {
      const magic = Buffer.alloc(4)
      const bytesRead = fs.readSync(fd, magic, 0, 4, 0)
      return (
        bytesRead === 4 &&
        magic[0] === 0x7f &&
        magic[1] === 0x45 && // E
        magic[2] === 0x4c && // L
        magic[3] === 0x46 // F
      )
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
}

function resolveHostStaticShellSource(): string | null {
  const candidates = [
    ...(env.TRUSTED_SHELL_PATH ? [env.TRUSTED_SHELL_PATH] : []),
    DEFAULT_STATIC_BUSYBOX_PATH,
  ]
  for (const candidate of candidates) {
    if (isElfExecutableFile(candidate)) {
      return candidate
    }
  }
  return null
}

/**
 * Stages the host's statically-linked BusyBox binary under
 * `{workingDir}/.easyshell-ro/busybox` (so it is visible to both local and
 * DinD Docker daemons sharing `WORKING_DIR`) and returns the `:ro` bind-mount
 * specification. Returns `null` when no static binary is installed on the host.
 */
export function prepareTrustedShellDir(
  workingDir: string,
): TrustedShellMount | null {
  const sourcePath = resolveHostStaticShellSource()
  if (!sourcePath) {
    if (!missingShellWarned) {
      missingShellWarned = true
      log.warn(
        {
          configured_path: env.TRUSTED_SHELL_PATH ?? null,
          default_path: DEFAULT_STATIC_BUSYBOX_PATH,
        },
        "verify-hardening.trusted-shell-unavailable",
      )
    }
    return null
  }

  const hostDir = path.join(workingDir, STAGED_SHELL_DIR_NAME)
  const hostBinPath = path.join(hostDir, STAGED_SHELL_BIN_NAME)

  try {
    fs.mkdirSync(hostDir, { recursive: true })
    fs.chmodSync(hostDir, 0o755)

    const srcStat = fs.statSync(sourcePath)
    let needsCopy = true
    try {
      const dstStat = fs.statSync(hostBinPath)
      if (dstStat.isFile() && dstStat.size === srcStat.size) {
        const srcBuf = fs.readFileSync(sourcePath)
        const dstBuf = fs.readFileSync(hostBinPath)
        if (srcBuf.equals(dstBuf)) {
          needsCopy = false
        }
      }
    } catch {
      needsCopy = true
    }

    if (needsCopy) {
      const tmpPath = `${hostBinPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      fs.copyFileSync(sourcePath, tmpPath)
      fs.chmodSync(tmpPath, 0o555)
      fs.renameSync(tmpPath, hostBinPath)
    } else {
      fs.chmodSync(hostBinPath, 0o555)
    }

    return {
      hostDir,
      hostBinPath,
      volumeMount: `${hostDir}:${TRUSTED_SHELL_MOUNT_DIR}:ro`,
    }
  } catch (err: unknown) {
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

/** Reset warning gate for unit tests. */
export function _resetTrustedShellWarningForTests(): void {
  missingShellWarned = false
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
  const extraNormalized = extraProtectedPaths
    .filter((p) => p.length > 0)
    .map(normalizeDiffPath)
  const tampered = new Set<string>()

  for (const entry of entries) {
    const normalized = normalizeDiffPath(entry.path)
    const hitSystem =
      PROTECTED_SYSTEM_PREFIXES.some((prefix) =>
        matchesProtectedPrefix(normalized, prefix),
      ) || PROTECTED_PYTHON_SITE_RE.test(normalized)
    const hitExtra = extraNormalized.some((prefix) =>
      matchesProtectedPrefix(normalized, prefix),
    )
    if (hitSystem || hitExtra) {
      tampered.add(normalized)
    }
  }

  return Array.from(tampered).sort()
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
      { container_name: containerName, phase, error: diff.error },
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
        tampered_paths: tamperedPaths.slice(0, 20),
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
