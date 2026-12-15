// ==========================================
// Isolated sidecar lifecycle helpers shared across submission jobs,
// interactive terminal sessions, and recovery/reconciliation workers.
// ==========================================

import crypto from "node:crypto"
import fs from "node:fs"

import { createLogger } from "@easyshell/logger"
import {
  DEFAULT_SIDECAR_CONFIG,
  type SidecarSpec,
} from "@easyshell/problems/schema"

import {
  dockerInspect,
  dockerNetworkRm,
  dockerRm,
  expandImageName,
  isSafeContainerName,
  isSafeImage,
  isSafeNetworkAlias,
  MANAGED_NETWORK_PREFIX,
} from "../docker/cli"
import { env } from "../env"
import {
  openAdminSocket,
  sidecarAdminSocketPath,
  sidecarSocketDir,
} from "./sidecar-verify"

const log = createLogger("runner:sidecar-lifecycle")

export const MIN_SIDECAR_MEMORY_MB = 16
export const MAX_SIDECAR_MEMORY_MB = 128
export const MIN_SIDECAR_CPUS = 0.05
export const MAX_SIDECAR_CPUS = 0.5
export const MIN_SIDECAR_PIDS_LIMIT = 8
export const MAX_SIDECAR_PIDS_LIMIT = 256
export const DEFAULT_SIDECAR_READY_TIMEOUT_MS = 5_000
export const DEFAULT_SIDECAR_READY_POLL_MS = 50

export class SidecarConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SidecarConfigError"
  }
}

export interface ValidatedSidecarSpec {
  image: string
  alias: string
  memoryMb: number
  cpus: number
  pidsLimit: number
  readOnly: boolean
  readyPort?: number
  verifyViaAdminSock: boolean
  clamped: boolean
}

export function sidecarContainerName(learnerContainerName: string): string {
  return `${learnerContainerName}-sidecar`
}

export function managedNetworkName(): string {
  return `${MANAGED_NETWORK_PREFIX}${crypto.randomBytes(8).toString("hex")}`
}

/**
 * Validates and clamps an incoming sidecar spec against runner-side safety
 * ceilings so a misconfigured or compromised coordinator cannot exceed
 * per-sidecar resource caps or inject unsafe image/alias names.
 */
export function validateAndClampSidecarSpec(
  spec: SidecarSpec,
): ValidatedSidecarSpec {
  const fullImage = expandImageName(spec.image)
  if (!isSafeImage(fullImage)) {
    throw new SidecarConfigError(`invalid sidecar image: ${spec.image}`)
  }
  if (!isSafeNetworkAlias(spec.alias)) {
    throw new SidecarConfigError(`invalid sidecar alias: ${spec.alias}`)
  }

  const rawMemoryMb = spec.memory_mb ?? DEFAULT_SIDECAR_CONFIG.memory_mb
  const rawCpus = spec.cpus ?? DEFAULT_SIDECAR_CONFIG.cpus
  const rawPidsLimit = spec.pids_limit ?? DEFAULT_SIDECAR_CONFIG.pids_limit

  const effectiveMaxMemoryMb = Math.min(
    MAX_SIDECAR_MEMORY_MB,
    Math.max(
      MIN_SIDECAR_MEMORY_MB,
      env.RUNNER_MAX_MEMORY_MB ?? MAX_SIDECAR_MEMORY_MB,
    ),
  )
  const effectiveMaxCpus = Math.min(
    MAX_SIDECAR_CPUS,
    Math.max(MIN_SIDECAR_CPUS, env.RUNNER_MAX_CPUS ?? MAX_SIDECAR_CPUS),
  )

  const memoryMb = Math.min(
    Math.max(Math.round(rawMemoryMb), MIN_SIDECAR_MEMORY_MB),
    effectiveMaxMemoryMb,
  )
  const cpus =
    Math.round(
      Math.min(Math.max(rawCpus, MIN_SIDECAR_CPUS), effectiveMaxCpus) * 1000,
    ) / 1000
  const pidsLimit = Math.min(
    Math.max(Math.round(rawPidsLimit), MIN_SIDECAR_PIDS_LIMIT),
    MAX_SIDECAR_PIDS_LIMIT,
  )

  const clamped =
    memoryMb !== rawMemoryMb || cpus !== rawCpus || pidsLimit !== rawPidsLimit
  if (clamped) {
    log.warn(
      {
        alias: spec.alias,
        requested: {
          memory_mb: rawMemoryMb,
          cpus: rawCpus,
          pids_limit: rawPidsLimit,
        },
        applied: {
          memory_mb: memoryMb,
          cpus,
          pids_limit: pidsLimit,
        },
      },
      "runner.sidecar.limits-clamped",
    )
  }

  return {
    image: spec.image,
    alias: spec.alias,
    memoryMb,
    cpus,
    pidsLimit,
    readOnly: spec.read_only ?? DEFAULT_SIDECAR_CONFIG.read_only,
    ...(spec.ready_port !== undefined ? { readyPort: spec.ready_port } : {}),
    verifyViaAdminSock:
      spec.verify_via_admin_sock ??
      DEFAULT_SIDECAR_CONFIG.verify_via_admin_sock,
    clamped,
  }
}

export interface WaitForSidecarReadyDeps {
  inspect?: typeof dockerInspect
  openSocket?: typeof openAdminSocket
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  timeoutMs?: number
  pollIntervalMs?: number
}

/**
 * Waits for a started sidecar container to become ready:
 *   - When `verifyViaAdminSock` is true, polls until `admin.sock` exists as a
 *     real Unix socket (verified via `O_PATH | O_NOFOLLOW` + `isSocket()`).
 *   - Otherwise, verifies that the sidecar container is actively running.
 *   - Fails fast if `dockerInspect` reports the sidecar exited prematurely.
 */
export async function waitForSidecarReady(
  params: {
    containerName: string
    sidecarName: string
    workingDir: string
    verifyViaAdminSock: boolean
  },
  deps: WaitForSidecarReadyDeps = {},
): Promise<void> {
  const inspectFn = deps.inspect ?? dockerInspect
  const openSocketFn = deps.openSocket ?? openAdminSocket
  const sleepFn =
    deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const nowFn = deps.now ?? Date.now
  const timeoutMs = deps.timeoutMs ?? DEFAULT_SIDECAR_READY_TIMEOUT_MS
  const pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_SIDECAR_READY_POLL_MS

  const adminSock = sidecarAdminSocketPath(
    params.workingDir,
    params.containerName,
  )
  const deadline = nowFn() + timeoutMs

  while (true) {
    if (params.verifyViaAdminSock) {
      const fd = openSocketFn(adminSock)
      if (fd !== null) {
        try {
          fs.closeSync(fd)
        } catch {
          // Ignore close error.
        }
        return
      }
    }

    const inspect = await inspectFn(params.sidecarName)
    if (!inspect.exists || !inspect.running) {
      throw new Error(
        `sidecar container ${params.sidecarName} exited before becoming ready`,
      )
    }

    if (!params.verifyViaAdminSock) {
      return
    }

    if (nowFn() >= deadline) {
      break
    }
    await sleepFn(pollIntervalMs)
  }

  throw new Error(
    `sidecar container ${params.sidecarName} did not bind admin.sock within ${timeoutMs}ms`,
  )
}

export interface CleanupSidecarResourcesResult {
  networkRemoved: boolean
  networkError?: string
}

/**
 * Tears down learner container, sidecar container, managed `--internal`
 * network, and runner-only sidecar socket directory in strict order:
 *
 *   1. Remove learner container (`dockerRm`)
 *   2. Remove sidecar container (`dockerRm`)
 *   3. Remove managed network (`dockerNetworkRm`) — ONLY after both containers
 *      are gone so Docker does not reject with "has active endpoints"
 *   4. Remove `{WORKING_DIR}/sidecars/<containerName>`
 */
export async function cleanupSidecarResources(params: {
  containerName?: string
  sidecarName?: string | null
  networkName?: string | null
  workingDir: string
}): Promise<CleanupSidecarResourcesResult> {
  if (params.containerName && isSafeContainerName(params.containerName)) {
    try {
      await dockerRm(params.containerName)
    } catch {
      // Best-effort; caller/cleanup_pending handles retry.
    }
  }

  if (params.sidecarName && isSafeContainerName(params.sidecarName)) {
    try {
      await dockerRm(params.sidecarName)
    } catch {
      // Best-effort; caller/cleanup_pending handles retry.
    }
  }

  let networkRemoved = true
  let networkError: string | undefined
  if (params.networkName) {
    const res = await dockerNetworkRm(params.networkName)
    networkRemoved = res.ok
    if (!res.ok) {
      networkError = res.error
    }
  }

  if (params.containerName && isSafeContainerName(params.containerName)) {
    const dir = sidecarSocketDir(params.workingDir, params.containerName)
    try {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    } catch {
      // Best-effort; cleanup_pending retries directory GC.
    }
  }

  return {
    networkRemoved,
    ...(networkError !== undefined ? { networkError } : {}),
  }
}
