import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  MAX_PROBLEM_TAGS,
  MIN_PROBLEM_TAGS,
  PROBLEM_TAGS,
  ProblemConfigSchema,
  ProblemInfoSchema,
  ProblemTagSchema,
  ProblemTagsSchema,
} from "@easyshell/problems/schema"

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..")
const PROBLEMS_DIR = path.join(REPO_ROOT, "packages/problems/data/problems")

describe("canonical problem tag taxonomy & schema validation", () => {
  const baseProblem = {
    id: 999,
    slug: "sample-tag-check",
    title: "Sample Tag Check",
    description: "Verify problem tag constraints.",
    difficulty: "easy" as const,
    testcases: [{ id: 1, public: true }],
  }

  it("defines a curated canonical set of 15–25 unique lowercase kebab-case tags", () => {
    expect(PROBLEM_TAGS.length).toBeGreaterThanOrEqual(15)
    expect(PROBLEM_TAGS.length).toBeLessThanOrEqual(25)
    expect(new Set(PROBLEM_TAGS).size).toBe(PROBLEM_TAGS.length)

    for (const tag of PROBLEM_TAGS) {
      expect(tag).toMatch(/^[a-z]+(?:-[a-z]+)*$/)
      expect(ProblemTagSchema.parse(tag)).toBe(tag)
    }
  })

  it("accepts 1 to 4 unique canonical tags on ProblemConfigSchema and ProblemInfoSchema", () => {
    const oneTag = ProblemConfigSchema.parse({
      ...baseProblem,
      tags: ["shell-basics"],
    })
    expect(oneTag.tags).toEqual(["shell-basics"])

    const fourTags = ProblemConfigSchema.parse({
      ...baseProblem,
      tags: ["lfcs", "networking", "security", "services"],
    })
    expect(fourTags.tags).toHaveLength(MAX_PROBLEM_TAGS)

    const info = ProblemInfoSchema.parse(fourTags)
    expect(info.tags).toEqual(["lfcs", "networking", "security", "services"])
  })

  it("rejects empty, missing, duplicate, excessive, or non-canonical tags", () => {
    // Missing tags
    expect(ProblemConfigSchema.safeParse(baseProblem).success).toBe(false)
    expect(ProblemInfoSchema.safeParse(baseProblem).success).toBe(false)

    // Empty tags (< MIN_PROBLEM_TAGS)
    expect(ProblemTagsSchema.safeParse([]).success).toBe(false)
    expect(MIN_PROBLEM_TAGS).toBe(1)

    // More than MAX_PROBLEM_TAGS (4)
    expect(
      ProblemTagsSchema.safeParse([
        "lfcs",
        "networking",
        "security",
        "services",
        "http",
      ]).success,
    ).toBe(false)

    // Duplicate tags
    expect(ProblemTagsSchema.safeParse(["json", "json"]).success).toBe(false)

    // Non-canonical / legacy ad-hoc tags
    for (const legacy of ["jq", "awk", "echo", "if", "Basics", "unknown-tag"]) {
      expect(ProblemTagsSchema.safeParse([legacy]).success).toBe(false)
    }
  })

  it("validates every problem config.ts on disk against ProblemTagsSchema and uses every canonical tag", () => {
    const slugs = fs
      .readdirSync(PROBLEMS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()

    const usedTags = new Set<string>()
    const failures: Array<string> = []

    for (const slug of slugs) {
      const content = fs.readFileSync(
        path.join(PROBLEMS_DIR, slug, "config.ts"),
        "utf8",
      )
      const match = /tags:\s*(\[[\s\S]*?\])/.exec(content)
      if (!match?.[1]) {
        failures.push(`${slug}: missing tags array`)
        continue
      }

      const rawArray = match[1].replace(/,\s*\]$/, "]")
      let parsedTags: unknown
      try {
        parsedTags = JSON.parse(rawArray)
      } catch {
        failures.push(`${slug}: could not parse tags literal`)
        continue
      }

      const result = ProblemTagsSchema.safeParse(parsedTags)
      if (!result.success) {
        failures.push(`${slug}: ${result.error.message}`)
        continue
      }
      for (const tag of result.data) {
        usedTags.add(tag)
      }
    }

    expect(failures).toEqual([])
    expect(usedTags.size).toBe(PROBLEM_TAGS.length)
  })
})
