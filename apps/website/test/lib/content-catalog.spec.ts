import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  selectDailyChallenge,
  shiftUtcDate,
} from "@/lib/server/daily-challenge"

import { SeriesList } from "../../../../packages/problems/data/series"
import { wiki_pages } from "../../../../packages/problems/data/wiki"

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..")
const PROBLEMS_DIR = path.join(REPO_ROOT, "packages/problems/data/problems")
const WIKI_PAGES_DIR = path.join(REPO_ROOT, "packages/problems/data/wiki/pages")

function getDiskProblemSlugs(): string[] {
  return fs
    .readdirSync(PROBLEMS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

function isRetiredOnDisk(slug: string): boolean {
  const configPath = path.join(PROBLEMS_DIR, slug, "config.ts")
  const source = fs.readFileSync(configPath, "utf8")
  return /\bretired:\s*true\b/.test(source)
}

describe("content catalog completeness", () => {
  const allDiskSlugs = getDiskProblemSlugs()
  const retiredSlugs = allDiskSlugs.filter(isRetiredOnDisk)
  const activeProblemSlugs = allDiskSlugs.filter(
    (slug) => !isRetiredOnDisk(slug),
  )

  it("tracks 155 active problems and 24 soft-retired problems on disk", () => {
    expect(allDiskSlugs.length).toBeGreaterThanOrEqual(179)
    expect(retiredSlugs.length).toBe(24)
    expect(activeProblemSlugs.length).toBeGreaterThanOrEqual(155)
  })

  it("organizes all active problems into 19 topic-only series with zero duplicates, zero orphans, and zero retired slugs", () => {
    expect(SeriesList.length).toBe(19)

    const knownActiveSlugs = new Set(activeProblemSlugs)
    const retiredSlugSet = new Set(retiredSlugs)
    const assignedSlugs = new Set<string>()
    const duplicateAssignments: string[] = []
    const unknownReferences: string[] = []
    const retiredReferences: string[] = []

    for (const series of SeriesList) {
      expect(series.slug).not.toMatch(/^(lfcs|ckad)-labs$/)

      for (const section of series.sections) {
        for (const slug of section.problems) {
          if (retiredSlugSet.has(slug)) {
            retiredReferences.push(`${series.slug}/${section.title}:${slug}`)
          } else if (!knownActiveSlugs.has(slug)) {
            unknownReferences.push(`${series.slug}/${section.title}:${slug}`)
          }

          if (assignedSlugs.has(slug)) {
            duplicateAssignments.push(`${series.slug}/${section.title}:${slug}`)
          }
          assignedSlugs.add(slug)
        }
      }
    }

    const orphaned = activeProblemSlugs.filter(
      (slug) => !assignedSlugs.has(slug),
    )

    expect(retiredReferences).toEqual([])
    expect(unknownReferences).toEqual([])
    expect(duplicateAssignments).toEqual([])
    expect(orphaned).toEqual([])
    expect(assignedSlugs.size).toBe(activeProblemSlugs.length)
  })

  it("registers a non-empty wiki editorial MDX page for every problem on disk", () => {
    const knownSlugs = new Set(allDiskSlugs)
    const registeredEditorials = wiki_pages.filter(
      (page) => page.type === "editorial",
    )
    const registeredSlugs = new Set(registeredEditorials.map((p) => p.slug))

    // No duplicate slugs registered in wiki_pages
    expect(registeredSlugs.size).toBe(registeredEditorials.length)

    // Every registered editorial matches a real problem
    const unknownEditorials = [...registeredSlugs].filter(
      (slug) => !knownSlugs.has(slug),
    )
    expect(unknownEditorials).toEqual([])

    // Every active problem has a registered editorial and non-empty .mdx file on disk
    const missingFromIndex = activeProblemSlugs.filter(
      (slug) => !registeredSlugs.has(slug),
    )
    expect(missingFromIndex).toEqual([])

    const missingFiles: string[] = []
    const emptyFiles: string[] = []
    for (const slug of activeProblemSlugs) {
      const mdxPath = path.join(WIKI_PAGES_DIR, `${slug}.mdx`)
      if (!fs.existsSync(mdxPath)) {
        missingFiles.push(slug)
        continue
      }
      const content = fs.readFileSync(mdxPath, "utf8").trim()
      if (content.length < 100) {
        emptyFiles.push(slug)
      }
    }

    expect(missingFiles).toEqual([])
    expect(emptyFiles).toEqual([])
  })

  it("registers non-empty MDX files for every non-editorial study guide page with unique slugs and no retired problem links", () => {
    const allSlugs = new Set(wiki_pages.map((p) => p.slug))
    expect(allSlugs.size).toBe(wiki_pages.length)

    const guides = wiki_pages.filter((page) => page.type === "guide")
    expect(guides.length).toBeGreaterThanOrEqual(5)

    const retiredSet = new Set(retiredSlugs)
    const missingFiles: string[] = []
    const emptyFiles: string[] = []
    const retiredLinks: string[] = []

    for (const guide of guides) {
      const mdxPath = path.join(WIKI_PAGES_DIR, `${guide.slug}.mdx`)
      if (!fs.existsSync(mdxPath)) {
        missingFiles.push(guide.slug)
        continue
      }
      const content = fs.readFileSync(mdxPath, "utf8").trim()
      if (content.length < 200) {
        emptyFiles.push(guide.slug)
      }
      for (const match of content.matchAll(/\/problems\/([a-z0-9-]+)/g)) {
        const linkedSlug = match[1]!
        if (retiredSet.has(linkedSlug)) {
          retiredLinks.push(`${guide.slug}:${linkedSlug}`)
        }
      }
    }

    expect(missingFiles).toEqual([])
    expect(emptyFiles).toEqual([])
    expect(retiredLinks).toEqual([])
  })

  it("cycles Daily Challenge strictly across active problems with no repeats in a full catalog window", () => {
    const catalog = activeProblemSlugs.map((slug, idx) => ({
      id: idx + 1,
      slug,
    }))
    const retiredSet = new Set(retiredSlugs)
    const start = "2026-01-01"
    const seen = new Set<string>()

    for (let day = 0; day < catalog.length; day++) {
      const dateStr = shiftUtcDate(start, day)
      const picked = selectDailyChallenge(catalog, dateStr)
      expect(retiredSet.has(picked.slug)).toBe(false)
      expect(seen.has(picked.slug)).toBe(false)
      seen.add(picked.slug)
    }

    expect(seen.size).toBe(catalog.length)
  })
})
