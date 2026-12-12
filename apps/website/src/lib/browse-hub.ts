import {
  computeDifficultyBreakdown,
  type DifficultyBreakdown,
} from "@/lib/profile-stats"
import {
  buildSeriesDirectory,
  stripInlineCode,
  type Difficulty,
  type ProblemSolveStatus,
  type SeriesDefinition,
  type SeriesDirectoryItem,
} from "@/lib/series"
import type { StreakSummary } from "@/lib/server/daily-challenge"
import {
  computeTrackProgress,
  type CertificationTrack,
  type TrackProgress,
} from "@/lib/tracks"

export const DEFAULT_UP_NEXT_LIMIT = 4
export const DEFAULT_ACTIVE_ITEMS_LIMIT = 3
const PREFERRED_STARTER_SERIES_SLUG = "shell-basics"
const LFCS_LABS_SERIES_SLUG = "lfcs-labs"
const LFCS_MIN_CLASSIC_SOLVES_FOR_DIRECT = 3

export interface BrowseProblemSummary {
  id: number
  slug: string
  title: string
  description: string
  difficulty: Difficulty
  tags: ReadonlyArray<string>
  status?: ProblemSolveStatus
}

export type UpNextReasonKind =
  | "attempted"
  | "bookmarked"
  | "active_series"
  | "active_track"
  | "recommended"
  | "starter"

export interface UpNextRecommendation {
  problem: BrowseProblemSummary
  reasonKind: UpNextReasonKind
  reasonLabel: string
  contextLabel?: string
  ctaLabel: "Continue" | "Start"
  href: string
}

export interface ActiveTrackOrSeriesCard {
  kind: "series" | "track"
  slug: string
  title: string
  badgeLabel: string
  solved: number
  total: number
  attempted: number
  percentage: number
  weightedReadiness?: number
  status: "in_progress" | "completed" | "not_started"
  href: string
  nextProblemSlug: string | null
  nextProblemTitle: string | null
  ctaLabel: "Continue" | "Review" | "Start"
  ctaHref: string
}

export interface StarterHubModel {
  firstProblem: BrowseProblemSummary | null
  beginnerSeries: {
    slug: string
    name: string
    cleanDescription: string
    total: number
    href: string
  } | null
  lfcsTrack: {
    slug: string
    code: string
    shortTitle: string
    total: number
    domainCount: number
    href: string
  } | null
  totalSeriesCount: number
  totalProblemsCount: number
}

export interface BrowseHubModel {
  mode: "returning" | "starter"
  hasActivity: boolean
  allSolved: boolean
  difficulty: DifficultyBreakdown
  streak: StreakSummary | null
  attemptedCount: number
  bookmarkedCount: number
  completedSeriesCount: number
  totalSeriesCount: number
  activeItems: Array<ActiveTrackOrSeriesCard>
  upNext: Array<UpNextRecommendation>
  starter: StarterHubModel
}

export interface BrowseHubInput {
  problems: ReadonlyArray<BrowseProblemSummary>
  allSeries: ReadonlyArray<SeriesDefinition>
  lfcsTrack?: CertificationTrack | null
  problemStatuses?: Readonly<Record<string, ProblemSolveStatus>> | null
  lastActivityBySlug?:
    | ReadonlyMap<string, Date | number>
    | Readonly<Record<string, Date | number>>
    | null
  bookmarkedProblemIds?: ReadonlyArray<number> | null
  streak?: StreakSummary | null
  dailyChallengeSlug?: string | null
  upNextLimit?: number
  activeItemsLimit?: number
}

function clampLimit(
  value: number | undefined,
  fallback: number,
  max = 12,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(0, Math.min(max, Math.floor(value)))
}

function toTimestampMs(raw: Date | number | undefined | null): number {
  if (raw === undefined || raw === null) return 0
  const ms = raw instanceof Date ? raw.getTime() : raw
  return Number.isFinite(ms) && ms > 0 ? ms : 0
}

function normalizeLastActivityMap(
  input: BrowseHubInput["lastActivityBySlug"],
): Map<string, number> {
  const result = new Map<string, number>()
  if (!input) return result

  const entries =
    input instanceof Map ? Array.from(input.entries()) : Object.entries(input)
  for (const [slug, value] of entries) {
    const ms = toTimestampMs(value)
    if (ms > 0) {
      result.set(slug, ms)
    }
  }
  return result
}

function capitalizeDifficulty(difficulty: Difficulty): string {
  switch (difficulty) {
    case "easy":
      return "Easy"
    case "medium":
      return "Medium"
    case "hard":
      return "Hard"
  }
}

/**
 * Infers the preferred difficulty progression order for Tier 3 recommendations
 * based on a learner's solved counts across Easy, Medium, and Hard problems.
 */
export function inferTargetDifficultyOrder(
  difficulty: Pick<DifficultyBreakdown, "easy" | "medium" | "hard">,
): ReadonlyArray<Difficulty> {
  if (difficulty.hard > 0 || difficulty.medium >= 8) {
    return ["hard", "medium", "easy"]
  }
  if (difficulty.medium >= 5) {
    return ["medium", "hard", "easy"]
  }
  if (difficulty.medium > 0 || difficulty.easy >= 5) {
    return ["medium", "easy", "hard"]
  }
  return ["easy", "medium", "hard"]
}

interface RankedActiveCandidate {
  card: ActiveTrackOrSeriesCard
  isDirectActivity: boolean
  lastActivityMs: number
  order: number
  problemSlugs: ReadonlyArray<string>
  domainBySlug?: Map<string, string>
}

function buildAvailableSeries(
  allSeries: ReadonlyArray<SeriesDefinition>,
  availableSlugs: ReadonlySet<string>,
): Array<SeriesDefinition> {
  return allSeries.map((series) => ({
    ...series,
    sections: series.sections.map((section) => ({
      ...section,
      problems: section.problems.filter((slug) => availableSlugs.has(slug)),
    })),
  }))
}

function getMaxActivityMs(
  slugs: ReadonlyArray<string>,
  lastActivityBySlug: ReadonlyMap<string, number>,
): number {
  let maxMs = 0
  for (const slug of slugs) {
    const ms = lastActivityBySlug.get(slug) ?? 0
    if (ms > maxMs) maxMs = ms
  }
  return maxMs
}

function buildSeriesCandidate(
  item: SeriesDirectoryItem,
  problemBySlug: ReadonlyMap<string, BrowseProblemSummary>,
  lastActivityBySlug: ReadonlyMap<string, number>,
): RankedActiveCandidate {
  const nextSlug = item.progress.nextUnsolvedSlug
  const nextProblem = nextSlug ? (problemBySlug.get(nextSlug) ?? null) : null
  const isCompleted = item.progress.status === "completed"
  const isInProgress = item.progress.status === "in_progress"

  const ctaLabel: ActiveTrackOrSeriesCard["ctaLabel"] = isCompleted
    ? "Review"
    : isInProgress && nextProblem
      ? "Continue"
      : "Start"
  const ctaHref =
    isInProgress && nextProblem
      ? `/problems/${nextProblem.slug}`
      : `/series/${item.slug}`

  return {
    card: {
      kind: "series",
      slug: item.slug,
      title: item.name,
      badgeLabel: "Series",
      solved: item.progress.solved,
      total: item.progress.total,
      attempted: item.progress.attempted,
      percentage: item.progress.percentage,
      status: item.progress.status,
      href: `/series/${item.slug}`,
      nextProblemSlug: nextProblem?.slug ?? null,
      nextProblemTitle: nextProblem?.title ?? null,
      ctaLabel,
      ctaHref,
    },
    isDirectActivity: true,
    lastActivityMs: getMaxActivityMs(
      item.progress.problemSlugs,
      lastActivityBySlug,
    ),
    order: item.order,
    problemSlugs: item.progress.problemSlugs,
  }
}

function buildLfcsTrackCandidate(
  track: CertificationTrack,
  trackProgress: TrackProgress,
  statuses: Readonly<Record<string, ProblemSolveStatus>>,
  problemBySlug: ReadonlyMap<string, BrowseProblemSummary>,
  lastActivityBySlug: ReadonlyMap<string, number>,
): RankedActiveCandidate {
  const uniqueSlugs: Array<string> = []
  const seen = new Set<string>()
  const domainBySlug = new Map<string, string>()

  const domainNameBySlug = new Map<string, string>(
    track.domains.map((domain) => [domain.slug, domain.name]),
  )

  for (const domainProgress of trackProgress.domains) {
    const domainName =
      domainNameBySlug.get(domainProgress.domainSlug) ??
      domainProgress.domainSlug
    for (const slug of domainProgress.availableSlugs) {
      if (!domainBySlug.has(slug)) {
        domainBySlug.set(slug, domainName)
      }
      if (!seen.has(slug)) {
        seen.add(slug)
        uniqueSlugs.push(slug)
      }
    }
  }

  let attempted = 0
  let hasLfcsSpecificActivity = false
  for (const slug of uniqueSlugs) {
    const st = statuses[slug]
    if (st === "attempted") attempted += 1
    if (st !== undefined && slug.startsWith("lfcs-")) {
      hasLfcsSpecificActivity = true
    }
  }

  const isCompleted =
    trackProgress.total > 0 && trackProgress.solved === trackProgress.total
  const isInProgress =
    !isCompleted && (trackProgress.solved > 0 || attempted > 0)
  const status: ActiveTrackOrSeriesCard["status"] = isCompleted
    ? "completed"
    : isInProgress
      ? "in_progress"
      : "not_started"

  const nextProblem = trackProgress.nextProblem
    ? (problemBySlug.get(trackProgress.nextProblem) ?? null)
    : null

  const ctaLabel: ActiveTrackOrSeriesCard["ctaLabel"] = isCompleted
    ? "Review"
    : isInProgress && nextProblem
      ? "Continue"
      : "Start"
  const ctaHref =
    isInProgress && nextProblem
      ? `/problems/${nextProblem.slug}`
      : `/tracks/${track.slug}`

  return {
    card: {
      kind: "track",
      slug: track.slug,
      title: track.shortTitle,
      badgeLabel: `${track.code} Track`,
      solved: trackProgress.solved,
      total: trackProgress.total,
      attempted,
      percentage: trackProgress.overallPercentage,
      weightedReadiness: trackProgress.weightedReadiness,
      status,
      href: `/tracks/${track.slug}`,
      nextProblemSlug: nextProblem?.slug ?? null,
      nextProblemTitle: nextProblem?.title ?? null,
      ctaLabel,
      ctaHref,
    },
    isDirectActivity:
      hasLfcsSpecificActivity ||
      trackProgress.solved >= LFCS_MIN_CLASSIC_SOLVES_FOR_DIRECT,
    lastActivityMs: getMaxActivityMs(uniqueSlugs, lastActivityBySlug),
    order: -1,
    problemSlugs: uniqueSlugs,
    domainBySlug,
  }
}

function compareInProgressCandidates(
  a: RankedActiveCandidate,
  b: RankedActiveCandidate,
): number {
  if (a.isDirectActivity !== b.isDirectActivity) {
    return a.isDirectActivity ? -1 : 1
  }
  if (b.lastActivityMs !== a.lastActivityMs) {
    return b.lastActivityMs - a.lastActivityMs
  }
  if (b.card.percentage !== a.card.percentage) {
    return b.card.percentage - a.card.percentage
  }
  const aTouched = a.card.solved + a.card.attempted
  const bTouched = b.card.solved + b.card.attempted
  if (bTouched !== aTouched) {
    return bTouched - aTouched
  }
  return a.order - b.order
}

function selectActiveCandidates(
  seriesItems: ReadonlyArray<SeriesDirectoryItem>,
  lfcsCandidate: RankedActiveCandidate | null,
  problemBySlug: ReadonlyMap<string, BrowseProblemSummary>,
  lastActivityBySlug: ReadonlyMap<string, number>,
  limit: number,
  allSolved: boolean,
): {
  activeCandidates: Array<RankedActiveCandidate>
  inProgressCandidates: Array<RankedActiveCandidate>
} {
  const suppressLfcsLabsSeries =
    lfcsCandidate !== null && lfcsCandidate.card.status !== "not_started"

  const seriesCandidates = seriesItems
    .filter((item) => item.progress.total > 0)
    .filter(
      (item) =>
        !(suppressLfcsLabsSeries && item.slug === LFCS_LABS_SERIES_SLUG),
    )
    .map((item) =>
      buildSeriesCandidate(item, problemBySlug, lastActivityBySlug),
    )

  const allCandidates: Array<RankedActiveCandidate> = lfcsCandidate
    ? [lfcsCandidate, ...seriesCandidates]
    : seriesCandidates

  const inProgressCandidates = allCandidates
    .filter((c) => c.card.status === "in_progress")
    .sort(compareInProgressCandidates)

  if (limit === 0) {
    return { activeCandidates: [], inProgressCandidates }
  }

  if (inProgressCandidates.length > 0) {
    return {
      activeCandidates: inProgressCandidates.slice(0, limit),
      inProgressCandidates,
    }
  }

  const completedCandidates = allCandidates
    .filter((c) => c.card.status === "completed")
    .sort((a, b) => {
      if (b.lastActivityMs !== a.lastActivityMs) {
        return b.lastActivityMs - a.lastActivityMs
      }
      return a.order - b.order
    })

  const notStartedCandidates = allCandidates
    .filter((c) => c.card.status === "not_started")
    .sort((a, b) => a.order - b.order)

  if (allSolved) {
    return {
      activeCandidates: completedCandidates.slice(0, limit),
      inProgressCandidates,
    }
  }

  const selected: Array<RankedActiveCandidate> = []
  if (completedCandidates.length > 0) {
    selected.push(completedCandidates[0]!)
  }
  for (const candidate of notStartedCandidates) {
    if (selected.length >= limit) break
    selected.push(candidate)
  }
  if (selected.length < limit) {
    for (const candidate of completedCandidates.slice(1)) {
      if (selected.length >= limit) break
      selected.push(candidate)
    }
  }

  return { activeCandidates: selected, inProgressCandidates }
}

function pickStarterFirstProblem(
  canonicalProblems: ReadonlyArray<BrowseProblemSummary>,
  beginnerSeriesItem: SeriesDirectoryItem | null,
  problemBySlug: ReadonlyMap<string, BrowseProblemSummary>,
): BrowseProblemSummary | null {
  if (beginnerSeriesItem?.progress.firstProblemSlug) {
    const first = problemBySlug.get(
      beginnerSeriesItem.progress.firstProblemSlug,
    )
    if (first) return first
  }
  const firstEasy = canonicalProblems.find((p) => p.difficulty === "easy")
  return firstEasy ?? canonicalProblems[0] ?? null
}

function buildStarterHubModel(
  canonicalProblems: ReadonlyArray<BrowseProblemSummary>,
  seriesItems: ReadonlyArray<SeriesDirectoryItem>,
  lfcsTrack: CertificationTrack | null | undefined,
  lfcsProgress: TrackProgress | null,
  problemBySlug: ReadonlyMap<string, BrowseProblemSummary>,
): StarterHubModel {
  const nonEmptySeries = seriesItems.filter((item) => item.progress.total > 0)
  const beginnerSeriesItem =
    nonEmptySeries.find((s) => s.slug === PREFERRED_STARTER_SERIES_SLUG) ??
    nonEmptySeries.find((s) => s.progress.level === "Beginner") ??
    nonEmptySeries[0] ??
    null

  const firstProblem = pickStarterFirstProblem(
    canonicalProblems,
    beginnerSeriesItem,
    problemBySlug,
  )

  return {
    firstProblem,
    beginnerSeries: beginnerSeriesItem
      ? {
          slug: beginnerSeriesItem.slug,
          name: beginnerSeriesItem.name,
          cleanDescription: stripInlineCode(beginnerSeriesItem.description),
          total: beginnerSeriesItem.progress.total,
          href: `/series/${beginnerSeriesItem.slug}`,
        }
      : null,
    lfcsTrack:
      lfcsTrack && lfcsProgress && lfcsProgress.total > 0
        ? {
            slug: lfcsTrack.slug,
            code: lfcsTrack.code,
            shortTitle: lfcsTrack.shortTitle,
            total: lfcsProgress.total,
            domainCount: lfcsTrack.domains.length,
            href: `/tracks/${lfcsTrack.slug}`,
          }
        : null,
    totalSeriesCount: seriesItems.length,
    totalProblemsCount: canonicalProblems.length,
  }
}

export function buildBrowseHubModel(input: BrowseHubInput): BrowseHubModel {
  const upNextLimit = clampLimit(input.upNextLimit, DEFAULT_UP_NEXT_LIMIT)
  const activeItemsLimit = clampLimit(
    input.activeItemsLimit,
    DEFAULT_ACTIVE_ITEMS_LIMIT,
  )

  // Deduplicate and sort catalog canonically by ID
  const seenCatalogSlugs = new Set<string>()
  const canonicalProblems: Array<BrowseProblemSummary> = []
  for (const problem of input.problems) {
    if (seenCatalogSlugs.has(problem.slug)) continue
    seenCatalogSlugs.add(problem.slug)
    canonicalProblems.push(problem)
  }
  canonicalProblems.sort((a, b) => a.id - b.id || a.slug.localeCompare(b.slug))

  const problemBySlug = new Map<string, BrowseProblemSummary>()
  const problemById = new Map<number, BrowseProblemSummary>()
  const difficultyBySlug = new Map<string, Difficulty>()

  for (const problem of canonicalProblems) {
    problemBySlug.set(problem.slug, problem)
    problemById.set(problem.id, problem)
    difficultyBySlug.set(problem.slug, problem.difficulty)
  }

  // Merge statuses from explicit problemStatuses map or per-problem status field
  const effectiveStatuses: Record<string, ProblemSolveStatus> = {}
  for (const problem of canonicalProblems) {
    const explicit = input.problemStatuses?.[problem.slug]
    const resolved = explicit ?? problem.status
    if (resolved === "solved" || resolved === "attempted") {
      effectiveStatuses[problem.slug] = resolved
    }
  }

  const solvedSlugs: Array<string> = []
  const attemptedProblems: Array<BrowseProblemSummary> = []
  for (const problem of canonicalProblems) {
    const status = effectiveStatuses[problem.slug]
    if (status === "solved") solvedSlugs.push(problem.slug)
    else if (status === "attempted") attemptedProblems.push(problem)
  }

  const lastActivityBySlug = normalizeLastActivityMap(input.lastActivityBySlug)

  // Deduplicate known bookmarked problem IDs preserving caller order
  const uniqueBookmarkedProblems: Array<BrowseProblemSummary> = []
  const bookmarkedIdSet = new Set<number>()
  for (const id of input.bookmarkedProblemIds ?? []) {
    if (bookmarkedIdSet.has(id)) continue
    const problem = problemById.get(id)
    if (!problem) continue
    bookmarkedIdSet.add(id)
    uniqueBookmarkedProblems.push(problem)
  }

  const difficulty = computeDifficultyBreakdown(canonicalProblems, solvedSlugs)
  const allSolved =
    difficulty.totalProblems > 0 &&
    difficulty.totalSolved === difficulty.totalProblems
  const hasActivity =
    difficulty.totalSolved > 0 ||
    attemptedProblems.length > 0 ||
    uniqueBookmarkedProblems.length > 0

  const availableSlugsSet = new Set(problemBySlug.keys())
  const availableSlugs = Array.from(availableSlugsSet)
  const normalizedSeries = buildAvailableSeries(
    input.allSeries,
    availableSlugsSet,
  )
  const seriesItems = buildSeriesDirectory(
    normalizedSeries,
    effectiveStatuses,
    difficultyBySlug,
  )

  const seriesNameBySlug = new Map<string, string>()
  for (const series of seriesItems) {
    for (const slug of series.progress.problemSlugs) {
      if (!seriesNameBySlug.has(slug)) {
        seriesNameBySlug.set(slug, series.name)
      }
    }
  }

  const completedSeriesCount = seriesItems.filter(
    (item) => item.progress.status === "completed",
  ).length

  const lfcsTrack = input.lfcsTrack ?? null
  const lfcsProgress = lfcsTrack
    ? computeTrackProgress(lfcsTrack, availableSlugs, solvedSlugs)
    : null
  const lfcsCandidate =
    lfcsTrack && lfcsProgress && lfcsProgress.total > 0
      ? buildLfcsTrackCandidate(
          lfcsTrack,
          lfcsProgress,
          effectiveStatuses,
          problemBySlug,
          lastActivityBySlug,
        )
      : null

  const { activeCandidates, inProgressCandidates } = selectActiveCandidates(
    seriesItems,
    lfcsCandidate,
    problemBySlug,
    lastActivityBySlug,
    activeItemsLimit,
    allSolved,
  )

  const starter = buildStarterHubModel(
    canonicalProblems,
    seriesItems,
    lfcsTrack,
    lfcsProgress,
    problemBySlug,
  )

  // ── Build Ranked "Up Next" Recommendations ────────────────────────────────
  const upNext: Array<UpNextRecommendation> = []
  const seenUpNextSlugs = new Set<string>()
  const deferredTier1: Array<UpNextRecommendation> = []

  const pushUpNext = (rec: UpNextRecommendation) => {
    if (upNext.length >= upNextLimit) return false
    if (seenUpNextSlugs.has(rec.problem.slug)) return false
    seenUpNextSlugs.add(rec.problem.slug)
    upNext.push(rec)
    return true
  }

  if (upNextLimit > 0 && !allSolved) {
    // Tier 1a: Attempted (unsolved), ordered by most recent submission first
    const sortedAttempted = [...attemptedProblems].sort((a, b) => {
      const aMs = lastActivityBySlug.get(a.slug) ?? 0
      const bMs = lastActivityBySlug.get(b.slug) ?? 0
      if (bMs !== aMs) return bMs - aMs
      return a.id - b.id
    })

    const maxInitialTier1 = Math.min(2, upNextLimit)
    const maxInitialAttempted = Math.min(2, maxInitialTier1)
    let tier1Used = 0

    for (const problem of sortedAttempted) {
      const isAlsoBookmarked = bookmarkedIdSet.has(problem.id)
      const seriesName = seriesNameBySlug.get(problem.slug)
      const rec: UpNextRecommendation = {
        problem,
        reasonKind: "attempted",
        reasonLabel: "Continue attempt",
        contextLabel: isAlsoBookmarked
          ? "Attempted & bookmarked"
          : seriesName
            ? `In ${seriesName}`
            : "Pick up where you left off",
        ctaLabel: "Continue",
        href: `/problems/${problem.slug}`,
      }

      if (tier1Used < maxInitialAttempted && upNext.length < upNextLimit) {
        if (pushUpNext(rec)) tier1Used += 1
      } else {
        deferredTier1.push(rec)
      }
    }

    // Tier 1b: Bookmarked (unsolved, not already selected)
    const unsolvedBookmarked = uniqueBookmarkedProblems.filter(
      (p) => effectiveStatuses[p.slug] !== "solved",
    )

    for (const problem of unsolvedBookmarked) {
      if (seenUpNextSlugs.has(problem.slug)) continue
      const seriesName = seriesNameBySlug.get(problem.slug)
      const rec: UpNextRecommendation = {
        problem,
        reasonKind: "bookmarked",
        reasonLabel: "Bookmarked",
        contextLabel: seriesName
          ? `Saved from ${seriesName}`
          : "Saved for later",
        ctaLabel: "Start",
        href: `/problems/${problem.slug}`,
      }

      if (tier1Used < maxInitialTier1 && upNext.length < upNextLimit) {
        if (pushUpNext(rec)) tier1Used += 1
      } else {
        deferredTier1.push(rec)
      }
    }

    // Tier 2: Next unsolved problem in active series / LFCS track
    const maxTier2 = Math.min(2, upNextLimit - upNext.length)
    let tier2Added = 0

    for (const candidate of inProgressCandidates) {
      if (tier2Added >= maxTier2 || upNext.length >= upNextLimit) break

      // Find the first unsolved slug in this series/track not already recommended
      const nextSlug = candidate.problemSlugs.find(
        (slug) =>
          effectiveStatuses[slug] !== "solved" && !seenUpNextSlugs.has(slug),
      )
      if (!nextSlug) continue
      const nextProblem = problemBySlug.get(nextSlug)
      if (!nextProblem) continue

      const isTrack = candidate.card.kind === "track"
      const domainName = candidate.domainBySlug?.get(nextSlug)
      const rec: UpNextRecommendation = {
        problem: nextProblem,
        reasonKind: isTrack ? "active_track" : "active_series",
        reasonLabel: isTrack
          ? `Next in ${lfcsTrack?.code ?? "LFCS"}`
          : `Next in ${candidate.card.title}`,
        contextLabel: isTrack
          ? domainName
            ? `Domain: ${domainName}`
            : `${candidate.card.solved}/${candidate.card.total} labs solved`
          : `${candidate.card.solved}/${candidate.card.total} solved`,
        ctaLabel: "Continue",
        href: `/problems/${nextProblem.slug}`,
      }

      if (pushUpNext(rec)) {
        tier2Added += 1
      }
    }

    // Tier 3: Level-appropriate recommendation (or starter picks for newcomers)
    const difficultyOrder = inferTargetDifficultyOrder(difficulty)
    const difficultyRank = new Map<Difficulty, number>(
      difficultyOrder.map((d, idx) => [d, idx]),
    )

    const starterSeriesSlugOrder = new Map<string, number>()
    if (!hasActivity) {
      // Prioritize classic beginner series first for newcomers
      const orderedStarterSeries = [
        ...seriesItems.filter((s) => s.slug === PREFERRED_STARTER_SERIES_SLUG),
        ...seriesItems.filter(
          (s) =>
            s.slug !== PREFERRED_STARTER_SERIES_SLUG &&
            s.progress.level === "Beginner",
        ),
        ...seriesItems.filter(
          (s) =>
            s.slug !== PREFERRED_STARTER_SERIES_SLUG &&
            s.progress.level !== "Beginner",
        ),
      ]
      let rank = 0
      for (const s of orderedStarterSeries) {
        for (const slug of s.progress.problemSlugs) {
          if (!starterSeriesSlugOrder.has(slug)) {
            starterSeriesSlugOrder.set(slug, rank++)
          }
        }
      }
    }

    const dailySlug = input.dailyChallengeSlug ?? null
    const deferredTier1Slugs = new Set(deferredTier1.map((r) => r.problem.slug))
    const unsolvedRemaining = canonicalProblems.filter(
      (p) =>
        effectiveStatuses[p.slug] !== "solved" &&
        !seenUpNextSlugs.has(p.slug) &&
        !deferredTier1Slugs.has(p.slug),
    )

    const sortedTier3 = [...unsolvedRemaining].sort((a, b) => {
      const aIsDaily = dailySlug !== null && a.slug === dailySlug ? 1 : 0
      const bIsDaily = dailySlug !== null && b.slug === dailySlug ? 1 : 0
      if (aIsDaily !== bIsDaily) return aIsDaily - bIsDaily

      const aDiff = difficultyRank.get(a.difficulty) ?? 99
      const bDiff = difficultyRank.get(b.difficulty) ?? 99
      if (aDiff !== bDiff) return aDiff - bDiff

      if (!hasActivity) {
        const aStarter =
          starterSeriesSlugOrder.get(a.slug) ?? Number.MAX_SAFE_INTEGER
        const bStarter =
          starterSeriesSlugOrder.get(b.slug) ?? Number.MAX_SAFE_INTEGER
        if (aStarter !== bStarter) return aStarter - bStarter
      }

      return a.id - b.id
    })

    for (const problem of sortedTier3) {
      if (upNext.length >= upNextLimit) break
      if (dailySlug !== null && problem.slug === dailySlug) continue

      const seriesName = seriesNameBySlug.get(problem.slug)
      const rec: UpNextRecommendation = hasActivity
        ? {
            problem,
            reasonKind: "recommended",
            reasonLabel: "Recommended next",
            contextLabel: seriesName
              ? `${capitalizeDifficulty(problem.difficulty)} · ${seriesName}`
              : `Matches your ${capitalizeDifficulty(problem.difficulty)} level`,
            ctaLabel: "Start",
            href: `/problems/${problem.slug}`,
          }
        : {
            problem,
            reasonKind: "starter",
            reasonLabel: "Starter lab",
            contextLabel: seriesName ?? "Beginner friendly",
            ctaLabel: "Start",
            href: `/problems/${problem.slug}`,
          }

      pushUpNext(rec)
    }

    // Backfill pass: deferred Tier 1 items first, then daily challenge if still short
    for (const rec of deferredTier1) {
      if (upNext.length >= upNextLimit) break
      pushUpNext(rec)
    }

    if (upNext.length < upNextLimit && dailySlug !== null) {
      const dailyProblem = problemBySlug.get(dailySlug)
      if (
        dailyProblem &&
        effectiveStatuses[dailySlug] !== "solved" &&
        !seenUpNextSlugs.has(dailySlug)
      ) {
        pushUpNext({
          problem: dailyProblem,
          reasonKind: hasActivity ? "recommended" : "starter",
          reasonLabel: hasActivity ? "Recommended next" : "Starter lab",
          contextLabel: "Today's daily challenge",
          ctaLabel: "Start",
          href: `/problems/${dailyProblem.slug}`,
        })
      }
    }
  }

  return {
    mode: hasActivity ? "returning" : "starter",
    hasActivity,
    allSolved,
    difficulty,
    streak: input.streak ?? null,
    attemptedCount: attemptedProblems.length,
    bookmarkedCount: uniqueBookmarkedProblems.length,
    completedSeriesCount,
    totalSeriesCount: seriesItems.length,
    activeItems: activeCandidates.map((c) => c.card),
    upNext,
    starter,
  }
}
