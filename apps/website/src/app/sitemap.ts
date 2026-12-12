import type { MetadataRoute } from "next"

import { absoluteUrl } from "@/lib/seo"
import { getProblems } from "@/lib/server/problems"
import { getAllSeries } from "@/lib/server/series"
import { getWikiPages } from "@/lib/server/wiki"
import { getAllTracks } from "@/lib/tracks"

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [problems, series, wikiPages] = await Promise.all([
    getProblems(),
    getAllSeries(),
    getWikiPages(),
  ])
  const tracks = getAllTracks()

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: absoluteUrl("/"),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: absoluteUrl("/browse"),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/series"),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/tracks"),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/exams"),
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/wiki"),
      changeFrequency: "weekly",
      priority: 0.7,
    },
  ]

  const trackRoutes: MetadataRoute.Sitemap = tracks.map((track) => ({
    url: absoluteUrl(`/tracks/${track.slug}`),
    changeFrequency: "weekly",
    priority: 0.85,
  }))

  const seriesRoutes: MetadataRoute.Sitemap = series.map((item) => ({
    url: absoluteUrl(`/series/${item.slug}`),
    changeFrequency: "weekly",
    priority: 0.8,
  }))

  const problemRoutes: MetadataRoute.Sitemap = [...problems]
    .sort()
    .map((slug) => ({
      url: absoluteUrl(`/problems/${slug}`),
      changeFrequency: "monthly",
      priority: 0.7,
    }))

  const wikiRoutes: MetadataRoute.Sitemap = wikiPages.map((page) => ({
    url: absoluteUrl(`/wiki/${page.slug}`),
    lastModified: page.lastEdited,
    changeFrequency: "monthly",
    priority: 0.6,
  }))

  return [
    ...staticRoutes,
    ...trackRoutes,
    ...seriesRoutes,
    ...problemRoutes,
    ...wikiRoutes,
  ]
}
