import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const PROBLEMS_DIR = path.resolve(
  import.meta.dirname,
  "../../../../packages/problems/data/problems",
)
const MAX_SUMMARY_LENGTH = 110

function getActiveSummaries(): Array<{ slug: string; summary: string }> {
  return fs
    .readdirSync(PROBLEMS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      slug: entry.name,
      source: fs.readFileSync(
        path.join(PROBLEMS_DIR, entry.name, "config.ts"),
        "utf8",
      ),
    }))
    .filter(({ source }) => !/\bretired:\s*true\b/.test(source))
    .map(({ slug, source }) => {
      const match = /^  description:\s*(["'`])((?:\\.|(?!\1).)*)\1,$/ms.exec(
        source,
      )
      if (match?.[2] === undefined) {
        throw new Error(
          `${slug}: description in config.ts must be a single string literal`,
        )
      }
      return { slug, summary: match[2].replace(/\\(.)/g, "$1") }
    })
}

describe("problem summaries", () => {
  it(`are at most ${MAX_SUMMARY_LENGTH} characters for active problems`, () => {
    const summaries = getActiveSummaries()
    expect(summaries.length).toBeGreaterThan(0)

    const tooLong = summaries
      .filter(({ summary }) => summary.length > MAX_SUMMARY_LENGTH)
      .map(({ slug, summary }) => `${slug}: ${summary.length} characters`)

    expect(
      tooLong,
      `Shorten the description in config.ts to one plain sentence of at most ${MAX_SUMMARY_LENGTH} characters (see docs/content-style-guide.md):\n${tooLong.join("\n")}\n`,
    ).toEqual([])
  })
})
