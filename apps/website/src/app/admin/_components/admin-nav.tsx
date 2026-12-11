import Link from "next/link"

import { cn } from "@/lib/utils"

const ADMIN_TABS = [
  { id: "runners", label: "Runners", href: "/admin/runners" },
  { id: "bug-reports", label: "Bug Reports", href: "/admin/bug-reports" },
  { id: "telemetry", label: "Telemetry", href: "/admin/telemetry" },
] as const

export type AdminTabId = (typeof ADMIN_TABS)[number]["id"]

export function AdminNav({ active }: { active: AdminTabId }) {
  return (
    <nav
      aria-label="Admin sections"
      className="flex flex-wrap items-center gap-1 border-b border-neutral-200 pb-3 dark:border-neutral-800"
    >
      {ADMIN_TABS.map((tab) => {
        const isActive = tab.id === active
        return (
          <Link
            key={tab.id}
            href={tab.href}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              isActive
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-950"
                : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white",
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
