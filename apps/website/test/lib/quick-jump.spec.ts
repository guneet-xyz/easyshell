import { describe, expect, it, vi } from "vitest"

// ── Mocks registered before SUT import ─────────────────────────────────────
vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const {
  buildQuickJumpCatalog,
  flattenQuickJumpGroups,
  QUICK_JUMP_PAGES,
  searchQuickJumpItems,
  shouldOpenQuickJumpOnKeydown,
} = await import("@/lib/quick-jump")

const SAMPLE_CATALOG = buildQuickJumpCatalog({
  problems: [
    {
      id: 1,
      slug: "say-hello",
      title: "Say Hello to the Shell",
      difficulty: "easy",
      tags: ["shell-basics"],
      seriesNames: ["Shell Basics"],
      seriesSlugs: ["shell-basics"],
      trackSlugs: ["lfcs"],
    },
    {
      id: 42,
      slug: "combine-json",
      title: "Combine JSON Reports",
      difficulty: "medium",
      tags: ["json", "text-processing"],
      seriesNames: ["Data Wrangling"],
      seriesSlugs: ["data-wrangling"],
    },
    {
      id: 104,
      slug: "lfcs-fix-broken-nginx",
      title: "Fix Broken Nginx Virtual Host",
      difficulty: "medium",
      tags: ["networking", "http", "lfcs"],
      seriesNames: ["LFCS Hands-On Labs"],
      seriesSlugs: ["lfcs-labs"],
      trackSlugs: ["lfcs"],
    },
  ],
  series: [
    {
      slug: "shell-basics",
      name: "Shell Basics",
      description: "Learn `echo` and pipes.",
      problemCount: 14,
    },
    {
      slug: "lfcs-labs",
      name: "LFCS Hands-On Labs",
      description: "Ubuntu containers for LFCS prep.",
      problemCount: 44,
    },
  ],
  tracks: [
    {
      slug: "lfcs",
      code: "LFCS",
      title: "Linux Foundation Certified System Administrator",
      shortTitle: "LFCS Certification Track",
      domainNames: ["Essential Commands", "Networking", "Storage"],
    },
  ],
  guides: [
    {
      slug: "lfcs-guide-networking",
      title: "LFCS Study Guide: Networking (25%)",
    },
  ],
})

describe("buildQuickJumpCatalog & searchQuickJumpItems", () => {
  it("returns curated default groups when the query is empty", () => {
    const groups = searchQuickJumpItems(SAMPLE_CATALOG, "")
    const categories = groups.map((g) => g.category)
    expect(categories).toEqual(["page", "track", "series", "guide", "problem"])
    expect(groups[0]?.items.length).toBe(QUICK_JUMP_PAGES.length)
  })

  it("ranks exact #ID matches at the top of problem results", () => {
    const groups = searchQuickJumpItems(SAMPLE_CATALOG, "#42")
    expect(groups).toHaveLength(1)
    expect(groups[0]?.category).toBe("problem")
    expect(groups[0]?.items[0]?.slug).toBe("combine-json")
    expect(groups[0]?.items[0]?.href).toBe("/problems/combine-json")
  })

  it("matches problems, series, tracks, study guides, and pages across multi-word queries", () => {
    const lfcsGroups = searchQuickJumpItems(SAMPLE_CATALOG, "lfcs networking")
    const flat = flattenQuickJumpGroups(lfcsGroups)

    expect(
      flat.some((item) => item.id === "problem:lfcs-fix-broken-nginx"),
    ).toBe(true)
    expect(flat.some((item) => item.id === "guide:lfcs-guide-networking")).toBe(
      true,
    )
    expect(flat.some((item) => item.id === "track:lfcs")).toBe(true)
    expect(QUICK_JUMP_PAGES.some((page) => page.id === "page:/tracks")).toBe(
      true,
    )
    expect(
      QUICK_JUMP_PAGES.some((page) => page.id === "page:/tracks/lfcs"),
    ).toBe(false)
  })

  it("indexes multiple certification tracks (LFCS + CKAD) cleanly without LFCS-only page duplication", () => {
    const multiTrackCatalog = buildQuickJumpCatalog({
      problems: [],
      series: [],
      tracks: [
        {
          slug: "lfcs",
          code: "LFCS",
          title: "Linux Foundation Certified System Administrator",
          shortTitle: "LFCS Certification Track",
          domainNames: ["Essential Commands"],
        },
        {
          slug: "ckad",
          code: "CKAD",
          title: "Certified Kubernetes Application Developer",
          shortTitle: "CKAD Certification Track",
          domainNames: ["Services & Networking"],
        },
      ],
      guides: [],
    })

    const ckadGroups = searchQuickJumpItems(multiTrackCatalog, "ckad")
    const flat = flattenQuickJumpGroups(ckadGroups)
    expect(flat.some((item) => item.id === "track:ckad")).toBe(true)
    expect(flat.some((item) => item.id === "page:/tracks")).toBe(true)
    expect(flat.some((item) => item.id === "page:/exams")).toBe(true)
  })

  it("returns an empty array when nothing matches the query", () => {
    const groups = searchQuickJumpItems(SAMPLE_CATALOG, "zzzz-no-such-item")
    expect(groups).toEqual([])
    expect(flattenQuickJumpGroups(groups)).toEqual([])
  })

  it("respects custom per-category result limits", () => {
    const groups = searchQuickJumpItems(SAMPLE_CATALOG, "lfcs", {
      maxPerCategory: { problem: 1, page: 1 },
    })
    const problemGroup = groups.find((g) => g.category === "problem")
    expect(problemGroup?.items).toHaveLength(1)
  })
})

describe("shouldOpenQuickJumpOnKeydown", () => {
  const baseEvent = {
    key: "k",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
  }

  it("opens on Cmd+K or Ctrl+K when outside the terminal", () => {
    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, metaKey: true },
        { tagName: "BODY" },
        false,
      ),
    ).toBe(true)
    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, ctrlKey: true },
        { tagName: "BODY" },
        false,
      ),
    ).toBe(true)
  })

  it("does NOT hijack Ctrl+K when focus is inside an xterm.js PTY terminal", () => {
    const xtermTextarea = {
      tagName: "TEXTAREA",
      className: "xterm-helper-textarea",
      closest: (selector: string) => (selector.includes(".xterm") ? {} : null),
    }
    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, ctrlKey: true },
        xtermTextarea,
        false,
      ),
    ).toBe(false)

    // macOS Cmd+K is not a Unix readline control sequence, so it still opens Quick Jump
    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, metaKey: true },
        xtermTextarea,
        false,
      ),
    ).toBe(true)
  })

  it("toggles closed when already open, and ignores invalid modifier combos or prevented events", () => {
    expect(
      shouldOpenQuickJumpOnKeydown({ ...baseEvent, ctrlKey: true }, null, true),
    ).toBe(true)

    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, ctrlKey: true, shiftKey: true },
        null,
        false,
      ),
    ).toBe(false)

    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, ctrlKey: true, altKey: true },
        null,
        false,
      ),
    ).toBe(false)

    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, ctrlKey: true, defaultPrevented: true },
        null,
        false,
      ),
    ).toBe(false)

    expect(
      shouldOpenQuickJumpOnKeydown(
        { ...baseEvent, key: "j", ctrlKey: true },
        null,
        false,
      ),
    ).toBe(false)
  })
})
