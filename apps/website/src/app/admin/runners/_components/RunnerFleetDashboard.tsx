import { DEFAULT_PROBLEM_RUNTIME } from "@easyshell/problems/schema"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { cn } from "@/lib/utils"

import {
  computeFleetSummary,
  formatMemoryGiB,
  type HeartbeatFreshness,
  type HostMemoryMetrics,
  type RunnerRecord,
  type RunnerStatus,
  type UtilizationLevel,
  type UtilizationMetrics,
} from "../_lib/runner-stats"

function statusBadgeClass(status: RunnerStatus): string {
  switch (status) {
    case "active":
      return "border-emerald-700/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200"
    case "stale":
    case "draining":
      return "border-amber-700/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200"
    case "revoked":
      return "border-rose-700/25 bg-rose-500/10 text-rose-800 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-200"
    case "deregistered":
      return "border-neutral-300 bg-neutral-100 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
  }
}

function statusDotClass(status: RunnerStatus): string {
  switch (status) {
    case "active":
      return "bg-emerald-600 dark:bg-emerald-400"
    case "stale":
    case "draining":
      return "bg-amber-600 dark:bg-amber-400"
    case "revoked":
      return "bg-rose-600 dark:bg-rose-400"
    case "deregistered":
      return "bg-neutral-400 dark:bg-neutral-500"
  }
}

function runtimePillClass(runtime: string): string {
  switch (runtime) {
    case "linux-container":
      return "border-amber-700/25 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200"
    case "linux-systemd":
      return "border-purple-700/25 bg-purple-500/10 text-purple-800 dark:border-purple-400/30 dark:bg-purple-500/15 dark:text-purple-200"
    case "docker-dind":
      return "border-sky-700/25 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-200"
    case "k8s-cluster":
      return "border-blue-700/25 bg-blue-500/10 text-blue-800 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-200"
    default:
      return "border-emerald-700/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200"
  }
}

function utilizationBarClass(level: UtilizationLevel): string {
  switch (level) {
    case "high":
      return "bg-rose-600 dark:bg-rose-400"
    case "elevated":
      return "bg-amber-600 dark:bg-amber-400"
    case "healthy":
      return "bg-emerald-600 dark:bg-emerald-400"
    case "idle":
      return "bg-neutral-400 dark:bg-neutral-600"
  }
}

function utilizationTextClass(level: UtilizationLevel): string {
  switch (level) {
    case "high":
      return "text-rose-700 dark:text-rose-400"
    case "elevated":
      return "text-amber-700 dark:text-amber-400"
    case "healthy":
      return "text-emerald-700 dark:text-emerald-400"
    case "idle":
      return "text-neutral-600 dark:text-neutral-400"
  }
}

function freshnessTextClass(
  status: RunnerStatus,
  freshness: HeartbeatFreshness,
): string {
  if (status !== "active") {
    return "text-neutral-600 dark:text-neutral-400"
  }
  switch (freshness) {
    case "fresh":
      return "text-emerald-700 dark:text-emerald-400"
    case "aging":
      return "text-amber-700 dark:text-amber-400"
    case "stale":
      return "text-rose-700 dark:text-rose-400"
  }
}

function UtilizationBar({
  label,
  metrics,
  ariaLabel,
  awaitingHeartbeat,
}: {
  label: string
  metrics: UtilizationMetrics
  ariaLabel: string
  awaitingHeartbeat?: boolean
}) {
  return (
    <div className="space-y-1.5 rounded-lg border border-neutral-200 bg-white px-3.5 py-2.5 dark:border-neutral-800 dark:bg-neutral-950/60">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-neutral-700 dark:text-neutral-300">
          {label}
        </span>
        <span className="inline-flex items-baseline gap-2 font-geist-mono">
          <span className="font-semibold text-neutral-950 dark:text-neutral-50">
            {metrics.used.toLocaleString()} / {metrics.max.toLocaleString()}
          </span>
          <span
            className={cn("font-semibold", utilizationTextClass(metrics.level))}
          >
            {metrics.pct}%
          </span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuenow={metrics.barWidthPct}
        aria-valuetext={`${metrics.pct}% (${metrics.used.toLocaleString()} of ${metrics.max.toLocaleString()})`}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width]",
            utilizationBarClass(metrics.level),
          )}
          style={{ width: `${metrics.barWidthPct}%` }}
        />
      </div>
      <div className="flex items-center justify-between gap-2 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
        <span>
          {metrics.max > 0
            ? `${metrics.headroom.toLocaleString()} free`
            : "No capacity configured"}
        </span>
        {awaitingHeartbeat ? (
          <span className="text-amber-700 dark:text-amber-400">
            Awaiting heartbeat
          </span>
        ) : null}
      </div>
    </div>
  )
}

function HostMemoryBar({
  runnerName,
  metrics,
}: {
  runnerName: string
  metrics: HostMemoryMetrics
}) {
  const usedGiB = formatMemoryGiB(metrics.usedMb)
  const totalGiB = formatMemoryGiB(metrics.totalMb)
  const availableGiB = formatMemoryGiB(metrics.availableMb)
  const effectiveFreeGiB = formatMemoryGiB(metrics.effectiveFreeMb)
  const floorGiB = formatMemoryGiB(metrics.minFreeMb)

  return (
    <div
      data-testid={`runner-host-memory-${runnerName}`}
      className="space-y-1.5 rounded-lg border border-neutral-200 bg-white px-3.5 py-2.5 dark:border-neutral-800 dark:bg-neutral-950/60"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-neutral-700 dark:text-neutral-300">
          Host RAM
        </span>
        <span className="inline-flex items-baseline gap-2 font-geist-mono">
          <span className="font-semibold text-neutral-950 dark:text-neutral-50">
            {usedGiB} / {totalGiB} GiB used
          </span>
          <span
            className={cn("font-semibold", utilizationTextClass(metrics.level))}
          >
            {metrics.pct}%
          </span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`${runnerName} host memory utilization`}
        aria-valuenow={metrics.barWidthPct}
        aria-valuetext={`${metrics.pct}% (${usedGiB} / ${totalGiB} GiB used, ${availableGiB} GiB free)`}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width]",
            utilizationBarClass(metrics.level),
          )}
          style={{ width: `${metrics.barWidthPct}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
        <span>{availableGiB} GiB free</span>
        <span>
          {effectiveFreeGiB} GiB schedulable · {floorGiB} GiB floor
        </span>
      </div>
    </div>
  )
}

export function RunnerFleetDashboard({
  runners,
  now = new Date(),
}: {
  runners: RunnerRecord[]
  now?: Date
}) {
  const { fleet, runners: runnerSummaries } = computeFleetSummary(runners, now)

  const secondaryStatusParts: string[] = []
  if (fleet.staleCount > 0)
    secondaryStatusParts.push(`${fleet.staleCount} stale`)
  if (fleet.drainingCount > 0)
    secondaryStatusParts.push(`${fleet.drainingCount} draining`)
  if (fleet.revokedCount > 0)
    secondaryStatusParts.push(`${fleet.revokedCount} revoked`)
  if (fleet.deregisteredCount > 0)
    secondaryStatusParts.push(`${fleet.deregisteredCount} deregistered`)

  return (
    <div className="space-y-6">
      {/* Top Fleet Summary Strip — 4 KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Active Runners */}
        <Card data-testid="kpi-active-runners">
          <CardContent className="pt-5">
            <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
              Active Runners
            </div>
            <div
              className={cn(
                "mt-1 font-geist-mono text-2xl font-bold",
                fleet.activeCount > 0
                  ? "text-emerald-700 dark:text-emerald-400"
                  : fleet.totalRunners > 0
                    ? "text-rose-700 dark:text-rose-400"
                    : "text-neutral-900 dark:text-neutral-100",
              )}
            >
              {fleet.activeCount.toLocaleString()} /{" "}
              {fleet.totalRunners.toLocaleString()}
              <span className="ml-1.5 text-sm font-medium text-neutral-600 dark:text-neutral-400">
                active
              </span>
            </div>
            <div className="mt-2 font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
              {fleet.totalRunners === 0 ? (
                "No runners registered"
              ) : secondaryStatusParts.length > 0 ? (
                <span
                  className={cn(
                    fleet.staleCount > 0 || fleet.drainingCount > 0
                      ? "text-amber-700 dark:text-amber-400"
                      : undefined,
                  )}
                >
                  {secondaryStatusParts.join(" · ")}
                </span>
              ) : (
                "All registered runners online"
              )}
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Live Terminal Sessions */}
        <Card data-testid="kpi-live-sessions">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Live Terminal Sessions
              </span>
              <span
                className={cn(
                  "font-geist-mono text-xs font-semibold",
                  utilizationTextClass(fleet.sessions.level),
                )}
              >
                {fleet.sessions.pct}%
              </span>
            </div>
            <div className="mt-1 font-geist-mono text-2xl font-bold">
              {fleet.sessions.used.toLocaleString()} /{" "}
              {fleet.sessions.max.toLocaleString()}
            </div>
            <div
              role="progressbar"
              aria-label="Fleet live terminal session utilization"
              aria-valuenow={fleet.sessions.barWidthPct}
              aria-valuetext={`${fleet.sessions.pct}% (${fleet.sessions.used.toLocaleString()} of ${fleet.sessions.max.toLocaleString()})`}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
            >
              <div
                className={cn(
                  "h-full rounded-full",
                  utilizationBarClass(fleet.sessions.level),
                )}
                style={{ width: `${fleet.sessions.barWidthPct}%` }}
              />
            </div>
            <div className="mt-2 font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
              {fleet.sessions.max > 0
                ? `${fleet.sessions.headroom.toLocaleString()} slots free across active`
                : "No active session capacity"}
            </div>
          </CardContent>
        </Card>

        {/* Card 3: Live Submissions */}
        <Card data-testid="kpi-live-submissions">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Live Submissions
              </span>
              <span
                className={cn(
                  "font-geist-mono text-xs font-semibold",
                  utilizationTextClass(fleet.submissions.level),
                )}
              >
                {fleet.submissions.pct}%
              </span>
            </div>
            <div className="mt-1 font-geist-mono text-2xl font-bold">
              {fleet.submissions.used.toLocaleString()} /{" "}
              {fleet.submissions.max.toLocaleString()}
            </div>
            <div
              role="progressbar"
              aria-label="Fleet live submission utilization"
              aria-valuenow={fleet.submissions.barWidthPct}
              aria-valuetext={`${fleet.submissions.pct}% (${fleet.submissions.used.toLocaleString()} of ${fleet.submissions.max.toLocaleString()})`}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
            >
              <div
                className={cn(
                  "h-full rounded-full",
                  utilizationBarClass(fleet.submissions.level),
                )}
                style={{ width: `${fleet.submissions.barWidthPct}%` }}
              />
            </div>
            <div className="mt-2 font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
              {fleet.submissions.max > 0
                ? `${fleet.submissions.headroom.toLocaleString()} slots free across active`
                : "No active submission capacity"}
            </div>
          </CardContent>
        </Card>

        {/* Card 4: Supported Runtimes coverage */}
        <Card data-testid="kpi-runtime-coverage">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Supported Runtimes
              </span>
              <span className="font-geist-mono text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                {fleet.onlineRuntimeCount} / {fleet.runtimeCoverage.length}{" "}
                online
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {fleet.runtimeCoverage.map((item) => (
                <span
                  key={item.runtime}
                  data-testid={`runtime-coverage-${item.runtime}`}
                  data-online={item.online ? "true" : "false"}
                  title={
                    item.online
                      ? `${item.runtime}: ${item.activeRunnerCount} active runner${item.activeRunnerCount === 1 ? "" : "s"}`
                      : `${item.runtime}: offline (0 active runners)`
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium",
                    item.online
                      ? "border-emerald-700/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200"
                      : "border-neutral-200 bg-neutral-100/80 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      item.online
                        ? "bg-emerald-600 dark:bg-emerald-400"
                        : "bg-neutral-400 dark:bg-neutral-600",
                    )}
                  />
                  <span>{item.runtime}</span>
                  <span>
                    {item.online ? `(${item.activeRunnerCount})` : "offline"}
                  </span>
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Per-Runner Usage & Health Cards */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Runner usage &amp; health</h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Per-runner live concurrency, runtime routing capabilities, and
                heartbeat freshness. Provisioning and credentials are managed
                via infrastructure automation.
              </p>
            </div>
            <span className="font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
              {fleet.totalRunners.toLocaleString()} registered
            </span>
          </div>
        </CardHeader>
        <CardContent>
          {runnerSummaries.length === 0 ? (
            <div
              data-testid="runners-empty-state"
              className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50/70 px-6 py-10 text-center dark:border-neutral-800 dark:bg-neutral-900/40"
            >
              <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                No runners registered
              </p>
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                Provision runners via infrastructure automation to monitor live
                fleet capacity and runtime coverage here.
              </p>
            </div>
          ) : (
            <div className="space-y-3" data-testid="runners-usage-list">
              {runnerSummaries.map((summary) => {
                const { runner } = summary
                const lastSeenIso = summary.lastSeenAt?.toISOString()

                return (
                  <article
                    key={runner.id}
                    data-testid={`runner-card-${runner.name}`}
                    data-status={runner.status}
                    className="space-y-3 rounded-lg border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/50"
                  >
                    {/* Header: identity, status, priority, heartbeat freshness */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-geist-mono text-sm font-bold text-neutral-950 dark:text-neutral-50">
                          {runner.name}
                        </h3>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-geist-mono text-[11px] font-semibold",
                            statusBadgeClass(runner.status),
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "size-1.5 rounded-full",
                              statusDotClass(runner.status),
                            )}
                          />
                          {runner.status}
                        </span>
                        {summary.priority !== null ? (
                          <span
                            data-testid={`runner-priority-${runner.name}`}
                            className="inline-flex items-center rounded-full border border-sky-700/25 bg-sky-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-semibold text-sky-800 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-200"
                          >
                            priority: {summary.priority}
                          </span>
                        ) : null}
                      </div>

                      <div
                        title={
                          lastSeenIso
                            ? `Last heartbeat: ${lastSeenIso}`
                            : undefined
                        }
                        className={cn(
                          "font-geist-mono text-xs font-medium",
                          freshnessTextClass(
                            runner.status,
                            summary.heartbeatFreshness,
                          ),
                        )}
                      >
                        Last seen {summary.lastSeenRelative}
                      </div>
                    </div>

                    {/* Runtime capability pills & non-secret labels */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {summary.isDefaultRuntime ? (
                        <span className="inline-flex items-center rounded-md border border-neutral-300 bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {DEFAULT_PROBLEM_RUNTIME} (default)
                        </span>
                      ) : (
                        summary.explicitRuntimes.map((runtime) => (
                          <span
                            key={runtime}
                            className={cn(
                              "inline-flex items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium",
                              runtimePillClass(runtime),
                            )}
                          >
                            {runtime}
                          </span>
                        ))
                      )}
                      {summary.metadataLabels.map(([key, value]) => (
                        <Badge
                          key={key}
                          variant="outline"
                          className="font-geist-mono text-[11px] font-normal text-neutral-700 dark:text-neutral-300"
                        >
                          {key}={value}
                        </Badge>
                      ))}
                    </div>

                    {/* Live Session & Submission Utilization bars */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <UtilizationBar
                        label="Terminal Sessions"
                        metrics={summary.sessions}
                        ariaLabel={`${runner.name} terminal session utilization`}
                        awaitingHeartbeat={
                          !summary.hasHeartbeat && runner.status === "active"
                        }
                      />
                      <UtilizationBar
                        label="Submissions"
                        metrics={summary.submissions}
                        ariaLabel={`${runner.name} submission utilization`}
                        awaitingHeartbeat={
                          !summary.hasHeartbeat && runner.status === "active"
                        }
                      />
                    </div>

                    {/* Live Host RAM utilization bar (shown when runner reports host_memory) */}
                    {summary.hostMemory ? (
                      <HostMemoryBar
                        runnerName={runner.name}
                        metrics={summary.hostMemory}
                      />
                    ) : null}

                    {/* Non-secret operational metadata footer */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-neutral-200 pt-2.5 font-geist-mono text-[11px] text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
                      <span>Region: {runner.region ?? "—"}</span>
                      <span>Version: {runner.version ?? "—"}</span>
                      <span>Registered: {summary.registeredRelative}</span>
                      <span title={runner.id}>
                        ID: {runner.id.slice(0, 12)}
                        {runner.id.length > 12 ? "…" : ""}
                      </span>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
