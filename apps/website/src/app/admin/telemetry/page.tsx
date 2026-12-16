import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { getAdminTelemetryOverview } from "@/lib/server/actions/admin-telemetry"
import { requireAdmin } from "@/lib/server/admin"
import {
  formatLandingCtaLabel,
  formatTelemetryPercent,
} from "@/lib/telemetry-diagnostics"
import { cn } from "@/lib/utils"

import { AdminNav } from "../_components/admin-nav"
import { Forbidden } from "../runners/_components/Forbidden"

export const metadata: Metadata = {
  title: "easyshell - admin telemetry",
}

export default async function AdminTelemetryPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>
}) {
  try {
    await requireAdmin("/admin/telemetry")
  } catch (err) {
    if (err instanceof Response && err.status === 403) {
      return <Forbidden />
    }
    throw err
  }

  const resolvedParams = await searchParams
  const days: 7 | 30 = resolvedParams.days === "30" ? 30 : 7
  const overview = await getAdminTelemetryOverview(days)

  const terminalErrorsTotal =
    overview.featureCounts.find((f) => f.eventName === "terminal.error")
      ?.count ?? 0
  const terminalResetsTotal =
    overview.featureCounts.find((f) => f.eventName === "terminal.reset")
      ?.count ?? 0

  const { activationFunnel, highFrictionLabs } = overview

  return (
    <div className="min-h-screen p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <AdminNav active="telemetry" />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">
              Funnel, feature &amp; lab-friction telemetry
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Privacy-safe PostgreSQL-backed activation funnel, usage signals,
              and lab friction over the last {days} days.
            </p>
          </div>

          <div
            role="group"
            aria-label="Telemetry time window"
            className="flex items-center gap-1.5"
          >
            {([7, 30] as const).map((windowDays) => (
              <Link
                key={windowDays}
                href={`/admin/telemetry?days=${windowDays}`}
                aria-current={days === windowDays ? "page" : undefined}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                  days === windowDays
                    ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950"
                    : "border-neutral-200 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800",
                )}
              >
                Last {windowDays}d
              </Link>
            ))}
          </div>
        </div>

        {/* Summary KPI cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Total Events ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold">
                {overview.totalEvents.toLocaleString()}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Terminal Errors ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold text-rose-700 dark:text-rose-400">
                {terminalErrorsTotal.toLocaleString()}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Sandbox Resets ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold text-amber-700 dark:text-amber-400">
                {terminalResetsTotal.toLocaleString()}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                Bug Report Opens ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold">
                {overview.bugReportOpensCount.toLocaleString()}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Activation Funnel card */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">Activation funnel</h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Top-of-funnel progression from landing CTA clicks to graded
                  attempts, plus account conversion and daily shares ({days}d).
                </p>
              </div>
              <span className="font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
                Last {days} days
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {!activationFunnel.hasAnyActivity ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                No funnel events recorded in this period.
              </p>
            ) : (
              <>
                <ol
                  aria-label="Activation funnel steps"
                  className="grid gap-3 md:grid-cols-2 lg:grid-cols-4"
                >
                  {activationFunnel.steps.map((step, index) => (
                    <li
                      key={step.id}
                      className="flex flex-col justify-between rounded-lg border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/50"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-geist-mono text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                            0{index + 1}
                          </span>
                          {index === 0 ? (
                            <Badge
                              variant="outline"
                              className="font-geist-mono text-[11px]"
                            >
                              Entry
                            </Badge>
                          ) : (
                            <span
                              className={cn(
                                "rounded-full border px-2 py-0.5 font-geist-mono text-[11px] font-semibold",
                                step.stepConversionPct === null
                                  ? "border-neutral-200 bg-neutral-100 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                                  : "border-emerald-700/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200",
                              )}
                            >
                              → {formatTelemetryPercent(step.stepConversionPct)}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 text-sm font-semibold">
                          {step.label}
                        </div>
                        <div className="mt-1 font-geist-mono text-2xl font-bold">
                          {step.count.toLocaleString()}
                        </div>
                        <div className="mt-1 font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                          {step.id === "submission"
                            ? `${activationFunnel.submissionSubmitCount.toLocaleString()} submit · ${activationFunnel.submissionEvaluateCount.toLocaleString()} evaluate`
                            : step.eventLabel}
                        </div>
                      </div>

                      <div className="mt-3">
                        <div
                          aria-hidden="true"
                          className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
                        >
                          <div
                            className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400"
                            style={{ width: `${step.barWidthPct}%` }}
                          />
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>

                {/* Conversion & Retention Signals */}
                <div className="grid gap-3 border-t border-neutral-200 pt-4 sm:grid-cols-3 dark:border-neutral-800">
                  <div className="rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950/60">
                    <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Registered Signups
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-geist-mono text-xl font-bold">
                        {activationFunnel.authSignupCount.toLocaleString()}
                      </span>
                      <span className="font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                        auth.signup
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950/60">
                    <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Guest → Registered
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-geist-mono text-xl font-bold text-emerald-700 dark:text-emerald-400">
                        {activationFunnel.authGuestToRegisteredCount.toLocaleString()}
                      </span>
                      <span className="font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                        {activationFunnel.guestToRegisteredSharePct !== null
                          ? `${formatTelemetryPercent(activationFunnel.guestToRegisteredSharePct)} of signups`
                          : "auth.guest_to_registered"}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950/60">
                    <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Daily Challenge Shares
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-geist-mono text-xl font-bold">
                        {activationFunnel.dailyShareCount.toLocaleString()}
                      </span>
                      <span className="font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                        daily.share
                      </span>
                    </div>
                  </div>
                </div>

                {/* Landing CTA breakdown */}
                {activationFunnel.landingCtaBreakdown.length > 0 ? (
                  <div className="space-y-2 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                    <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                      Landing CTA breakdown
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activationFunnel.landingCtaBreakdown.map((item) => (
                        <span
                          key={item.cta}
                          title={item.cta}
                          className="inline-flex items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs dark:border-neutral-800 dark:bg-neutral-900"
                        >
                          <span className="font-medium text-neutral-700 dark:text-neutral-300">
                            {formatLandingCtaLabel(item.cta)}
                          </span>
                          <span className="font-geist-mono font-semibold text-neutral-950 dark:text-white">
                            {item.count.toLocaleString()}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Step ratios reflect event-level counts in the selected window;
                  direct problem visits or repeat launches can push ratios above
                  100%.
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* High-Friction Labs table */}
        <Card>
          <CardHeader>
            <h2 className="text-lg font-bold">High-friction labs</h2>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Top 20 labs combining views, launches, resets, terminal errors,
              hint reveals, bug reports, and graded pass/fail rates ({days}d).
            </p>
          </CardHeader>
          <CardContent>
            {highFrictionLabs.length === 0 ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                No lab friction or failed grading signals recorded in this
                period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs text-neutral-600 dark:text-neutral-400">
                    <tr>
                      <th scope="col" className="pr-3 pb-2 font-medium">
                        Lab
                      </th>
                      <th
                        scope="col"
                        className="px-2 pb-2 text-right font-medium"
                      >
                        Views
                      </th>
                      <th
                        scope="col"
                        className="px-2 pb-2 text-right font-medium"
                      >
                        Launches
                      </th>
                      <th
                        scope="col"
                        className="px-2 pb-2 text-right font-medium"
                      >
                        Resets
                      </th>
                      <th
                        scope="col"
                        className="px-2 pb-2 text-right font-medium"
                      >
                        Errors
                      </th>
                      <th
                        scope="col"
                        className="px-2 pb-2 text-right font-medium"
                      >
                        Hints
                      </th>
                      <th
                        scope="col"
                        className="px-2 pb-2 text-right font-medium"
                      >
                        Pass / Fail
                      </th>
                      <th
                        scope="col"
                        className="pb-2 pl-2 text-right font-medium"
                      >
                        Bugs
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y font-geist-mono text-xs">
                    {highFrictionLabs.map((row) => (
                      <tr key={row.problemSlug}>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <Link
                            href={`/problems/${row.problemSlug}`}
                            className="font-semibold text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                          >
                            {row.problemSlug}
                          </Link>
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {row.problemViews.toLocaleString()}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {row.terminalLaunches.toLocaleString()}
                        </td>
                        <td className="px-2 py-2.5 text-right text-amber-700 dark:text-amber-400">
                          {row.terminalResets.toLocaleString()}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold text-rose-700 dark:text-rose-400">
                          {row.terminalErrors.toLocaleString()}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          {row.hintReveals.toLocaleString()}
                        </td>
                        <td className="px-2 py-2.5 text-right whitespace-nowrap">
                          {row.totalGradedSubmissions > 0 ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className={cn(
                                  "font-semibold",
                                  row.passRatePct !== null &&
                                    row.passRatePct < 50
                                    ? "text-rose-700 dark:text-rose-400"
                                    : row.passRatePct !== null &&
                                        row.passRatePct < 75
                                      ? "text-amber-700 dark:text-amber-400"
                                      : "text-emerald-700 dark:text-emerald-400",
                                )}
                              >
                                {formatTelemetryPercent(row.passRatePct)}
                              </span>
                              <span className="text-neutral-600 dark:text-neutral-400">
                                ({row.passedSubmissions}/{row.failedSubmissions}
                                )
                              </span>
                            </span>
                          ) : (
                            <span className="text-neutral-600 dark:text-neutral-400">
                              —
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-semibold">
                          {row.bugReportOpens.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Feature event counts */}
          <Card className="lg:col-span-4">
            <CardHeader>
              <h2 className="text-lg font-bold">Events by feature</h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Counts grouped by allowlisted event name over the last {days}{" "}
                days.
              </p>
            </CardHeader>
            <CardContent>
              {overview.featureCounts.length === 0 ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  No telemetry events recorded in this period.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs text-neutral-600 dark:text-neutral-400">
                      <tr>
                        <th scope="col" className="pb-2 font-medium">
                          Event
                        </th>
                        <th scope="col" className="pb-2 text-right font-medium">
                          Count
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y font-geist-mono text-xs">
                      {overview.featureCounts.map((row) => (
                        <tr key={row.eventName}>
                          <td className="py-2">{row.eventName}</td>
                          <td className="py-2 text-right font-semibold">
                            {row.count.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent error & bug report events */}
          <Card className="lg:col-span-8">
            <CardHeader>
              <h2 className="text-lg font-bold">
                Recent error &amp; bug events
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Latest 50 terminal errors, failed evaluations, and bug report
                opens.
              </p>
            </CardHeader>
            <CardContent>
              {overview.recentErrorEvents.length === 0 ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  No recent error events in this period.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b text-neutral-600 dark:text-neutral-400">
                      <tr>
                        <th scope="col" className="pb-2 font-medium">
                          Time
                        </th>
                        <th scope="col" className="pb-2 font-medium">
                          Event
                        </th>
                        <th scope="col" className="pb-2 font-medium">
                          Problem / Route
                        </th>
                        <th scope="col" className="pb-2 font-medium">
                          Properties
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y font-geist-mono">
                      {overview.recentErrorEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 pr-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                            {moment(ev.createdAt).fromNow()}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className="font-geist-mono text-[11px]"
                            >
                              {ev.eventName}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3">
                            {ev.problemSlug ? (
                              <Link
                                href={`/problems/${ev.problemSlug}`}
                                className="text-emerald-700 hover:underline dark:text-emerald-400"
                              >
                                {ev.problemSlug}
                              </Link>
                            ) : (
                              <span className="text-neutral-700 dark:text-neutral-300">
                                {ev.route}
                              </span>
                            )}
                          </td>
                          <td className="max-w-md truncate py-2 text-neutral-600 dark:text-neutral-400">
                            {ev.properties
                              ? JSON.stringify(ev.properties)
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
