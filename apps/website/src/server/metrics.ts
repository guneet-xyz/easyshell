import type http from "node:http"
import postgres from "postgres"

export const PROMETHEUS_CONTENT_TYPE =
  "text/plain; version=0.0.4; charset=utf-8"

export const DEFAULT_METRICS_CACHE_TTL_MS = 15_000
export const MAX_PROBLEM_TELEMETRY_SERIES = 100

export interface MetricsSnapshot {
  telemetryEvents: Array<{ event: string; count: number }>
  problemTelemetryEvents: Array<{
    problem: string
    event: string
    count: number
  }>
  bugReports: Array<{ category: string; status: string; count: number }>
  users: {
    registered: number
    anonymous: number
  }
  activeTerminalSessions: number
  submissions: {
    passed: number
    failed: number
  }
  examAttempts: {
    in_progress: number
    completed: number
    expired: number
  }
}

export function escapePrometheusLabelValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"')
}

function formatLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels)
  if (entries.length === 0) return ""
  const inner = entries
    .map(([k, v]) => `${k}="${escapePrometheusLabelValue(v)}"`)
    .join(",")
  return `{${inner}}`
}

function safeMetricNumber(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0
  return Math.floor(value)
}

/**
 * Pure Prometheus text exposition formatter (version 0.0.4).
 * Bounds `easyshell_problem_telemetry_events_total` to the top 100
 * `(problem, event)` pairs by count so label cardinality stays bounded.
 */
export function formatPrometheusMetrics(snapshot: MetricsSnapshot): string {
  const lines: string[] = []

  // 1. easyshell_telemetry_events_total
  lines.push(
    "# HELP easyshell_telemetry_events_total Total recorded feature and friction telemetry events.",
  )
  lines.push("# TYPE easyshell_telemetry_events_total counter")
  const sortedTelemetry = [...snapshot.telemetryEvents].sort((a, b) =>
    a.event.localeCompare(b.event),
  )
  for (const row of sortedTelemetry) {
    lines.push(
      `easyshell_telemetry_events_total${formatLabels({ event: row.event })} ${safeMetricNumber(row.count)}`,
    )
  }

  // 2. easyshell_problem_telemetry_events_total (bounded to top 100 pairs)
  lines.push(
    "# HELP easyshell_problem_telemetry_events_total Top 100 problem/event telemetry counters.",
  )
  lines.push("# TYPE easyshell_problem_telemetry_events_total counter")
  const boundedProblemTelemetry = [...snapshot.problemTelemetryEvents]
    .filter((row) => row.problem.length > 0 && row.event.length > 0)
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count
      const byProblem = a.problem.localeCompare(b.problem)
      if (byProblem !== 0) return byProblem
      return a.event.localeCompare(b.event)
    })
    .slice(0, MAX_PROBLEM_TELEMETRY_SERIES)
  for (const row of boundedProblemTelemetry) {
    lines.push(
      `easyshell_problem_telemetry_events_total${formatLabels({
        problem: row.problem,
        event: row.event,
      })} ${safeMetricNumber(row.count)}`,
    )
  }

  // 3. easyshell_bug_reports_total
  lines.push(
    "# HELP easyshell_bug_reports_total Bug reports grouped by category and status.",
  )
  lines.push("# TYPE easyshell_bug_reports_total gauge")
  const sortedBugs = [...snapshot.bugReports].sort((a, b) => {
    const byCategory = a.category.localeCompare(b.category)
    if (byCategory !== 0) return byCategory
    return a.status.localeCompare(b.status)
  })
  for (const row of sortedBugs) {
    lines.push(
      `easyshell_bug_reports_total${formatLabels({
        category: row.category,
        status: row.status,
      })} ${safeMetricNumber(row.count)}`,
    )
  }

  // 4. easyshell_users_total
  lines.push(
    "# HELP easyshell_users_total Total user accounts by account type.",
  )
  lines.push("# TYPE easyshell_users_total gauge")
  lines.push(
    `easyshell_users_total{type="registered"} ${safeMetricNumber(snapshot.users.registered)}`,
  )
  lines.push(
    `easyshell_users_total{type="anonymous"} ${safeMetricNumber(snapshot.users.anonymous)}`,
  )

  // 5. easyshell_active_terminal_sessions
  lines.push(
    "# HELP easyshell_active_terminal_sessions Currently active non-expired terminal sessions.",
  )
  lines.push("# TYPE easyshell_active_terminal_sessions gauge")
  lines.push(
    `easyshell_active_terminal_sessions ${safeMetricNumber(snapshot.activeTerminalSessions)}`,
  )

  // 6. easyshell_submissions_total
  lines.push(
    "# HELP easyshell_submissions_total Graded submissions grouped by pass/fail outcome.",
  )
  lines.push("# TYPE easyshell_submissions_total counter")
  lines.push(
    `easyshell_submissions_total{passed="true"} ${safeMetricNumber(snapshot.submissions.passed)}`,
  )
  lines.push(
    `easyshell_submissions_total{passed="false"} ${safeMetricNumber(snapshot.submissions.failed)}`,
  )

  // 7. easyshell_exam_attempts_total
  lines.push(
    "# HELP easyshell_exam_attempts_total Timed mock exam attempts grouped by status.",
  )
  lines.push("# TYPE easyshell_exam_attempts_total counter")
  lines.push(
    `easyshell_exam_attempts_total{status="in_progress"} ${safeMetricNumber(snapshot.examAttempts.in_progress)}`,
  )
  lines.push(
    `easyshell_exam_attempts_total{status="completed"} ${safeMetricNumber(snapshot.examAttempts.completed)}`,
  )
  lines.push(
    `easyshell_exam_attempts_total{status="expired"} ${safeMetricNumber(snapshot.examAttempts.expired)}`,
  )

  return `${lines.join("\n")}\n`
}

function toCount(raw: unknown): number {
  const n = Number(raw ?? 0)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
}

export async function queryMetricsSnapshotFromPostgres(
  sql: postgres.Sql,
): Promise<MetricsSnapshot> {
  const [
    telemetryRows,
    problemTelemetryRows,
    bugReportRows,
    userRows,
    activeSessionRows,
    submissionRows,
    examAttemptRows,
  ] = await Promise.all([
    sql<{ event_name: string; count: string }[]>`
      SELECT event_name, COUNT(*)::bigint AS count
      FROM easyshell_telemetry_event
      GROUP BY event_name
    `,
    sql<{ problem_slug: string; event_name: string; count: string }[]>`
      SELECT problem_slug, event_name, COUNT(*)::bigint AS count
      FROM easyshell_telemetry_event
      WHERE problem_slug IS NOT NULL AND problem_slug <> ''
      GROUP BY problem_slug, event_name
      ORDER BY count DESC, problem_slug ASC, event_name ASC
      LIMIT ${MAX_PROBLEM_TELEMETRY_SERIES}
    `,
    sql<{ category: string; status: string; count: string }[]>`
      SELECT category::text AS category, status::text AS status, COUNT(*)::bigint AS count
      FROM easyshell_bug_report
      GROUP BY category, status
    `,
    sql<{ is_anonymous: boolean; count: string }[]>`
      SELECT is_anonymous, COUNT(*)::bigint AS count
      FROM easyshell_user
      GROUP BY is_anonymous
    `,
    sql<{ count: string }[]>`
      SELECT COUNT(*)::bigint AS count
      FROM easyshell_terminal_session
      WHERE deleted_at IS NULL AND expires_at > NOW()
    `,
    sql<{ passed: boolean; count: string }[]>`
      SELECT sub.passed AS passed, COUNT(*)::bigint AS count
      FROM (
        SELECT submission_id, BOOL_AND(success) AS passed
        FROM easyshell_submission_testcase
        GROUP BY submission_id
      ) sub
      GROUP BY sub.passed
    `,
    sql<{ status: string; count: string }[]>`
      SELECT status::text AS status, COUNT(*)::bigint AS count
      FROM easyshell_exam_attempt
      GROUP BY status
    `,
  ])

  let registeredUsers = 0
  let anonymousUsers = 0
  for (const row of userRows) {
    if (row.is_anonymous) anonymousUsers += toCount(row.count)
    else registeredUsers += toCount(row.count)
  }

  let passedSubmissions = 0
  let failedSubmissions = 0
  for (const row of submissionRows) {
    if (row.passed) passedSubmissions += toCount(row.count)
    else failedSubmissions += toCount(row.count)
  }

  const examAttempts = {
    in_progress: 0,
    completed: 0,
    expired: 0,
  }
  for (const row of examAttemptRows) {
    if (
      row.status === "in_progress" ||
      row.status === "completed" ||
      row.status === "expired"
    ) {
      examAttempts[row.status] = toCount(row.count)
    }
  }

  return {
    telemetryEvents: telemetryRows.map((row) => ({
      event: row.event_name,
      count: toCount(row.count),
    })),
    problemTelemetryEvents: problemTelemetryRows.map((row) => ({
      problem: row.problem_slug,
      event: row.event_name,
      count: toCount(row.count),
    })),
    bugReports: bugReportRows.map((row) => ({
      category: row.category,
      status: row.status,
      count: toCount(row.count),
    })),
    users: {
      registered: registeredUsers,
      anonymous: anonymousUsers,
    },
    activeTerminalSessions: toCount(activeSessionRows[0]?.count),
    submissions: {
      passed: passedSubmissions,
      failed: failedSubmissions,
    },
    examAttempts,
  }
}

export interface MetricsCollector {
  getMetricsText: () => Promise<string>
  close: () => Promise<void>
}

export function createMetricsCollector(options: {
  databaseUrl?: string
  fetchSnapshot?: () => Promise<MetricsSnapshot>
  cacheTtlMs?: number
  now?: () => number
}): MetricsCollector {
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_METRICS_CACHE_TTL_MS
  const now = options.now ?? (() => Date.now())

  let sql: postgres.Sql | null = null
  const fetchSnapshot =
    options.fetchSnapshot ??
    (() => {
      if (!options.databaseUrl) {
        return Promise.reject(
          new Error("DATABASE_URL is required to collect Prometheus metrics"),
        )
      }
      if (!sql) {
        sql = postgres(options.databaseUrl, {
          max: 2,
          idle_timeout: 20,
          connect_timeout: 5,
        })
      }
      return queryMetricsSnapshotFromPostgres(sql)
    })

  let cachedText: string | null = null
  let cachedAt = 0
  let inFlight: Promise<string> | null = null

  const getMetricsText = async (): Promise<string> => {
    const currentNow = now()
    if (cachedText !== null && currentNow - cachedAt < cacheTtlMs) {
      return cachedText
    }
    if (inFlight) {
      return inFlight
    }
    inFlight = fetchSnapshot()
      .then((snapshot) => {
        const rendered = formatPrometheusMetrics(snapshot)
        cachedText = rendered
        cachedAt = now()
        return rendered
      })
      .finally(() => {
        inFlight = null
      })
    return inFlight
  }

  const close = async (): Promise<void> => {
    if (sql) {
      const client = sql
      sql = null
      await client.end({ timeout: 5 })
    }
  }

  return { getMetricsText, close }
}

export function createMetricsRequestHandler(options: {
  getMetricsText: () => Promise<string>
  logError?: (message: string, err: unknown) => void
}): http.RequestListener {
  return (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost")
    if (url.pathname !== "/metrics") {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
      res.end("Not Found\n")
      return
    }

    const method = (req.method ?? "GET").toUpperCase()
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, {
        "Content-Type": "text/plain; charset=utf-8",
        Allow: "GET, HEAD",
      })
      res.end("Method Not Allowed\n")
      return
    }

    void options
      .getMetricsText()
      .then((body) => {
        res.writeHead(200, {
          "Content-Type": PROMETHEUS_CONTENT_TYPE,
          "Cache-Control": "no-store",
        })
        if (method === "HEAD") {
          res.end()
        } else {
          res.end(body)
        }
      })
      .catch((err: unknown) => {
        options.logError?.("Failed to collect metrics", err)
        if (!res.headersSent) {
          res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" })
        }
        res.end("Metrics unavailable\n")
      })
  }
}
