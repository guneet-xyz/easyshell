import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { getAdminTelemetryOverview } from "@/lib/server/actions/admin-telemetry"
import { requireAdmin } from "@/lib/server/admin"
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

  return (
    <div className="min-h-screen p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <AdminNav active="telemetry" />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">
              Feature &amp; friction telemetry
            </h1>
            <p className="text-sm text-neutral-500">
              Lightweight PostgreSQL-backed usage signals and problem friction
              over the last {days} days.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {([7, 30] as const).map((windowDays) => (
              <Link
                key={windowDays}
                href={`/admin/telemetry?days=${windowDays}`}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                  days === windowDays
                    ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950"
                    : "border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800",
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
              <div className="text-xs font-medium text-neutral-500">
                Total Events ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold">
                {overview.totalEvents.toLocaleString()}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-neutral-500">
                Terminal Errors ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold text-rose-600 dark:text-rose-400">
                {terminalErrorsTotal.toLocaleString()}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-neutral-500">
                Sandbox Resets ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
                {terminalResetsTotal.toLocaleString()}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs font-medium text-neutral-500">
                Bug Reports ({days}d)
              </div>
              <div className="mt-1 font-geist-mono text-2xl font-bold">
                <Link href="/admin/bug-reports" className="hover:underline">
                  {overview.bugReportsCount.toLocaleString()}
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Feature event counts */}
          <Card>
            <CardHeader>
              <h2 className="text-lg font-bold">Events by feature</h2>
              <p className="text-xs text-neutral-500">
                Counts grouped by allowlisted event name over the last {days}{" "}
                days.
              </p>
            </CardHeader>
            <CardContent>
              {overview.featureCounts.length === 0 ? (
                <p className="text-sm text-neutral-500">
                  No telemetry events recorded in this period.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs text-neutral-500">
                      <tr>
                        <th className="pb-2 font-medium">Event</th>
                        <th className="pb-2 text-right font-medium">Count</th>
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

          {/* Top friction problems */}
          <Card>
            <CardHeader>
              <h2 className="text-lg font-bold">Top problems by friction</h2>
              <p className="text-xs text-neutral-500">
                Ranked by terminal errors, sandbox resets, and bug reports.
              </p>
            </CardHeader>
            <CardContent>
              {overview.topFrictionProblems.length === 0 ? (
                <p className="text-sm text-neutral-500">
                  No problem friction events recorded in this period.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs text-neutral-500">
                      <tr>
                        <th className="pb-2 font-medium">Problem</th>
                        <th className="pb-2 text-right font-medium">Errors</th>
                        <th className="pb-2 text-right font-medium">Resets</th>
                        <th className="pb-2 text-right font-medium">Bugs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y font-geist-mono text-xs">
                      {overview.topFrictionProblems.map((row) => (
                        <tr key={row.problemSlug}>
                          <td className="py-2">
                            <Link
                              href={`/problems/${row.problemSlug}`}
                              className="text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                            >
                              {row.problemSlug}
                            </Link>
                          </td>
                          <td className="py-2 text-right text-rose-600 dark:text-rose-400">
                            {row.terminalErrors}
                          </td>
                          <td className="py-2 text-right text-amber-600 dark:text-amber-400">
                            {row.terminalResets}
                          </td>
                          <td className="py-2 text-right font-semibold">
                            {row.bugReports}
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

        {/* Recent error & bug report events */}
        <Card>
          <CardHeader>
            <h2 className="text-lg font-bold">Recent error &amp; bug events</h2>
            <p className="text-xs text-neutral-500">
              Latest 50 terminal errors, failed evaluations, and bug
              submissions.
            </p>
          </CardHeader>
          <CardContent>
            {overview.recentErrorEvents.length === 0 ? (
              <p className="text-sm text-neutral-500">
                No recent error events in this period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b text-neutral-500">
                    <tr>
                      <th className="pb-2 font-medium">Time</th>
                      <th className="pb-2 font-medium">Event</th>
                      <th className="pb-2 font-medium">Problem / Route</th>
                      <th className="pb-2 font-medium">Properties</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y font-geist-mono">
                    {overview.recentErrorEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2 pr-3 whitespace-nowrap text-neutral-500">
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
                              className="text-emerald-600 hover:underline dark:text-emerald-400"
                            >
                              {ev.problemSlug}
                            </Link>
                          ) : (
                            <span className="text-neutral-600 dark:text-neutral-400">
                              {ev.route}
                            </span>
                          )}
                        </td>
                        <td className="max-w-md truncate py-2 text-neutral-500">
                          {ev.properties ? JSON.stringify(ev.properties) : "—"}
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
  )
}
