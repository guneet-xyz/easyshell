import type { ProblemRuntime } from "@easyshell/problems/schema"

import { getRuntimeLabel } from "@/lib/browse-filters"
import { cn } from "@/lib/utils"

export interface RuntimeBadgeMeta {
  runtime: ProblemRuntime
  label: string
  className: string
}

const RUNTIME_BADGE_CLASSES: Record<ProblemRuntime, string> = {
  "alpine-shell":
    "border-neutral-200 bg-neutral-100 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  "linux-container":
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "linux-systemd":
    "border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300",
  "docker-dind":
    "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  "k8s-cluster":
    "border-cyan-500/35 bg-cyan-500/10 text-cyan-800 dark:border-cyan-400/30 dark:text-cyan-300",
}

export function getRuntimeBadgeMeta(runtime: ProblemRuntime): RuntimeBadgeMeta {
  return {
    runtime,
    label: getRuntimeLabel(runtime),
    className:
      RUNTIME_BADGE_CLASSES[runtime] ?? RUNTIME_BADGE_CLASSES["alpine-shell"],
  }
}

export function RuntimeBadge({
  runtime,
  size = "sm",
  className,
}: {
  runtime: ProblemRuntime
  size?: "xs" | "sm"
  className?: string
}) {
  const meta = getRuntimeBadgeMeta(runtime)

  return (
    <span
      data-runtime-badge={runtime}
      className={cn(
        "inline-flex items-center rounded-md border font-geist-mono font-medium",
        size === "xs"
          ? "px-1.5 py-0.5 text-[10px] leading-none"
          : "px-2 py-0.5 text-[11px]",
        meta.className,
        className,
      )}
    >
      {meta.label}
    </span>
  )
}
