import { beforeEach, describe, expect, it, vi } from "vitest"

const mockEnv: { NEXT_PUBLIC_APP_URL?: string } = {
  NEXT_PUBLIC_APP_URL: undefined,
}

const getProblemsMock = vi.fn<() => Promise<Array<string>>>()
const getAllSeriesMock = vi.fn<() => Promise<Array<{ slug: string }>>>()
const getWikiPagesMock =
  vi.fn<() => Promise<Array<{ slug: string; lastEdited: Date }>>>()

vi.mock("@/env", () => ({
  env: mockEnv,
}))

vi.mock("@/lib/server/problems", () => ({
  getProblems: getProblemsMock,
}))

vi.mock("@/lib/server/series", () => ({
  getAllSeries: getAllSeriesMock,
}))

vi.mock("@/lib/server/wiki", () => ({
  getWikiPages: getWikiPagesMock,
}))

const { default: sitemap } = await import("@/app/sitemap")

beforeEach(() => {
  vi.clearAllMocks()
  mockEnv.NEXT_PUBLIC_APP_URL = undefined
})

describe("sitemap()", () => {
  it("enumerates static pages, all series, sorted problems, and wiki pages", async () => {
    const wikiDate = new Date("2026-10-15T12:00:00Z")
    getProblemsMock.mockResolvedValueOnce([
      "top-of-the-pops",
      "dear-diary",
      "five-hundred-reasons",
    ])
    getAllSeriesMock.mockResolvedValueOnce([
      { slug: "shell-basics" },
      { slug: "log-detective" },
    ])
    getWikiPagesMock.mockResolvedValueOnce([
      { slug: "grep-version", lastEdited: wikiDate },
    ])

    const entries = await sitemap()
    const urls = entries.map((entry) => entry.url)

    // Updated for #511: dedicated /series directory page added to staticRoutes
    expect(urls).toEqual([
      "https://easyshell.sh/",
      "https://easyshell.sh/browse",
      "https://easyshell.sh/series",
      "https://easyshell.sh/tracks",
      "https://easyshell.sh/exams",
      "https://easyshell.sh/wiki",
      "https://easyshell.sh/tracks/lfcs",
      "https://easyshell.sh/tracks/ckad",
      "https://easyshell.sh/series/shell-basics",
      "https://easyshell.sh/series/log-detective",
      "https://easyshell.sh/problems/dear-diary",
      "https://easyshell.sh/problems/five-hundred-reasons",
      "https://easyshell.sh/problems/top-of-the-pops",
      "https://easyshell.sh/wiki/grep-version",
    ])

    const wikiEntry = entries.find(
      (entry) => entry.url === "https://easyshell.sh/wiki/grep-version",
    )
    expect(wikiEntry?.lastModified).toEqual(wikiDate)
  })

  it("uses NEXT_PUBLIC_APP_URL as the base origin when configured", async () => {
    mockEnv.NEXT_PUBLIC_APP_URL = "https://custom.easyshell.sh/"
    getProblemsMock.mockResolvedValueOnce(["dear-diary"])
    getAllSeriesMock.mockResolvedValueOnce([{ slug: "shell-basics" }])
    getWikiPagesMock.mockResolvedValueOnce([])

    const entries = await sitemap()
    expect(entries.map((entry) => entry.url)).toEqual([
      "https://custom.easyshell.sh/",
      "https://custom.easyshell.sh/browse",
      "https://custom.easyshell.sh/series",
      "https://custom.easyshell.sh/tracks",
      "https://custom.easyshell.sh/exams",
      "https://custom.easyshell.sh/wiki",
      "https://custom.easyshell.sh/tracks/lfcs",
      "https://custom.easyshell.sh/tracks/ckad",
      "https://custom.easyshell.sh/series/shell-basics",
      "https://custom.easyshell.sh/problems/dear-diary",
    ])
  })
})
