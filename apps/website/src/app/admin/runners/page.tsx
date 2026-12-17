import type { Metadata } from "next"

import { Badge } from "@/components/ui/badge"
import { listRunners } from "@/lib/server/actions/admin-runners"
import { requireAdmin } from "@/lib/server/admin"

import { AdminNav } from "../_components/admin-nav"
import { Forbidden } from "./_components/Forbidden"
import { RefreshRunnersButton } from "./_components/RefreshRunnersButton"
import { RunnerFleetDashboard } from "./_components/RunnerFleetDashboard"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "easyshell - admin runners",
}

export default async function Page() {
  try {
    await requireAdmin("/admin/runners")
  } catch (err) {
    if (err instanceof Response && err.status === 403) {
      return <Forbidden />
    }
    throw err
  }

  const data = await listRunners()
  const now = new Date()

  return (
    <div className="min-h-screen p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <AdminNav active="runners" />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">Runner fleet &amp; usage</h1>
              <Badge
                variant="outline"
                className="font-geist-mono text-[11px] text-neutral-600 dark:text-neutral-400"
              >
                Read-only
              </Badge>
            </div>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Live runner capacity, runtime availability, and heartbeat health
              across the EasyShell fleet.
            </p>
          </div>

          <RefreshRunnersButton />
        </div>

        <RunnerFleetDashboard runners={data.runners} now={now} />
      </div>
    </div>
  )
}
