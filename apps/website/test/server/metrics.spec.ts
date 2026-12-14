import http from "node:http"
import type { AddressInfo } from "node:net"
import { describe, expect, it, vi } from "vitest"

import {
  createMetricsCollector,
  createMetricsRequestHandler,
  escapePrometheusLabelValue,
  formatPrometheusMetrics,
  MAX_PROBLEM_TELEMETRY_SERIES,
  PROMETHEUS_CONTENT_TYPE,
  type MetricsSnapshot,
} from "@/server/metrics"

function makeSampleSnapshot(): MetricsSnapshot {
  return {
    telemetryEvents: [
      { event: "terminal.launch", count: 120 },
      { event: "terminal.error", count: 5 },
      { event: "bug_report.open", count: 3 },
    ],
    problemTelemetryEvents: [
      { problem: "lfcs-users-1", event: "terminal.error", count: 4 },
      { problem: "lfcs-grep-1", event: "terminal.reset", count: 9 },
    ],
    users: {
      registered: 45,
      anonymous: 112,
    },
    activeTerminalSessions: 7,
    submissions: {
      passed: 300,
      failed: 85,
    },
    examAttempts: {
      in_progress: 2,
      completed: 14,
      expired: 3,
    },
  }
}

describe("Prometheus metrics exposition formatter", () => {
  it("renders all required metric families and escapes label values properly", () => {
    expect(escapePrometheusLabelValue('foo\\bar"baz\nqux')).toBe(
      'foo\\\\bar\\"baz\\nqux',
    )

    const snapshot = makeSampleSnapshot()
    snapshot.problemTelemetryEvents.push({
      problem: 'odd"slug\\test\nline',
      event: "terminal.error",
      count: 1,
    })

    const output = formatPrometheusMetrics(snapshot)

    expect(output).toContain("# TYPE easyshell_telemetry_events_total counter")
    expect(output).toContain(
      'easyshell_telemetry_events_total{event="terminal.launch"} 120',
    )
    expect(output).toContain(
      'easyshell_telemetry_events_total{event="terminal.error"} 5',
    )
    expect(output).toContain(
      'easyshell_telemetry_events_total{event="bug_report.open"} 3',
    )

    expect(output).toContain(
      "# TYPE easyshell_problem_telemetry_events_total counter",
    )
    expect(output).toContain(
      'easyshell_problem_telemetry_events_total{problem="lfcs-grep-1",event="terminal.reset"} 9',
    )
    expect(output).toContain(
      'easyshell_problem_telemetry_events_total{problem="odd\\"slug\\\\test\\nline",event="terminal.error"} 1',
    )

    expect(output).not.toContain("easyshell_bug_reports_total")

    expect(output).toContain("# TYPE easyshell_users_total gauge")
    expect(output).toContain('easyshell_users_total{type="registered"} 45')
    expect(output).toContain('easyshell_users_total{type="anonymous"} 112')

    expect(output).toContain("# TYPE easyshell_active_terminal_sessions gauge")
    expect(output).toContain("easyshell_active_terminal_sessions 7")

    expect(output).toContain("# TYPE easyshell_submissions_total counter")
    expect(output).toContain('easyshell_submissions_total{passed="true"} 300')
    expect(output).toContain('easyshell_submissions_total{passed="false"} 85')

    expect(output).toContain("# TYPE easyshell_exam_attempts_total counter")
    expect(output).toContain(
      'easyshell_exam_attempts_total{status="in_progress"} 2',
    )
    expect(output).toContain(
      'easyshell_exam_attempts_total{status="completed"} 14',
    )
    expect(output).toContain(
      'easyshell_exam_attempts_total{status="expired"} 3',
    )
  })

  it("caps problem telemetry cardinality to top 100 (problem, event) pairs by count", () => {
    const snapshot = makeSampleSnapshot()
    snapshot.problemTelemetryEvents = Array.from({ length: 140 }).map(
      (_, i) => ({
        problem: `problem-${String(i).padStart(3, "0")}`,
        event: "terminal.launch",
        count: i + 1,
      }),
    )

    const output = formatPrometheusMetrics(snapshot)
    const seriesLines = output
      .split("\n")
      .filter((line) =>
        line.startsWith("easyshell_problem_telemetry_events_total{"),
      )

    expect(seriesLines).toHaveLength(MAX_PROBLEM_TELEMETRY_SERIES)
    // Highest count (140 -> problem-139) must be included; lowest (1 -> problem-000) dropped
    expect(seriesLines[0]).toContain('problem="problem-139"')
    expect(output).not.toContain('problem="problem-000"')
  })

  it("exposes all allowlisted funnel events with bounded cardinality and drops non-allowlisted event names", () => {
    const snapshot = makeSampleSnapshot()
    snapshot.telemetryEvents.push(
      { event: "landing.cta_click", count: 42 },
      { event: "problem.view", count: 31 },
      { event: "daily.share", count: 6 },
      { event: "auth.signup", count: 9 },
      { event: "auth.guest_to_registered", count: 4 },
      { event: "unbounded.custom_attack_label", count: 999 },
    )
    snapshot.problemTelemetryEvents.push({
      problem: "say-hello",
      event: "unbounded.custom_attack_label",
      count: 999,
    })

    const output = formatPrometheusMetrics(snapshot)

    expect(output).toContain(
      'easyshell_telemetry_events_total{event="landing.cta_click"} 42',
    )
    expect(output).toContain(
      'easyshell_telemetry_events_total{event="problem.view"} 31',
    )
    expect(output).toContain(
      'easyshell_telemetry_events_total{event="daily.share"} 6',
    )
    expect(output).toContain(
      'easyshell_telemetry_events_total{event="auth.signup"} 9',
    )
    expect(output).toContain(
      'easyshell_telemetry_events_total{event="auth.guest_to_registered"} 4',
    )
    expect(output).not.toContain("unbounded.custom_attack_label")
  })
})

describe("createMetricsCollector caching", () => {
  it("caches scrapes for the configured TTL and refreshes after expiration", async () => {
    let clock = 100_000
    const fetchSnapshot = vi.fn().mockResolvedValue(makeSampleSnapshot())

    const collector = createMetricsCollector({
      fetchSnapshot,
      cacheTtlMs: 15_000,
      now: () => clock,
    })

    const first = await collector.getMetricsText()
    const second = await collector.getMetricsText()
    expect(first).toBe(second)
    expect(fetchSnapshot).toHaveBeenCalledTimes(1)

    clock += 15_001
    await collector.getMetricsText()
    expect(fetchSnapshot).toHaveBeenCalledTimes(2)
  })
})

describe("METRICS_PORT HTTP handler", () => {
  async function startTestMetricsServer(
    getMetricsText: () => Promise<string>,
  ): Promise<{ baseUrl: string; close: () => Promise<void> }> {
    const server = http.createServer(
      createMetricsRequestHandler({ getMetricsText }),
    )
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve())
    })
    const { port } = server.address() as AddressInfo
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      close: () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
          server.closeIdleConnections()
        }),
    }
  }

  it("returns 200 text/plain; version=0.0.4 on GET /metrics and 404 on other paths", async () => {
    const expectedBody = formatPrometheusMetrics(makeSampleSnapshot())
    const srv = await startTestMetricsServer(async () => expectedBody)

    try {
      const okResp = await fetch(`${srv.baseUrl}/metrics`)
      expect(okResp.status).toBe(200)
      expect(okResp.headers.get("content-type")).toBe(PROMETHEUS_CONTENT_TYPE)
      expect(await okResp.text()).toBe(expectedBody)

      const rootResp = await fetch(`${srv.baseUrl}/`)
      expect(rootResp.status).toBe(404)

      const otherResp = await fetch(`${srv.baseUrl}/api/auth/ok`)
      expect(otherResp.status).toBe(404)

      const postResp = await fetch(`${srv.baseUrl}/metrics`, { method: "POST" })
      expect(postResp.status).toBe(405)
    } finally {
      await srv.close()
    }
  })

  it("returns 503 when metrics collection throws", async () => {
    const srv = await startTestMetricsServer(async () => {
      throw new Error("DB unreachable")
    })

    try {
      const resp = await fetch(`${srv.baseUrl}/metrics`)
      expect(resp.status).toBe(503)
    } finally {
      await srv.close()
    }
  })
})
