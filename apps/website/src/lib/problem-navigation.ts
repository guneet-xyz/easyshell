import {
  getUniqueSeriesProblems,
  type ProblemSolveStatus,
  type SeriesDefinition,
} from "@/lib/series"
import type { CertificationTrack } from "@/lib/tracks"

export const DRAWER_SEARCH_THRESHOLD = 15

export type ProblemDrawerStatusFilter = "all" | "unsolved" | "solved"

export interface ProblemNavRef {
  id: number
  slug: string
  title: string
  difficulty: "easy" | "medium" | "hard"
}

export interface ProblemNavLink extends ProblemNavRef {
  href: string
}

export interface ProblemNavContext {
  kind: "series" | "track" | "catalog"
  label: string
  href: string
  position: number
  total: number
  previous: ProblemNavLink | null
  next: ProblemNavLink | null
}

export interface ProblemDrawerItem extends ProblemNavLink {
  status: ProblemSolveStatus | null
  firstTry?: boolean
}

export interface ProblemDrawerGroup {
  id: string
  title: string
  /** Optional exam weight percentage for certification track domains (e.g. 20). */
  weight?: number
  items: Array<ProblemDrawerItem>
}

export interface ProblemNavDrawerData {
  kind: "series" | "track" | "catalog"
  label: string
  overviewHref: string
  overviewLabel: string
  currentSlug: string
  currentProblemId: number
  /** Unique problem IDs present in this navigation context. */
  problemIds: Array<number>
  groups: Array<ProblemDrawerGroup>
  total: number
}

export interface ProblemDrawerProgressSummary {
  total: number
  solved: number
  attempted: number
  unsolved: number
  percentage: number
}

export interface ResolveProblemNavigationInput {
  currentSlug: string
  problems: ReadonlyArray<ProblemNavRef>
  seriesList?: ReadonlyArray<SeriesDefinition>
  tracks?: ReadonlyArray<CertificationTrack>
  requestedSeriesSlug?: string | null
  requestedTrackSlug?: string | null
}

export interface BuildProblemNavDrawerInput extends ResolveProblemNavigationInput {
  statusByProblemId?: Readonly<Record<number, ProblemSolveStatus>> | null
  firstTryProblemIds?: ReadonlySet<number> | ReadonlyArray<number> | null
}

export function extractSingleSearchParam(
  value: string | ReadonlyArray<string> | undefined,
): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (Array.isArray(value)) {
    const first = value[0]
    if (typeof first === "string") {
      const trimmed = first.trim()
      return trimmed.length > 0 ? trimmed : null
    }
  }
  return null
}

export function buildProblemHref(
  slug: string,
  context?: { series?: string | null; track?: string | null } | null,
): string {
  const base = `/problems/${slug}`
  if (!context) return base

  const params = new URLSearchParams()
  if (context.series) {
    params.set("series", context.series)
  } else if (context.track) {
    params.set("track", context.track)
  }

  const query = params.toString()
  return query.length > 0 ? `${base}?${query}` : base
}

function buildNavContextFromOrderedList(
  ordered: ReadonlyArray<ProblemNavRef>,
  currentSlug: string,
  meta: {
    kind: "series" | "track" | "catalog"
    label: string
    href: string
    linkContext?: { series?: string | null; track?: string | null }
  },
): ProblemNavContext | null {
  const index = ordered.findIndex((p) => p.slug === currentSlug)
  if (index === -1) return null

  const prevProblem = index > 0 ? ordered[index - 1]! : null
  const nextProblem = index < ordered.length - 1 ? ordered[index + 1]! : null

  return {
    kind: meta.kind,
    label: meta.label,
    href: meta.href,
    position: index + 1,
    total: ordered.length,
    previous: prevProblem
      ? {
          ...prevProblem,
          href: buildProblemHref(prevProblem.slug, meta.linkContext),
        }
      : null,
    next: nextProblem
      ? {
          ...nextProblem,
          href: buildProblemHref(nextProblem.slug, meta.linkContext),
        }
      : null,
  }
}

/**
 * Resolves Previous / Next problem links and breadcrumb context for `/problems/[problemSlug]`.
 *
 * Precedence:
 * 1. Requested `series` (if valid and contains `currentSlug`)
 * 2. Requested `track` (if valid and contains `currentSlug`)
 * 3. Canonical catalog order sorted by problem ID ascending
 *
 * Returns `null` only if `currentSlug` is not present in `problems`.
 */
export function resolveProblemNavigation(
  input: ResolveProblemNavigationInput,
): ProblemNavContext | null {
  const canonical = [...input.problems].sort(
    (a, b) => a.id - b.id || a.slug.localeCompare(b.slug),
  )

  const bySlug = new Map<string, ProblemNavRef>()
  for (const problem of canonical) {
    if (!bySlug.has(problem.slug)) {
      bySlug.set(problem.slug, problem)
    }
  }

  if (!bySlug.has(input.currentSlug)) {
    return null
  }

  const seriesSlug = input.requestedSeriesSlug?.trim() || null
  if (seriesSlug && input.seriesList) {
    const matchedSeries = input.seriesList.find((s) => s.slug === seriesSlug)
    if (matchedSeries) {
      const ordered = getUniqueSeriesProblems(matchedSeries)
        .map((slug) => bySlug.get(slug))
        .filter((p): p is ProblemNavRef => p !== undefined)

      const resolved = buildNavContextFromOrderedList(
        ordered,
        input.currentSlug,
        {
          kind: "series",
          label: matchedSeries.name,
          href: `/series/${matchedSeries.slug}`,
          linkContext: { series: matchedSeries.slug },
        },
      )
      if (resolved) return resolved
    }
  }

  const trackSlug = input.requestedTrackSlug?.trim() || null
  if (trackSlug && input.tracks) {
    const matchedTrack = input.tracks.find((t) => t.slug === trackSlug)
    if (matchedTrack) {
      const seen = new Set<string>()
      const ordered: Array<ProblemNavRef> = []
      for (const domain of matchedTrack.domains) {
        for (const slug of domain.problemSlugs) {
          if (seen.has(slug)) continue
          const problem = bySlug.get(slug)
          if (!problem) continue
          seen.add(slug)
          ordered.push(problem)
        }
      }

      const resolved = buildNavContextFromOrderedList(
        ordered,
        input.currentSlug,
        {
          kind: "track",
          label: `${matchedTrack.code} Track`,
          href: `/tracks/${matchedTrack.slug}`,
          linkContext: { track: matchedTrack.slug },
        },
      )
      if (resolved) return resolved
    }
  }

  return buildNavContextFromOrderedList(canonical, input.currentSlug, {
    kind: "catalog",
    label: "All Problems",
    href: "/browse",
  })
}

function mergeSolveStatus(
  base: ProblemSolveStatus | null | undefined,
  override: ProblemSolveStatus | null | undefined,
): ProblemSolveStatus | null {
  if (base === "solved" || override === "solved") return "solved"
  if (base === "attempted" || override === "attempted") return "attempted"
  return null
}

function toFirstTrySet(
  firstTryProblemIds?: ReadonlySet<number> | ReadonlyArray<number> | null,
): ReadonlySet<number> | null {
  if (!firstTryProblemIds) return null
  if (Array.isArray(firstTryProblemIds)) {
    return firstTryProblemIds.length > 0 ? new Set(firstTryProblemIds) : null
  }
  const set = firstTryProblemIds as ReadonlySet<number>
  return set.size > 0 ? set : null
}

function toDrawerItem(
  problem: ProblemNavRef,
  linkContext: { series?: string | null; track?: string | null } | undefined,
  statusByProblemId?: Readonly<Record<number, ProblemSolveStatus>> | null,
  firstTrySet?: ReadonlySet<number> | null,
): ProblemDrawerItem {
  const status = statusByProblemId?.[problem.id] ?? null
  const firstTry = status === "solved" && Boolean(firstTrySet?.has(problem.id))
  return {
    ...problem,
    href: buildProblemHref(problem.slug, linkContext),
    status,
    ...(firstTry ? { firstTry: true } : {}),
  }
}

/**
 * Builds the structured problem list for the interactive `ProblemNavBar` drawer.
 * Follows the exact same context precedence as `resolveProblemNavigation`:
 * 1. Series (grouped by series sections in `/series/[slug]` order)
 * 2. Track (grouped by official exam domains with weights in `/tracks/[slug]` order)
 * 3. All Problems (flat list ordered strictly by problem `#number` ascending)
 */
export function buildProblemNavDrawer(
  input: BuildProblemNavDrawerInput,
): ProblemNavDrawerData | null {
  const canonical = [...input.problems].sort(
    (a, b) => a.id - b.id || a.slug.localeCompare(b.slug),
  )

  const bySlug = new Map<string, ProblemNavRef>()
  for (const problem of canonical) {
    if (!bySlug.has(problem.slug)) {
      bySlug.set(problem.slug, problem)
    }
  }

  const currentProblem = bySlug.get(input.currentSlug)
  if (!currentProblem) {
    return null
  }

  const firstTrySet = toFirstTrySet(input.firstTryProblemIds)

  const seriesSlug = input.requestedSeriesSlug?.trim() || null
  if (seriesSlug && input.seriesList) {
    const matchedSeries = input.seriesList.find((s) => s.slug === seriesSlug)
    if (matchedSeries) {
      const uniqueSlugs = getUniqueSeriesProblems(matchedSeries).filter(
        (slug) => bySlug.has(slug),
      )
      if (uniqueSlugs.includes(input.currentSlug)) {
        const linkContext = { series: matchedSeries.slug }
        const groups: Array<ProblemDrawerGroup> = []
        matchedSeries.sections.forEach((section, index) => {
          const seenInSection = new Set<string>()
          const items: Array<ProblemDrawerItem> = []
          for (const slug of section.problems) {
            if (seenInSection.has(slug)) continue
            const problem = bySlug.get(slug)
            if (!problem) continue
            seenInSection.add(slug)
            items.push(
              toDrawerItem(
                problem,
                linkContext,
                input.statusByProblemId,
                firstTrySet,
              ),
            )
          }
          if (items.length > 0) {
            groups.push({
              id: `section-${index}`,
              title: section.title,
              items,
            })
          }
        })

        const problemIds = uniqueSlugs.map((slug) => bySlug.get(slug)!.id)

        return {
          kind: "series",
          label: matchedSeries.name,
          overviewHref: `/series/${matchedSeries.slug}`,
          overviewLabel: "View series overview",
          currentSlug: currentProblem.slug,
          currentProblemId: currentProblem.id,
          problemIds,
          groups,
          total: problemIds.length,
        }
      }
    }
  }

  const trackSlug = input.requestedTrackSlug?.trim() || null
  if (trackSlug && input.tracks) {
    const matchedTrack = input.tracks.find((t) => t.slug === trackSlug)
    if (matchedTrack) {
      const uniqueSlugs: Array<string> = []
      const seenOverall = new Set<string>()
      const linkContext = { track: matchedTrack.slug }
      const groups: Array<ProblemDrawerGroup> = []

      for (const domain of matchedTrack.domains) {
        const seenInDomain = new Set<string>()
        const items: Array<ProblemDrawerItem> = []
        for (const slug of domain.problemSlugs) {
          if (seenInDomain.has(slug)) continue
          const problem = bySlug.get(slug)
          if (!problem) continue
          seenInDomain.add(slug)
          items.push(
            toDrawerItem(
              problem,
              linkContext,
              input.statusByProblemId,
              firstTrySet,
            ),
          )
          if (!seenOverall.has(slug)) {
            seenOverall.add(slug)
            uniqueSlugs.push(slug)
          }
        }
        if (items.length > 0) {
          groups.push({
            id: `domain-${domain.slug}`,
            title: domain.name,
            weight: domain.weight,
            items,
          })
        }
      }

      if (seenOverall.has(input.currentSlug)) {
        const problemIds = uniqueSlugs.map((slug) => bySlug.get(slug)!.id)
        return {
          kind: "track",
          label: `${matchedTrack.code} Track`,
          overviewHref: `/tracks/${matchedTrack.slug}`,
          overviewLabel: "View track overview",
          currentSlug: currentProblem.slug,
          currentProblemId: currentProblem.id,
          problemIds,
          groups,
          total: problemIds.length,
        }
      }
    }
  }

  const items = canonical.map((problem) =>
    toDrawerItem(problem, undefined, input.statusByProblemId, firstTrySet),
  )

  return {
    kind: "catalog",
    label: "All Problems",
    overviewHref: "/browse",
    overviewLabel: "Open full catalog",
    currentSlug: currentProblem.slug,
    currentProblemId: currentProblem.id,
    problemIds: canonical.map((p) => p.id),
    groups: [
      {
        id: "all-problems",
        title: "All Problems",
        items,
      },
    ],
    total: canonical.length,
  }
}

export function applyDrawerStatusesById(
  drawer: ProblemNavDrawerData,
  statusByProblemId?: Readonly<Record<number, ProblemSolveStatus>> | null,
  firstTryProblemIds?: ReadonlySet<number> | ReadonlyArray<number> | null,
): ProblemNavDrawerData {
  const firstTrySet = toFirstTrySet(firstTryProblemIds)
  const hasStatuses = Boolean(
    statusByProblemId && Object.keys(statusByProblemId).length > 0,
  )
  if (!hasStatuses && !firstTrySet) {
    return drawer
  }

  return {
    ...drawer,
    groups: drawer.groups.map((group) => ({
      ...group,
      items: group.items.map((item) => {
        const status = mergeSolveStatus(
          item.status,
          statusByProblemId?.[item.id],
        )
        const firstTry =
          status === "solved" &&
          (Boolean(item.firstTry) || Boolean(firstTrySet?.has(item.id)))
        return {
          ...item,
          status,
          ...(firstTry ? { firstTry: true } : {}),
        }
      }),
    })),
  }
}

export function applyDrawerStatusesBySlug(
  drawer: ProblemNavDrawerData,
  statusBySlug?: Readonly<Record<string, ProblemSolveStatus>> | null,
  firstTryBySlug?: Readonly<Record<string, boolean>> | null,
): ProblemNavDrawerData {
  const hasStatuses = Boolean(
    statusBySlug && Object.keys(statusBySlug).length > 0,
  )
  const hasFirstTry = Boolean(
    firstTryBySlug && Object.keys(firstTryBySlug).length > 0,
  )
  if (!hasStatuses && !hasFirstTry) {
    return drawer
  }

  let anyChanged = false
  const nextGroups = drawer.groups.map((group) => {
    let groupChanged = false
    const nextItems = group.items.map((item) => {
      const merged = mergeSolveStatus(item.status, statusBySlug?.[item.slug])
      const nextFirstTry =
        merged === "solved" &&
        (Boolean(item.firstTry) || Boolean(firstTryBySlug?.[item.slug]))
      if (merged !== item.status || nextFirstTry !== Boolean(item.firstTry)) {
        groupChanged = true
        anyChanged = true
        return {
          ...item,
          status: merged,
          ...(nextFirstTry ? { firstTry: true } : {}),
        }
      }
      return item
    })
    return groupChanged ? { ...group, items: nextItems } : group
  })

  return anyChanged ? { ...drawer, groups: nextGroups } : drawer
}

export function summarizeDrawerProgress(
  drawer: Pick<ProblemNavDrawerData, "groups">,
): ProblemDrawerProgressSummary {
  const statusBySlug = new Map<string, ProblemSolveStatus | null>()
  for (const group of drawer.groups) {
    for (const item of group.items) {
      const existing = statusBySlug.get(item.slug)
      statusBySlug.set(item.slug, mergeSolveStatus(existing, item.status))
    }
  }

  let solved = 0
  let attempted = 0
  for (const status of statusBySlug.values()) {
    if (status === "solved") solved += 1
    else if (status === "attempted") attempted += 1
  }

  const total = statusBySlug.size
  const unsolved = Math.max(0, total - solved)
  const percentage = total === 0 ? 0 : Math.round((solved / total) * 100)

  return {
    total,
    solved,
    attempted,
    unsolved,
    percentage,
  }
}

export function summarizeDrawerGroupProgress(
  group: Pick<ProblemDrawerGroup, "items">,
): { solved: number; total: number } {
  let solved = 0
  for (const item of group.items) {
    if (item.status === "solved") solved += 1
  }
  return { solved, total: group.items.length }
}

export function shouldShowDrawerSearch(total: number): boolean {
  return total > DRAWER_SEARCH_THRESHOLD
}

export function filterDrawerGroups(
  groups: ReadonlyArray<ProblemDrawerGroup>,
  options: {
    status: ProblemDrawerStatusFilter
    search?: string
  },
): Array<ProblemDrawerGroup> {
  const rawQuery = (options.search ?? "").trim().toLowerCase()
  const hashNumericQuery =
    rawQuery.startsWith("#") && /^#\d+$/.test(rawQuery)
      ? rawQuery.slice(1)
      : null

  const filteredGroups: Array<ProblemDrawerGroup> = []

  for (const group of groups) {
    const matchingItems = group.items.filter((item) => {
      if (options.status === "solved" && item.status !== "solved") {
        return false
      }
      if (options.status === "unsolved" && item.status === "solved") {
        return false
      }

      if (rawQuery.length > 0) {
        const idStr = String(item.id)
        if (hashNumericQuery !== null) {
          if (!idStr.startsWith(hashNumericQuery)) {
            return false
          }
        } else {
          const matchesId = idStr === rawQuery || `#${idStr}` === rawQuery
          const matchesTitle = item.title.toLowerCase().includes(rawQuery)
          const matchesSlug = item.slug.toLowerCase().includes(rawQuery)
          const matchesIdPartial =
            /^\d+$/.test(rawQuery) && idStr.includes(rawQuery)
          if (
            !matchesId &&
            !matchesIdPartial &&
            !matchesTitle &&
            !matchesSlug
          ) {
            return false
          }
        }
      }

      return true
    })

    if (matchingItems.length > 0) {
      filteredGroups.push({
        ...group,
        items: matchingItems,
      })
    }
  }

  return filteredGroups
}

/**
 * Builds an in-workspace URL (for tabs, testcases, or submissions) while
 * preserving active `?series=` or `?track=` navigation context.
 */
export function buildWorkspaceHref(
  pathname: string,
  currentSearchParams:
    | Pick<URLSearchParams, "get">
    | Readonly<Record<string, string | undefined>>
    | null
    | undefined,
  updates: Readonly<Record<string, string | number | null | undefined>>,
): string {
  const params = new URLSearchParams()

  const readParam = (key: string): string | null => {
    if (!currentSearchParams) return null
    if (typeof (currentSearchParams as URLSearchParams).get === "function") {
      return (currentSearchParams as URLSearchParams).get(key)
    }
    const val = (
      currentSearchParams as Readonly<Record<string, string | undefined>>
    )[key]
    return typeof val === "string" ? val : null
  }

  const series = readParam("series")?.trim()
  const track = readParam("track")?.trim()
  if (series) {
    params.set("series", series)
  } else if (track) {
    params.set("track", track)
  }

  for (const [key, value] of Object.entries(updates)) {
    if (value === null || value === undefined || String(value).length === 0) {
      params.delete(key)
    } else {
      params.set(key, String(value))
    }
  }

  const query = params.toString()
  return query.length > 0 ? `${pathname}?${query}` : pathname
}
