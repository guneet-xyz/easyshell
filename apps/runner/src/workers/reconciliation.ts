// ==========================================
// Periodic reconciliation worker.
//
// Runs every 30s for the lifetime of the runner. Same shape as the
// boot-time recovery worker but lighter: it only flips live in-flight
// rows whose instances have silently vanished (crashed daemon, OOM
// kill, manual `docker rm`, etc.) and enqueues them for cleanup. The
// push-retry loop relays the resulting `lost` rows to the coordinator.
// ==========================================

import { createLogger } from "@easyshell/logger"

import { getDb } from "../db/sqlite"
import { env } from "../env"
import { createDefaultRuntimeRegistry, type RuntimeRegistry } from "../runtime"
import { isInFlight } from "../services/in-flight"
import { endSession } from "../services/session-lifecycle"
import { drainCleanupQueue, sweepOrphanedManagedNetworks } from "./recovery"

export { sweepOrphanedManagedNetworks }

const log = createLogger("runner:reconciliation")

const SCAN_INTERVAL_MS = 30_000

interface ActiveJobRow {
  job_id: string
  container_name: string
  mode: "session" | "submission"
  sidecar_name: string | null
  network_name: string | null
  runtime: string | null
}

export async function scanOnce(
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): Promise<void> {
  const db = getDb(env.RUNNER_DB_PATH)
  const active = db
    .prepare(
      "SELECT job_id, container_name, mode, sidecar_name, network_name, runtime FROM accepted_job WHERE status IN ('accepted','starting','running')",
    )
    .all() as ActiveJobRow[]

  if (active.length === 0) return

  for (const row of active) {
    // Its run is still being awaited here and will record the outcome.
    if (isInFlight(row.job_id)) continue
    try {
      const backend = runtimeRegistry.resolveBackendOrSole(row.runtime)
      const inspect = await backend.inspectInstance(row.container_name)
      if (inspect.exists && inspect.running && row.mode === "session") {
        if (!row.sidecar_name) continue
        const sidecarInspect = await backend.inspectInstance(row.sidecar_name)
        if (sidecarInspect.exists && sidecarInspect.running) continue
        // Sidecar died while session was running — kill learner and mark lost.
        await backend.killInstance(row.container_name)
        endSession(
          db,
          row.container_name,
          "lost",
          "orphaned",
          "sidecar container gone during reconciliation",
        )
        log.warn(
          {
            job_id: row.job_id,
            container_name: row.container_name,
            sidecar_name: row.sidecar_name,
          },
          "reconciliation.sidecar-orphan-marked-lost",
        )
        continue
      }

      if (row.mode === "session") {
        // Also releases the session capacity slot.
        endSession(
          db,
          row.container_name,
          "lost",
          "orphaned",
          "container gone during reconciliation",
        )
        log.warn(
          { job_id: row.job_id, container_name: row.container_name },
          "reconciliation.orphan-marked-lost",
        )
        continue
      }

      // Only if still active: the job may have finished during the inspect.
      const changed = db
        .prepare(
          "UPDATE accepted_job SET status='lost', error_message=?, finished_at=? WHERE job_id=? AND status IN ('accepted','starting','running')",
        )
        .run(
          "container gone during reconciliation",
          Date.now(),
          row.job_id,
        ).changes
      if (changed === 0) continue
      db.prepare(
        `INSERT OR IGNORE INTO cleanup_pending
          (container_name, reason, queued_at, sidecar_name, network_name, runtime)
          VALUES (?,?,?,?,?,?)`,
      ).run(
        row.container_name,
        "orphaned",
        Date.now(),
        row.sidecar_name,
        row.network_name,
        row.runtime,
      )
      log.warn(
        { job_id: row.job_id, container_name: row.container_name },
        "reconciliation.orphan-marked-lost",
      )
    } catch (err: unknown) {
      log.error(
        {
          job_id: row.job_id,
          error: err instanceof Error ? err.message : String(err),
        },
        "reconciliation.inspect-failed",
      )
    }
  }
}

/** Kill session instances past their expiry label (sessions last one hour). */
export async function reapExpiredSessions(
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): Promise<void> {
  const db = getDb(env.RUNNER_DB_PATH)
  for (const {
    backend,
    instanceName: name,
  } of await runtimeRegistry.listExpiredSessionsAll()) {
    const jobMeta = db
      .prepare("SELECT sidecar_name FROM accepted_job WHERE container_name=?")
      .get(name) as { sidecar_name: string | null } | undefined
    await backend.killInstance(name)
    if (jobMeta?.sidecar_name) {
      await backend.killInstance(jobMeta.sidecar_name)
    }
    endSession(db, name, "cancelled", "cancelled")
    log.info({ container_name: name }, "reconciliation.session-expired")
  }
}

interface IdleSessionRow {
  job_id: string
  container_name: string
  sidecar_name: string | null
  runtime: string | null
  created_at: number
  last_exec_at: number | null
}

/**
 * Kill running session instances that have been idle for at least
 * `env.SESSION_IDLE_TIMEOUT_MS` (measured from `last_exec_at`, falling back
 * to `created_at` when no command has run yet). Ending the session marks its
 * `accepted_job` row `cancelled` (push-retry notifies the coordinator),
 * enqueues instance/workdir cleanup, and releases the capacity slot once.
 */
export async function reapIdleSessions(
  now = Date.now(),
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): Promise<number> {
  const db = getDb(env.RUNNER_DB_PATH)
  const cutoff = now - env.SESSION_IDLE_TIMEOUT_MS
  const idle = db
    .prepare(
      `SELECT ts.job_id, ts.container_name, aj.sidecar_name, aj.runtime, ts.created_at, ts.last_exec_at
         FROM terminal_session ts
         JOIN accepted_job aj ON aj.job_id = ts.job_id
         JOIN container c ON c.container_name = ts.container_name
        WHERE aj.mode = 'session'
          AND aj.status = 'running'
          AND c.docker_state = 'running'
          AND COALESCE(ts.last_exec_at, ts.created_at) <= ?`,
    )
    .all(cutoff) as IdleSessionRow[]

  let reaped = 0
  for (const row of idle) {
    if (isInFlight(row.job_id)) continue
    try {
      const backend = runtimeRegistry.resolveBackendOrSole(row.runtime)
      await backend.killInstance(row.container_name)
      if (row.sidecar_name) {
        await backend.killInstance(row.sidecar_name)
      }
      const ended = endSession(
        db,
        row.container_name,
        "cancelled",
        "cancelled",
        "session reaped due to inactivity",
      )
      if (ended) {
        reaped++
        log.info(
          {
            job_id: row.job_id,
            container_name: row.container_name,
            idle_ms: now - (row.last_exec_at ?? row.created_at),
            idle_timeout_ms: env.SESSION_IDLE_TIMEOUT_MS,
          },
          "reconciliation.session-idle-reaped",
        )
      }
    } catch (err: unknown) {
      log.error(
        {
          job_id: row.job_id,
          container_name: row.container_name,
          error: err instanceof Error ? err.message : String(err),
        },
        "reconciliation.idle-reap-failed",
      )
    }
  }
  return reaped
}

async function tick(runtimeRegistry: RuntimeRegistry): Promise<void> {
  await scanOnce(runtimeRegistry)
  await reapExpiredSessions(runtimeRegistry)
  await reapIdleSessions(Date.now(), runtimeRegistry)
  // Remove finished instances' working directories, sidecars, and managed
  // networks during normal operation, not only at boot, so the shared work
  // volume and Docker address pool never fill up.
  const db = getDb(env.RUNNER_DB_PATH)
  await drainCleanupQueue(db, runtimeRegistry)
  await sweepOrphanedManagedNetworks(db, runtimeRegistry)
}

export type ReconciliationHandle = {
  stop: () => void
}

export function startReconciliation(
  runtimeRegistry: RuntimeRegistry = createDefaultRuntimeRegistry(),
): ReconciliationHandle {
  const timer = setInterval(() => {
    tick(runtimeRegistry).catch((err: unknown) => {
      log.error(
        { error: err instanceof Error ? err.message : String(err) },
        "reconciliation.error",
      )
    })
  }, SCAN_INTERVAL_MS)
  log.info({ interval_ms: SCAN_INTERVAL_MS }, "reconciliation.started")

  let stopped = false
  return {
    stop() {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      log.info("reconciliation.stopped")
    },
  }
}
