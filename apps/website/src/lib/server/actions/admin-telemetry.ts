"use server"

import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  or,
  sql,
} from "drizzle-orm"

import {
  submissions,
  submissionTestcases,
  telemetryEvents,
  type TelemetryPropertiesRecord,
} from "@easyshell/db/schema"

import { db } from "@/db"
import { requireAdmin } from "@/lib/server/admin"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import {
  computeActivationFunnel,
  computeHighFrictionLabs,
  DEFAULT_HIGH_FRICTION_LABS_LIMIT,
  type ActivationFunnelSummary,
  type HighFrictionLabRow,
} from "@/lib/telemetry-diagnostics"

const MAX_FEATURE_COUNT_ROWS = 50
const MAX_LANDING_CTA_ROWS = 25
const MAX_PROBLEM_SIGNAL_ROWS = 200
const MAX_SUBMISSION_OUTCOME_ROWS = 200
const MAX_RECENT_ERROR_ROWS = 50

export interface TelemetryFeatureCount {
  eventName: string
  count: number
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
  bugReportOpensCount: number
  featureCounts: TelemetryFeatureCount[]
  activationFunnel: ActivationFunnelSummary
  highFrictionLabs: HighFrictionLabRow[]
  recentErrorEvents: TelemetryRecentErrorEvent[]
}

async function buildProblemIdToSlugMap(): Promise<Map<number, string>> {
  const slugs = await getProblems({ includeRetired: true })
  const infos = await Promise.all(
    slugs.map((slug) => getPublicProblemInfo(slug)),
  )
  const map = new Map<number, string>()
  for (const info of infos) {
    map.set(info.id, info.slug)
  }
  return map
}

export async function getAdminTelemetryOverview(
  days: 7 | 30 = 7,
): Promise<AdminTelemetryOverview> {
  await requireAdmin("/admin/telemetry")

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

  const gradedSubmissions = db
    .select({
      problemId: submissions.problemId,
      passed: sql<boolean>`BOOL_AND(${submissionTestcases.passed})`.as(
        "passed",
      ),
    })
    .from(submissions)
    .innerJoin(
      submissionTestcases,
      eq(submissionTestcases.submissionId, submissions.id),
    )
    .where(gte(submissions.submittedAt, since))
    .groupBy(submissions.id, submissions.problemId)
    .as("graded_submissions")

  const [
    featureRows,
    landingCtaRows,
    problemSignalRows,
    submissionOutcomeRows,
    recentErrorRows,
    problemIdToSlug,
  ] = await Promise.all([
    db
      .select({
        eventName: telemetryEvents.eventName,
        total: count(),
      })
      .from(telemetryEvents)
      .where(gte(telemetryEvents.createdAt, since))
      .groupBy(telemetryEvents.eventName)
      .orderBy(desc(count()))
      .limit(MAX_FEATURE_COUNT_ROWS),
    db
      .select({
        cta: sql<string>`${telemetryEvents.properties}->>'cta'`,
        total: count(),
      })
      .from(telemetryEvents)
      .where(
        and(
          eq(telemetryEvents.eventName, "landing.cta_click"),
          gte(telemetryEvents.createdAt, since),
          sql`${telemetryEvents.properties}->>'cta' IS NOT NULL`,
        ),
      )
      .groupBy(sql`${telemetryEvents.properties}->>'cta'`)
      .orderBy(desc(count()))
      .limit(MAX_LANDING_CTA_ROWS),
    db
      .select({
        problemSlug: telemetryEvents.problemSlug,
        problemViews: sql<number>`COUNT(*) FILTER (WHERE ${telemetryEvents.eventName} = 'problem.view')::int`,
        terminalLaunches: sql<number>`COUNT(*) FILTER (WHERE ${telemetryEvents.eventName} = 'terminal.launch')::int`,
        terminalResets: sql<number>`COUNT(*) FILTER (WHERE ${telemetryEvents.eventName} = 'terminal.reset')::int`,
        terminalErrors: sql<number>`COUNT(*) FILTER (WHERE ${telemetryEvents.eventName} = 'terminal.error')::int`,
        hintReveals: sql<number>`COUNT(*) FILTER (WHERE ${telemetryEvents.eventName} = 'hint.reveal')::int`,
        bugReportOpens: sql<number>`COUNT(*) FILTER (WHERE ${telemetryEvents.eventName} = 'bug_report.open')::int`,
      })
      .from(telemetryEvents)
      .where(
        and(
          gte(telemetryEvents.createdAt, since),
          isNotNull(telemetryEvents.problemSlug),
          inArray(telemetryEvents.eventName, [
            "problem.view",
            "terminal.launch",
            "terminal.reset",
            "terminal.error",
            "hint.reveal",
            "bug_report.open",
          ]),
        ),
      )
      .groupBy(telemetryEvents.problemSlug)
      .orderBy(
        desc(
          sql`COUNT(*) FILTER (WHERE ${telemetryEvents.eventName} IN ('terminal.error', 'terminal.reset', 'bug_report.open', 'hint.reveal'))`,
        ),
        desc(count()),
      )
      .limit(MAX_PROBLEM_SIGNAL_ROWS),
    db
      .select({
        problemId: gradedSubmissions.problemId,
        passedSubmissions: sql<number>`COUNT(*) FILTER (WHERE ${gradedSubmissions.passed} = true)::int`,
        failedSubmissions: sql<number>`COUNT(*) FILTER (WHERE ${gradedSubmissions.passed} = false)::int`,
      })
      .from(gradedSubmissions)
      .groupBy(gradedSubmissions.problemId)
      .orderBy(
        desc(sql`COUNT(*) FILTER (WHERE ${gradedSubmissions.passed} = false)`),
      )
      .limit(MAX_SUBMISSION_OUTCOME_ROWS),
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
              "bug_report.open",
            ]),
            and(
              sql`${telemetryEvents.eventName} = 'submission.evaluate'`,
              sql`${telemetryEvents.properties}->>'ok' = 'false'`,
            ),
          ),
        ),
      )
      .orderBy(desc(telemetryEvents.createdAt))
      .limit(MAX_RECENT_ERROR_ROWS),
    buildProblemIdToSlugMap(),
  ])

  const featureCounts: TelemetryFeatureCount[] = featureRows.map((row) => ({
    eventName: row.eventName,
    count: Number(row.total ?? 0),
  }))

  const totalEvents = featureCounts.reduce((acc, row) => acc + row.count, 0)
  const bugReportOpensCount =
    featureCounts.find((row) => row.eventName === "bug_report.open")?.count ?? 0

  const activationFunnel = computeActivationFunnel(
    featureCounts,
    landingCtaRows.map((row) => ({
      cta: row.cta,
      count: Number(row.total ?? 0),
    })),
  )

  const mappedSubmissionOutcomes = submissionOutcomeRows
    .map((row) => {
      const slug = problemIdToSlug.get(Number(row.problemId))
      if (!slug) return null
      return {
        problemSlug: slug,
        passedSubmissions: Number(row.passedSubmissions ?? 0),
        failedSubmissions: Number(row.failedSubmissions ?? 0),
      }
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)

  const highFrictionLabs = computeHighFrictionLabs(
    problemSignalRows.map((row) => ({
      problemSlug: row.problemSlug,
      problemViews: Number(row.problemViews ?? 0),
      terminalLaunches: Number(row.terminalLaunches ?? 0),
      terminalResets: Number(row.terminalResets ?? 0),
      terminalErrors: Number(row.terminalErrors ?? 0),
      hintReveals: Number(row.hintReveals ?? 0),
      bugReportOpens: Number(row.bugReportOpens ?? 0),
    })),
    mappedSubmissionOutcomes,
    { limit: DEFAULT_HIGH_FRICTION_LABS_LIMIT },
  )

  return {
    days,
    totalEvents,
    bugReportOpensCount,
    featureCounts,
    activationFunnel,
    highFrictionLabs,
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
