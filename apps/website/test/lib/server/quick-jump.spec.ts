import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────
vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const getProblemsMock = vi.fn()
const getPublicProblemInfoMock = vi.fn()
const getAllSeriesMock = vi.fn()
const getWikiPagesMock = vi.fn()

vi.mock("@/lib/server/problems", () => ({
  getProblems: getProblemsMock,
  getPublicProblemInfo: getPublicProblemInfoMock,
}))

vi.mock("@/lib/server/series", () => ({
  getAllSeries: getAllSeriesMock,
}))

vi.mock("@/lib/server/wiki", () => ({
  getWikiPages: getWikiPagesMock,
}))

const { getQuickJumpCatalog } = await import("@/lib/server/quick-jump")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("getQuickJumpCatalog", () => {
  it("happy path: builds catalog with problems, series, tracks, study guides, and pages while omitting spoiler editorials", async () => {
    getProblemsMock.mockResolvedValue(["say-hello", "lfcs-fix-broken-nginx"])
    getPublicProblemInfoMock.mockImplementation(async (slug: string) =>
      slug === "say-hello"
        ? {
            id: 1,
            slug: "say-hello",
            title: "Say Hello",
            description: "Print hello",
            difficulty: "easy",
            tags: ["shell-basics"],
            runtime: "alpine-shell",
            grading_mode: "script",
          }
        : {
            id: 104,
            slug: "lfcs-fix-broken-nginx",
            title: "Fix Broken Nginx",
            description: "Fix nginx",
            difficulty: "medium",
            tags: ["networking", "lfcs"],
            runtime: "linux-container",
            grading_mode: "live_verify",
          },
    )
    getAllSeriesMock.mockResolvedValue([
      {
        slug: "shell-basics",
        name: "Shell Basics",
        description: "Basics",
        image: "",
        sections: [
          {
            title: "Start",
            description: "Intro",
            problems: ["say-hello"],
          },
        ],
      },
    ])
    getWikiPagesMock.mockResolvedValue([
      {
        slug: "lfcs-guide-networking",
        title: "LFCS Study Guide: Networking",
        type: "guide",
        lastEdited: new Date("2026-01-01"),
      },
      {
        slug: "say-hello",
        title: "Say Hello Editorial",
        type: "editorial",
        lastEdited: new Date("2026-01-01"),
      },
    ])

    const catalog = await getQuickJumpCatalog()

    expect(catalog.some((i) => i.id === "problem:say-hello")).toBe(true)
    expect(catalog.some((i) => i.id === "problem:lfcs-fix-broken-nginx")).toBe(
      true,
    )
    expect(catalog.some((i) => i.id === "series:shell-basics")).toBe(true)
    expect(catalog.some((i) => i.id === "track:lfcs")).toBe(true)
    expect(catalog.some((i) => i.id === "guide:lfcs-guide-networking")).toBe(
      true,
    )
    // Editorial wiki page must NOT be indexed as a study guide
    expect(catalog.some((i) => i.id === "guide:say-hello")).toBe(false)
    expect(catalog.some((i) => i.id === "page:/browse")).toBe(true)
  })

  it("failure path: propagates errors when problem loading fails", async () => {
    getProblemsMock.mockRejectedValue(new Error("catalog unavailable"))
    getAllSeriesMock.mockResolvedValue([])
    getWikiPagesMock.mockResolvedValue([])

    await expect(getQuickJumpCatalog()).rejects.toThrow("catalog unavailable")
  })
})
