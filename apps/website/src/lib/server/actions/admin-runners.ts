"use server"

import crypto from "node:crypto"

import { createCoordinatorClient } from "@easyshell/coordinator/client"
import { runnerHeartbeats } from "@easyshell/db/schema"

import { isSensitiveLabelKey } from "@/app/admin/runners/_lib/runner-stats"
import { db } from "@/db"
import { env } from "@/env"
import { requireAdmin } from "@/lib/server/admin"

export interface AdminRunnerHeartbeatUsage {
  reportedAt: Date | string
  sessionUsed: number
  sessionMax: number
  submissionUsed: number
  submissionMax: number
}

export interface AdminRunnerHostMemory {
  memTotalMb: number
  memAvailableMb: number
  effectiveFreeMemMb: number
  minFreeMemMb: number
}

export interface AdminRunnerItem {
  id: string
  name: string
  region: string | null
  labels: Record<string, string>
  version: string | null
  status: "active" | "draining" | "stale" | "deregistered" | "revoked"
  last_seen_at: Date | string
  revoked_at: Date | string | null
  registered_at: Date | string
  capabilities: Array<{
    mode: "session" | "submission"
    concurrency: number
  }>
  heartbeat: AdminRunnerHeartbeatUsage | null
  hostMemory?: AdminRunnerHostMemory
}

export interface AdminRunnersListResult {
  runners: AdminRunnerItem[]
}

function client() {
  return createCoordinatorClient({
    url: env.COORDINATOR_URL,
    token: env.WEBSITE_TOKEN,
    correlationId: crypto.randomUUID(),
  })
}

export async function listRunners(): Promise<AdminRunnersListResult> {
  await requireAdmin("/admin/runners")

  const [coordinatorResult, heartbeatRows] = await Promise.all([
    client().admin.runners.list.query(),
    db
      .select({
        runnerId: runnerHeartbeats.runnerId,
        reportedAt: runnerHeartbeats.reportedAt,
        sessionConcurrencyUsed: runnerHeartbeats.sessionConcurrencyUsed,
        sessionConcurrencyMax: runnerHeartbeats.sessionConcurrencyMax,
        submissionConcurrencyUsed: runnerHeartbeats.submissionConcurrencyUsed,
        submissionConcurrencyMax: runnerHeartbeats.submissionConcurrencyMax,
      })
      .from(runnerHeartbeats),
  ])

  const heartbeatByRunnerId = new Map<string, AdminRunnerHeartbeatUsage>()
  for (const row of heartbeatRows) {
    heartbeatByRunnerId.set(row.runnerId, {
      reportedAt: row.reportedAt,
      sessionUsed: row.sessionConcurrencyUsed,
      sessionMax: row.sessionConcurrencyMax,
      submissionUsed: row.submissionConcurrencyUsed,
      submissionMax: row.submissionConcurrencyMax,
    })
  }

  // Return an explicit allowlist of non-secret operational fields only.
  return {
    runners: coordinatorResult.runners.map((runner) => ({
      id: runner.id,
      name: runner.name,
      region: runner.region,
      labels: Object.fromEntries(
        Object.entries(runner.labels).filter(
          ([key]) => !isSensitiveLabelKey(key),
        ),
      ),
      version: runner.version,
      status: runner.status,
      last_seen_at: runner.last_seen_at,
      revoked_at: runner.revoked_at,
      registered_at: runner.registered_at,
      capabilities: runner.capabilities.map((cap) => ({
        mode: cap.mode,
        concurrency: cap.concurrency,
      })),
      heartbeat: heartbeatByRunnerId.get(runner.id) ?? null,
      ...(runner.host_memory
        ? {
            hostMemory: {
              memTotalMb: runner.host_memory.mem_total_mb,
              memAvailableMb: runner.host_memory.mem_available_mb,
              effectiveFreeMemMb: runner.host_memory.effective_free_mem_mb,
              minFreeMemMb: runner.host_memory.min_free_mem_mb,
            },
          }
        : {}),
    })),
  }
}
