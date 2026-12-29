// ==========================================
// jobs.* — Coordinator → Runner dispatch
//
// Implements the submission-mode lifecycle via the pluggable `RuntimeBackend`
// interface resolved from `RuntimeRegistry`:
//
//   accept → validate runtime/limits/sidecar, enqueue the job, spawn the
//            detached submission pipeline in the background, and return
//            IMMEDIATELY ({status: accepted|at_capacity|duplicate}).
//            The pipeline starts a detached hold instance with `/input.sh:ro`,
//            waits for boot scripts and optional `/daemon` readiness, executes
//            the learner's script via `backend.exec` (as non-root `65534:65534`
//            for `alpine-shell`), snapshots `/home` from the host via
//            `backend.snapshotHome`, optionally runs hardened `verify_script`
//            via `backend.verifyLive` (plus optional sidecar `admin.sock`
//            verification short-circuited on tamper), and always tears down
//            the instance in `finally`.
//
//   get    → return the current SQLite-backed status row mapped onto the
//            jobs.get discriminated union.
//
//   cancel → mark the SQLite row cancelled, then kill via the owning backend.
//            Reports back whether the instance was actually running.
//
// Capacity is owned by services/capacity.ts — the in-memory counter
// shared with the heartbeat loop and the health.capacity tRPC procedure.
// The accept gate increments BEFORE spawning so two parallel accepts
// cannot both squeak past the limit; the background runner's finally
// block decrements exactly once after the runtime lifecycle ends.
// ==========================================

import fs from "node:fs"
import path from "node:path"
import { initTRPC, TRPCError } from "@trpc/server"
import type { z } from "zod"

import { createLogger } from "@easyshell/logger"
import type {
  ExtraDiskSpec,
  LiveVerifyResult,
  ProblemRuntime,
} from "@easyshell/problems/schema"

import { type Context } from "../context"
import { getDb } from "../db/sqlite"
import { isSafeContainerName } from "../docker/cli"
import { env } from "../env"
import {
  createDefaultRuntimeRegistry,
  UnsupportedRuntimeError,
  type RuntimeBackend,
  type RuntimeRegistry,
} from "../runtime"
import {
  AcceptJobInputSchema,
  AcceptJobOutputSchema,
  AT_CAPACITY_EXIT_CODE,
  CancelJobInputSchema,
  CancelJobOutputSchema,
  GetJobInputSchema,
  GetJobOutputSchema,
  LiveVerifyResultSchema,
  OOM_EXIT_CODE,
  OOM_STDERR_MESSAGE,
} from "../schemas"
import {
  decrementSubmission,
  getCapacity,
  getRuntimeSubmissionCap,
  getRuntimeSubmissionUsed,
  isDraining,
  tryReserveSubmission,
} from "../services/capacity"
import { describeError } from "../services/error-details"
import {
  estimateRuntimeMemoryMb,
  getHostMemoryStats,
  hasMemoryHeadroom,
  releaseWarmupMemory,
  reserveWarmupMemory,
} from "../services/host-memory"
import { clearInFlight, markInFlight } from "../services/in-flight"
import { parseLiveVerifyOutput } from "../services/live-verify"
import {
  clampExecTimeoutMs,
  ResourceLimitError,
  validateAndClampResourceLimits,
  type NetworkMode,
} from "../services/resource-limits"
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
import { pushGradedResult, resumeGivenUp } from "../workers/push-retry"

const log = createLogger("runner:jobs")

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

// ─── SQLite row shapes (for narrowing better-sqlite3's `any` returns) ────────

type AcceptedJobRow = {
  job_id: string
  status: string
  stdout?: string | null
  stderr?: string | null
  exit_code?: number | null
  fs?: string | null
  verify_result?: string | null
  error_message?: string | null
  started_at?: number | null
  finished_at?: number | null
}

/** Pulling the testcase image (an infrastructure step, retried on failure). */
const IMAGE_PULL_TIMEOUT_MS = 120_000
/** Starting the detached `-mode hold` instance (infra step). */
const CONTAINER_START_TIMEOUT_MS = 30_000
/** Waiting for boot scripts and optional `/daemon` on port 4000. */
const SUBMISSION_READY_TIMEOUT_MS = 10_000
const SUBMISSION_READY_POLL_MS = 100
const READINESS_PROBE_TIMEOUT_MS = 5_000
/** Taking a host-side `/home` snapshot. */
const SNAPSHOT_TIMEOUT_MS = 15_000
/** Unprivileged UID:GID (`nobody:nogroup`) used to execute `alpine-shell` learner scripts. */
export const UNPRIVILEGED_LEARNER_USER = "65534:65534"
/** Command executed as root before unprivileged `alpine-shell` scripts so `/home` is writable. */
export const UNPRIVILEGED_HOME_PREP_SCRIPT =
  "if [ -d /home ]; then chown -Rh 65534:65534 /home; fi"
/** Reported exit code for a timed-out or oversized run; coordinator never passes it. */
const TIMED_OUT_EXIT_CODE = -1
export { OOM_EXIT_CODE, OOM_STDERR_MESSAGE }
/**
 * Starts the error of a job that failed once the learner's script was running, if
 * the script may be the cause. The website looks for it when it scores an exam.
 */
const SCRIPT_STARTED_PREFIX = "after the script started: "
const NOT_THE_SCRIPT_PREFIX = "not the script's fault: "
/** Upper bound on learner stdout/stderr, snapshot JSON, and verifier output. */
const MAX_OUTPUT_BYTES = 1024 * 1024
/** Daemon port used by HTTP problem daemons (side-effect-free TCP probe). */
const DAEMON_PORT = 4000
const DAEMON_PORT_HEX = DAEMON_PORT.toString(16).toUpperCase().padStart(4, "0")

/**
 * Side-effect-free readiness probe for detached submission instances:
 *   - waits for optional boot scripts (`/easyshell-*-boot.sh`) to finish and self-delete
 *   - returns 0 immediately when no executable `/daemon` is present
 *   - when `/daemon` exists, checks TCP port 4000 via `nc -z` or `/proc/net/tcp*`
 *     without sending any HTTP request (preserving daemon request counters).
 */
export const SUBMISSION_READINESS_PROBE_SCRIPT = [
  "if [ -e /easyshell-problem-boot.sh ] || [ -e /easyshell-testcase-boot.sh ]; then exit 1; fi",
  "if [ ! -x /daemon ]; then exit 0; fi",
  `if nc -z 127.0.0.1 ${DAEMON_PORT} 2>/dev/null; then exit 0; fi`,
  `if grep -qE ':${DAEMON_PORT_HEX}[[:space:]]+[0-9A-Fa-f]+:[0-9A-Fa-f]+[[:space:]]+0A' /proc/net/tcp /proc/net/tcp6 2>/dev/null; then exit 0; fi`,
  "exit 1",
].join("; ")

function isJobCancelled(db: ReturnType<typeof getDb>, jobId: string): boolean {
  const current = db
    .prepare("SELECT status FROM accepted_job WHERE job_id=?")
    .get(jobId) as { status: string } | undefined
  return current?.status === "cancelled"
}

function recordOomResult(
  db: ReturnType<typeof getDb>,
  jobId: string,
  finishedAt: number,
): void {
  db.prepare(
    `UPDATE accepted_job SET
      status='succeeded', finished_at=?, exit_code=?, stdout=?, stderr=?, fs=?, verify_result=?
      WHERE job_id=? AND status != 'cancelled'`,
  ).run(finishedAt, OOM_EXIT_CODE, "", OOM_STDERR_MESSAGE, "{}", null, jobId)
  log.info(
    { job_id: jobId, exit_code: OOM_EXIT_CODE },
    "job.submission.oom-killed",
  )
}

function recordLimitExceededResult(
  db: ReturnType<typeof getDb>,
  jobId: string,
  finishedAt: number,
  message: string,
): void {
  db.prepare(
    `UPDATE accepted_job SET
      status='succeeded', finished_at=?, exit_code=?, stdout=?, stderr=?, fs=?, verify_result=?
      WHERE job_id=? AND status != 'cancelled'`,
  ).run(finishedAt, TIMED_OUT_EXIT_CODE, "", message, "{}", null, jobId)
}

/**
 * The only writer of `status='failed'` for submissions. `atCapacity` must come
 * from host admission code, never from `message`; `exit_code` is always written
 * so no earlier value can be mistaken for the marker.
 */
function recordFailedResult(
  db: ReturnType<typeof getDb>,
  jobId: string,
  message: string,
  opts: { atCapacity: boolean } = { atCapacity: false },
): void {
  db.prepare(
    "UPDATE accepted_job SET status='failed', finished_at=?, exit_code=?, error_message=? WHERE job_id=? AND status != 'cancelled'",
  ).run(
    Date.now(),
    opts.atCapacity ? AT_CAPACITY_EXIT_CODE : null,
    message,
    jobId,
  )
}

function parseStoredVerifyResult(
  raw: string | null | undefined,
): LiveVerifyResult | undefined {
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    const validated = LiveVerifyResultSchema.safeParse(parsed)
    return validated.success ? validated.data : undefined
  } catch {
    return undefined
  }
}

async function waitForSubmissionContainerReady(
  db: ReturnType<typeof getDb>,
  jobId: string,
  containerName: string,
  backend: RuntimeBackend,
): Promise<"ready" | "cancelled"> {
  const deadline = Date.now() + SUBMISSION_READY_TIMEOUT_MS
  while (true) {
    if (isJobCancelled(db, jobId)) {
      return "cancelled"
    }
    const probe = await backend.exec({
      instanceName: containerName,
      command: ["sh", "-c", SUBMISSION_READINESS_PROBE_SCRIPT],
      timeoutMs: READINESS_PROBE_TIMEOUT_MS,
    })
    if (probe.exitCode === 0 && !probe.timedOut) {
      return "ready"
    }
    if (isJobCancelled(db, jobId)) {
      return "cancelled"
    }
    const inspect = await backend.inspectInstance(containerName)
    if (!inspect.exists || !inspect.running) {
      throw new Error("submission container exited before becoming ready")
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `submission container did not become ready within ${SUBMISSION_READY_TIMEOUT_MS}ms`,
      )
    }
    await new Promise((r) => setTimeout(r, SUBMISSION_READY_POLL_MS))
  }
}

// ─── Background submission runner ────────────────────────────────────────────
//
// Kicks off the detached submission pipeline in an async IIFE. Does NOT await
// — the tRPC handler returns "accepted" immediately and this work continues
// in the background. All terminal state is written to SQLite; the push-retry
// worker is responsible for relaying it to the coordinator (graded results
// straight away, everything else on its next tick).

function runSubmissionJob(params: {
  backend: RuntimeBackend
  jobId: string
  containerName: string
  image: string
  input: string
  verifyScript?: string
  memoryMb: number
  cpus: number
  networkMode: NetworkMode
  timeoutMs: number
  extraDisks?: ExtraDiskSpec[]
  rootfsSizeMb?: number
  runtime?: ProblemRuntime
  sidecar?: ValidatedSidecarSpec
  sidecarName?: string | null
  networkName?: string | null
}): void {
  const {
    backend,
    jobId,
    containerName,
    image,
    input,
    verifyScript,
    memoryMb,
    cpus,
    networkMode,
    timeoutMs,
    extraDisks,
    rootfsSizeMb,
    runtime,
    sidecar,
    sidecarName,
    networkName,
  } = params
  const db = getDb(env.RUNNER_DB_PATH)
  markInFlight(jobId)

  void (async () => {
    const containerDir = path.join(
      env.WORKING_DIR,
      "submissions",
      containerName,
    )
    const inputPath = path.join(containerDir, "input.sh")
    let networkCreated = false
    let sidecarAttempted = false
    let containerAttempted = false
    let scriptStarted = false

    const recordRunFailure = async (message: string) => {
      // A server that is shutting down stops the script too, and isn't its fault.
      let prefix = ""
      if (scriptStarted) {
        const healthy = await backend.checkHealth().then(
          () => true,
          () => false,
        )
        prefix =
          healthy && !isDraining()
            ? SCRIPT_STARTED_PREFIX
            : NOT_THE_SCRIPT_PREFIX
      }
      recordFailedResult(db, jobId, `${prefix}${message}`)
    }

    try {
      if (!isSafeContainerName(containerName)) {
        throw new Error("invalid container name")
      }
      fs.mkdirSync(containerDir, { recursive: true })
      fs.writeFileSync(inputPath, input)
      // Read-only permissions on host + `:ro` bind mount ensure untrusted
      // learner code cannot tamper with `/input.sh` or any runner artifact.
      fs.chmodSync(inputPath, 0o444)

      // Transition: accepted → running. started_at is set ONCE here.
      db.prepare(
        "UPDATE accepted_job SET status='running', started_at=? WHERE job_id=?",
      ).run(Date.now(), jobId)
      db.prepare(
        "UPDATE container SET docker_state='running' WHERE container_name=?",
      ).run(containerName)

      try {
        await backend.prepareImage(image, {
          coldPullTimeoutMs: IMAGE_PULL_TIMEOUT_MS,
          ...(runtime !== undefined ? { runtime } : {}),
          ...(rootfsSizeMb !== undefined ? { rootfsSizeMb } : {}),
        })
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        throw new Error(`image pull failed: ${msg}`)
      }

      if (sidecar && sidecarName && networkName) {
        if (!backend.startSidecar) {
          throw new Error(
            `sidecars are not supported by runtime backend "${backend.name}"`,
          )
        }
        if (sidecar.image !== image) {
          try {
            await backend.prepareImage(sidecar.image, {
              coldPullTimeoutMs: IMAGE_PULL_TIMEOUT_MS,
            })
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err)
            throw new Error(`sidecar image pull failed: ${msg}`)
          }
        }

        const sidecarResult = await backend.startSidecar({
          ownerInstanceName: containerName,
          sidecarName,
          networkName,
          spec: sidecar,
          timeoutMs: CONTAINER_START_TIMEOUT_MS,
          isCancelled: () => isJobCancelled(db, jobId),
        })
        networkCreated = sidecarResult.networkCreated
        sidecarAttempted = sidecarResult.sidecarAttempted

        if (sidecarResult.status === "cancelled") {
          log.info({ job_id: jobId }, "job.submission.cancelled")
          return
        }

        if (sidecarResult.status === "error") {
          if (sidecarResult.stage === "network") {
            throw new Error(
              `sidecar network create failed: ${sidecarResult.message}`,
            )
          }
          if (sidecarResult.stage === "run") {
            const detail = (
              sidecarResult.stderr ?? sidecarResult.message
            ).slice(0, 500)
            throw new Error(
              `sidecar docker run failed (exit ${sidecarResult.exitCode ?? 1}): ${detail}`,
            )
          }
          throw new Error(sidecarResult.message)
        }
      }

      if (isJobCancelled(db, jobId)) {
        log.info({ job_id: jobId }, "job.submission.cancelled")
        return
      }

      // 1. Start the throwaway submission instance detached (`-mode hold`),
      //    preserving OOM inspectability until `finally` tears it down.
      containerAttempted = true
      const startTimeoutMs =
        runtime === "k8s-cluster"
          ? Math.max(CONTAINER_START_TIMEOUT_MS, 60_000)
          : CONTAINER_START_TIMEOUT_MS
      const startResult = await backend.startInstance({
        mode: "submission",
        instanceName: containerName,
        image,
        runtime,
        limits: {
          memoryMb,
          cpus,
          networkMode,
          ...(extraDisks !== undefined ? { extraDisks } : {}),
          ...(rootfsSizeMb !== undefined ? { rootfsSizeMb } : {}),
        },
        inputPath,
        managedNetwork: networkName,
        timeoutMs: startTimeoutMs,
        memoryReservationKey: jobId,
      })

      if (isJobCancelled(db, jobId)) {
        log.info({ job_id: jobId }, "job.submission.cancelled")
        return
      }

      if (startResult.exitCode !== 0) {
        const atCapacity = startResult.atCapacity === true
        const detail = startResult.stderr.slice(0, 500)
        recordFailedResult(
          db,
          jobId,
          atCapacity
            ? `runner at capacity: ${detail}`
            : `docker run failed (exit ${startResult.exitCode}): ${detail}`,
          { atCapacity },
        )
        log.warn(
          { job_id: jobId, exit_code: startResult.exitCode },
          atCapacity ? "job.submission.at-capacity" : "job.submission.failed",
        )
        return
      }

      // 2. Wait for boot scripts and optional `/daemon` on port 4000.
      const readiness = await waitForSubmissionContainerReady(
        db,
        jobId,
        containerName,
        backend,
      )
      if (readiness === "cancelled") {
        log.info({ job_id: jobId }, "job.submission.cancelled")
        return
      }

      // 2b. `alpine-shell` submissions never require root inside the instance;
      //     hand `/home` ownership to `nobody` (`65534:65534`) so the learner
      //     script runs unprivileged and cannot write to `/entrypoint`, `/bin`,
      //     `/usr`, `/etc`, or signal/inspect `/daemon`. `linux-container` and
      //     other system-admin runtimes legitimately require uid 0 and are
      //     protected by host-side snapshots + integrity checks + `:ro` shell.
      const runAsUnprivileged =
        runtime === undefined || runtime === "alpine-shell"
      if (runAsUnprivileged) {
        const prepResult = await backend.exec({
          instanceName: containerName,
          command: ["sh", "-c", UNPRIVILEGED_HOME_PREP_SCRIPT],
          timeoutMs: READINESS_PROBE_TIMEOUT_MS,
        })
        if (isJobCancelled(db, jobId)) {
          log.info({ job_id: jobId }, "job.submission.cancelled")
          return
        }
        if (prepResult.exitCode !== 0 || prepResult.timedOut) {
          throw Object.assign(
            new Error(
              `failed to prepare /home for unprivileged execution (exit ${prepResult.exitCode}): ${prepResult.stderr.slice(0, 300)}`,
            ),
            { code: prepResult.exitCode },
          )
        }
      }

      // 3. Execute the learner's script directly via `backend.exec`, capturing
      //    stdout, stderr, and exit code outside any learner-writable file.
      scriptStarted = true
      const execResult = await backend.exec({
        instanceName: containerName,
        command: ["sh", "/input.sh"],
        workdir: "/home",
        ...(runAsUnprivileged
          ? { user: UNPRIVILEGED_LEARNER_USER, env: ["HOME=/home"] }
          : {}),
        timeoutMs,
        maxOutputBytes: MAX_OUTPUT_BYTES,
      })

      // If `jobs.cancel` killed the instance (which also produces exit 137),
      // keep the row in `cancelled` rather than misclassifying it as OOM or failed.
      if (isJobCancelled(db, jobId)) {
        log.info({ job_id: jobId }, "job.submission.cancelled")
        return
      }

      if (execResult.timedOut || execResult.outputTooLarge) {
        const finishedAt = Date.now()
        recordLimitExceededResult(
          db,
          jobId,
          finishedAt,
          execResult.timedOut
            ? `Timed out after ${timeoutMs / 1000} seconds.`
            : "Output too large.",
        )
        log.info({ job_id: jobId }, "job.submission.timed-out")
        return
      }

      // Stopping a server also stops the script, which looks like it failed or ran
      // out of memory. Running it again costs nothing if it did.
      if (isDraining() && execResult.exitCode !== 0) {
        throw new Error("the runner was stopped during the run")
      }

      const execOomKilled =
        execResult.oomKilled === true ||
        execResult.exitCode === OOM_EXIT_CODE ||
        (execResult.exitCode !== 0 &&
          (await backend.isOomKilled(containerName)))

      if (execOomKilled) {
        recordOomResult(db, jobId, Date.now())
        return
      }

      // 4. Snapshot `/home` strictly from the host via `backend.snapshotHome`
      //    (NEVER executing `/entrypoint` or any binary inside the tainted instance).
      const snapshotResult = await backend.snapshotHome(containerName, {
        timeoutMs: SNAPSHOT_TIMEOUT_MS,
        maxBytes: MAX_OUTPUT_BYTES,
      })

      if (isJobCancelled(db, jobId)) {
        log.info({ job_id: jobId }, "job.submission.cancelled")
        return
      }

      if (snapshotResult.status === "too_large") {
        recordLimitExceededResult(db, jobId, Date.now(), "Output too large.")
        log.info({ job_id: jobId }, "job.submission.snapshot-too-large")
        return
      }

      if (snapshotResult.status === "timeout") {
        await recordRunFailure("fs snapshot timed out")
        log.warn({ job_id: jobId }, "job.submission.snapshot-timeout")
        return
      }

      if (snapshotResult.status === "error") {
        if (await backend.isOomKilled(containerName)) {
          recordOomResult(db, jobId, Date.now())
          return
        }
        await recordRunFailure(
          `fs snapshot failed: ${snapshotResult.message.slice(0, 500)}`,
        )
        log.warn(
          { job_id: jobId, ...snapshotResult.details },
          "job.submission.snapshot-failed",
        )
        return
      }

      const fsMap = snapshotResult.fs

      // 5. Optional host-piped stdin `verify_script`, guarded by backend
      //    integrity checks, clean env, and `:ro` trusted shell when mounted.
      let verifyResult: LiveVerifyResult | undefined
      let integrityRejected = false
      if (verifyScript !== undefined) {
        const verifyOutcome = await backend.verifyLive({
          kind: "script",
          instanceName: containerName,
          verifyScript,
          timeoutMs: clampExecTimeoutMs(timeoutMs),
          maxOutputBytes: MAX_OUTPUT_BYTES,
          useTrustedShell: startResult.hasTrustedShell,
        })

        if (isJobCancelled(db, jobId)) {
          log.info({ job_id: jobId }, "job.submission.cancelled")
          return
        }

        if (verifyOutcome.status === "tampered") {
          integrityRejected = true
          verifyResult = verifyOutcome.result
        } else if (verifyOutcome.status === "integrity_error") {
          if (await backend.isOomKilled(containerName)) {
            recordOomResult(db, jobId, Date.now())
            return
          }
          integrityRejected = true
          verifyResult = verifyOutcome.result
        } else {
          const verifyExec = verifyOutcome.execResult
          const verifyOomKilled =
            verifyExec.oomKilled === true ||
            verifyExec.exitCode === OOM_EXIT_CODE ||
            (verifyExec.exitCode !== 0 &&
              (await backend.isOomKilled(containerName)))
          if (verifyOomKilled) {
            recordOomResult(db, jobId, Date.now())
            return
          }

          if (verifyExec.timedOut) {
            verifyResult = {
              passed: false,
              score: 0,
              max_score: 1,
              checks: [
                {
                  name: "Verification",
                  passed: false,
                  message: "Verification timed out.",
                },
              ],
            }
          } else if (verifyExec.outputTooLarge) {
            verifyResult = {
              passed: false,
              score: 0,
              max_score: 1,
              checks: [
                {
                  name: "Verification",
                  passed: false,
                  message: "Verification output exceeded maximum size.",
                },
              ],
            }
          } else {
            verifyResult = parseLiveVerifyOutput({
              stdout: verifyExec.stdout,
              stderr: verifyExec.stderr,
              exitCode: verifyExec.exitCode,
            })
          }
        }
      }

      // 5b. Optional runner-only sidecar `admin.sock` verification.
      //     Short-circuited on container integrity failure so tampered
      //     submissions stay strictly at score 0 with only the integrity check.
      if (sidecar?.verifyViaAdminSock && !integrityRejected) {
        if (!backend.verifySidecar) {
          throw new Error(
            `sidecar verification is not supported by runtime backend "${backend.name}"`,
          )
        }
        const adminOutcome = await backend.verifySidecar({
          instanceName: containerName,
          timeoutMs: Math.min(timeoutMs, DEFAULT_SIDECAR_VERIFY_TIMEOUT_MS),
        })

        if (isJobCancelled(db, jobId)) {
          log.info({ job_id: jobId }, "job.submission.cancelled")
          return
        }

        const adminResult: LiveVerifyResult =
          adminOutcome.status === "success"
            ? adminOutcome.result
            : {
                passed: false,
                score: 0,
                max_score: 1,
                checks: [
                  {
                    name: "Sidecar Verification",
                    passed: false,
                    message: adminOutcome.message,
                  },
                ],
              }

        verifyResult = verifyResult
          ? combineVerifyResults(verifyResult, adminResult)
          : adminResult
      }

      const finishedAt = Date.now()
      db.prepare(
        `UPDATE accepted_job SET
          status='succeeded', finished_at=?, exit_code=?, stdout=?, stderr=?, fs=?, verify_result=?
          WHERE job_id=? AND status != 'cancelled'`,
      ).run(
        finishedAt,
        execResult.exitCode,
        execResult.stdout,
        execResult.stderr,
        JSON.stringify(fsMap),
        verifyResult ? JSON.stringify(verifyResult) : null,
        jobId,
      )
      log.info(
        {
          job_id: jobId,
          exit_code: execResult.exitCode,
          has_verify_result: verifyResult !== undefined,
        },
        "job.submission.succeeded",
      )
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      await recordRunFailure(message)
      log.error(
        { job_id: jobId, ...describeError(err) },
        "job.submission.error",
      )
    } finally {
      // Not awaited: teardown must not delay the result, or the reverse.
      void pushGradedResult(jobId)
      // Strict teardown order: ALWAYS remove learner + sidecar instances
      // BEFORE removing the managed `--internal` network and temp dirs.
      try {
        await backend.destroyInstance({
          ...(containerAttempted ? { instanceName: containerName } : {}),
          ...(sidecarAttempted && sidecarName ? { sidecarName } : {}),
          ...(networkCreated && networkName ? { networkName } : {}),
          workingDirOwner: containerName,
          cleanupDirs: sidecar ? ["submission", "sidecar"] : ["submission"],
          bestEffort: true,
        })
      } catch {
        // Best-effort; cleanup_pending below will retry if teardown fails.
      }
      try {
        db.prepare(
          "UPDATE container SET docker_state='removed' WHERE container_name=?",
        ).run(containerName)
      } catch {
        // Never prevent capacity release or cleanup enqueue on a DB error.
      }
      clearInFlight(jobId)
      // Decrement exactly once, after the runtime lifecycle is fully done.
      decrementSubmission(runtime, jobId)
      releaseWarmupMemory(jobId)
      // Enqueue cleanup for the cleanup worker as belt-and-suspenders GC.
      db.prepare(
        `INSERT OR IGNORE INTO cleanup_pending
          (container_name, reason, queued_at, sidecar_name, network_name, runtime)
          VALUES (?,?,?,?,?,?)`,
      ).run(
        containerName,
        "finished",
        Date.now(),
        sidecarName ?? null,
        networkName ?? null,
        runtime ?? null,
      )
    }
  })().catch((err: unknown) => {
    // Belt-and-suspenders: the inner try/catch/finally should catch everything,
    // but if anything escapes (e.g. a finally-clause throw) we still want to log
    // it instead of triggering an unhandledRejection.
    log.error(
      { job_id: jobId, ...describeError(err) },
      "job.submission.uncaught",
    )
  })
}

// ─── Router factory ──────────────────────────────────────────────────────────

export function createJobsRouter(
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
) {
  return router({
    accept: coordinatorProcedure
      .input(AcceptJobInputSchema)
      .mutation(
        async ({ input }): Promise<z.infer<typeof AcceptJobOutputSchema>> => {
          const db = getDb(env.RUNNER_DB_PATH)

          // 1. Idempotency: a previously-accepted job_id is a no-op.
          const existing = db
            .prepare("SELECT job_id FROM accepted_job WHERE job_id=?")
            .get(input.job_id) as { job_id: string } | undefined
          if (existing) {
            log.info({ job_id: input.job_id }, "job.accept.duplicate")
            return { status: "duplicate" }
          }

          // 1a. Resolve the runtime backend before reserving capacity or
          //     writing SQLite rows so unsupported runtimes fail fast.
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

          // 1b. Validate & clamp requested resource limits against runner ceilings
          //     before reserving capacity or touching SQLite.
          let validatedLimits
          try {
            validatedLimits = validateAndClampResourceLimits(
              input.resource_limits,
              input.mode,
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

          // 1c. Validate & clamp optional sidecar spec before reserving capacity.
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

          // 2. Atomic capacity gate — checks both global SUBMISSION_MAX_CONCURRENCY
          //    and optional per-runtime RUNNER_RUNTIME_SUBMISSION_CAPS before
          //    touching SQLite so concurrent accepts cannot squeak past either cap.
          let slotReserved = false
          if (input.mode === "submission") {
            if (!tryReserveSubmission(input.runtime, input.job_id)) {
              const capacity = getCapacity()
              const runtimeUsed = getRuntimeSubmissionUsed(input.runtime)
              const runtimeMax = getRuntimeSubmissionCap(input.runtime)
              log.warn(
                {
                  job_id: input.job_id,
                  runtime: input.runtime ?? "alpine-shell",
                  used: capacity.submission_used,
                  max: capacity.submission_max,
                  ...(runtimeMax !== undefined
                    ? { runtime_used: runtimeUsed, runtime_max: runtimeMax }
                    : {}),
                },
                "job.accept.at-capacity",
              )
              return { status: "at_capacity" }
            }
            slotReserved = true
          }

          // 2b. Local defense-in-depth host RAM admission gate — checks live
          //     `/proc/meminfo` headroom minus floor & active warmup reservations
          //     so a stale 5s heartbeat can never push a 0-swap host into OOM.
          const requiredMemoryMb =
            estimateRuntimeMemoryMb(input.runtime, validatedLimits.memoryMb) +
            (validatedSidecar?.memoryMb ?? 0)
          if (!hasMemoryHeadroom(requiredMemoryMb)) {
            const hostMemory = getHostMemoryStats()
            if (slotReserved) {
              decrementSubmission(input.runtime, input.job_id)
            }
            log.warn(
              {
                job_id: input.job_id,
                runtime: input.runtime ?? "alpine-shell",
                required_mb: requiredMemoryMb,
                ...(hostMemory ? { host_memory: hostMemory } : {}),
                reason: "insufficient_free_memory",
              },
              "job.accept.insufficient-memory",
            )
            return { status: "at_capacity" }
          }
          reserveWarmupMemory(input.job_id, requiredMemoryMb)

          // 3. Insert the accepted_job + container rows in a single transaction
          //    so the runner never has a container row without its parent job.
          const now = Date.now()
          const workingDir = path.join(
            env.WORKING_DIR,
            input.mode === "submission" ? "submissions" : "sessions",
            input.container_name,
          )
          const sidecarName = validatedSidecar
            ? sidecarContainerName(input.container_name)
            : null
          const networkName = validatedSidecar ? managedNetworkName() : null

          try {
            db.transaction(() => {
              db.prepare(
                `INSERT INTO accepted_job
                  (job_id, container_name, image, mode, input, status, accepted_at, sidecar_name, network_name, runtime)
                  VALUES (?,?,?,?,?,?,?,?,?,?)`,
              ).run(
                input.job_id,
                input.container_name,
                input.image,
                input.mode,
                input.input ?? null,
                "accepted",
                now,
                sidecarName,
                networkName,
                input.runtime ?? null,
              )
              db.prepare(
                `INSERT INTO container
                  (container_name, job_id, docker_state, working_dir, created_at)
                  VALUES (?,?,?,?,?)`,
              ).run(
                input.container_name,
                input.job_id,
                "starting",
                workingDir,
                now,
              )
            })()
          } catch (err) {
            if (slotReserved) {
              decrementSubmission(input.runtime, input.job_id)
            }
            releaseWarmupMemory(input.job_id)
            throw err
          }

          // 4. Spawn the background runner (slot ownership transfers to
          //    runSubmissionJob's `finally` block).
          if (input.mode === "submission") {
            runSubmissionJob({
              backend,
              jobId: input.job_id,
              containerName: input.container_name,
              image: input.image,
              input: input.input ?? "",
              verifyScript: input.verify_script,
              memoryMb: validatedLimits.memoryMb,
              cpus: validatedLimits.cpus,
              networkMode: validatedLimits.networkMode,
              timeoutMs: validatedLimits.timeoutMs,
              ...(validatedLimits.extraDisks !== undefined
                ? { extraDisks: validatedLimits.extraDisks }
                : {}),
              ...(validatedLimits.rootfsSizeMb !== undefined
                ? { rootfsSizeMb: validatedLimits.rootfsSizeMb }
                : {}),
              runtime: input.runtime,
              ...(validatedSidecar
                ? { sidecar: validatedSidecar, sidecarName, networkName }
                : {}),
            })
          }
          // Session-mode dispatch happens in T20 (terminalSessions router).

          log.info(
            {
              job_id: input.job_id,
              container_name: input.container_name,
              mode: input.mode,
              backend: backend.name,
              has_verify_script: input.verify_script !== undefined,
            },
            "job.accepted",
          )
          return { status: "accepted" }
        },
      ),

    get: coordinatorProcedure
      .input(GetJobInputSchema)
      .query(({ input }): z.infer<typeof GetJobOutputSchema> => {
        const db = getDb(env.RUNNER_DB_PATH)
        const row = db
          .prepare("SELECT * FROM accepted_job WHERE job_id=?")
          .get(input.job_id) as AcceptedJobRow | undefined

        if (!row) return { status: "unknown" }
        resumeGivenUp(input.job_id)

        switch (row.status) {
          case "accepted":
            return { status: "accepted" }
          case "starting":
          case "running":
            return { status: "running" }
          case "succeeded": {
            // Both timestamps SHOULD be set when status='succeeded' — the
            // started_at fallback to "now" is a defensive no-op for a row that
            // was somehow promoted to succeeded without a started_at.
            const startedIso = row.started_at
              ? new Date(row.started_at).toISOString()
              : new Date().toISOString()
            const finishedIso = row.finished_at
              ? new Date(row.finished_at).toISOString()
              : new Date().toISOString()
            const fsMap = row.fs
              ? (JSON.parse(row.fs) as Record<string, string>)
              : {}
            const verifyResult = parseStoredVerifyResult(row.verify_result)
            const exitCode = row.exit_code ?? 0
            const stderr = row.stderr ?? ""
            const isOom =
              exitCode === OOM_EXIT_CODE && stderr === OOM_STDERR_MESSAGE
            return {
              status: "succeeded",
              stdout: row.stdout ?? "",
              stderr,
              exit_code: exitCode,
              ...(isOom ? { oom_killed: true } : {}),
              fs: fsMap,
              ...(verifyResult ? { verify_result: verifyResult } : {}),
              started_at: startedIso,
              finished_at: finishedIso,
            }
          }
          case "failed":
            return {
              status: "failed",
              error: row.error_message ?? "unknown error",
            }
          case "cancelled":
            return { status: "cancelled" }
          case "lost":
            // Treat reconciliation-flagged lost rows as failures from the
            // coordinator's perspective. T21 may revisit this.
            return {
              status: "failed",
              error: row.error_message ?? "container lost",
            }
          default:
            return { status: "unknown" }
        }
      }),

    cancel: coordinatorProcedure
      .input(CancelJobInputSchema)
      .mutation(
        async ({ input }): Promise<z.infer<typeof CancelJobOutputSchema>> => {
          const db = getDb(env.RUNNER_DB_PATH)
          const row = db
            .prepare(
              "SELECT status, container_name, sidecar_name, runtime FROM accepted_job WHERE job_id=?",
            )
            .get(input.job_id) as
            | {
                status: string
                container_name: string
                sidecar_name: string | null
                runtime: string | null
              }
            | undefined

          if (!row) {
            log.info({ job_id: input.job_id }, "job.cancel.unknown")
            return { ok: true, was_running: false }
          }

          const wasRunning =
            row.status === "running" || row.status === "starting"
          // Mark cancelled before killing the instance so an in-flight
          // `runSubmissionJob` observing exit 137 from kill does not
          // misclassify the cancellation as an OOM kill.
          db.prepare(
            "UPDATE accepted_job SET status='cancelled' WHERE job_id=?",
          ).run(input.job_id)

          const backend = runtimeRegistry.resolveBackendOrSole(row.runtime)
          await backend.killInstance(row.container_name)
          if (row.sidecar_name) {
            await backend.killInstance(row.sidecar_name)
          }
          log.info(
            { job_id: input.job_id, was_running: wasRunning },
            "job.cancelled",
          )
          return { ok: true, was_running: wasRunning }
        },
      ),
  })
}

export const jobsRouter = createJobsRouter()
