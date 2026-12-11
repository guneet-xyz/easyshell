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

describe("content catalog completeness", () => {
  const problemSlugs = getDiskProblemSlugs()

  it("contains at least 113 problems on disk", () => {
    expect(problemSlugs.length).toBeGreaterThanOrEqual(113)
  })

  it("assigns every problem to at least one series and references no unknown slugs", () => {
    const knownSlugs = new Set(problemSlugs)
    const assignedSlugs = new Set<string>()
    const unknownReferences: string[] = []

    for (const series of SeriesList) {
      for (const section of series.sections) {
        for (const slug of section.problems) {
          if (!knownSlugs.has(slug)) {
            unknownReferences.push(`${series.slug}/${section.title}:${slug}`)
          }
          assignedSlugs.add(slug)
        }
      }
    }

    const orphaned = problemSlugs.filter((slug) => !assignedSlugs.has(slug))

    expect(unknownReferences).toEqual([])
    expect(orphaned).toEqual([])
    expect(assignedSlugs.size).toBe(problemSlugs.length)
  })

  it("registers a non-empty wiki editorial MDX page for every problem", () => {
    const knownSlugs = new Set(problemSlugs)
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

    // Every problem has a registered editorial and non-empty .mdx file on disk
    const missingFromIndex = problemSlugs.filter(
      (slug) => !registeredSlugs.has(slug),
    )
    expect(missingFromIndex).toEqual([])

    const missingFiles: string[] = []
    const emptyFiles: string[] = []
    for (const slug of problemSlugs) {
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

  it("registers non-empty MDX files for every non-editorial study guide page with unique slugs", () => {
    const allSlugs = new Set(wiki_pages.map((p) => p.slug))
    expect(allSlugs.size).toBe(wiki_pages.length)

    const guides = wiki_pages.filter((page) => page.type === "guide")
    expect(guides.length).toBeGreaterThanOrEqual(5)

    const missingFiles: string[] = []
    const emptyFiles: string[] = []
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
    }

    expect(missingFiles).toEqual([])
    expect(emptyFiles).toEqual([])
  })

  it("cycles Daily Challenge across all disk problems with no repeats in a full catalog window", () => {
    const catalog = problemSlugs.map((slug, idx) => ({ id: idx + 1, slug }))
    const start = "2026-01-01"
    const seen = new Set<string>()

    for (let day = 0; day < catalog.length; day++) {
      const dateStr = shiftUtcDate(start, day)
      const picked = selectDailyChallenge(catalog, dateStr)
      expect(seen.has(picked.slug)).toBe(false)
      seen.add(picked.slug)
    }

    expect(seen.size).toBe(catalog.length)
  })
})
