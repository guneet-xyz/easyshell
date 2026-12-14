import { buildQuickJumpCatalog, type QuickJumpItem } from "@/lib/quick-jump"
import { getUniqueSeriesProblems } from "@/lib/series"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getAllSeries } from "@/lib/server/series"
import { getWikiPages } from "@/lib/server/wiki"
import { getAllTracks } from "@/lib/tracks"

/**
 * Builds the static Quick Jump index from in-memory problem, series, track,
 * and study guide catalogs (no database calls). Editorial wiki pages are
 * intentionally omitted so users don't accidentally jump into spoilers.
 */
export async function getQuickJumpCatalog(): Promise<Array<QuickJumpItem>> {
  const [problemSlugs, allSeries, wikiPages] = await Promise.all([
    getProblems(),
    getAllSeries(),
    getWikiPages(),
  ])

  const tracks = getAllTracks()

  const rawProblems = await Promise.all(
    problemSlugs.map((slug) => getPublicProblemInfo(slug)),
  )

  const seriesNamesBySlug = new Map<string, Array<string>>()
  const seriesSlugsBySlug = new Map<string, Array<string>>()

  const seriesSummaries = allSeries.map((s) => {
    const uniqueSlugs = getUniqueSeriesProblems(s)
    for (const slug of uniqueSlugs) {
      const names = seriesNamesBySlug.get(slug) ?? []
      names.push(s.name)
      seriesNamesBySlug.set(slug, names)

      const slugs = seriesSlugsBySlug.get(slug) ?? []
      slugs.push(s.slug)
      seriesSlugsBySlug.set(slug, slugs)
    }
    return {
      slug: s.slug,
      name: s.name,
      description: s.description,
      problemCount: uniqueSlugs.length,
    }
  })

  const trackSlugsBySlug = new Map<string, Array<string>>()
  const trackSummaries = tracks.map((t) => {
    const uniqueTrackSlugs = new Set(t.domains.flatMap((d) => d.problemSlugs))
    for (const slug of uniqueTrackSlugs) {
      const list = trackSlugsBySlug.get(slug) ?? []
      list.push(t.slug)
      trackSlugsBySlug.set(slug, list)
    }
    return {
      slug: t.slug,
      code: t.code,
      title: t.title,
      shortTitle: t.shortTitle,
      domainNames: t.domains.map((d) => d.name),
    }
  })

  const studyGuides = wikiPages
    .filter((page) => page.type === "guide")
    .map((page) => ({
      slug: page.slug,
      title: page.title,
    }))

  return buildQuickJumpCatalog({
    problems: rawProblems.map((info) => ({
      id: info.id,
      slug: info.slug,
      title: info.title,
      difficulty: info.difficulty,
      tags: info.tags,
      seriesNames: seriesNamesBySlug.get(info.slug) ?? [],
      seriesSlugs: seriesSlugsBySlug.get(info.slug) ?? [],
      trackSlugs: trackSlugsBySlug.get(info.slug) ?? [],
    })),
    series: seriesSummaries,
    tracks: trackSummaries,
    guides: studyGuides,
  })
}
