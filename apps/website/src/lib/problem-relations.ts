import type {
  GradingMode,
  ProblemRuntime,
  ProblemTag,
} from "@easyshell/problems/schema"

import { buildProblemHref } from "@/lib/problem-navigation"
import {
  getUniqueSeriesProblems,
  type Difficulty,
  type ProblemSolveStatus,
  type SeriesDefinition,
} from "@/lib/series"
import type { CertificationTrack, TrackDomain } from "@/lib/tracks"

export interface ProblemRelationRef {
  id: number
  slug: string
  title: string
  difficulty: Difficulty
  tags: ReadonlyArray<ProblemTag | string>
  runtime?: ProblemRuntime
  grading_mode?: GradingMode
}

export interface RecommendedProblem {
  id: number
  slug: string
  title: string
  difficulty: Difficulty
  href: string
  reason: string
  status?: ProblemSolveStatus
}

export interface ProblemRelations {
  prerequisites: Array<RecommendedProblem>
  related: Array<RecommendedProblem>
}

export interface ResolveProblemRelationsInput {
  currentSlug: string
  problems: ReadonlyArray<ProblemRelationRef>
  seriesList?: ReadonlyArray<SeriesDefinition>
  tracks?: ReadonlyArray<CertificationTrack>
  requestedSeriesSlug?: string | null
  requestedTrackSlug?: string | null
  problemStatuses?: Readonly<Record<string, ProblemSolveStatus>> | null
  /**
   * Whether the learner has solved the current problem. When false (default),
   * tag-naming reason cues (`Shared: <tags>`) are masked as `"Similar topic"`
   * to stay consistent with `#185` problem tag spoiler protection.
   */
  isSolved?: boolean
  maxPrerequisites?: number
  maxRelated?: number
}

export const DEFAULT_MAX_PREREQUISITES = 3
export const DEFAULT_MAX_RELATED = 4

const DIFFICULTY_RANK: Record<Difficulty, number> = {
  easy: 1,
  medium: 2,
  hard: 3,
}

const RUNTIME_COMPLEXITY: Record<ProblemRuntime, number> = {
  "alpine-shell": 1,
  "linux-container": 2,
  "linux-systemd": 3,
  "docker-dind": 4,
  "k8s-cluster": 5,
}

/**
 * Broad track-level meta tag shared across all LFCS labs.
 * Kept at a lower topical weight than specific skill tags and excluded when
 * checking cross-section topic continuity.
 */
const META_TAGS = new Set<string>(["lfcs"])

interface CuratedPrerequisite {
  slug: string
  reason: string
}

/**
 * Optional curated overrides for key cross-series / multi-concept progressions
 * where the best foundation lives outside the immediately preceding item.
 * All curated entries are still validated against the catalog and the strict
 * equal-or-lower difficulty invariant.
 */
export const CURATED_PREREQUISITES: Readonly<
  Record<string, ReadonlyArray<CuratedPrerequisite>>
> = {
  "group-chat": [
    { slug: "filter-logs", reason: "JSON foundation" },
    { slug: "combine-json", reason: "JSON foundation" },
  ],
  "csv-to-json": [
    { slug: "filter-logs", reason: "JSON foundation" },
    { slug: "crew-manifest", reason: "Column extraction foundation" },
  ],
  "mdx-no-more": [
    { slug: "nuke-all-matches", reason: "File removal foundation" },
    { slug: "grep-version", reason: "Regex matching foundation" },
  ],
  "rotated-and-zipped": [
    { slug: "unwrap-the-present", reason: "Archive unpacking foundation" },
  ],
  "bot-hunter": [
    { slug: "top-of-the-pops", reason: "Frequency ranking foundation" },
  ],
  "lfcs-find-exec-triage": [
    { slug: "find-that-file", reason: "File search foundation" },
  ],
  "lfcs-vim-config-surgery": [
    { slug: "redact-the-ex", reason: "Text editing foundation" },
  ],
  "lfcs-git-stash-and-cherry-pick": [
    {
      slug: "lfcs-git-branch-and-merge-fix",
      reason: "Git workflow foundation",
    },
  ],
  "lfcs-tar-preserve-acls-and-perms": [
    { slug: "unwrap-the-present", reason: "Archive foundation" },
    { slug: "lfcs-posix-acl-audit-fix", reason: "POSIX ACL foundation" },
  ],
  "lfcs-shell-script-health-monitor": [
    { slug: "exit-stage-left", reason: "Shell scripting foundation" },
    { slug: "thirty-days-of-files", reason: "Shell scripting foundation" },
  ],
  "lfcs-fix-broken-passwd-permissions": [
    {
      slug: "lfcs-user-lifecycle-and-aging",
      reason: "User management foundation",
    },
    { slug: "lfcs-sticky-bit-dropzone", reason: "Permissions foundation" },
  ],
  "lfcs-systemd-timer-unit": [
    { slug: "lfcs-systemd-service-unit", reason: "Systemd unit foundation" },
  ],
  "lfcs-fix-broken-cron-job": [
    { slug: "lfcs-cron-backup-schedule", reason: "Cron scheduling foundation" },
  ],
  "lfcs-syslog-incident-triage": [
    { slug: "five-hundred-reasons", reason: "Log triage foundation" },
  ],
  "lfcs-service-daemon-recovery": [
    {
      slug: "lfcs-process-signals-and-nice",
      reason: "Process management foundation",
    },
    {
      slug: "lfcs-systemd-service-unit",
      reason: "Service management foundation",
    },
  ],
  "lfcs-ss-port-conflict-fix": [
    {
      slug: "lfcs-process-signals-and-nice",
      reason: "Process inspection foundation",
    },
  ],
  "lfcs-nginx-reverse-proxy": [
    {
      slug: "lfcs-fix-broken-nginx",
      reason: "Nginx troubleshooting foundation",
    },
  ],
  "lfcs-nginx-tls-self-signed": [
    {
      slug: "lfcs-nginx-reverse-proxy",
      reason: "Nginx configuration foundation",
    },
    {
      slug: "lfcs-fix-broken-nginx",
      reason: "Nginx troubleshooting foundation",
    },
  ],
  "lfcs-http-socket-troubleshoot": [
    { slug: "pulse-check", reason: "HTTP diagnostics foundation" },
    {
      slug: "lfcs-ss-port-conflict-fix",
      reason: "Socket diagnostics foundation",
    },
  ],
  "lfcs-lsof-deleted-open-files": [
    {
      slug: "lfcs-inode-exhaustion-triage",
      reason: "Storage diagnostics foundation",
    },
    {
      slug: "lfcs-process-signals-and-nice",
      reason: "Process inspection foundation",
    },
  ],
  "lfcs-incremental-tar-backup": [
    { slug: "unwrap-the-present", reason: "Archive foundation" },
  ],
}

interface SeriesLocation {
  series: SeriesDefinition
  sectionIndex: number
  problemIndex: number
}

interface TrackDomainLocation {
  track: CertificationTrack
  domain: TrackDomain
  problemIndex: number
}

function getSpecificTags(tags: ReadonlyArray<string>): Array<string> {
  return tags.filter((tag) => !META_TAGS.has(tag))
}

function intersectTags(
  a: ReadonlyArray<string>,
  b: ReadonlyArray<string>,
): Array<string> {
  if (a.length === 0 || b.length === 0) return []
  const bSet = new Set(b)
  const result: Array<string> = []
  const seen = new Set<string>()
  for (const tag of a) {
    if (bSet.has(tag) && !seen.has(tag)) {
      seen.add(tag)
      result.push(tag)
    }
  }
  return result
}

function isEligiblePrerequisite(
  candidate: ProblemRelationRef,
  current: ProblemRelationRef,
): boolean {
  if (candidate.slug === current.slug) return false
  if (
    DIFFICULTY_RANK[candidate.difficulty] > DIFFICULTY_RANK[current.difficulty]
  ) {
    return false
  }
  // Never recommend a heavier sandbox runtime (e.g. full Ubuntu container)
  // as a prerequisite for a lighter runtime (e.g. Alpine shell).
  if (
    candidate.runtime &&
    current.runtime &&
    RUNTIME_COMPLEXITY[candidate.runtime] > RUNTIME_COMPLEXITY[current.runtime]
  ) {
    return false
  }
  return true
}

function getTrackProblemSet(track: CertificationTrack): Set<string> {
  const slugs = new Set<string>()
  for (const domain of track.domains) {
    for (const slug of domain.problemSlugs) {
      slugs.add(slug)
    }
  }
  return slugs
}

function resolveLinkContextForTarget(
  targetSlug: string,
  activeSeries: { slug: string; problemSet: Set<string> } | null,
  activeTrack: { slug: string; problemSet: Set<string> } | null,
): { series?: string | null; track?: string | null } | null {
  if (activeSeries && activeSeries.problemSet.has(targetSlug)) {
    return { series: activeSeries.slug }
  }
  if (activeTrack && activeTrack.problemSet.has(targetSlug)) {
    return { track: activeTrack.slug }
  }
  return null
}

function toRecommendedProblem(
  problem: ProblemRelationRef,
  reason: string,
  activeSeries: { slug: string; problemSet: Set<string> } | null,
  activeTrack: { slug: string; problemSet: Set<string> } | null,
  problemStatuses?: Readonly<Record<string, ProblemSolveStatus>> | null,
): RecommendedProblem {
  const linkContext = resolveLinkContextForTarget(
    problem.slug,
    activeSeries,
    activeTrack,
  )
  const status = problemStatuses?.[problem.slug]
  return {
    id: problem.id,
    slug: problem.slug,
    title: problem.title,
    difficulty: problem.difficulty,
    href: buildProblemHref(problem.slug, linkContext),
    reason,
    ...(status ? { status } : {}),
  }
}

/**
 * Pure, deterministic learning-graph resolver for `/problems/[problemSlug]`.
 *
 * Produces:
 * - `prerequisites`: up to `maxPrerequisites` natural earlier foundations
 *   (strictly equal-or-lower difficulty, never self, prioritizing curated
 *   conceptual progressions and immediately preceding series/domain problems).
 * - `related`: up to `maxRelated` remaining problems ranked by weighted topical
 *   similarity (shared canonical tags, same series/track domain, same runtime &
 *   grading mode, and nearby difficulty), strictly disjoint from prerequisites
 *   and never including the current problem.
 */
export function resolveProblemRelations(
  input: ResolveProblemRelationsInput,
): ProblemRelations {
  const maxPrerequisites = Math.max(
    0,
    Math.floor(input.maxPrerequisites ?? DEFAULT_MAX_PREREQUISITES),
  )
  const maxRelated = Math.max(
    0,
    Math.floor(input.maxRelated ?? DEFAULT_MAX_RELATED),
  )

  const bySlug = new Map<string, ProblemRelationRef>()
  for (const problem of input.problems) {
    if (!bySlug.has(problem.slug)) {
      bySlug.set(problem.slug, problem)
    }
  }

  const current = bySlug.get(input.currentSlug)
  if (!current) {
    return { prerequisites: [], related: [] }
  }

  const seriesList = input.seriesList ?? []
  const tracks = input.tracks ?? []

  // Resolve active navigation context (?series= or ?track=) for link preservation
  const requestedSeriesSlug = input.requestedSeriesSlug?.trim() || null
  const requestedTrackSlug = input.requestedTrackSlug?.trim() || null

  let activeSeries: { slug: string; problemSet: Set<string> } | null = null
  if (requestedSeriesSlug) {
    const matched = seriesList.find((s) => s.slug === requestedSeriesSlug)
    if (matched) {
      const problemSet = new Set(getUniqueSeriesProblems(matched))
      if (problemSet.has(current.slug)) {
        activeSeries = { slug: matched.slug, problemSet }
      }
    }
  }

  let activeTrack: { slug: string; problemSet: Set<string> } | null = null
  if (!activeSeries && requestedTrackSlug) {
    const matched = tracks.find((t) => t.slug === requestedTrackSlug)
    if (matched) {
      const problemSet = getTrackProblemSet(matched)
      if (problemSet.has(current.slug)) {
        activeTrack = { slug: matched.slug, problemSet }
      }
    }
  }

  // Index series memberships & locations
  const seriesLocationsBySlug = new Map<string, Array<SeriesLocation>>()
  for (const series of seriesList) {
    series.sections.forEach((section, sectionIndex) => {
      section.problems.forEach((slug, problemIndex) => {
        if (!bySlug.has(slug)) return
        const list = seriesLocationsBySlug.get(slug) ?? []
        list.push({ series, sectionIndex, problemIndex })
        seriesLocationsBySlug.set(slug, list)
      })
    })
  }

  // Index track domain memberships & locations
  const trackLocationsBySlug = new Map<string, Array<TrackDomainLocation>>()
  for (const track of tracks) {
    for (const domain of track.domains) {
      domain.problemSlugs.forEach((slug, problemIndex) => {
        if (!bySlug.has(slug)) return
        const list = trackLocationsBySlug.get(slug) ?? []
        list.push({ track, domain, problemIndex })
        trackLocationsBySlug.set(slug, list)
      })
    }
  }

  const currentSeriesLocations = [
    ...(seriesLocationsBySlug.get(current.slug) ?? []),
  ]
  if (activeSeries) {
    currentSeriesLocations.sort((a, b) => {
      const aActive = a.series.slug === activeSeries.slug ? 0 : 1
      const bActive = b.series.slug === activeSeries.slug ? 0 : 1
      return aActive - bActive
    })
  }

  const currentTrackLocations = [
    ...(trackLocationsBySlug.get(current.slug) ?? []),
  ]
  if (activeTrack) {
    currentTrackLocations.sort((a, b) => {
      const aActive = a.track.slug === activeTrack.slug ? 0 : 1
      const bActive = b.track.slug === activeTrack.slug ? 0 : 1
      return aActive - bActive
    })
  }

  const currentSpecificTags = getSpecificTags(current.tags)

  // ── 1. Prerequisites ────────────────────────────────────────────────────
  const prerequisites: Array<RecommendedProblem> = []
  const prerequisiteSlugs = new Set<string>()

  const addPrerequisite = (
    candidate: ProblemRelationRef | undefined,
    reason: string,
  ): boolean => {
    if (prerequisites.length >= maxPrerequisites) return false
    if (!candidate) return false
    if (prerequisiteSlugs.has(candidate.slug)) return false
    if (!isEligiblePrerequisite(candidate, current)) return false

    prerequisiteSlugs.add(candidate.slug)
    prerequisites.push(
      toRecommendedProblem(
        candidate,
        reason,
        activeSeries,
        activeTrack,
        input.problemStatuses,
      ),
    )
    return true
  }

  // 1a. Curated conceptual progressions (validated for catalog presence & difficulty)
  const curated = CURATED_PREREQUISITES[current.slug]
  if (curated) {
    for (const entry of curated) {
      if (prerequisites.length >= maxPrerequisites) break
      addPrerequisite(bySlug.get(entry.slug), entry.reason)
    }
  }

  // Helper to rank earlier problems within a section or domain
  const rankPrecedingCandidates = (
    orderedSlugs: ReadonlyArray<string>,
    currentIndex: number,
  ): Array<ProblemRelationRef> => {
    const scored: Array<{
      problem: ProblemRelationRef
      score: number
      distance: number
    }> = []
    const seen = new Set<string>()

    for (let idx = currentIndex - 1; idx >= 0; idx -= 1) {
      const slug = orderedSlugs[idx]
      if (!slug || seen.has(slug) || prerequisiteSlugs.has(slug)) continue
      seen.add(slug)

      const candidate = bySlug.get(slug)
      if (!candidate || !isEligiblePrerequisite(candidate, current)) continue

      const distance = currentIndex - idx
      const sharedSpecific = intersectTags(
        currentSpecificTags,
        getSpecificTags(candidate.tags),
      ).length
      const easierBonus =
        DIFFICULTY_RANK[candidate.difficulty] <
        DIFFICULTY_RANK[current.difficulty]
          ? 3
          : 0
      const proximityScore = 10 / distance
      const score = sharedSpecific * 8 + proximityScore + easierBonus

      scored.push({ problem: candidate, score, distance })
    }

    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.distance - b.distance ||
        a.problem.id - b.problem.id ||
        a.problem.slug.localeCompare(b.problem.slug),
    )

    return scored.map((item) => item.problem)
  }

  const addFromSeriesSameSection = () => {
    for (const loc of currentSeriesLocations) {
      if (prerequisites.length >= maxPrerequisites) break
      const section = loc.series.sections[loc.sectionIndex]
      if (!section || loc.problemIndex <= 0) continue

      const ranked = rankPrecedingCandidates(section.problems, loc.problemIndex)
      for (const candidate of ranked) {
        if (prerequisites.length >= maxPrerequisites) break
        addPrerequisite(candidate, `Earlier in ${loc.series.name}`)
      }
    }
  }

  const addFromTrackDomain = () => {
    for (const loc of currentTrackLocations) {
      if (prerequisites.length >= maxPrerequisites) break
      if (loc.problemIndex <= 0) continue

      const ranked = rankPrecedingCandidates(
        loc.domain.problemSlugs,
        loc.problemIndex,
      )
      for (const candidate of ranked) {
        if (prerequisites.length >= maxPrerequisites) break
        // Exam domains bundle multiple distinct topics (e.g. rsync, ssh, curl);
        // require at least one shared specific tag unless the learner is
        // explicitly following this track or the current problem has no specific tags.
        const sharedSpecific = intersectTags(
          currentSpecificTags,
          getSpecificTags(candidate.tags),
        )
        if (
          currentSpecificTags.length > 0 &&
          sharedSpecific.length === 0 &&
          activeTrack?.slug !== loc.track.slug
        ) {
          continue
        }
        addPrerequisite(
          candidate,
          `Earlier in ${loc.track.code} ${loc.domain.name}`,
        )
      }
    }
  }

  const addFromPreviousSeriesSection = () => {
    // Only bridge back to the immediately preceding section when no curated,
    // same-section, or same-domain prerequisite was found (e.g. first problem
    // of a continuation section like "Talking Back" in Shell Basics).
    if (prerequisites.length > 0) return

    for (const loc of currentSeriesLocations) {
      if (prerequisites.length >= maxPrerequisites) break
      if (loc.sectionIndex <= 0) continue

      const prevSection = loc.series.sections[loc.sectionIndex - 1]
      if (!prevSection) continue

      for (let idx = prevSection.problems.length - 1; idx >= 0; idx -= 1) {
        if (prerequisites.length >= maxPrerequisites) break
        const slug = prevSection.problems[idx]
        if (!slug || prerequisiteSlugs.has(slug)) continue

        const candidate = bySlug.get(slug)
        if (!candidate || !isEligiblePrerequisite(candidate, current)) continue

        const sharedSpecific = intersectTags(
          currentSpecificTags,
          getSpecificTags(candidate.tags),
        )
        if (sharedSpecific.length === 0) continue

        addPrerequisite(candidate, `Earlier in ${loc.series.name}`)
      }
    }
  }

  // 1b/1c. Prioritize track domain first when explicitly navigating a track,
  // otherwise prioritize same series section -> same track domain -> previous section.
  if (activeTrack) {
    addFromTrackDomain()
    addFromSeriesSameSection()
    addFromPreviousSeriesSection()
  } else {
    addFromSeriesSameSection()
    addFromTrackDomain()
    addFromPreviousSeriesSection()
  }

  // ── 2. Related Problems ─────────────────────────────────────────────────
  const currentSeriesMap = new Map<string, Set<number>>()
  for (const loc of currentSeriesLocations) {
    const sections = currentSeriesMap.get(loc.series.slug) ?? new Set<number>()
    sections.add(loc.sectionIndex)
    currentSeriesMap.set(loc.series.slug, sections)
  }

  const currentTrackDomainMap = new Map<string, Set<string>>()
  for (const loc of currentTrackLocations) {
    const domains =
      currentTrackDomainMap.get(loc.track.slug) ?? new Set<string>()
    domains.add(loc.domain.slug)
    currentTrackDomainMap.set(loc.track.slug, domains)
  }

  interface ScoredRelated {
    problem: ProblemRelationRef
    score: number
    sharedSpecificTags: Array<string>
    diffDelta: number
    reason: string
  }

  const scoredRelated: Array<ScoredRelated> = []

  for (const candidate of bySlug.values()) {
    if (candidate.slug === current.slug) continue
    if (prerequisiteSlugs.has(candidate.slug)) continue

    const candidateSpecificTags = getSpecificTags(candidate.tags)
    const sharedAllTags = intersectTags(current.tags, candidate.tags)
    const sharedSpecificTags = intersectTags(
      currentSpecificTags,
      candidateSpecificTags,
    )
    const sharedMetaTags = sharedAllTags.filter((tag) => META_TAGS.has(tag))

    // Check shared series / section
    let matchedSeriesSameSection: SeriesDefinition | null = null
    let matchedSeriesOtherSection: SeriesDefinition | null = null
    const candidateSeriesLocations =
      seriesLocationsBySlug.get(candidate.slug) ?? []
    for (const loc of candidateSeriesLocations) {
      const currentSections = currentSeriesMap.get(loc.series.slug)
      if (!currentSections) continue
      if (currentSections.has(loc.sectionIndex)) {
        if (
          !matchedSeriesSameSection ||
          (activeSeries && loc.series.slug === activeSeries.slug)
        ) {
          matchedSeriesSameSection = loc.series
        }
      } else if (
        !matchedSeriesOtherSection ||
        (activeSeries && loc.series.slug === activeSeries.slug)
      ) {
        matchedSeriesOtherSection = loc.series
      }
    }

    // Check shared track / domain
    let matchedTrackSameDomain: {
      track: CertificationTrack
      domain: TrackDomain
    } | null = null
    let matchedTrackOtherDomain: CertificationTrack | null = null
    const candidateTrackLocations =
      trackLocationsBySlug.get(candidate.slug) ?? []
    for (const loc of candidateTrackLocations) {
      const currentDomains = currentTrackDomainMap.get(loc.track.slug)
      if (!currentDomains) continue
      if (currentDomains.has(loc.domain.slug)) {
        if (
          !matchedTrackSameDomain ||
          (activeTrack && loc.track.slug === activeTrack.slug)
        ) {
          matchedTrackSameDomain = { track: loc.track, domain: loc.domain }
        }
      } else if (
        !matchedTrackOtherDomain ||
        (activeTrack && loc.track.slug === activeTrack.slug)
      ) {
        matchedTrackOtherDomain = loc.track
      }
    }

    const hasTopicalOrStructuralMatch =
      sharedAllTags.length > 0 ||
      matchedSeriesSameSection !== null ||
      matchedSeriesOtherSection !== null ||
      matchedTrackSameDomain !== null

    if (!hasTopicalOrStructuralMatch) continue

    let score = 0

    // Tag similarity (weighted canonical tags + Jaccard focus bonus)
    if (sharedSpecificTags.length > 0) {
      const unionSpecific = new Set([
        ...currentSpecificTags,
        ...candidateSpecificTags,
      ]).size
      const jaccard =
        unionSpecific > 0 ? sharedSpecificTags.length / unionSpecific : 0
      score += sharedSpecificTags.length * 24 + Math.round(jaccard * 12)
    }
    if (sharedMetaTags.length > 0) {
      score += sharedMetaTags.length * 6
    }

    // Series & Track domain alignment
    if (matchedSeriesSameSection) {
      score += 18
    } else if (matchedSeriesOtherSection) {
      score += 10
    }

    if (matchedTrackSameDomain) {
      score += 16
    } else if (matchedTrackOtherDomain) {
      score += 4
    }

    // Runtime & grading mode alignment
    if (current.runtime && candidate.runtime === current.runtime) {
      score += 5
    }
    if (
      current.grading_mode &&
      candidate.grading_mode === current.grading_mode
    ) {
      score += 5
    }

    // Nearby difficulty
    const diffDelta = Math.abs(
      DIFFICULTY_RANK[current.difficulty] -
        DIFFICULTY_RANK[candidate.difficulty],
    )
    if (diffDelta === 0) {
      score += 6
    } else if (diffDelta === 1) {
      score += 3
    }

    // Concise, human-readable reason cue.
    // Mask tag-naming cues (`Shared: <tags>`) until the current problem is
    // solved so hidden `#185` tags are never leaked on unsolved problems.
    const revealTagReasons = Boolean(input.isSolved)
    const formatTagReason = (tags: ReadonlyArray<string>): string =>
      revealTagReasons ? `Shared: ${tags.join(", ")}` : "Similar topic"

    let reason: string
    const bothAreMetaTrackLabs = sharedMetaTags.length > 0
    if (
      activeTrack &&
      matchedTrackSameDomain &&
      matchedTrackSameDomain.track.slug === activeTrack.slug
    ) {
      reason = `Same ${matchedTrackSameDomain.track.code} domain`
    } else if (sharedSpecificTags.length >= 2) {
      reason = formatTagReason(sharedSpecificTags.slice(0, 2))
    } else if (
      matchedTrackSameDomain &&
      (bothAreMetaTrackLabs ||
        (!matchedSeriesSameSection && !matchedSeriesOtherSection))
    ) {
      reason = `Same ${matchedTrackSameDomain.track.code} domain`
    } else if (matchedSeriesSameSection) {
      reason = `More in ${matchedSeriesSameSection.name}`
    } else if (matchedSeriesOtherSection) {
      reason = `More in ${matchedSeriesOtherSection.name}`
    } else if (matchedTrackSameDomain) {
      reason = `Same ${matchedTrackSameDomain.track.code} domain`
    } else if (sharedSpecificTags.length === 1) {
      reason = formatTagReason([sharedSpecificTags[0]!])
    } else {
      reason = formatTagReason([sharedMetaTags[0]!])
    }

    scoredRelated.push({
      problem: candidate,
      score,
      sharedSpecificTags,
      diffDelta,
      reason,
    })
  }

  scoredRelated.sort(
    (a, b) =>
      b.score - a.score ||
      b.sharedSpecificTags.length - a.sharedSpecificTags.length ||
      a.diffDelta - b.diffDelta ||
      a.problem.id - b.problem.id ||
      a.problem.slug.localeCompare(b.problem.slug),
  )

  const related = scoredRelated
    .slice(0, maxRelated)
    .map((entry) =>
      toRecommendedProblem(
        entry.problem,
        entry.reason,
        activeSeries,
        activeTrack,
        input.problemStatuses,
      ),
    )

  return { prerequisites, related }
}
