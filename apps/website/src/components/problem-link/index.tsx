import Link from "next/link"

import { AlternativeProblemStatus } from "@/components/problem-status"
import { EasyTooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

function getProblemLinkStyle(difficulty?: "easy" | "medium" | "hard"): {
  container: string
  text: string
} {
  switch (difficulty) {
    case "easy":
      return {
        container:
          "border-emerald-600/35 bg-emerald-50 text-emerald-900 hover:bg-emerald-100/80 dark:border-emerald-500/35 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60",
        text: "text-emerald-800 dark:text-emerald-300",
      }
    case "medium":
      return {
        container:
          "border-amber-600/35 bg-amber-50 text-amber-900 hover:bg-amber-100/80 dark:border-amber-500/35 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60",
        text: "text-amber-800 dark:text-amber-300",
      }
    case "hard":
      return {
        container:
          "border-rose-600/35 bg-rose-50 text-rose-900 hover:bg-rose-100/80 dark:border-rose-500/35 dark:bg-rose-950/60 dark:text-rose-200 dark:hover:bg-rose-900/60 gruvbox:text-rose-200",
        text: "text-rose-800 dark:text-rose-300 gruvbox:text-rose-200",
      }
    default:
      return {
        container:
          "border-neutral-300 bg-neutral-100 text-neutral-800 hover:bg-neutral-200/80 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700/70",
        text: "text-neutral-800 dark:text-neutral-200",
      }
  }
}

export function ProblemLinkBase({
  status,
  difficulty,
  slug,
  className,
}: {
  status?: "solved" | "attempted"
  difficulty?: "easy" | "medium" | "hard"
  slug: string
  className?: string
}) {
  const styles = getProblemLinkStyle(difficulty)

  return (
    <EasyTooltip
      dontInterceptClick
      tip={
        status === "solved"
          ? "Solved"
          : status === "attempted"
            ? "Attempted"
            : "Not Attempted"
      }
    >
      <Link
        prefetch={true}
        href={`/problems/${slug}`}
        className={cn(
          "mx-0.5 inline-flex w-fit items-center gap-1 rounded-md border px-2 py-0.5 align-baseline whitespace-nowrap shadow-2xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none",
          styles.container,
          className,
        )}
      >
        <span
          className={cn("font-geist-mono text-xs font-medium", styles.text)}
        >
          {slug}
        </span>
        <AlternativeProblemStatus
          status={status}
          className={cn("size-4 shrink-0", styles.text)}
        />
      </Link>
    </EasyTooltip>
  )
}
