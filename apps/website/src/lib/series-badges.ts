import {
  getUniqueSeriesProblems,
  type ProblemSolveStatus,
  type SeriesDefinition,
} from "@/lib/series"
import { getAllTracks, type CertificationTrack } from "@/lib/tracks"

export type BadgeIconName =
  | "terminal"
  | "folder-tree"
  | "braces"
  | "scissors"
  | "database"
  | "key-round"
  | "archive"
  | "scan-search"
  | "globe"
  | "shield-check"
  | "flame"
  | "cpu"
  | "layers"
  | "wrench"
  | "users"
  | "network"
  | "hard-drive"
  | "box"
  | "package"
  | "activity"
  | "lock"
  | "waypoints"
  | "award"
  | "zap"
  | "crosshair"
  | "target"
  | "crown"

export type BadgeAccent =
  | "emerald"
  | "sky"
  | "cyan"
  | "violet"
  | "blue"
  | "purple"
  | "amber"
  | "orange"
  | "teal"
  | "rose"

export type BadgeStatus = "earned" | "in_progress" | "locked"
export type BadgeKind = "series" | "track"
export type BadgeTier = "series" | "mastery"

export interface SeriesBadgeDefinition {
  id: string
  slug: string
  kind: BadgeKind
  tier: BadgeTier
  title: string
  shortTitle: string
  description: string
  icon: BadgeIconName
  accent: BadgeAccent
  href: string
}

export interface ComputedBadge extends SeriesBadgeDefinition {
  sourceName: string
  criteria: string
  status: BadgeStatus
  solved: number
  total: number
  percentage: number
}

export interface SeriesBadgesSummary {
  badges: Array<ComputedBadge>
  earnedCount: number
  inProgressCount: number
  lockedCount: number
  totalCount: number
}

export type SolvedSlugsInput =
  | Iterable<string>
  | Readonly<Record<string, ProblemSolveStatus>>
  | null
  | undefined

export const LFCS_TRACK_MASTER_BADGE_ID = "lfcs-track-master"
export const CKAD_TRACK_MASTER_BADGE_ID = "ckad-track-master"

export const SERIES_BADGE_DEFINITIONS: Readonly<
  Record<string, SeriesBadgeDefinition>
> = {
  // ── Shell & CLI (8) ───────────────────────────────────────────────────────
  "shell-basics": {
    id: "shell-basics",
    slug: "shell-basics",
    kind: "series",
    tier: "series",
    title: "Shell Fluent",
    shortTitle: "Shell Fluent",
    description:
      "Mastered I/O streams, quoting, variables, and shell control flow.",
    icon: "terminal",
    accent: "emerald",
    href: "/series/shell-basics",
  },
  "file-management": {
    id: "file-management",
    slug: "file-management",
    kind: "series",
    tier: "series",
    title: "Filesystem Navigator",
    shortTitle: "File Navigator",
    description:
      "Located, moved, backed up, and organized files directly from the CLI.",
    icon: "folder-tree",
    accent: "sky",
    href: "/series/file-management",
  },
  "text-surgery": {
    id: "text-surgery",
    slug: "text-surgery",
    kind: "series",
    tier: "series",
    title: "Text Surgeon",
    shortTitle: "Text Surgeon",
    description:
      "Sliced, sorted, transformed, and tallied text with classic Unix tools.",
    icon: "scissors",
    accent: "violet",
    href: "/series/text-surgery",
  },
  "data-wrangling": {
    id: "data-wrangling",
    slug: "data-wrangling",
    kind: "series",
    tier: "series",
    title: "Data Wrangler",
    shortTitle: "Data Wrangler",
    description:
      "Extracted patterns with grep and reshaped JSON, CSV, and config files cleanly.",
    icon: "database",
    accent: "blue",
    href: "/series/data-wrangling",
  },
  "log-detective": {
    id: "log-detective",
    slug: "log-detective",
    kind: "series",
    tier: "series",
    title: "Log Detective",
    shortTitle: "Log Detective",
    description:
      "Investigated traffic spikes, hunted 5xx errors, and unmasked bots.",
    icon: "scan-search",
    accent: "orange",
    href: "/series/log-detective",
  },
  "talking-to-servers": {
    id: "talking-to-servers",
    slug: "talking-to-servers",
    kind: "series",
    tier: "series",
    title: "Server Whisperer",
    shortTitle: "Server Whisperer",
    description:
      "Navigated headers, auth, cookies, mutations, and retries with curl.",
    icon: "globe",
    accent: "teal",
    href: "/series/talking-to-servers",
  },
  "archive-janitor": {
    id: "archive-janitor",
    slug: "archive-janitor",
    kind: "series",
    tier: "series",
    title: "Archive Janitor",
    shortTitle: "Archive Janitor",
    description:
      "Unpacked archives and reclaimed disk space from server clutter.",
    icon: "archive",
    accent: "amber",
    href: "/series/archive-janitor",
  },
  "secrets-and-integrity": {
    id: "secrets-and-integrity",
    slug: "secrets-and-integrity",
    kind: "series",
    tier: "series",
    title: "Integrity Guardian",
    shortTitle: "Integrity",
    description:
      "Decoded encodings, inspected binaries, and verified file checksums.",
    icon: "key-round",
    accent: "purple",
    href: "/series/secrets-and-integrity",
  },

  // ── Linux Systems & SRE (6) ───────────────────────────────────────────────
  "linux-essential-tools": {
    id: "linux-essential-tools",
    slug: "linux-essential-tools",
    kind: "series",
    tier: "series",
    title: "Linux Toolsmith",
    shortTitle: "Toolsmith",
    description:
      "Mastered links, find/exec triage, Git recovery, ACL backups, and Bash monitoring.",
    icon: "wrench",
    accent: "emerald",
    href: "/series/linux-essential-tools",
  },
  "linux-users-and-permissions": {
    id: "linux-users-and-permissions",
    slug: "linux-users-and-permissions",
    kind: "series",
    tier: "series",
    title: "Access Architect",
    shortTitle: "Access",
    description:
      "Managed local accounts, SGID/sticky bits, POSIX ACLs, sudoers, and PAM limits.",
    icon: "users",
    accent: "sky",
    href: "/series/linux-users-and-permissions",
  },
  "linux-systemd-and-operations": {
    id: "linux-systemd-and-operations",
    slug: "linux-systemd-and-operations",
    kind: "series",
    tier: "series",
    title: "Systemd Operator",
    shortTitle: "Systemd",
    description:
      "Operated processes, cron, PID 1 systemd units, kernel tuning, and Podman Quadlets.",
    icon: "cpu",
    accent: "purple",
    href: "/series/linux-systemd-and-operations",
  },
  "linux-networking-and-firewalls": {
    id: "linux-networking-and-firewalls",
    slug: "linux-networking-and-firewalls",
    kind: "series",
    tier: "series",
    title: "Firewall Defender",
    shortTitle: "Networking",
    description:
      "Hardened SSH, Nginx, UFW, nftables, IPv4 NAT routing, Netplan, and live packet triage.",
    icon: "network",
    accent: "teal",
    href: "/series/linux-networking-and-firewalls",
  },
  "linux-storage-and-lvm": {
    id: "linux-storage-and-lvm",
    slug: "linux-storage-and-lvm",
    kind: "series",
    tier: "series",
    title: "Storage Engineer",
    shortTitle: "Storage",
    description:
      "Provisioned partitions, ext4/XFS, LVM stacks, snapshots, swap tiers, and hardened mounts.",
    icon: "hard-drive",
    accent: "amber",
    href: "/series/linux-storage-and-lvm",
  },
  "sre-incidents": {
    id: "sre-incidents",
    slug: "sre-incidents",
    kind: "series",
    tier: "series",
    title: "Incident Responder",
    shortTitle: "Incident Responder",
    description:
      "Diagnosed and resolved multi-service outages, TLS mismatches, FD leaks, and broken automation.",
    icon: "flame",
    accent: "orange",
    href: "/series/sre-incidents",
  },

  // ── Kubernetes (5) ────────────────────────────────────────────────────────
  "k8s-workloads-and-storage": {
    id: "k8s-workloads-and-storage",
    slug: "k8s-workloads-and-storage",
    kind: "series",
    tier: "series",
    title: "Workload Builder",
    shortTitle: "Workloads",
    description:
      "Built multi-container Pods with init/sidecar patterns, shared volumes, PVCs, and CronJobs.",
    icon: "box",
    accent: "cyan",
    href: "/series/k8s-workloads-and-storage",
  },
  "k8s-deployments-and-packaging": {
    id: "k8s-deployments-and-packaging",
    slug: "k8s-deployments-and-packaging",
    kind: "series",
    tier: "series",
    title: "Release Captain",
    shortTitle: "Deployments",
    description:
      "Recovered stalled Deployment rollouts and managed offline Helm chart releases.",
    icon: "package",
    accent: "blue",
    href: "/series/k8s-deployments-and-packaging",
  },
  "k8s-observability-and-debugging": {
    id: "k8s-observability-and-debugging",
    slug: "k8s-observability-and-debugging",
    kind: "series",
    tier: "series",
    title: "Cluster Detective",
    shortTitle: "Observability",
    description:
      "Triaged CrashLoopBackOff Pods, failing probes, and multi-container logs in live k3s.",
    icon: "activity",
    accent: "rose",
    href: "/series/k8s-observability-and-debugging",
  },
  "k8s-config-and-security": {
    id: "k8s-config-and-security",
    slug: "k8s-config-and-security",
    kind: "series",
    tier: "series",
    title: "Cluster Hardener",
    shortTitle: "K8s Security",
    description:
      "Hardened ConfigMaps, read-only Secret volumes, least-privilege RBAC, and Pod securityContexts.",
    icon: "lock",
    accent: "violet",
    href: "/series/k8s-config-and-security",
  },
  "k8s-services-and-networking": {
    id: "k8s-services-and-networking",
    slug: "k8s-services-and-networking",
    kind: "series",
    tier: "series",
    title: "Service Mesh Navigator",
    shortTitle: "K8s Network",
    description:
      "Fixed Service selectors and Endpoints and enforced zero-trust Kubernetes NetworkPolicies.",
    icon: "waypoints",
    accent: "cyan",
    href: "/series/k8s-services-and-networking",
  },
}

export const LFCS_TRACK_MASTER_BADGE: SeriesBadgeDefinition = {
  id: LFCS_TRACK_MASTER_BADGE_ID,
  slug: "lfcs",
  kind: "track",
  tier: "mastery",
  title: "LFCS Track Master",
  shortTitle: "LFCS Master",
  description:
    "Completed every hands-on lab across all five official LFCS exam domains.",
  icon: "award",
  accent: "amber",
  href: "/tracks/lfcs",
}

export const CKAD_TRACK_MASTER_BADGE: SeriesBadgeDefinition = {
  id: CKAD_TRACK_MASTER_BADGE_ID,
  slug: "ckad",
  kind: "track",
  tier: "mastery",
  title: "CKAD Track Master",
  shortTitle: "CKAD Master",
  description:
    "Completed every hands-on Kubernetes lab across all five official CKAD exam domains.",
  icon: "layers",
  accent: "cyan",
  href: "/tracks/ckad",
}

export const TRACK_MASTERY_BADGE_DEFINITIONS: Readonly<
  Record<string, SeriesBadgeDefinition>
> = {
  lfcs: LFCS_TRACK_MASTER_BADGE,
  ckad: CKAD_TRACK_MASTER_BADGE,
}

export function getFallbackTrackMasteryBadgeDefinition(
  track: Pick<CertificationTrack, "slug" | "code" | "shortTitle">,
): SeriesBadgeDefinition {
  const code = track.code.trim() || track.slug.toUpperCase()
  return {
    id: `${track.slug}-track-master`,
    slug: track.slug,
    kind: "track",
    tier: "mastery",
    title: `${code} Track Master`,
    shortTitle: `${code} Master`,
    description: `Completed every hands-on lab across all official ${code} exam domains.`,
    icon: "award",
    accent: "cyan",
    href: `/tracks/${track.slug}`,
  }
}

export function getSeriesBadgeDefinition(
  slug: string,
): SeriesBadgeDefinition | null {
  if (!slug) return null
  const trackBadge = Object.values(TRACK_MASTERY_BADGE_DEFINITIONS).find(
    (def) => def.id === slug,
  )
  if (trackBadge) return trackBadge
  return SERIES_BADGE_DEFINITIONS[slug] ?? null
}

export function getFallbackSeriesBadgeDefinition(
  series: Pick<SeriesDefinition, "slug" | "name">,
): SeriesBadgeDefinition {
  const cleanName = series.name.trim() || series.slug
  return {
    id: series.slug,
    slug: series.slug,
    kind: "series",
    tier: "series",
    title: `${cleanName} Finisher`,
    shortTitle: cleanName,
    description: `Completed every problem in the ${cleanName} practice series.`,
    icon: "award",
    accent: "emerald",
    href: `/series/${series.slug}`,
  }
}

function isIterable(value: unknown): value is Iterable<unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    Symbol.iterator in value &&
    typeof (value as Record<symbol, unknown>)[Symbol.iterator] === "function"
  )
}

/**
 * Normalizes solved problem slugs from either an iterable of verified solved
 * slugs or a problem status map (counting strictly `"solved"` entries).
 */
export function normalizeSolvedSlugs(
  solvedInput: SolvedSlugsInput,
): Set<string> {
  const result = new Set<string>()
  if (!solvedInput) return result

  if (isIterable(solvedInput)) {
    for (const raw of solvedInput) {
      if (typeof raw === "string") {
        const trimmed = raw.trim()
        if (trimmed.length > 0) result.add(trimmed)
      }
    }
    return result
  }

  for (const [slug, status] of Object.entries(solvedInput)) {
    if (status === "solved") {
      const trimmed = slug.trim()
      if (trimmed.length > 0) result.add(trimmed)
    }
  }

  return result
}

function deriveBadgeStatus(solved: number, total: number): BadgeStatus {
  if (total > 0 && solved >= total) return "earned"
  if (solved > 0) return "in_progress"
  return "locked"
}

export function computeSeriesBadge(
  series: Pick<SeriesDefinition, "slug" | "name" | "sections">,
  solvedInput?: SolvedSlugsInput,
  options?: {
    availableSlugs?: Iterable<string>
  },
): ComputedBadge {
  const definition =
    getSeriesBadgeDefinition(series.slug) ??
    getFallbackSeriesBadgeDefinition(series)
  const solvedSet = normalizeSolvedSlugs(solvedInput)
  const availableSet = options?.availableSlugs
    ? new Set(options.availableSlugs)
    : null

  const uniqueProblems = getUniqueSeriesProblems(series).filter((slug) =>
    availableSet ? availableSet.has(slug) : true,
  )

  const total = uniqueProblems.length
  let solved = 0
  for (const slug of uniqueProblems) {
    if (solvedSet.has(slug)) solved += 1
  }

  const percentage = total > 0 ? Math.round((solved / total) * 100) : 0
  const status = deriveBadgeStatus(solved, total)
  const problemLabel = total === 1 ? "problem" : "problems"

  return {
    ...definition,
    sourceName: series.name,
    criteria:
      total > 0
        ? `Complete all ${total} ${series.name} ${problemLabel}`
        : `Complete the ${series.name} series`,
    status,
    solved,
    total,
    percentage,
  }
}

export function computeTrackMasterBadge(
  track: Pick<CertificationTrack, "slug" | "code" | "shortTitle" | "domains">,
  solvedInput?: SolvedSlugsInput,
  options?: {
    availableSlugs?: Iterable<string>
  },
): ComputedBadge {
  const definition =
    TRACK_MASTERY_BADGE_DEFINITIONS[track.slug] ??
    getFallbackTrackMasteryBadgeDefinition(track)
  const solvedSet = normalizeSolvedSlugs(solvedInput)
  const availableSet = options?.availableSlugs
    ? new Set(options.availableSlugs)
    : null

  const uniqueSlugs = Array.from(
    new Set(
      track.domains
        .flatMap((domain) => domain.problemSlugs)
        .map((slug) => slug.trim())
        .filter(
          (slug) =>
            slug.length > 0 && (availableSet ? availableSet.has(slug) : true),
        ),
    ),
  )

  const total = uniqueSlugs.length
  let solved = 0
  for (const slug of uniqueSlugs) {
    if (solvedSet.has(slug)) solved += 1
  }

  const percentage = total > 0 ? Math.round((solved / total) * 100) : 0
  const status = deriveBadgeStatus(solved, total)
  const labLabel = total === 1 ? "lab" : "labs"

  return {
    ...definition,
    sourceName: track.shortTitle,
    criteria:
      total > 0
        ? `Solve all ${total} ${track.code} track ${labLabel}`
        : `Solve all ${track.code} track labs`,
    status,
    solved,
    total,
    percentage,
  }
}

export function computeSeriesBadges(
  allSeries: ReadonlyArray<
    Pick<SeriesDefinition, "slug" | "name" | "sections">
  >,
  solvedInput?: SolvedSlugsInput,
  options?: {
    availableSlugs?: Iterable<string>
    includeTrackMastery?: boolean
    /** @deprecated Use `includeTrackMastery`. Kept for backwards compatibility. */
    includeLfcsMaster?: boolean
    tracks?: ReadonlyArray<
      Pick<CertificationTrack, "slug" | "code" | "shortTitle" | "domains">
    >
  },
): SeriesBadgesSummary {
  const solvedSet = normalizeSolvedSlugs(solvedInput)
  const seenSeriesSlugs = new Set<string>()
  const badges: Array<ComputedBadge> = []

  for (const series of allSeries) {
    const slug = series.slug.trim()
    if (!slug || seenSeriesSlugs.has(slug)) continue
    seenSeriesSlugs.add(slug)
    badges.push(
      computeSeriesBadge(series, solvedSet, {
        availableSlugs: options?.availableSlugs,
      }),
    )
  }

  const shouldIncludeTrackMastery =
    options?.includeTrackMastery ??
    options?.includeLfcsMaster ??
    badges.length > 0
  if (shouldIncludeTrackMastery) {
    const registeredTracks = options?.tracks ?? getAllTracks()
    for (const track of registeredTracks) {
      badges.push(
        computeTrackMasterBadge(track, solvedSet, {
          availableSlugs: options?.availableSlugs,
        }),
      )
    }
  }

  let earnedCount = 0
  let inProgressCount = 0
  let lockedCount = 0

  for (const badge of badges) {
    if (badge.status === "earned") earnedCount += 1
    else if (badge.status === "in_progress") inProgressCount += 1
    else lockedCount += 1
  }

  return {
    badges,
    earnedCount,
    inProgressCount,
    lockedCount,
    totalCount: badges.length,
  }
}

export function partitionBadges(badges: ReadonlyArray<ComputedBadge>): {
  earned: Array<ComputedBadge>
  inProgress: Array<ComputedBadge>
  locked: Array<ComputedBadge>
} {
  const earned: Array<ComputedBadge> = []
  const inProgress: Array<ComputedBadge> = []
  const locked: Array<ComputedBadge> = []

  for (const badge of badges) {
    if (badge.status === "earned") earned.push(badge)
    else if (badge.status === "in_progress") inProgress.push(badge)
    else locked.push(badge)
  }

  // Put mastery badges first among earned badges while preserving catalog order otherwise.
  earned.sort((a, b) => {
    const aMastery = a.tier === "mastery" ? 0 : 1
    const bMastery = b.tier === "mastery" ? 0 : 1
    return aMastery - bMastery
  })

  // Surface closest-to-completion badges first among in-progress badges.
  inProgress.sort((a, b) => {
    if (b.percentage !== a.percentage) return b.percentage - a.percentage
    return b.solved - a.solved
  })

  return { earned, inProgress, locked }
}

export interface FirstTryAchievementDefinition {
  id: string
  title: string
  shortTitle: string
  description: string
  target: number
  icon: BadgeIconName
  accent: BadgeAccent
  tier: BadgeTier
}

export interface ComputedFirstTryAchievement extends FirstTryAchievementDefinition {
  criteria: string
  status: BadgeStatus
  current: number
  percentage: number
}

export interface FirstTryAchievementsSummary {
  achievements: Array<ComputedFirstTryAchievement>
  earnedCount: number
  inProgressCount: number
  lockedCount: number
  totalCount: number
  firstTryCount: number
}

export const FIRST_TRY_ACHIEVEMENT_DEFINITIONS: ReadonlyArray<FirstTryAchievementDefinition> =
  [
    {
      id: "first-try-1",
      title: "First Shot",
      shortTitle: "First Shot",
      description: "Solved your very first problem cleanly on the first try.",
      target: 1,
      icon: "zap",
      accent: "amber",
      tier: "series",
    },
    {
      id: "first-try-10",
      title: "Sharp Shooter",
      shortTitle: "Sharp Shooter",
      description: "Nailed 10 different problems without a single retry.",
      target: 10,
      icon: "crosshair",
      accent: "orange",
      tier: "series",
    },
    {
      id: "first-try-25",
      title: "One-Shot Specialist",
      shortTitle: "One-Shot",
      description: "Solved 25 problems accurately on the very first attempt.",
      target: 25,
      icon: "target",
      accent: "violet",
      tier: "series",
    },
    {
      id: "first-try-50",
      title: "Flawless Operator",
      shortTitle: "Flawless",
      description:
        "Master-level precision: 50 problems solved cleanly on the first try.",
      target: 50,
      icon: "crown",
      accent: "emerald",
      tier: "mastery",
    },
  ]

export function computeFirstTryAchievements(
  firstTryCount: number,
): FirstTryAchievementsSummary {
  const safeCount =
    Number.isFinite(firstTryCount) && firstTryCount > 0
      ? Math.floor(firstTryCount)
      : 0

  let assignedInProgress = false
  let earnedCount = 0
  let inProgressCount = 0
  let lockedCount = 0

  const achievements: Array<ComputedFirstTryAchievement> =
    FIRST_TRY_ACHIEVEMENT_DEFINITIONS.map((def) => {
      const current = Math.min(safeCount, def.target)
      const percentage = Math.min(100, Math.round((current / def.target) * 100))

      let status: BadgeStatus
      if (safeCount >= def.target) {
        status = "earned"
        earnedCount += 1
      } else if (safeCount > 0 && !assignedInProgress) {
        status = "in_progress"
        assignedInProgress = true
        inProgressCount += 1
      } else {
        status = "locked"
        lockedCount += 1
      }

      const problemNoun = def.target === 1 ? "problem" : "problems"
      return {
        ...def,
        criteria: `Solve ${def.target} ${problemNoun} on your first try`,
        status,
        current,
        percentage,
      }
    })

  return {
    achievements,
    earnedCount,
    inProgressCount,
    lockedCount,
    totalCount: achievements.length,
    firstTryCount: safeCount,
  }
}
