import { getUniqueSeriesProblems, type SeriesDefinition } from "@/lib/series"
import type { CertificationTrack } from "@/lib/tracks"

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

export interface ResolveProblemNavigationInput {
  currentSlug: string
  problems: ReadonlyArray<ProblemNavRef>
  seriesList?: ReadonlyArray<SeriesDefinition>
  tracks?: ReadonlyArray<CertificationTrack>
  requestedSeriesSlug?: string | null
  requestedTrackSlug?: string | null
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
