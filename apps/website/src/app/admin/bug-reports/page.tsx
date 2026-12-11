import type { Metadata } from "next"

import { listBugReports } from "@/lib/server/actions/admin-bug-reports"
import { requireAdmin } from "@/lib/server/admin"

import { AdminNav } from "../_components/admin-nav"
import { Forbidden } from "../runners/_components/Forbidden"
import { BugReportsInbox } from "./_components/bug-reports-inbox"

export const metadata: Metadata = {
  title: "easyshell - admin bug reports",
}

export default async function AdminBugReportsPage() {
  try {
    await requireAdmin("/admin/bug-reports")
  } catch (err) {
    if (err instanceof Response && err.status === 403) {
      return <Forbidden />
    }
    throw err
  }

  const initialData = await listBugReports({ status: "open" })

  return (
    <div className="min-h-screen p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <AdminNav active="bug-reports" />

        <div>
          <h1 className="text-2xl font-bold">Bug reports inbox</h1>
          <p className="text-sm text-neutral-500">
            Triage user-submitted issues, inspect diagnostic breadcrumbs, and
            play back on-demand 60s rrweb session replays.
          </p>
        </div>

        <BugReportsInbox initialData={initialData} initialFilter="open" />
      </div>
    </div>
  )
}
