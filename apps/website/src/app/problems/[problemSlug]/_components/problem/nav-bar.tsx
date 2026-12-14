import {
  ArrowLeft,
  Award,
  ChevronLeft,
  ChevronRight,
  Layers,
  List,
} from "lucide-react"
import Link from "next/link"

import { EasyTooltip } from "@/components/ui/tooltip"
import type { ProblemNavContext } from "@/lib/problem-navigation"

function ContextIcon({ kind }: { kind: ProblemNavContext["kind"] }) {
  switch (kind) {
    case "series":
      return (
        <Layers
          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
      )
    case "track":
      return (
        <Award
          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        />
      )
    case "catalog":
    default:
      return (
        <List
          className="size-3.5 shrink-0 text-neutral-500 dark:text-neutral-400"
          aria-hidden="true"
        />
      )
  }
}

export function ProblemNavBar({
  navigation,
}: {
  navigation: ProblemNavContext | null
}) {
  if (!navigation) return null

  return (
    <nav
      aria-label="Problem navigation"
      className="mx-2 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-neutral-200/80 bg-white/90 px-2.5 py-1.5 text-xs shadow-2xs dark:border-neutral-800 dark:bg-neutral-950/80"
    >
      <Link
        href={navigation.href}
        prefetch={true}
        className="group inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
      >
        <ArrowLeft
          className="size-3 shrink-0 text-neutral-400 transition-transform group-hover:-translate-x-0.5 dark:text-neutral-500"
          aria-hidden="true"
        />
        <ContextIcon kind={navigation.kind} />
        <span className="truncate font-medium">{navigation.label}</span>
        <span className="shrink-0 font-geist-mono text-[11px] text-neutral-400 tabular-nums dark:text-neutral-500">
          {navigation.position}/{navigation.total}
        </span>
      </Link>

      <div className="flex shrink-0 items-center gap-1">
        {navigation.previous ? (
          <EasyTooltip
            tip={`Previous: #${navigation.previous.id} ${navigation.previous.title}`}
          >
            <Link
              href={navigation.previous.href}
              prefetch={true}
              aria-label={`Previous problem: #${navigation.previous.id} ${navigation.previous.title}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-neutral-200/90 bg-neutral-50/70 px-2 font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              <span>Prev</span>
            </Link>
          </EasyTooltip>
        ) : (
          <EasyTooltip tip={`First problem in ${navigation.label}`}>
            <span
              aria-disabled="true"
              className="inline-flex h-7 cursor-not-allowed items-center gap-1 rounded-md border border-neutral-200/60 bg-neutral-50/40 px-2 font-medium text-neutral-400 opacity-60 select-none dark:border-neutral-800/60 dark:bg-neutral-900/40 dark:text-neutral-600"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              <span>Prev</span>
            </span>
          </EasyTooltip>
        )}

        {navigation.next ? (
          <EasyTooltip
            tip={`Next: #${navigation.next.id} ${navigation.next.title}`}
          >
            <Link
              href={navigation.next.href}
              prefetch={true}
              aria-label={`Next problem: #${navigation.next.id} ${navigation.next.title}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-neutral-200/90 bg-neutral-50/70 px-2 font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-300 dark:hover:border-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <span>Next</span>
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Link>
          </EasyTooltip>
        ) : (
          <EasyTooltip tip={`Last problem in ${navigation.label}`}>
            <span
              aria-disabled="true"
              className="inline-flex h-7 cursor-not-allowed items-center gap-1 rounded-md border border-neutral-200/60 bg-neutral-50/40 px-2 font-medium text-neutral-400 opacity-60 select-none dark:border-neutral-800/60 dark:bg-neutral-900/40 dark:text-neutral-600"
            >
              <span>Next</span>
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </span>
          </EasyTooltip>
        )}
      </div>
    </nav>
  )
}
