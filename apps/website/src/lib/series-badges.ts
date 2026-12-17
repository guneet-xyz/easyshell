import {
  getUniqueSeriesProblems,
  type ProblemSolveStatus,
  type SeriesDefinition,
} from "@/lib/series"
import {
  getAllTracks,
  getTrackBySlug,
  LFCS_STAGE_B_VM_SLUGS,
  type CertificationTrack,
} from "@/lib/tracks"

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

export const LFCS_STAGE_A_MASTER_BADGE_ID = "lfcs-stage-a-master"

export const SERIES_BADGE_DEFINITIONS: Readonly<
  Record<string, SeriesBadgeDefinition>
> = {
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
  parsing: {
    id: "parsing",
    slug: "parsing",
    kind: "series",
    tier: "series",
    title: "Stream Parser",
    shortTitle: "Stream Parser",
    description:
      "Extracted structured data from raw JSON payloads and regular expressions.",
    icon: "braces",
    accent: "cyan",
    href: "/series/parsing",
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
      "Reshaped, joined, and converted JSON, CSV, and config files cleanly.",
    icon: "database",
    accent: "blue",
    href: "/series/data-wrangling",
  },
  "secrets-and-ciphers": {
    id: "secrets-and-ciphers",
    slug: "secrets-and-ciphers",
    kind: "series",
    tier: "series",
    title: "Cipher Breaker",
    shortTitle: "Cipher Breaker",
    description:
      "Decoded encodings, cracked layered ciphers, and verified file integrity.",
    icon: "key-round",
    accent: "purple",
    href: "/series/secrets-and-ciphers",
  },
  "archive-janitor": {
    id: "archive-janitor",
    slug: "archive-janitor",
    kind: "series",
    tier: "series",
    title: "Archive Janitor",
    shortTitle: "Archive Janitor",
    description:
      "Unpacked nested archives and reclaimed disk space from server clutter.",
    icon: "archive",
    accent: "amber",
    href: "/series/archive-janitor",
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
  "lfcs-labs": {
    id: "lfcs-labs",
    slug: "lfcs-labs",
    kind: "series",
    tier: "series",
    title: "LFCS Lab Finisher",
    shortTitle: "LFCS Finisher",
    description:
      "Completed every hands-on Ubuntu container lab in the LFCS series.",
    icon: "shield-check",
    accent: "rose",
    href: "/series/lfcs-labs",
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
  "systemd-operations": {
    id: "systemd-operations",
    slug: "systemd-operations",
    kind: "series",
    tier: "series",
    title: "Systemd Operator",
    shortTitle: "Systemd Operator",
    description:
      "Operated real PID 1 systemd services, calendar timers, and drop-in overrides inside Firecracker microVMs.",
    icon: "cpu",
    accent: "purple",
    href: "/series/systemd-operations",
  },
  "ckad-labs": {
    id: "ckad-labs",
    slug: "ckad-labs",
    kind: "series",
    tier: "series",
    title: "CKAD Operator",
    shortTitle: "CKAD Operator",
    description:
      "Built, debugged, hardened, and networked Kubernetes workloads inside live airgapped k3s Firecracker microVMs.",
    icon: "layers",
    accent: "cyan",
    href: "/series/ckad-labs",
  },
}

export const LFCS_STAGE_A_MASTER_BADGE: SeriesBadgeDefinition = {
  id: LFCS_STAGE_A_MASTER_BADGE_ID,
  slug: "lfcs",
  kind: "track",
  tier: "mastery",
  title: "LFCS Stage-A Master",
  shortTitle: "LFCS Master",
  description:
    "Conquered all 44 LFCS Stage-A container labs across all five official exam domains.",
  icon: "award",
  accent: "amber",
  href: "/tracks/lfcs",
}

export const TRACK_MASTERY_BADGE_DEFINITIONS: Readonly<
  Record<string, SeriesBadgeDefinition>
> = {
  lfcs: LFCS_STAGE_A_MASTER_BADGE,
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
  if (slug === LFCS_STAGE_A_MASTER_BADGE_ID) {
    return LFCS_STAGE_A_MASTER_BADGE
  }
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

export function getLfcsStageALabSlugs(): Array<string> {
  const lfcsTrack = getTrackBySlug("lfcs")
  if (!lfcsTrack) return []

  const seen = new Set<string>()
  const result: Array<string> = []

  for (const domain of lfcsTrack.domains) {
    for (const slug of domain.problemSlugs) {
      if (
        slug.startsWith("lfcs-") &&
        !LFCS_STAGE_B_VM_SLUGS.has(slug) &&
        !seen.has(slug)
      ) {
        seen.add(slug)
        result.push(slug)
      }
    }
  }

  return result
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

export function computeLfcsMasterBadge(
  solvedInput?: SolvedSlugsInput,
  options?: {
    lfcsLabSlugs?: ReadonlyArray<string>
  },
): ComputedBadge {
  const solvedSet = normalizeSolvedSlugs(solvedInput)
  const rawSlugs = options?.lfcsLabSlugs ?? getLfcsStageALabSlugs()
  const uniqueSlugs = Array.from(
    new Set(
      rawSlugs.map((slug) => slug.trim()).filter((slug) => slug.length > 0),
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
    ...LFCS_STAGE_A_MASTER_BADGE,
    sourceName: "LFCS Stage-A Track",
    criteria:
      total > 0
        ? `Solve all ${total} LFCS Stage-A ${labLabel}`
        : "Solve all LFCS Stage-A labs",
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
    includeLfcsMaster?: boolean
    lfcsLabSlugs?: ReadonlyArray<string>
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
    options?.includeLfcsMaster ?? badges.length > 0
  if (shouldIncludeTrackMastery) {
    const registeredTracks = options?.tracks ?? getAllTracks()
    for (const track of registeredTracks) {
      if (track.slug === "lfcs") {
        badges.push(
          computeLfcsMasterBadge(solvedSet, {
            lfcsLabSlugs: options?.lfcsLabSlugs,
          }),
        )
      } else {
        badges.push(
          computeTrackMasterBadge(track, solvedSet, {
            availableSlugs: options?.availableSlugs,
          }),
        )
      }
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
