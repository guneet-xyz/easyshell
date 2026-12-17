import { Zap } from "lucide-react"

import { cn } from "@/lib/utils"

export function FirstTryBadge({
  size = "xs",
  label = "First Try",
  className,
}: {
  size?: "xs" | "sm"
  label?: string
  className?: string
}) {
  return (
    <span
      data-testid="first-try-badge"
      title="Solved on first try"
      aria-label="Solved on first try"
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border border-amber-500/35 bg-amber-500/10 font-geist-mono font-semibold text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300",
        size === "sm"
          ? "gap-1 px-2 py-0.5 text-xs leading-tight"
          : "gap-1 px-1.5 py-0.5 text-[10px] leading-none",
        className,
      )}
    >
      <Zap
        className={cn("shrink-0", size === "sm" ? "size-3" : "size-2.5")}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  )
}
