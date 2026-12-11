"use client"

import { Sparkles } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"

export function GuestSessionBanner() {
  const pathname = usePathname()
  const loginHref = pathname ? `/login?callback=${pathname}` : "/login"

  return (
    <div
      role="status"
      className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300/70 bg-amber-50/90 px-3 py-2 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <div className="flex items-center gap-2">
        <Sparkles className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          Guest session — sign in to save your progress, streaks, and
          submissions permanently.
        </span>
      </div>
      <Link href={loginHref} prefetch={true} className="shrink-0">
        <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs">
          Sign in
        </Button>
      </Link>
    </div>
  )
}
