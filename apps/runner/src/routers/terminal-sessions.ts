// ==========================================
// terminalSessions.* — Coordinator → Runner (session-mode dispatch)
//
// Implements the five session-lifecycle procedures via the pluggable
// `RuntimeBackend` interface resolved from `RuntimeRegistry`:
//
//   create    → launches the session instance (plus optional isolated sidecar)
//               and registers the accepted_job + container + terminal_session
//               rows. Returns synchronously once the instance is started.
//
//   exec      → executes a line-mode command via `backend.execSessionCommand`,
//               writes a command_log row, and surfaces the typed result/error.
//
//   isRunning → delegates to `backend.inspectInstance`.
//
//   kill      → kills the instance (and optional sidecar/network) via the
//               owning backend, marks accepted_job cancelled, flips container
//               to removed, and enqueues cleanup_pending.
//
//   verify    → runs hardened live verification via `backend.verifyLive` and
//               optional sidecar `admin.sock` verification via
//               `backend.verifySidecar` (short-circuited on tamper).
//
// Container names are ALWAYS provided by the coordinator (it owns the
// `easyshell-{uuid}` namespace) — the runner never generates them.
// ==========================================

import fs from "node:fs"
import path from "node:path"
import { initTRPC, TRPCError } from "@trpc/server"
import type { z } from "zod"

import { createLogger } from "@easyshell/logger"
import {
  DEFAULT_VERIFY_COMMAND,
  type LiveVerifyResult,
} from "@easyshell/problems/schema"

import { type Context } from "../context"
import { getDb } from "../db/sqlite"
import { isSafeContainerName, isSafeVerifyCommand } from "../docker/cli"
import { env } from "../env"
import {
  createDefaultRuntimeRegistry,
  UnsupportedRuntimeError,
  type RuntimeBackend,
  type RuntimeRegistry,
  type SessionExecResult,
} from "../runtime"
import {
  CreateSessionInputSchema,
  ExecSessionInputSchema,
  IsRunningInputSchema,
  KillSessionInputSchema,
  VerifySessionInputSchema,
  type CreateSessionOutputSchema,
  type ExecSessionOutputSchema,
  type IsRunningOutputSchema,
  type KillSessionOutputSchema,
  type VerifySessionOutputSchema,
} from "../schemas"
import {
  decrementSession,
  getCapacity,
  getRuntimeSessionCap,
  getRuntimeSessionUsed,
  tryReserveSession,
} from "../services/capacity"
import {
  estimateRuntimeMemoryMb,
  getHostMemoryStats,
  hasMemoryHeadroom,
  INSUFFICIENT_MEMORY_MESSAGE,
  releaseWarmupMemory,
  reserveWarmupMemory,
} from "../services/host-memory"
import { clearInFlight, markInFlight } from "../services/in-flight"
import { parseLiveVerifyOutput } from "../services/live-verify"
import {
  clampExecTimeoutMs,
  ResourceLimitError,
  validateAndClampResourceLimits,
} from "../services/resource-limits"
import { endSession } from "../services/session-lifecycle"
import {
  managedNetworkName,
  SidecarConfigError,
  sidecarContainerName,
  validateAndClampSidecarSpec,
  type ValidatedSidecarSpec,
} from "../services/sidecar-lifecycle"
import {
  combineVerifyResults,
  DEFAULT_SIDECAR_VERIFY_TIMEOUT_MS,
} from "../services/sidecar-verify"

const log = createLogger("runner:terminal-sessions")

const t = initTRPC.context<Context>().create()
const router = t.router
const coordinatorProcedure = t.procedure.use(({ ctx, next }) => {
  if (ctx.actor !== "coordinator") {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Coordinator credentials required",
    })
  }
  return next({ ctx })
})

/** Session instances live this long, matching the website's session expiry. */
const SESSION_LIFETIME_MS = 60 * 60 * 1000
/** Timeout for starting a session or sidecar instance. */
const SESSION_START_TIMEOUT_MS = 120_000

// ─── SQLite row shapes ───────────────────────────────────────────────────────

type TerminalSessionRow = {
  socket_path: string
  runtime: string | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Synthetic job_id used for session-mode rows. The coordinator currently
 * dispatches sessions via `terminalSessions.create` (which has no
 * `job_id` field), so the runner derives a stable one from the container
 * name. The `session-` prefix keeps these visually distinct from
 * submission-mode job ids during debugging.
 */
function sessionJobId(containerName: string): string {
  return `session-${containerName}`
}

function mapExitStatus(result: SessionExecResult): string {
  if (result.status === "success") return "ok"
  switch (result.type) {
    case "took_too_long":
      return "timeout"
    case "container_locked":
      return "locked"
    case "session_not_running":
      return "container_down"
    case "session_error":
      return "error"
  }
}

// ─── Router factory ──────────────────────────────────────────────────────────

export function createTerminalSessionsRouter(
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
) {
  return router({
    create: coordinatorProcedure
      .input(CreateSessionInputSchema)
      .mutation(
        async ({
          input,
        }): Promise<z.infer<typeof CreateSessionOutputSchema>> => {
          const db = getDb(env.RUNNER_DB_PATH)
          const jobId = input.job_id ?? sessionJobId(input.container_name)
          const sessionDir = path.join(
            env.WORKING_DIR,
            "sessions",
            input.container_name,
          )
          const socketPath = path.join(sessionDir, "main.sock")
          if (!isSafeContainerName(input.container_name)) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "invalid container name",
            })
          }

          let backend: RuntimeBackend
          try {
            backend = runtimeRegistry.getBackend(input.runtime)
          } catch (err: unknown) {
            if (err instanceof UnsupportedRuntimeError) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: err.message,
              })
            }
            throw err
          }

          let validatedLimits
          try {
            validatedLimits = validateAndClampResourceLimits(
              input.resource_limits,
              "session",
            )
          } catch (err: unknown) {
            if (err instanceof ResourceLimitError) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: err.message,
              })
            }
            throw err
          }

          let validatedSidecar: ValidatedSidecarSpec | undefined
          if (input.sidecar) {
            if (!backend.startSidecar) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `sidecars are not supported by runtime backend "${backend.name}"`,
              })
            }
            try {
              validatedSidecar = validateAndClampSidecarSpec(input.sidecar)
            } catch (err: unknown) {
              if (err instanceof SidecarConfigError) {
                throw new TRPCError({
                  code: "BAD_REQUEST",
                  message: err.message,
                })
              }
              throw err
            }
          }

          if (!tryReserveSession(input.runtime, input.container_name)) {
            const capacity = getCapacity()
            const runtimeUsed = getRuntimeSessionUsed(input.runtime)
            const runtimeMax = getRuntimeSessionCap(input.runtime)
            const perRuntimeExhausted =
              capacity.session_used < capacity.session_max &&
              runtimeMax !== undefined &&
              runtimeUsed >= runtimeMax
            log.warn(
              {
                container_name: input.container_name,
                runtime: input.runtime ?? "alpine-shell",
                used: capacity.session_used,
                max: capacity.session_max,
                ...(runtimeMax !== undefined
                  ? { runtime_used: runtimeUsed, runtime_max: runtimeMax }
                  : {}),
                reason: perRuntimeExhausted
                  ? "runtime_capacity_exceeded"
                  : "capacity_exceeded",
              },
              "terminal-session.at-capacity",
            )
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              message: perRuntimeExhausted
                ? `runner at session capacity for runtime "${input.runtime ?? "alpine-shell"}"`
                : "runner at session capacity",
            })
          }

          const requiredMemoryMb =
            estimateRuntimeMemoryMb(input.runtime, validatedLimits.memoryMb) +
            (validatedSidecar?.memoryMb ?? 0)
          if (!hasMemoryHeadroom(requiredMemoryMb)) {
            const hostMemory = getHostMemoryStats()
            decrementSession(input.runtime, input.container_name)
            log.warn(
              {
                container_name: input.container_name,
                runtime: input.runtime ?? "alpine-shell",
                required_mb: requiredMemoryMb,
                ...(hostMemory ? { host_memory: hostMemory } : {}),
                reason: "insufficient_free_memory",
              },
              "terminal-session.insufficient-memory",
            )
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              message: INSUFFICIENT_MEMORY_MESSAGE,
            })
          }
          reserveWarmupMemory(input.container_name, requiredMemoryMb)

          let slotHeld = true
          const sidecarName = validatedSidecar
            ? sidecarContainerName(input.container_name)
            : null
          const networkName = validatedSidecar ? managedNetworkName() : null
          let networkCreated = false
          let sidecarAttempted = false
          let learnerAttempted = false

          const rollbackFailedCreate = async (
            reasonMsg: string,
          ): Promise<void> => {
            if (learnerAttempted || sidecarAttempted || networkCreated) {
              await backend.destroyInstance({
                ...(learnerAttempted
                  ? { instanceName: input.container_name }
                  : {}),
                ...(sidecarAttempted && sidecarName ? { sidecarName } : {}),
                ...(networkCreated && networkName ? { networkName } : {}),
                workingDirOwner: input.container_name,
                cleanupDirs: ["sidecar"],
                bestEffort: true,
              })
            }
            db.prepare(
              "UPDATE accepted_job SET status='failed', error_message=?, finished_at=? WHERE job_id=? AND status='starting'",
            ).run(reasonMsg.slice(0, 500), Date.now(), jobId)
            db.prepare(
              "UPDATE container SET docker_state='removed' WHERE container_name=?",
            ).run(input.container_name)
            db.prepare(
              `INSERT OR IGNORE INTO cleanup_pending
                (container_name, reason, queued_at, sidecar_name, network_name, runtime)
                VALUES (?,?,?,?,?,?)`,
            ).run(
              input.container_name,
              "finished",
              Date.now(),
              sidecarName,
              networkName,
              input.runtime ?? null,
            )
          }

          // Until create settles, reconciliation leaves this job alone.
          markInFlight(jobId)
          try {
            fs.mkdirSync(sessionDir, { recursive: true })
            // The sandbox engine remaps container root to an unprivileged host
            // UID, which must be able to create the session socket here.
            fs.chmodSync(sessionDir, 0o777)

            const now = Date.now()

            // Insert accepted_job + container + terminal_session rows atomically.
            db.transaction(() => {
              db.prepare(
                `INSERT OR IGNORE INTO accepted_job
                (job_id, container_name, image, mode, status, accepted_at, sidecar_name, network_name, runtime)
                VALUES (?,?,?,?,?,?,?,?,?)`,
              ).run(
                jobId,
                input.container_name,
                input.image,
                "session",
                "starting",
                now,
                sidecarName,
                networkName,
                input.runtime ?? null,
              )
              db.prepare(
                `INSERT OR IGNORE INTO container
                (container_name, job_id, docker_state, working_dir, created_at)
                VALUES (?,?,?,?,?)`,
              ).run(input.container_name, jobId, "starting", sessionDir, now)
              db.prepare(
                `INSERT OR IGNORE INTO terminal_session
                (container_name, job_id, socket_path, created_at)
                VALUES (?,?,?,?)`,
              ).run(input.container_name, jobId, socketPath, now)
            })()

            try {
              const prepareOpts =
                input.runtime !== undefined ||
                validatedLimits.rootfsSizeMb !== undefined
                  ? {
                      ...(input.runtime !== undefined
                        ? { runtime: input.runtime }
                        : {}),
                      ...(validatedLimits.rootfsSizeMb !== undefined
                        ? { rootfsSizeMb: validatedLimits.rootfsSizeMb }
                        : {}),
                    }
                  : undefined
              await (prepareOpts
                ? backend.prepareImage(input.image, prepareOpts)
                : backend.prepareImage(input.image))
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err)
              await rollbackFailedCreate(`image pull failed: ${msg}`)
              log.error(
                {
                  container_name: input.container_name,
                  image: input.image,
                  error: msg,
                },
                "terminal-session.image-pull-failed",
              )
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: `image pull failed: ${msg}`,
              })
            }

            if (validatedSidecar && validatedSidecar.image !== input.image) {
              try {
                await backend.prepareImage(validatedSidecar.image)
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err)
                await rollbackFailedCreate(`sidecar image pull failed: ${msg}`)
                log.error(
                  {
                    container_name: input.container_name,
                    sidecar_name: sidecarName,
                    image: validatedSidecar.image,
                    error: msg,
                  },
                  "terminal-session.sidecar-image-pull-failed",
                )
                throw new TRPCError({
                  code: "INTERNAL_SERVER_ERROR",
                  message: `sidecar image pull failed: ${msg}`,
                })
              }
            }

            if (validatedSidecar && sidecarName && networkName) {
              const sidecarResult = await backend.startSidecar!({
                ownerInstanceName: input.container_name,
                sidecarName,
                networkName,
                spec: validatedSidecar,
                timeoutMs: SESSION_START_TIMEOUT_MS,
              })
              networkCreated = sidecarResult.networkCreated
              sidecarAttempted = sidecarResult.sidecarAttempted

              if (sidecarResult.status === "error") {
                if (sidecarResult.stage === "network") {
                  const errMsg = `sidecar network create failed: ${sidecarResult.message}`
                  await rollbackFailedCreate(errMsg)
                  log.error(
                    {
                      container_name: input.container_name,
                      error: sidecarResult.message,
                    },
                    "terminal-session.sidecar-network-failed",
                  )
                  throw new TRPCError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: errMsg,
                  })
                }
                if (sidecarResult.stage === "run") {
                  const errMsg = `sidecar docker run failed: ${sidecarResult.stderr ?? sidecarResult.message}`
                  await rollbackFailedCreate(errMsg)
                  log.error(
                    {
                      container_name: input.container_name,
                      sidecar_name: sidecarName,
                      ...(sidecarResult.exitCode !== undefined
                        ? { exit_code: sidecarResult.exitCode }
                        : {}),
                      error: sidecarResult.stderr ?? sidecarResult.message,
                    },
                    sidecarResult.exitCode !== undefined
                      ? "terminal-session.sidecar-create-failed"
                      : "terminal-session.sidecar-create-error",
                  )
                  throw new TRPCError({
                    code: "INTERNAL_SERVER_ERROR",
                    message: errMsg,
                  })
                }
                const errMsg = `sidecar readiness failed: ${sidecarResult.message}`
                await rollbackFailedCreate(errMsg)
                log.error(
                  {
                    container_name: input.container_name,
                    sidecar_name: sidecarName,
                    error: sidecarResult.message,
                  },
                  "terminal-session.sidecar-not-ready",
                )
                throw new TRPCError({
                  code: "INTERNAL_SERVER_ERROR",
                  message: errMsg,
                })
              }
            }

            learnerAttempted = true
            let result: Awaited<ReturnType<RuntimeBackend["startInstance"]>>
            try {
              result = await backend.startInstance({
                mode: "session",
                instanceName: input.container_name,
                image: input.image,
                runtime: input.runtime,
                limits: {
                  memoryMb: validatedLimits.memoryMb,
                  cpus: validatedLimits.cpus,
                  networkMode: validatedLimits.networkMode,
                  ...(validatedLimits.extraDisks !== undefined
                    ? { extraDisks: validatedLimits.extraDisks }
                    : {}),
                  ...(validatedLimits.rootfsSizeMb !== undefined
                    ? { rootfsSizeMb: validatedLimits.rootfsSizeMb }
                    : {}),
                },
                sessionDir,
                expiresAtMs: now + SESSION_LIFETIME_MS,
                managedNetwork: networkName,
                timeoutMs: SESSION_START_TIMEOUT_MS,
                memoryReservationKey: input.container_name,
                startDeadlineAtMs: now + SESSION_START_TIMEOUT_MS,
              })
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err)
              await rollbackFailedCreate(`docker run failed: ${msg}`)
              log.error(
                { container_name: input.container_name, error: msg },
                "terminal-session.create-error",
              )
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: `docker run failed: ${msg}`,
              })
            }

            if (result.atCapacity) {
              await rollbackFailedCreate(result.stderr)
              log.warn(
                {
                  container_name: input.container_name,
                  runtime: input.runtime ?? "alpine-shell",
                  error: result.stderr,
                },
                "terminal-session.start-at-capacity",
              )
              throw new TRPCError({
                code: "TOO_MANY_REQUESTS",
                message: result.stderr,
              })
            }

            if (result.exitCode !== 0) {
              await rollbackFailedCreate(`docker run failed: ${result.stderr}`)
              log.error(
                {
                  container_name: input.container_name,
                  exit_code: result.exitCode,
                  stderr: result.stderr,
                },
                "terminal-session.create-failed",
              )
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: `docker run failed: ${result.stderr}`,
              })
            }

            // Only if still starting: the session may have been killed while
            // its instance was being pulled or created. Promote job + container
            // atomically so endSession() never observes a half-promoted row.
            const promoted = db.transaction(() => {
              const changed = db
                .prepare(
                  "UPDATE accepted_job SET status='running', started_at=? WHERE job_id=? AND status='starting'",
                )
                .run(now, jobId).changes
              if (changed > 0) {
                db.prepare(
                  "UPDATE container SET docker_state='running' WHERE container_name=?",
                ).run(input.container_name)
              }
              return changed
            })()
            if (promoted === 0) {
              await backend.killInstance(input.container_name)
              if (sidecarName || networkName) {
                await backend.destroyInstance({
                  instanceName: input.container_name,
                  sidecarName,
                  networkName,
                  cleanupDirs: ["sidecar"],
                  bestEffort: true,
                })
              }
              db.prepare(
                `INSERT OR IGNORE INTO cleanup_pending
                  (container_name, reason, queued_at, sidecar_name, network_name, runtime)
                  VALUES (?,?,?,?,?,?)`,
              ).run(
                input.container_name,
                "cancelled",
                Date.now(),
                sidecarName,
                networkName,
                input.runtime ?? null,
              )
              log.warn(
                { container_name: input.container_name },
                "terminal-session.ended-while-starting",
              )
              throw new TRPCError({
                code: "CONFLICT",
                message: "session ended while starting",
              })
            }

            // Slot ownership now transfers to the running session and will be
            // released once by endSession().
            slotHeld = false

            log.info(
              { container_name: input.container_name, backend: backend.name },
              "terminal-session.created",
            )
            return { ok: true }
          } finally {
            if (slotHeld) {
              decrementSession(input.runtime, input.container_name)
              releaseWarmupMemory(input.container_name)
            }
            clearInFlight(jobId)
          }
        },
      ),

    exec: coordinatorProcedure
      .input(ExecSessionInputSchema)
      .mutation(
        async ({ input }): Promise<z.infer<typeof ExecSessionOutputSchema>> => {
          const db = getDb(env.RUNNER_DB_PATH)
          const row = db
            .prepare(
              `SELECT ts.socket_path, aj.runtime
                 FROM terminal_session ts
                 LEFT JOIN accepted_job aj ON aj.job_id = ts.job_id
                WHERE ts.container_name=?`,
            )
            .get(input.container_name) as TerminalSessionRow | undefined

          const startedAt = Date.now()

          if (!row) {
            const finishedAt = Date.now()
            // Still write a command_log entry — the operator wants to see
            // the attempt even if we never reached the instance.
            db.prepare(
              `INSERT INTO command_log
                (container_name, command, stdout, stderr, started_at, finished_at, exit_status)
                VALUES (?,?,?,?,?,?,?)`,
            ).run(
              input.container_name,
              input.command,
              null,
              null,
              startedAt,
              finishedAt,
              "container_down",
            )
            return {
              status: "error",
              type: "session_not_running",
              message: "session not found",
            }
          }

          const backend = runtimeRegistry.resolveBackendOrSole(row.runtime)
          const execTimeoutMs = clampExecTimeoutMs(input.timeout_ms)
          const result = await backend.execSessionCommand({
            instanceName: input.container_name,
            command: input.command,
            timeoutMs: execTimeoutMs,
            sessionSocketPath: row.socket_path,
          })
          const finishedAt = Date.now()

          db.prepare(
            `INSERT INTO command_log
              (container_name, command, stdout, stderr, started_at, finished_at, exit_status)
              VALUES (?,?,?,?,?,?,?)`,
          ).run(
            input.container_name,
            input.command,
            result.status === "success" ? result.stdout : null,
            result.status === "success" ? result.stderr : null,
            startedAt,
            finishedAt,
            mapExitStatus(result),
          )
          db.prepare(
            "UPDATE terminal_session SET last_exec_at=? WHERE container_name=?",
          ).run(finishedAt, input.container_name)

          if (result.status === "success") {
            return {
              status: "success",
              stdout: result.stdout,
              stderr: result.stderr,
            }
          }
          return {
            status: "error",
            type: result.type,
            message: result.message,
          }
        },
      ),

    isRunning: coordinatorProcedure
      .input(IsRunningInputSchema)
      .query(
        async ({ input }): Promise<z.infer<typeof IsRunningOutputSchema>> => {
          const db = getDb(env.RUNNER_DB_PATH)
          const jobMeta = db
            .prepare("SELECT runtime FROM accepted_job WHERE container_name=?")
            .get(input.container_name) as { runtime: string | null } | undefined

          if (jobMeta) {
            const backend = runtimeRegistry.resolveBackendOrSole(
              jobMeta.runtime,
            )
            const inspect = await backend.inspectInstance(input.container_name)
            return { is_running: inspect.running }
          }

          for (const backend of runtimeRegistry.getBackends()) {
            const inspect = await backend.inspectInstance(input.container_name)
            if (inspect.running) return { is_running: true }
          }
          return { is_running: false }
        },
      ),

    kill: coordinatorProcedure
      .input(KillSessionInputSchema)
      .mutation(
        async ({ input }): Promise<z.infer<typeof KillSessionOutputSchema>> => {
          const db = getDb(env.RUNNER_DB_PATH)
          const jobMeta = db
            .prepare(
              "SELECT sidecar_name, network_name, runtime FROM accepted_job WHERE container_name=?",
            )
            .get(input.container_name) as
            | {
                sidecar_name: string | null
                network_name: string | null
                runtime: string | null
              }
            | undefined

          if (jobMeta) {
            const backend = runtimeRegistry.resolveBackendOrSole(
              jobMeta.runtime,
            )
            // killInstance is idempotent — swallow non-ok if already gone.
            await backend.killInstance(input.container_name)
            if (jobMeta.sidecar_name || jobMeta.network_name) {
              // Strictly remove learner + sidecar BEFORE removing the managed
              // `--internal` network and sidecar socket dir.
              await backend.destroyInstance({
                instanceName: input.container_name,
                sidecarName: jobMeta.sidecar_name,
                networkName: jobMeta.network_name,
                cleanupDirs: ["sidecar"],
                bestEffort: true,
              })
            }
          } else {
            for (const backend of runtimeRegistry.getBackends()) {
              await backend.killInstance(input.container_name)
            }
          }

          endSession(db, input.container_name, "cancelled", "cancelled")

          log.info(
            { container_name: input.container_name },
            "terminal-session.killed",
          )
          return { ok: true }
        },
      ),

    verify: coordinatorProcedure
      .input(VerifySessionInputSchema)
      .mutation(
        async ({
          input,
        }): Promise<z.infer<typeof VerifySessionOutputSchema>> => {
          if (!isSafeContainerName(input.container_name)) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "invalid container name",
            })
          }

          const useAdminSock = input.verify_via_admin_sock === true
          const useStdinScript = input.verifyScript !== undefined
          const runContainerVerify =
            useStdinScript ||
            !useAdminSock ||
            input.verify_command !== undefined
          const verifyCommand = input.verify_command ?? DEFAULT_VERIFY_COMMAND
          if (
            runContainerVerify &&
            !useStdinScript &&
            !isSafeVerifyCommand(verifyCommand)
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "invalid verify command",
            })
          }

          const db = getDb(env.RUNNER_DB_PATH)
          const row = db
            .prepare(
              `SELECT ts.socket_path, aj.runtime
                 FROM terminal_session ts
                 LEFT JOIN accepted_job aj ON aj.job_id = ts.job_id
                WHERE ts.container_name=?`,
            )
            .get(input.container_name) as TerminalSessionRow | undefined

          if (!row) {
            return {
              status: "error",
              type: "session_not_running",
              message: "session not found",
            }
          }

          const backend = runtimeRegistry.resolveBackendOrSole(row.runtime)
          const inspect = await backend.inspectInstance(input.container_name)
          if (!inspect.exists || !inspect.running) {
            return {
              status: "error",
              type: "session_not_running",
              message: "session container is not running",
            }
          }

          const timeoutMs = clampExecTimeoutMs(input.timeout_ms ?? 15_000)
          const startedAt = new Date()

          let combinedResult: LiveVerifyResult | undefined
          let integrityRejected = false
          let stdout = ""
          let stderr = ""
          let exitCode = 0

          if (runContainerVerify) {
            const verifyOutcome = useStdinScript
              ? await backend.verifyLive({
                  kind: "script",
                  instanceName: input.container_name,
                  verifyScript: input.verifyScript!,
                  timeoutMs,
                })
              : await backend.verifyLive({
                  kind: "command",
                  instanceName: input.container_name,
                  verifyCommand,
                  timeoutMs,
                })

            if (
              verifyOutcome.status === "tampered" ||
              verifyOutcome.status === "integrity_error"
            ) {
              integrityRejected = true
              combinedResult = verifyOutcome.result
              exitCode = 1
            } else {
              const execResult = verifyOutcome.execResult

              if (execResult.timedOut) {
                db.prepare(
                  "UPDATE terminal_session SET last_exec_at=? WHERE container_name=?",
                ).run(Date.now(), input.container_name)
                return {
                  status: "error",
                  type: "took_too_long",
                  message: "verification timed out",
                }
              }

              if (execResult.outputTooLarge) {
                db.prepare(
                  "UPDATE terminal_session SET last_exec_at=? WHERE container_name=?",
                ).run(Date.now(), input.container_name)
                return {
                  status: "error",
                  type: "session_error",
                  message: "verification output exceeded maximum size",
                }
              }

              combinedResult = parseLiveVerifyOutput({
                stdout: execResult.stdout,
                stderr: execResult.stderr,
                exitCode: execResult.exitCode,
              })
              stdout = execResult.stdout
              stderr = execResult.stderr
              exitCode = execResult.exitCode
            }
          }

          if (useAdminSock && !integrityRejected) {
            if (!backend.verifySidecar) {
              db.prepare(
                "UPDATE terminal_session SET last_exec_at=? WHERE container_name=?",
              ).run(Date.now(), input.container_name)
              return {
                status: "error",
                type: "session_error",
                message: `sidecar verification is not supported by runtime backend "${backend.name}"`,
              }
            }
            const adminOutcome = await backend.verifySidecar({
              instanceName: input.container_name,
              timeoutMs: Math.min(timeoutMs, DEFAULT_SIDECAR_VERIFY_TIMEOUT_MS),
            })
            if (adminOutcome.status === "error") {
              db.prepare(
                "UPDATE terminal_session SET last_exec_at=? WHERE container_name=?",
              ).run(Date.now(), input.container_name)
              return {
                status: "error",
                type:
                  adminOutcome.type === "timeout"
                    ? "took_too_long"
                    : "session_error",
                message: adminOutcome.message,
              }
            }
            combinedResult = combinedResult
              ? combineVerifyResults(combinedResult, adminOutcome.result)
              : adminOutcome.result
            if (!runContainerVerify) {
              stdout = adminOutcome.rawBody
              exitCode = adminOutcome.result.passed ? 0 : 1
            }
          }

          const finishedAt = new Date()

          db.prepare(
            "UPDATE terminal_session SET last_exec_at=? WHERE container_name=?",
          ).run(finishedAt.getTime(), input.container_name)

          const parsed = combinedResult!

          log.info(
            {
              container_name: input.container_name,
              delivery:
                useAdminSock && runContainerVerify
                  ? "combined"
                  : useAdminSock
                    ? "admin_sock"
                    : useStdinScript
                      ? "stdin"
                      : "command",
              ...(runContainerVerify && !useStdinScript
                ? { verify_command: verifyCommand }
                : {}),
              passed: parsed.passed,
              score: parsed.score,
              max_score: parsed.max_score,
            },
            "terminal-session.verified",
          )

          return {
            status: "success",
            result: parsed,
            stdout,
            stderr,
            exit_code: exitCode,
            started_at: startedAt.toISOString(),
            finished_at: finishedAt.toISOString(),
          }
        },
      ),
  })
}

export const terminalSessionsRouter = createTerminalSessionsRouter()
