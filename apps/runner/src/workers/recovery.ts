// ==========================================
// Boot-time recovery worker.
//
// Runs ONCE at startup, AFTER bootstrap completes. Walks every
// non-terminal `accepted_job` row and reconciles its in-memory truth
// against `docker inspect`:
//
//   container missing       → mark accepted_job=lost,  cleanup_pending
//   container present, up   → mark accepted_job=running (preserves any
//                             accepted/starting rows that survived the
//                             restart; SQLite + docker agree → resume)
//   container present, down → mark accepted_job=lost,  cleanup_pending
//
// Then drains `cleanup_pending` (attempts<3) by removing the container
// and rm -rf'ing both possible working-dir trees (submissions/sessions
// share the cleanup path because the container name is the only key).
//
// All terminal-status transitions are picked up by push-retry.ts (T19)
// on its next tick — this worker does NOT call the coordinator itself.
// ==========================================

import fs from "node:fs"
import path from "node:path"

import { createLogger } from "@easyshell/logger"

import { getDb } from "../db/sqlite"
import {
  dockerInspect,
  dockerNetworkListManaged,
  dockerNetworkRm,
  dockerRm,
} from "../docker/cli"
import { env } from "../env"
import { incrementSession } from "../services/capacity"
import { isInFlight } from "../services/in-flight"
import { sidecarSocketDir } from "../services/sidecar-verify"

const log = createLogger("runner:recovery")

interface OrphanedJobRow {
  job_id: string
  container_name: string
  status: string
  mode: "session" | "submission"
  sidecar_name: string | null
  network_name: string | null
}

interface CleanupRow {
  container_name: string
  reason: string
  sidecar_name: string | null
  network_name: string | null
}

const MAX_CLEANUP_ATTEMPTS = 3

export async function runRecovery(): Promise<void> {
  const db = getDb(env.RUNNER_DB_PATH)
  log.info("runner.recovery.starting")

  const orphaned = db
    .prepare(
      "SELECT job_id, container_name, status, mode, sidecar_name, network_name FROM accepted_job WHERE status IN ('accepted','starting','running')",
    )
    .all() as OrphanedJobRow[]

  if (orphaned.length === 0) {
    log.info("runner.recovery.no-orphans")
  } else {
    log.info({ count: orphaned.length }, "runner.recovery.scanning-orphans")

    for (const row of orphaned) {
      try {
        const inspect = await dockerInspect(row.container_name)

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
              (container_name, reason, queued_at, sidecar_name, network_name)
              VALUES (?,?,?,?,?)`,
          ).run(
            row.container_name,
            "startup_recovery",
            Date.now(),
            row.sidecar_name,
            row.network_name,
          )
          log.warn(
            { job_id: row.job_id, container_name: row.container_name },
            "runner.recovery.orphan-marked-lost",
          )
          continue
        }

        if (inspect.running) {
          if (row.mode === "submission") {
            // Detached `-mode hold` submission containers do not self-terminate
            // without the runner's in-flight `dockerExec` pipeline. Sweep them
            // on boot and report lost so the coordinator retries the testcase.
            db.prepare(
              "UPDATE accepted_job SET status='lost', error_message=?, finished_at=? WHERE job_id=?",
            ).run(
              "submission container orphaned during runner downtime",
              Date.now(),
              row.job_id,
            )
            db.prepare(
              `INSERT OR IGNORE INTO cleanup_pending
                (container_name, reason, queued_at, sidecar_name, network_name)
                VALUES (?,?,?,?,?)`,
            ).run(
              row.container_name,
              "startup_recovery",
              Date.now(),
              row.sidecar_name,
              row.network_name,
            )
            log.warn(
              { job_id: row.job_id, container_name: row.container_name },
              "runner.recovery.running-submission-orphan-marked-lost",
            )
            continue
          }

          if (row.sidecar_name) {
            const sidecarInspect = await dockerInspect(row.sidecar_name)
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
                  (container_name, reason, queued_at, sidecar_name, network_name)
                  VALUES (?,?,?,?,?)`,
              ).run(
                row.container_name,
                "startup_recovery",
                Date.now(),
                row.sidecar_name,
                row.network_name,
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
          // Session container is still alive. Promote accepted/starting rows to
          // running so jobs.get reflects reality, and count surviving sessions
          // so capacity is not over-reported.
          db.prepare(
            "UPDATE accepted_job SET status='running' WHERE job_id=? AND status IN ('accepted','starting')",
          ).run(row.job_id)
          db.prepare(
            "UPDATE container SET docker_state='running' WHERE container_name=?",
          ).run(row.container_name)
          incrementSession()
          continue
        }

        // exists && !running → exited during downtime → lost
        db.prepare(
          "UPDATE accepted_job SET status='lost', error_message=?, finished_at=? WHERE job_id=?",
        ).run("container exited during runner downtime", Date.now(), row.job_id)
        db.prepare(
          `INSERT OR IGNORE INTO cleanup_pending
            (container_name, reason, queued_at, sidecar_name, network_name)
            VALUES (?,?,?,?,?)`,
        ).run(
          row.container_name,
          "startup_recovery",
          Date.now(),
          row.sidecar_name,
          row.network_name,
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

  await drainCleanupQueue(db)
  await sweepOrphanedManagedNetworks(db)

  log.info("runner.recovery.complete")
}

export async function drainCleanupQueue(
  db: ReturnType<typeof getDb>,
): Promise<void> {
  const pending = db
    .prepare(
      `SELECT
         cp.container_name,
         cp.reason,
         COALESCE(cp.sidecar_name, aj.sidecar_name) AS sidecar_name,
         COALESCE(cp.network_name, aj.network_name) AS network_name
       FROM cleanup_pending cp
       LEFT JOIN accepted_job aj ON aj.container_name = cp.container_name
       WHERE cp.attempts < ?`,
    )
    .all(MAX_CLEANUP_ATTEMPTS) as CleanupRow[]

  if (pending.length === 0) return

  log.info({ count: pending.length }, "runner.recovery.draining-cleanup-queue")

  for (const item of pending) {
    try {
      // Strict order: remove learner + sidecar containers BEFORE network.
      await dockerRm(item.container_name)
      if (item.sidecar_name) {
        await dockerRm(item.sidecar_name)
      }
      if (item.network_name) {
        const netRes = await dockerNetworkRm(item.network_name)
        if (!netRes.ok) {
          throw new Error(
            `failed to remove managed network ${item.network_name}: ${netRes.error ?? "unknown error"}`,
          )
        }
      }

      const submissionDir = path.join(
        env.WORKING_DIR,
        "submissions",
        item.container_name,
      )
      if (fs.existsSync(submissionDir)) {
        fs.rmSync(submissionDir, { recursive: true, force: true })
      }

      const sessionDir = path.join(
        env.WORKING_DIR,
        "sessions",
        item.container_name,
      )
      if (fs.existsSync(sessionDir)) {
        fs.rmSync(sessionDir, { recursive: true, force: true })
      }

      const sidecarDir = sidecarSocketDir(env.WORKING_DIR, item.container_name)
      if (fs.existsSync(sidecarDir)) {
        fs.rmSync(sidecarDir, { recursive: true, force: true })
      }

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
 * Sweeps leaked 0-container `easyshell.managed=true` Docker networks, skipping
 * any network owned by an in-flight or active (`accepted`/`starting`/`running`)
 * job so networks are never pruned mid-create.
 */
export async function sweepOrphanedManagedNetworks(
  db: ReturnType<typeof getDb>,
): Promise<number> {
  let networks
  try {
    networks = await dockerNetworkListManaged()
  } catch (err: unknown) {
    log.warn(
      { error: err instanceof Error ? err.message : String(err) },
      "runner.recovery.network-sweep-list-failed",
    )
    return 0
  }

  let removed = 0
  for (const net of networks) {
    if (net.containerCount > 0) continue

    const owningJobs = db
      .prepare(
        `SELECT job_id, status FROM accepted_job
          WHERE network_name = ? OR (? IS NOT NULL AND container_name = ?)`,
      )
      .all(net.name, net.owner ?? null, net.owner ?? null) as Array<{
      job_id: string
      status: string
    }>

    const isActivelyOwned = owningJobs.some(
      (job) =>
        isInFlight(job.job_id) ||
        job.status === "accepted" ||
        job.status === "starting" ||
        job.status === "running",
    )
    if (isActivelyOwned) continue

    const res = await dockerNetworkRm(net.name)
    if (res.ok) {
      removed++
      log.info(
        { network_name: net.name, owner: net.owner },
        "runner.recovery.orphan-network-removed",
      )
    }
  }
  return removed
}
