"use server"

import { and, count, desc, gte, inArray, isNotNull, or, sql } from "drizzle-orm"

import {
  bugReports,
  telemetryEvents,
  type TelemetryPropertiesRecord,
} from "@easyshell/db/schema"

import { db } from "@/db"
import { requireAdmin } from "@/lib/server/admin"

export interface TelemetryFeatureCount {
  eventName: string
  count: number
}

export interface TelemetryProblemFrictionRow {
  problemSlug: string
  terminalErrors: number
  terminalResets: number
  bugReports: number
  totalFriction: number
}

export interface TelemetryRecentErrorEvent {
  id: number
  eventName: string
  route: string
  problemSlug: string | null
  properties: TelemetryPropertiesRecord | null
  createdAt: string
}

export interface AdminTelemetryOverview {
  days: 7 | 30
  totalEvents: number
  bugReportsCount: number
  featureCounts: TelemetryFeatureCount[]
  topFrictionProblems: TelemetryProblemFrictionRow[]
  recentErrorEvents: TelemetryRecentErrorEvent[]
}

export async function getAdminTelemetryOverview(
  days: 7 | 30 = 7,
): Promise<AdminTelemetryOverview> {
  await requireAdmin("/admin/telemetry")

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

  const [
    featureRows,
    problemSignalRows,
    problemBugRows,
    totalBugRows,
    recentErrorRows,
  ] = await Promise.all([
    db
      .select({
        eventName: telemetryEvents.eventName,
        total: count(),
      })
      .from(telemetryEvents)
      .where(gte(telemetryEvents.createdAt, since))
      .groupBy(telemetryEvents.eventName)
      .orderBy(desc(count())),
    db
      .select({
        problemSlug: telemetryEvents.problemSlug,
        eventName: telemetryEvents.eventName,
        total: count(),
      })
      .from(telemetryEvents)
      .where(
        and(
          gte(telemetryEvents.createdAt, since),
          isNotNull(telemetryEvents.problemSlug),
          inArray(telemetryEvents.eventName, [
            "terminal.error",
            "terminal.reset",
          ]),
        ),
      )
      .groupBy(telemetryEvents.problemSlug, telemetryEvents.eventName),
    db
      .select({
        problemSlug: bugReports.problemSlug,
        total: count(),
      })
      .from(bugReports)
      .where(
        and(
          gte(bugReports.createdAt, since),
          isNotNull(bugReports.problemSlug),
        ),
      )
      .groupBy(bugReports.problemSlug),
    db
      .select({ total: count() })
      .from(bugReports)
      .where(gte(bugReports.createdAt, since)),
    db
      .select({
        id: telemetryEvents.id,
        eventName: telemetryEvents.eventName,
        route: telemetryEvents.route,
        problemSlug: telemetryEvents.problemSlug,
        properties: telemetryEvents.properties,
        createdAt: telemetryEvents.createdAt,
      })
      .from(telemetryEvents)
      .where(
        and(
          gte(telemetryEvents.createdAt, since),
          or(
            inArray(telemetryEvents.eventName, [
              "terminal.error",
              "bug_report.submit",
            ]),
            and(
              sql`${telemetryEvents.eventName} = 'submission.evaluate'`,
              sql`${telemetryEvents.properties}->>'ok' = 'false'`,
            ),
          ),
        ),
      )
      .orderBy(desc(telemetryEvents.createdAt))
      .limit(50),
  ])

  const featureCounts: TelemetryFeatureCount[] = featureRows.map((row) => ({
    eventName: row.eventName,
    count: Number(row.total ?? 0),
  }))

  const totalEvents = featureCounts.reduce((acc, row) => acc + row.count, 0)

  const frictionByProblem = new Map<
    string,
    { terminalErrors: number; terminalResets: number; bugReports: number }
  >()

  for (const row of problemSignalRows) {
    if (!row.problemSlug) continue
    const entry = frictionByProblem.get(row.problemSlug) ?? {
      terminalErrors: 0,
      terminalResets: 0,
      bugReports: 0,
    }
    const n = Number(row.total ?? 0)
    if (row.eventName === "terminal.error") entry.terminalErrors += n
    if (row.eventName === "terminal.reset") entry.terminalResets += n
    frictionByProblem.set(row.problemSlug, entry)
  }

  for (const row of problemBugRows) {
    if (!row.problemSlug) continue
    const entry = frictionByProblem.get(row.problemSlug) ?? {
      terminalErrors: 0,
      terminalResets: 0,
      bugReports: 0,
    }
    entry.bugReports += Number(row.total ?? 0)
    frictionByProblem.set(row.problemSlug, entry)
  }

  const topFrictionProblems: TelemetryProblemFrictionRow[] = Array.from(
    frictionByProblem.entries(),
  )
    .map(([problemSlug, counts]) => ({
      problemSlug,
      terminalErrors: counts.terminalErrors,
      terminalResets: counts.terminalResets,
      bugReports: counts.bugReports,
      totalFriction:
        counts.terminalErrors + counts.terminalResets + counts.bugReports,
    }))
    .sort((a, b) => {
      if (b.totalFriction !== a.totalFriction) {
        return b.totalFriction - a.totalFriction
      }
      return a.problemSlug.localeCompare(b.problemSlug)
    })
    .slice(0, 20)

  return {
    days,
    totalEvents,
    bugReportsCount: Number(totalBugRows[0]?.total ?? 0),
    featureCounts,
    topFrictionProblems,
    recentErrorEvents: recentErrorRows.map((row) => ({
      id: row.id,
      eventName: row.eventName,
      route: row.route,
      problemSlug: row.problemSlug ?? null,
      properties: row.properties ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
  }
}
