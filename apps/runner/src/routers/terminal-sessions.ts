// ==========================================
// terminalSessions.* — Coordinator → Runner (session-mode dispatch)
//
// Implements the four session-lifecycle procedures:
//
//   create    → launches the entrypoint container in session mode and
//               registers the accepted_job + container + terminal_session
//               rows. Returns synchronously after `docker run -d` succeeds.
//
//   exec      → POSTs a command to the entrypoint's unix socket at
//               {WORKING_DIR}/sessions/{container}/main.sock, writes a
//               command_log row, and surfaces the typed result/error.
//
//   isRunning → `docker inspect --format {{.State.Running}}` wrapper.
//
//   kill      → docker container kill + mark accepted_job cancelled +
//               flip container to removed + enqueue cleanup_pending.
//
// Container names are ALWAYS provided by the coordinator (it owns the
// `easyshell-{uuid}` namespace) — the runner never generates them.
//
// Mirrors the original Go session-manager handlers under
// apps/session-manager/handlers/{create,exec,is-running,kill}/ but uses
// the typed argv adapter in docker/cli.ts (no `sh -c "docker ..."` shell
// interpolation, no injection surface).
// ==========================================

import fs from "node:fs"
import http from "node:http"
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
import {
  dockerHasReadOnlyMount,
  dockerInspect,
  dockerKill,
  dockerNetworkCreateInternal,
  dockerRun,
  ensureImageAvailable,
  isSafeContainerName,
  isSafeVerifyCommand,
  MANAGED_LABEL,
  OWNER_LABEL,
  SESSION_EXPIRES_LABEL,
} from "../docker/cli"
import { env } from "../env"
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
  tryReserveSession,
} from "../services/capacity"
import { clearInFlight, markInFlight } from "../services/in-flight"
import { parseLiveVerifyOutput } from "../services/live-verify"
import {
  clampExecTimeoutMs,
  ResourceLimitError,
  validateAndClampResourceLimits,
} from "../services/resource-limits"
import { endSession } from "../services/session-lifecycle"
import {
  cleanupSidecarResources,
  managedNetworkName,
  SidecarConfigError,
  sidecarContainerName,
  validateAndClampSidecarSpec,
  waitForSidecarReady,
  type ValidatedSidecarSpec,
} from "../services/sidecar-lifecycle"
import {
  combineVerifyResults,
  DEFAULT_SIDECAR_VERIFY_TIMEOUT_MS,
  SIDECAR_ADMIN_MOUNT_PATH,
  sidecarAdminSocketPath,
  sidecarSocketDir,
  verifyViaAdminSocket,
} from "../services/sidecar-verify"
import {
  prepareTrustedShellDir,
  runHardenedVerifyCommand,
  runHardenedVerifyScript,
  TRUSTED_SHELL_MOUNT_DIR,
} from "../services/verify-hardening"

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

// ─── Unix socket exec helper ─────────────────────────────────────────────────
//
// Mirrors apps/session-manager/handlers/exec/exec.go:51-110 — POST the raw
// command string to the entrypoint daemon and decode its JSON response.
// The entrypoint protocol (see packages/session-manager-client/types.ts) is:
//   200 OK  → body is JSON {"stdout": "...", "stderr": "..."}
//   423 Locked → another command is still running in this container
//   5xx     → container error (body may contain the entrypoint's message)
//
// All errors are returned as a typed discriminated union so the tRPC
// procedure can write a precise command_log row without a try/catch.

type SocketExecResult =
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

/** Session containers live this long, matching the website's session expiry. */
const SESSION_LIFETIME_MS = 60 * 60 * 1000
/** Upper bound for one exec response from a session daemon. */
const MAX_EXEC_RESPONSE_BYTES = 1024 * 1024
// Linux O_PATH (not exported by node:fs); same value on x86_64 and arm64.
const O_PATH = 0o10000000

/**
 * Open the session socket without following symlinks. The session directory
 * is writable by user code inside the container, so a planted symlink could
 * otherwise redirect the runner to another session's socket. The returned
 * descriptor is dialed through /proc/self/fd, so swapping the file after the
 * check cannot change what is connected.
 */
function openSessionSocket(socketPath: string): number | null {
  let fd: number
  try {
    fd = fs.openSync(socketPath, O_PATH | fs.constants.O_NOFOLLOW)
  } catch {
    return null
  }
  if (!fs.fstatSync(fd).isSocket()) {
    fs.closeSync(fd)
    return null
  }
  return fd
}

function execViaSocket(
  socketPath: string,
  command: string,
  timeoutMs: number,
): Promise<SocketExecResult> {
  return new Promise<SocketExecResult>((resolve) => {
    const fd = openSessionSocket(socketPath)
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
    const settle = (result: SocketExecResult): void => {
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

// ─── SQLite row shapes ───────────────────────────────────────────────────────

type TerminalSessionRow = {
  socket_path: string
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

function mapExitStatus(result: SocketExecResult): string {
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

// ─── Router ──────────────────────────────────────────────────────────────────

export const terminalSessionsRouter = router({
  create: coordinatorProcedure
    .input(CreateSessionInputSchema)
    .mutation(
      async ({ input }): Promise<z.infer<typeof CreateSessionOutputSchema>> => {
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

        if (!tryReserveSession()) {
          const capacity = getCapacity()
          log.warn(
            {
              container_name: input.container_name,
              used: capacity.session_used,
              max: capacity.session_max,
            },
            "terminal-session.at-capacity",
          )
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: "runner at session capacity",
          })
        }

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
            await cleanupSidecarResources({
              ...(learnerAttempted
                ? { containerName: input.container_name }
                : {}),
              ...(sidecarAttempted && sidecarName ? { sidecarName } : {}),
              ...(networkCreated && networkName ? { networkName } : {}),
              workingDir: env.WORKING_DIR,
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
              (container_name, reason, queued_at, sidecar_name, network_name)
              VALUES (?,?,?,?,?)`,
          ).run(
            input.container_name,
            "finished",
            Date.now(),
            sidecarName,
            networkName,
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
          // Use INSERT OR IGNORE so a retried create on an existing container
          // is idempotent — the docker run below is also a no-op for an
          // already-running container (it'll fail with "name already in use"
          // which is surfaced as a normal docker-run failure).
          db.transaction(() => {
            db.prepare(
              `INSERT OR IGNORE INTO accepted_job
              (job_id, container_name, image, mode, status, accepted_at, sidecar_name, network_name)
              VALUES (?,?,?,?,?,?,?,?)`,
            ).run(
              jobId,
              input.container_name,
              input.image,
              "session",
              "starting",
              now,
              sidecarName,
              networkName,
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
            await ensureImageAvailable(input.image)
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
              await ensureImageAvailable(validatedSidecar.image)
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
            const netRes = await dockerNetworkCreateInternal(
              networkName,
              input.container_name,
            )
            if (!netRes.ok) {
              const errMsg = `sidecar network create failed: ${netRes.error ?? "unknown error"}`
              await rollbackFailedCreate(errMsg)
              log.error(
                { container_name: input.container_name, error: netRes.error },
                "terminal-session.sidecar-network-failed",
              )
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: errMsg,
              })
            }
            networkCreated = true

            const sidecarDir = sidecarSocketDir(
              env.WORKING_DIR,
              input.container_name,
            )
            fs.mkdirSync(sidecarDir, { recursive: true })
            // Never mounted into the learner container; writable by the
            // userns-remapped sidecar process to bind `/run/easyshell-admin/admin.sock`.
            fs.chmodSync(sidecarDir, 0o777)

            sidecarAttempted = true
            let sidecarRun: Awaited<ReturnType<typeof dockerRun>>
            try {
              sidecarRun = await dockerRun({
                containerName: sidecarName,
                image: validatedSidecar.image,
                mode: "sidecar",
                passEntrypointMode: false,
                autoRemove: false,
                detach: true,
                managedNetwork: networkName,
                networkAlias: validatedSidecar.alias,
                memoryMb: validatedSidecar.memoryMb,
                cpus: validatedSidecar.cpus,
                pidsLimit: validatedSidecar.pidsLimit,
                readOnly: validatedSidecar.readOnly,
                extraVolumes: [`${sidecarDir}:${SIDECAR_ADMIN_MOUNT_PATH}`],
                labels: {
                  [MANAGED_LABEL]: "true",
                  [OWNER_LABEL]: input.container_name,
                },
                timeoutMs: 120_000,
                pull: false,
              })
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err)
              await rollbackFailedCreate(`sidecar docker run failed: ${msg}`)
              log.error(
                {
                  container_name: input.container_name,
                  sidecar_name: sidecarName,
                  error: msg,
                },
                "terminal-session.sidecar-create-error",
              )
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: `sidecar docker run failed: ${msg}`,
              })
            }

            if (sidecarRun.exitCode !== 0) {
              await rollbackFailedCreate(
                `sidecar docker run failed: ${sidecarRun.stderr}`,
              )
              log.error(
                {
                  container_name: input.container_name,
                  sidecar_name: sidecarName,
                  exit_code: sidecarRun.exitCode,
                  stderr: sidecarRun.stderr,
                },
                "terminal-session.sidecar-create-failed",
              )
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: `sidecar docker run failed: ${sidecarRun.stderr}`,
              })
            }

            try {
              await waitForSidecarReady({
                containerName: input.container_name,
                sidecarName,
                workingDir: env.WORKING_DIR,
                verifyViaAdminSock: validatedSidecar.verifyViaAdminSock,
              })
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err)
              await rollbackFailedCreate(`sidecar readiness failed: ${msg}`)
              log.error(
                {
                  container_name: input.container_name,
                  sidecar_name: sidecarName,
                  error: msg,
                },
                "terminal-session.sidecar-not-ready",
              )
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: `sidecar readiness failed: ${msg}`,
              })
            }
          }

          // docker run -d --rm --name {name} -m 64m --cpus 0.1
          //            -v {sessionDir}:/tmp/easyshell {image} -mode session
          const trustedShellMount = prepareTrustedShellDir(env.WORKING_DIR)
          const extraVolumes = [`${sessionDir}:/tmp/easyshell`]
          if (trustedShellMount) {
            extraVolumes.push(trustedShellMount.volumeMount)
          }
          learnerAttempted = true
          let result: Awaited<ReturnType<typeof dockerRun>>
          try {
            result = await dockerRun({
              containerName: input.container_name,
              image: input.image,
              mode: "session",
              memoryMb: validatedLimits.memoryMb,
              cpus: validatedLimits.cpus,
              ...(networkName
                ? { managedNetwork: networkName }
                : { networkMode: validatedLimits.networkMode }),
              extraVolumes,
              detach: true,
              labels: {
                [SESSION_EXPIRES_LABEL]: String(
                  Math.floor((now + SESSION_LIFETIME_MS) / 1000),
                ),
                ...(input.runtime
                  ? { "easyshell.runtime": input.runtime }
                  : {}),
              },
              // Image availability is ensured upfront via ensureImageAvailable.
              timeoutMs: 120_000,
              pull: false,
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
          // its container was being pulled or created. Promote job + container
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
            await dockerKill(input.container_name)
            if (sidecarName || networkName) {
              await cleanupSidecarResources({
                containerName: input.container_name,
                sidecarName,
                networkName,
                workingDir: env.WORKING_DIR,
              })
            }
            db.prepare(
              `INSERT OR IGNORE INTO cleanup_pending
                (container_name, reason, queued_at, sidecar_name, network_name)
                VALUES (?,?,?,?,?)`,
            ).run(
              input.container_name,
              "cancelled",
              Date.now(),
              sidecarName,
              networkName,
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
            { container_name: input.container_name },
            "terminal-session.created",
          )
          return { ok: true }
        } finally {
          if (slotHeld) {
            decrementSession()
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
            "SELECT socket_path FROM terminal_session WHERE container_name=?",
          )
          .get(input.container_name) as TerminalSessionRow | undefined

        const startedAt = Date.now()

        if (!row) {
          const finishedAt = Date.now()
          // Still write a command_log entry — the operator wants to see
          // the attempt even if we never reached the socket.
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

        const execTimeoutMs = clampExecTimeoutMs(input.timeout_ms)
        const result = await execViaSocket(
          row.socket_path,
          input.command,
          execTimeoutMs,
        )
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
        return { status: "error", type: result.type, message: result.message }
      },
    ),

  isRunning: coordinatorProcedure
    .input(IsRunningInputSchema)
    .query(
      async ({ input }): Promise<z.infer<typeof IsRunningOutputSchema>> => {
        const inspect = await dockerInspect(input.container_name)
        return { is_running: inspect.running }
      },
    ),

  kill: coordinatorProcedure
    .input(KillSessionInputSchema)
    .mutation(
      async ({ input }): Promise<z.infer<typeof KillSessionOutputSchema>> => {
        const db = getDb(env.RUNNER_DB_PATH)
        const jobMeta = db
          .prepare(
            "SELECT sidecar_name, network_name FROM accepted_job WHERE container_name=?",
          )
          .get(input.container_name) as
          | { sidecar_name: string | null; network_name: string | null }
          | undefined
        // docker container kill is idempotent at the cli adapter level —
        // it returns ok:false if the container is already gone but does
        // not throw. We swallow that and continue to the SQLite updates
        // because the desired terminal state is the same either way.
        await dockerKill(input.container_name)
        if (jobMeta?.sidecar_name || jobMeta?.network_name) {
          // Strictly remove learner + sidecar containers BEFORE removing the
          // managed `--internal` network and sidecar socket dir.
          await cleanupSidecarResources({
            containerName: input.container_name,
            sidecarName: jobMeta.sidecar_name,
            networkName: jobMeta.network_name,
            workingDir: env.WORKING_DIR,
          })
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
      async ({ input }): Promise<z.infer<typeof VerifySessionOutputSchema>> => {
        if (!isSafeContainerName(input.container_name)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "invalid container name",
          })
        }

        const useAdminSock = input.verify_via_admin_sock === true
        const useStdinScript = input.verifyScript !== undefined
        const runContainerVerify =
          useStdinScript || !useAdminSock || input.verify_command !== undefined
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
            "SELECT socket_path FROM terminal_session WHERE container_name=?",
          )
          .get(input.container_name) as TerminalSessionRow | undefined

        if (!row) {
          return {
            status: "error",
            type: "session_not_running",
            message: "session not found",
          }
        }

        const inspect = await dockerInspect(input.container_name)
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
            ? await runHardenedVerifyScript({
                containerName: input.container_name,
                verifyScript: input.verifyScript!,
                timeoutMs,
                useTrustedShell: await dockerHasReadOnlyMount(
                  input.container_name,
                  TRUSTED_SHELL_MOUNT_DIR,
                ),
              })
            : await runHardenedVerifyCommand({
                containerName: input.container_name,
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
          const adminOutcome = await verifyViaAdminSocket(
            sidecarAdminSocketPath(env.WORKING_DIR, input.container_name),
            {
              timeoutMs: Math.min(timeoutMs, DEFAULT_SIDECAR_VERIFY_TIMEOUT_MS),
            },
          )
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
