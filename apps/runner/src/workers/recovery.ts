// ==========================================
// Boot-time recovery worker.
//
// Runs ONCE at startup, AFTER bootstrap completes. Walks every
// non-terminal `accepted_job` row and reconciles its in-memory truth
// against the owning `RuntimeBackend.inspectInstance`:
//
//   instance missing       → mark accepted_job=lost,  cleanup_pending
//   instance present, up   → mark accepted_job=running (session) or lost (submission)
//   instance present, down → mark accepted_job=lost,  cleanup_pending
//
// Then drains `cleanup_pending` (attempts<3) via `backend.destroyInstance`
// and runs `runtimeRegistry.recoverOrphansAll` to prune backend-owned
// orphaned resources (such as leaked 0-container Docker networks).
//
// All terminal-status transitions are picked up by push-retry.ts (T19)
// on its next tick — this worker does NOT call the coordinator itself.
// ==========================================

import { createLogger } from "@easyshell/logger"

import { getDb } from "../db/sqlite"
import { env } from "../env"
import { createDefaultRuntimeRegistry, type RuntimeRegistry } from "../runtime"
import { incrementSession } from "../services/capacity"
import { isInFlight } from "../services/in-flight"

const log = createLogger("runner:recovery")

interface OrphanedJobRow {
  job_id: string
  container_name: string
  status: string
  mode: "session" | "submission"
  sidecar_name: string | null
  network_name: string | null
  runtime: string | null
}

interface CleanupRow {
  container_name: string
  reason: string
  sidecar_name: string | null
  network_name: string | null
  runtime: string | null
}

const MAX_CLEANUP_ATTEMPTS = 3

export async function runRecovery(
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): Promise<void> {
  const db = getDb(env.RUNNER_DB_PATH)
  log.info("runner.recovery.starting")

  const orphaned = db
    .prepare(
      "SELECT job_id, container_name, status, mode, sidecar_name, network_name, runtime FROM accepted_job WHERE status IN ('accepted','starting','running')",
    )
    .all() as OrphanedJobRow[]

  if (orphaned.length === 0) {
    log.info("runner.recovery.no-orphans")
  } else {
    log.info({ count: orphaned.length }, "runner.recovery.scanning-orphans")

    for (const row of orphaned) {
      try {
        const backend = runtimeRegistry.resolveBackendOrSole(row.runtime)
        const inspect = await backend.inspectInstance(row.container_name)

        if (!inspect.exists) {
          db.prepare(
            "UPDATE accepted_job SET status='lost', error_message=?, finished_at=? WHERE job_id=?",
          ).run(
            "container disappeared during runner downtime",
            Date.now(),
            row.job_id,
          )
          db.prepare(
            `INSERT OR IGNORE INTO cleanup_pending
              (container_name, reason, queued_at, sidecar_name, network_name, runtime)
              VALUES (?,?,?,?,?,?)`,
          ).run(
            row.container_name,
            "startup_recovery",
            Date.now(),
            row.sidecar_name,
            row.network_name,
            row.runtime,
          )
          log.warn(
            { job_id: row.job_id, container_name: row.container_name },
            "runner.recovery.orphan-marked-lost",
          )
          continue
        }

        if (inspect.running) {
          if (row.mode === "submission") {
            // Detached `-mode hold` submission instances do not self-terminate
            // without the runner's in-flight exec pipeline. Sweep them on boot
            // and report lost so the coordinator retries the testcase.
            db.prepare(
              "UPDATE accepted_job SET status='lost', error_message=?, finished_at=? WHERE job_id=?",
            ).run(
              "submission container orphaned during runner downtime",
              Date.now(),
              row.job_id,
            )
            db.prepare(
              `INSERT OR IGNORE INTO cleanup_pending
                (container_name, reason, queued_at, sidecar_name, network_name, runtime)
                VALUES (?,?,?,?,?,?)`,
            ).run(
              row.container_name,
              "startup_recovery",
              Date.now(),
              row.sidecar_name,
              row.network_name,
              row.runtime,
            )
            log.warn(
              { job_id: row.job_id, container_name: row.container_name },
              "runner.recovery.running-submission-orphan-marked-lost",
            )
            continue
          }

          if (row.sidecar_name) {
            const sidecarInspect = await backend.inspectInstance(
              row.sidecar_name,
            )
            if (!sidecarInspect.exists || !sidecarInspect.running) {
              db.prepare(
                "UPDATE accepted_job SET status='lost', error_message=?, finished_at=? WHERE job_id=?",
              ).run(
                "sidecar container disappeared during runner downtime",
                Date.now(),
                row.job_id,
              )
              db.prepare(
                `INSERT OR IGNORE INTO cleanup_pending
                  (container_name, reason, queued_at, sidecar_name, network_name, runtime)
                  VALUES (?,?,?,?,?,?)`,
              ).run(
                row.container_name,
                "startup_recovery",
                Date.now(),
                row.sidecar_name,
                row.network_name,
                row.runtime,
              )
              log.warn(
                {
                  job_id: row.job_id,
                  container_name: row.container_name,
                  sidecar_name: row.sidecar_name,
                },
                "runner.recovery.sidecar-orphan-marked-lost",
              )
              continue
            }
          }

          log.info(
            { job_id: row.job_id, container_name: row.container_name },
            "runner.recovery.container-still-running",
          )
          // Session instance is still alive. Promote accepted/starting rows to
          // running so jobs.get reflects reality, and count surviving sessions
          // so capacity is not over-reported.
          db.prepare(
            "UPDATE accepted_job SET status='running' WHERE job_id=? AND status IN ('accepted','starting')",
          ).run(row.job_id)
          db.prepare(
            "UPDATE container SET docker_state='running' WHERE container_name=?",
          ).run(row.container_name)
          incrementSession(row.runtime, row.container_name)
          continue
        }

        // exists && !running → exited during downtime → lost
        db.prepare(
          "UPDATE accepted_job SET status='lost', error_message=?, finished_at=? WHERE job_id=?",
        ).run("container exited during runner downtime", Date.now(), row.job_id)
        db.prepare(
          `INSERT OR IGNORE INTO cleanup_pending
            (container_name, reason, queued_at, sidecar_name, network_name, runtime)
            VALUES (?,?,?,?,?,?)`,
        ).run(
          row.container_name,
          "startup_recovery",
          Date.now(),
          row.sidecar_name,
          row.network_name,
          row.runtime,
        )
        log.warn(
          { job_id: row.job_id, container_name: row.container_name },
          "runner.recovery.exited-orphan-marked-lost",
        )
      } catch (err: unknown) {
        log.error(
          {
            job_id: row.job_id,
            error: err instanceof Error ? err.message : String(err),
          },
          "runner.recovery.inspect-failed",
        )
      }
    }
  }

  await drainCleanupQueue(db, runtimeRegistry)
  await sweepOrphanedManagedNetworks(db, runtimeRegistry)

  log.info("runner.recovery.complete")
}

export async function drainCleanupQueue(
  db: ReturnType<typeof getDb>,
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): Promise<void> {
  const pending = db
    .prepare(
      `SELECT
         cp.container_name,
         cp.reason,
         COALESCE(cp.sidecar_name, aj.sidecar_name) AS sidecar_name,
         COALESCE(cp.network_name, aj.network_name) AS network_name,
         COALESCE(cp.runtime, aj.runtime) AS runtime
       FROM cleanup_pending cp
       LEFT JOIN accepted_job aj ON aj.container_name = cp.container_name
       WHERE cp.attempts < ?`,
    )
    .all(MAX_CLEANUP_ATTEMPTS) as CleanupRow[]

  if (pending.length === 0) return

  log.info({ count: pending.length }, "runner.recovery.draining-cleanup-queue")

  for (const item of pending) {
    try {
      const backend = runtimeRegistry.resolveBackendOrSole(item.runtime)
      // Strict order: remove learner + sidecar BEFORE network and work dirs.
      await backend.destroyInstance({
        instanceName: item.container_name,
        sidecarName: item.sidecar_name,
        networkName: item.network_name,
        cleanupDirs: ["submission", "session", "sidecar"],
        bestEffort: false,
      })

      db.prepare("DELETE FROM cleanup_pending WHERE container_name=?").run(
        item.container_name,
      )
      log.debug(
        {
          container_name: item.container_name,
          sidecar_name: item.sidecar_name,
          network_name: item.network_name,
          reason: item.reason,
        },
        "runner.recovery.cleanup-ok",
      )
    } catch (err: unknown) {
      db.prepare(
        "UPDATE cleanup_pending SET attempts=attempts+1, last_attempt_at=? WHERE container_name=?",
      ).run(Date.now(), item.container_name)
      log.warn(
        {
          container_name: item.container_name,
          error: err instanceof Error ? err.message : String(err),
        },
        "runner.recovery.cleanup-failed",
      )
    }
  }
}

/**
 * Sweeps leaked backend-owned orphaned resources (such as 0-container
 * `easyshell.managed=true` Docker networks), skipping any resource owned by
 * an in-flight or active (`accepted`/`starting`/`running`) job.
 */
export async function sweepOrphanedManagedNetworks(
  db: ReturnType<typeof getDb>,
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): Promise<number> {
  const result = await runtimeRegistry.recoverOrphansAll({
    db,
    isJobInFlight: isInFlight,
  })
  return result.removedNetworks
}
