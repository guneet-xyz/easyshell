"use client"

import { CheckCircle2, Circle, CircleDot } from "lucide-react"

import { FirstTryBadge } from "@/components/first-try-badge"
import { EasyTooltip } from "@/components/ui/tooltip"
import {
  useProblemFirstTry,
  useProblemStatus,
} from "@/lib/client/problem-status-sync"
import type { ProblemSolveStatus } from "@/lib/series"
import { cn } from "@/lib/utils"

export function ProblemHeadingStatus({
  slug,
  initialStatus,
  initialFirstTry = false,
  userId,
  className,
}: {
  slug: string
  initialStatus?: ProblemSolveStatus | null
  initialFirstTry?: boolean
  userId?: string | null
  className?: string
}) {
  const status = useProblemStatus(slug, initialStatus, userId)
  const liveFirstTry = useProblemFirstTry(slug, initialFirstTry, userId)
  const isFirstTry = status === "solved" && liveFirstTry

  const meta =
    status === "solved"
      ? {
          tip: "Solved",
          dataStatus: "solved" as const,
          icon: (
            <CheckCircle2
              className="size-6 text-emerald-700 transition-transform duration-200 dark:text-emerald-400"
              aria-hidden="true"
            />
          ),
        }
      : status === "attempted"
        ? {
            tip: "Attempted",
            dataStatus: "attempted" as const,
            icon: (
              <CircleDot
                className="size-6 text-amber-700 transition-transform duration-200 dark:text-amber-400"
                aria-hidden="true"
              />
            ),
          }
        : {
            tip: "Not Attempted",
            dataStatus: "unsolved" as const,
            icon: (
              <Circle
                className="size-6 text-neutral-600 transition-transform duration-200 dark:text-neutral-400"
                aria-hidden="true"
              />
            ),
          }

  const statusIcon = (
    <EasyTooltip tip={meta.tip}>
      <span
        data-testid="problem-heading-status"
        data-status={meta.dataStatus}
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center",
          className,
        )}
      >
        {meta.icon}
        <span className="sr-only">{meta.tip}</span>
      </span>
    </EasyTooltip>
  )

  if (!isFirstTry) {
    return statusIcon
  }

  return (
    <div className="inline-flex shrink-0 items-center gap-1.5">
      <FirstTryBadge size="xs" />
      {statusIcon}
    </div>
  )
}
