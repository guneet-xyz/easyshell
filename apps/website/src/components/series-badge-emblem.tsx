import {
  Activity,
  Archive,
  Award,
  Box,
  Braces,
  Check,
  Cpu,
  Crosshair,
  Crown,
  Database,
  Flame,
  FolderTree,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  Network,
  Package,
  ScanSearch,
  Scissors,
  ShieldCheck,
  Target,
  Terminal,
  Users,
  Waypoints,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react"

import type {
  BadgeAccent,
  BadgeIconName,
  BadgeStatus,
  BadgeTier,
} from "@/lib/series-badges"
import { cn } from "@/lib/utils"

export interface BadgeAccentStyles {
  /** High-contrast text class (>= 4.5:1 across Light, Dark, and Gruvbox). */
  text: string
  /** Earned pill / chip surface & border classes. */
  pill: string
  /** Earned collectible card surface & hover border classes. */
  card: string
  /** Earned SVG medallion outer fill & stroke classes. */
  emblemFill: string
  emblemStroke: string
  emblemInnerStroke: string
  /** Subtle accent stroke for in-progress medallion outline. */
  inProgressStroke: string
  /** Progress bar classes for in-progress badge cards. */
  progressBar: string
  /** Small checkmark dot background for earned medallions. */
  checkDot: string
}

export const BADGE_ACCENT_STYLES: Readonly<
  Record<BadgeAccent, BadgeAccentStyles>
> = {
  emerald: {
    text: "text-emerald-800 dark:text-emerald-300",
    pill: "border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300",
    card: "border-emerald-500/30 bg-emerald-500/[0.04] hover:border-emerald-500/55 dark:border-emerald-400/25 dark:bg-emerald-500/[0.07] dark:hover:border-emerald-400/50",
    emblemFill: "fill-emerald-500/15 dark:fill-emerald-500/20",
    emblemStroke: "stroke-emerald-600/70 dark:stroke-emerald-400/75",
    emblemInnerStroke: "stroke-emerald-600/30 dark:stroke-emerald-300/35",
    inProgressStroke: "stroke-emerald-600/40 dark:stroke-emerald-400/40",
    progressBar:
      "bg-emerald-100 *:bg-emerald-600 dark:bg-emerald-950 dark:*:bg-emerald-400",
    checkDot:
      "bg-emerald-600 text-white dark:bg-emerald-400 dark:text-neutral-950",
  },
  sky: {
    text: "text-sky-800 dark:text-sky-300",
    pill: "border-sky-500/35 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-300",
    card: "border-sky-500/30 bg-sky-500/[0.04] hover:border-sky-500/55 dark:border-sky-400/25 dark:bg-sky-500/[0.07] dark:hover:border-sky-400/50",
    emblemFill: "fill-sky-500/15 dark:fill-sky-500/20",
    emblemStroke: "stroke-sky-600/70 dark:stroke-sky-400/75",
    emblemInnerStroke: "stroke-sky-600/30 dark:stroke-sky-300/35",
    inProgressStroke: "stroke-sky-600/40 dark:stroke-sky-400/40",
    progressBar: "bg-sky-100 *:bg-sky-600 dark:bg-sky-950 dark:*:bg-sky-400",
    checkDot: "bg-sky-600 text-white dark:bg-sky-400 dark:text-neutral-950",
  },
  cyan: {
    text: "text-cyan-800 dark:text-cyan-300",
    pill: "border-cyan-500/35 bg-cyan-500/10 text-cyan-800 dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-300",
    card: "border-cyan-500/30 bg-cyan-500/[0.04] hover:border-cyan-500/55 dark:border-cyan-400/25 dark:bg-cyan-500/[0.07] dark:hover:border-cyan-400/50",
    emblemFill: "fill-cyan-500/15 dark:fill-cyan-500/20",
    emblemStroke: "stroke-cyan-600/70 dark:stroke-cyan-400/75",
    emblemInnerStroke: "stroke-cyan-600/30 dark:stroke-cyan-300/35",
    inProgressStroke: "stroke-cyan-600/40 dark:stroke-cyan-400/40",
    progressBar:
      "bg-cyan-100 *:bg-cyan-600 dark:bg-cyan-950 dark:*:bg-cyan-400",
    checkDot: "bg-cyan-600 text-white dark:bg-cyan-400 dark:text-neutral-950",
  },
  violet: {
    text: "text-violet-800 dark:text-violet-300",
    pill: "border-violet-500/35 bg-violet-500/10 text-violet-800 dark:border-violet-400/35 dark:bg-violet-500/15 dark:text-violet-300",
    card: "border-violet-500/30 bg-violet-500/[0.04] hover:border-violet-500/55 dark:border-violet-400/25 dark:bg-violet-500/[0.07] dark:hover:border-violet-400/50",
    emblemFill: "fill-violet-500/15 dark:fill-violet-500/20",
    emblemStroke: "stroke-violet-600/70 dark:stroke-violet-400/75",
    emblemInnerStroke: "stroke-violet-600/30 dark:stroke-violet-300/35",
    inProgressStroke: "stroke-violet-600/40 dark:stroke-violet-400/40",
    progressBar:
      "bg-violet-100 *:bg-violet-600 dark:bg-violet-950 dark:*:bg-violet-400",
    checkDot:
      "bg-violet-600 text-white dark:bg-violet-400 dark:text-neutral-950",
  },
  blue: {
    text: "text-blue-800 dark:text-blue-300",
    pill: "border-blue-500/35 bg-blue-500/10 text-blue-800 dark:border-blue-400/35 dark:bg-blue-500/15 dark:text-blue-300",
    card: "border-blue-500/30 bg-blue-500/[0.04] hover:border-blue-500/55 dark:border-blue-400/25 dark:bg-blue-500/[0.07] dark:hover:border-blue-400/50",
    emblemFill: "fill-blue-500/15 dark:fill-blue-500/20",
    emblemStroke: "stroke-blue-600/70 dark:stroke-blue-400/75",
    emblemInnerStroke: "stroke-blue-600/30 dark:stroke-blue-300/35",
    inProgressStroke: "stroke-blue-600/40 dark:stroke-blue-400/40",
    progressBar:
      "bg-blue-100 *:bg-blue-600 dark:bg-blue-950 dark:*:bg-blue-400",
    checkDot: "bg-blue-600 text-white dark:bg-blue-400 dark:text-neutral-950",
  },
  purple: {
    text: "text-purple-800 dark:text-purple-300",
    pill: "border-purple-500/35 bg-purple-500/10 text-purple-800 dark:border-purple-400/35 dark:bg-purple-500/15 dark:text-purple-300",
    card: "border-purple-500/30 bg-purple-500/[0.04] hover:border-purple-500/55 dark:border-purple-400/25 dark:bg-purple-500/[0.07] dark:hover:border-purple-400/50",
    emblemFill: "fill-purple-500/15 dark:fill-purple-500/20",
    emblemStroke: "stroke-purple-600/70 dark:stroke-purple-400/75",
    emblemInnerStroke: "stroke-purple-600/30 dark:stroke-purple-300/35",
    inProgressStroke: "stroke-purple-600/40 dark:stroke-purple-400/40",
    progressBar:
      "bg-purple-100 *:bg-purple-600 dark:bg-purple-950 dark:*:bg-purple-400",
    checkDot:
      "bg-purple-600 text-white dark:bg-purple-400 dark:text-neutral-950",
  },
  amber: {
    text: "text-amber-800 dark:text-amber-300",
    pill: "border-amber-500/40 bg-amber-500/12 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300",
    card: "border-amber-500/35 bg-amber-500/[0.05] hover:border-amber-500/60 dark:border-amber-400/30 dark:bg-amber-500/[0.08] dark:hover:border-amber-400/55",
    emblemFill: "fill-amber-500/15 dark:fill-amber-500/20",
    emblemStroke: "stroke-amber-600/75 dark:stroke-amber-400/80",
    emblemInnerStroke: "stroke-amber-600/35 dark:stroke-amber-300/40",
    inProgressStroke: "stroke-amber-600/45 dark:stroke-amber-400/45",
    progressBar:
      "bg-amber-100 *:bg-amber-600 dark:bg-amber-950 dark:*:bg-amber-400",
    checkDot: "bg-amber-600 text-white dark:bg-amber-400 dark:text-neutral-950",
  },
  orange: {
    text: "text-orange-800 dark:text-orange-300",
    pill: "border-orange-500/35 bg-orange-500/10 text-orange-800 dark:border-orange-400/35 dark:bg-orange-500/15 dark:text-orange-300",
    card: "border-orange-500/30 bg-orange-500/[0.04] hover:border-orange-500/55 dark:border-orange-400/25 dark:bg-orange-500/[0.07] dark:hover:border-orange-400/50",
    emblemFill: "fill-orange-500/15 dark:fill-orange-500/20",
    emblemStroke: "stroke-orange-600/70 dark:stroke-orange-400/75",
    emblemInnerStroke: "stroke-orange-600/30 dark:stroke-orange-300/35",
    inProgressStroke: "stroke-orange-600/40 dark:stroke-orange-400/40",
    progressBar:
      "bg-orange-100 *:bg-orange-600 dark:bg-orange-950 dark:*:bg-orange-400",
    checkDot:
      "bg-orange-600 text-white dark:bg-orange-400 dark:text-neutral-950",
  },
  teal: {
    text: "text-teal-800 dark:text-teal-300",
    pill: "border-teal-500/35 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:bg-teal-500/15 dark:text-teal-300",
    card: "border-teal-500/30 bg-teal-500/[0.04] hover:border-teal-500/55 dark:border-teal-400/25 dark:bg-teal-500/[0.07] dark:hover:border-teal-400/50",
    emblemFill: "fill-teal-500/15 dark:fill-teal-500/20",
    emblemStroke: "stroke-teal-600/70 dark:stroke-teal-400/75",
    emblemInnerStroke: "stroke-teal-600/30 dark:stroke-teal-300/35",
    inProgressStroke: "stroke-teal-600/40 dark:stroke-teal-400/40",
    progressBar:
      "bg-teal-100 *:bg-teal-600 dark:bg-teal-950 dark:*:bg-teal-400",
    checkDot: "bg-teal-600 text-white dark:bg-teal-400 dark:text-neutral-950",
  },
  rose: {
    // Use rose-200 in dark/gruvbox for >= 5.0:1 contrast on Gruvbox surfaces.
    text: "text-rose-800 dark:text-rose-200",
    pill: "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:bg-rose-500/15 dark:text-rose-200",
    card: "border-rose-500/30 bg-rose-500/[0.04] hover:border-rose-500/55 dark:border-rose-400/25 dark:bg-rose-500/[0.07] dark:hover:border-rose-400/50",
    emblemFill: "fill-rose-500/15 dark:fill-rose-500/20",
    emblemStroke: "stroke-rose-600/70 dark:stroke-rose-300/75",
    emblemInnerStroke: "stroke-rose-600/30 dark:stroke-rose-200/35",
    inProgressStroke: "stroke-rose-600/40 dark:stroke-rose-300/40",
    progressBar:
      "bg-rose-100 *:bg-rose-600 dark:bg-rose-950 dark:*:bg-rose-400",
    checkDot: "bg-rose-600 text-white dark:bg-rose-300 dark:text-neutral-950",
  },
}

const BADGE_ICON_MAP: Readonly<Record<BadgeIconName, LucideIcon>> = {
  terminal: Terminal,
  "folder-tree": FolderTree,
  braces: Braces,
  scissors: Scissors,
  database: Database,
  "key-round": KeyRound,
  archive: Archive,
  "scan-search": ScanSearch,
  globe: Globe,
  "shield-check": ShieldCheck,
  flame: Flame,
  cpu: Cpu,
  layers: Layers,
  wrench: Wrench,
  users: Users,
  network: Network,
  "hard-drive": HardDrive,
  box: Box,
  package: Package,
  activity: Activity,
  lock: Lock,
  waypoints: Waypoints,
  award: Award,
  zap: Zap,
  crosshair: Crosshair,
  target: Target,
  crown: Crown,
}

export function getBadgeAccentStyles(accent: BadgeAccent): BadgeAccentStyles {
  return BADGE_ACCENT_STYLES[accent]
}

export type BadgeEmblemSize = "xs" | "sm" | "md" | "lg"

const SIZE_CLASSES: Readonly<
  Record<
    BadgeEmblemSize,
    {
      container: string
      icon: string
      checkWrap: string
      checkIcon: string
    }
  >
> = {
  xs: {
    container: "size-6",
    icon: "size-3",
    checkWrap: "size-2.5",
    checkIcon: "size-1.5",
  },
  sm: {
    container: "size-9",
    icon: "size-4",
    checkWrap: "size-3.5",
    checkIcon: "size-2.5",
  },
  md: {
    container: "size-11",
    icon: "size-5",
    checkWrap: "size-4",
    checkIcon: "size-2.5",
  },
  lg: {
    container: "size-13",
    icon: "size-6",
    checkWrap: "size-4.5",
    checkIcon: "size-3",
  },
}

export function SeriesBadgeEmblem({
  icon,
  accent,
  status,
  tier = "series",
  size = "md",
  showCheck = false,
  className,
}: {
  icon: BadgeIconName
  accent: BadgeAccent
  status: BadgeStatus
  tier?: BadgeTier
  size?: BadgeEmblemSize
  showCheck?: boolean
  className?: string
}) {
  const Icon = BADGE_ICON_MAP[icon]
  const styles = BADGE_ACCENT_STYLES[accent]
  const dims = SIZE_CLASSES[size]
  const isEarned = status === "earned"
  const isInProgress = status === "in_progress"
  const isMastery = tier === "mastery"

  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center select-none",
        dims.container,
        className,
      )}
    >
      <svg
        viewBox="0 0 48 48"
        className={cn(
          "size-full",
          isEarned && "drop-shadow-[0_1px_2px_rgba(0,0,0,0.08)]",
        )}
      >
        {isMastery ? (
          <>
            {/* Octagonal crest for mastery badges */}
            <polygon
              points="24,2.5 38.5,8.5 45.5,24 38.5,39.5 24,45.5 9.5,39.5 2.5,24 9.5,8.5"
              strokeWidth={isEarned ? 2.2 : 1.6}
              strokeLinejoin="round"
              strokeDasharray={isInProgress ? "4 2.5" : undefined}
              className={cn(
                isEarned
                  ? [styles.emblemFill, styles.emblemStroke]
                  : isInProgress
                    ? [
                        "fill-neutral-100/80 dark:fill-neutral-900/80",
                        styles.inProgressStroke,
                      ]
                    : "fill-neutral-100/60 stroke-neutral-300 dark:fill-neutral-900/60 dark:stroke-neutral-700",
              )}
            />
            {isEarned ? (
              <polygon
                points="24,7 35.5,12 41,24 35.5,36 24,41 12.5,36 7,24 12.5,12"
                fill="none"
                strokeWidth={1.1}
                strokeLinejoin="round"
                className={styles.emblemInnerStroke}
              />
            ) : null}
          </>
        ) : (
          <>
            {/* Faceted hexagon medallion for series badges */}
            <polygon
              points="24,3 42.5,13.5 42.5,34.5 24,45 5.5,34.5 5.5,13.5"
              strokeWidth={isEarned ? 2 : 1.5}
              strokeLinejoin="round"
              strokeDasharray={isInProgress ? "4 2.5" : undefined}
              className={cn(
                isEarned
                  ? [styles.emblemFill, styles.emblemStroke]
                  : isInProgress
                    ? [
                        "fill-neutral-100/80 dark:fill-neutral-900/80",
                        styles.inProgressStroke,
                      ]
                    : "fill-neutral-100/60 stroke-neutral-300 dark:fill-neutral-900/60 dark:stroke-neutral-700",
              )}
            />
            {isEarned ? (
              <polygon
                points="24,7.5 38.5,15.75 38.5,32.25 24,40.5 9.5,32.25 9.5,15.75"
                fill="none"
                strokeWidth={1}
                strokeLinejoin="round"
                className={styles.emblemInnerStroke}
              />
            ) : null}
          </>
        )}
      </svg>

      <Icon
        strokeWidth={isEarned ? 2.1 : 1.75}
        className={cn(
          "absolute",
          dims.icon,
          isEarned
            ? styles.text
            : isInProgress
              ? "text-neutral-600 dark:text-neutral-300"
              : "text-neutral-400 dark:text-neutral-500",
        )}
      />

      {showCheck && isEarned ? (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 flex items-center justify-center rounded-full ring-2 ring-white dark:ring-neutral-950",
            dims.checkWrap,
            styles.checkDot,
          )}
        >
          <Check strokeWidth={3} className={dims.checkIcon} />
        </span>
      ) : null}
    </div>
  )
}
