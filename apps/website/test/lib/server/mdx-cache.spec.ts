import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState, getWikiFullMock, serializeSpy } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  getWikiFullMock: vi.fn(),
  serializeSpy: vi.fn(),
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("@/lib/server/wiki", () => ({
  getWikiFull: getWikiFullMock,
}))

vi.mock("next-mdx-remote/serialize", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("next-mdx-remote/serialize")>()
  return {
    ...actual,
    serialize: (...args: Parameters<typeof actual.serialize>) =>
      serializeSpy(...args),
  }
})

// ── Import the SUT after mocks are registered ────────────────────────────────

const actualSerialize = (
  await vi.importActual<typeof import("next-mdx-remote/serialize")>(
    "next-mdx-remote/serialize",
  )
).serialize

const { clearMdxCache, MAX_MDX_CACHE_ENTRIES, renderServerMdx, serializeMdx } =
  await import("@/lib/server/mdx")
const { getWikiConcept } = await import("@/lib/server/actions/get-wiki-concept")
const { getProblemEditorial } =
  await import("@/lib/server/actions/get-problem-editorial")

function makeStubCompiledComponentSource(label: string): string {
  const safeLabel = JSON.stringify(label)
  return `
    const { jsx } = opts;
    function MDXContent(props = {}) {
      const components = props.components || {};
      const CustomTag = components.Badge || "span";
      return jsx(CustomTag, { "data-doc": ${safeLabel}, children: ${safeLabel} });
    }
    return { default: MDXContent };
  `
}

beforeEach(() => {
  vi.clearAllMocks()
  clearMdxCache()
  serializeSpy.mockImplementation(
    (...args: Parameters<typeof actualSerialize>) => actualSerialize(...args),
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("serializeMdx cache (#620)", () => {
  it("hits cache on repeated calls with identical source without recompiling", async () => {
    const source = "## Caching Check\n\n```bash\necho cached\n```"

    const first = await serializeMdx(source)
    const second = await serializeMdx(source)

    expect(serializeSpy).toHaveBeenCalledTimes(1)
    expect(second).toBe(first)
  })

  it("compiles separately for distinct sources and after clearMdxCache()", async () => {
    const first = await serializeMdx("# Doc A")
    const second = await serializeMdx("# Doc B")

    expect(serializeSpy).toHaveBeenCalledTimes(2)
    expect(first).not.toBe(second)

    clearMdxCache()

    const recompiled = await serializeMdx("# Doc A")
    expect(serializeSpy).toHaveBeenCalledTimes(3)
    expect(recompiled.compiledSource).toBe(first.compiledSource)
  })

  it("coalesces concurrent cold misses into a single compilation", async () => {
    let resolveCompile!: (
      value: Awaited<ReturnType<typeof actualSerialize>>,
    ) => void
    serializeSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCompile = resolve
        }),
    )

    const p1 = serializeMdx("# Concurrent Doc")
    const p2 = serializeMdx("# Concurrent Doc")
    const p3 = serializeMdx("# Concurrent Doc")

    await Promise.resolve()
    expect(serializeSpy).toHaveBeenCalledTimes(1)

    const compiled = {
      compiledSource: "/* compiled once */",
      scope: {},
      frontmatter: {},
    }
    resolveCompile(compiled)

    const [r1, r2, r3] = await Promise.all([p1, p2, p3])
    expect(r1).toBe(compiled)
    expect(r2).toBe(compiled)
    expect(r3).toBe(compiled)
    expect(serializeSpy).toHaveBeenCalledTimes(1)
  })

  it("evicts rejected compilations cleanly so subsequent calls retry and succeed", async () => {
    serializeSpy.mockRejectedValueOnce(new Error("Transient MDX error"))

    await expect(serializeMdx("# Retryable Doc")).rejects.toThrow(
      "Transient MDX error",
    )

    const recovered = await serializeMdx("# Retryable Doc")
    expect(serializeSpy).toHaveBeenCalledTimes(2)
    expect(recovered.compiledSource).toContain("Retryable Doc")

    // Subsequent call hits the now-populated cache
    const cached = await serializeMdx("# Retryable Doc")
    expect(serializeSpy).toHaveBeenCalledTimes(2)
    expect(cached).toBe(recovered)
  })

  it("does not populate a freshly cleared cache from an older in-flight compile", async () => {
    let resolveFirst!: (
      value: Awaited<ReturnType<typeof actualSerialize>>,
    ) => void
    serializeSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve
        }),
    )

    const stalePromise = serializeMdx("# In-flight clear test")
    await Promise.resolve()
    clearMdxCache()

    resolveFirst({
      compiledSource: "/* stale */",
      scope: {},
      frontmatter: {},
    })
    await stalePromise

    // Because clearMdxCache() ran while stalePromise was in-flight, the next
    // call must recompile instead of serving the stale result.
    const fresh = await serializeMdx("# In-flight clear test")
    expect(serializeSpy).toHaveBeenCalledTimes(2)
    expect(fresh.compiledSource).not.toBe("/* stale */")
  })

  it("enforces bounded LRU eviction at MAX_MDX_CACHE_ENTRIES", async () => {
    serializeSpy.mockImplementation(async (source: string) => ({
      compiledSource: `compiled:${source}`,
      scope: {},
      frontmatter: {},
    }))

    for (let i = 0; i < MAX_MDX_CACHE_ENTRIES; i++) {
      await serializeMdx(`doc-${i}`)
    }
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES)

    // Promote doc-0 to most-recently-used so doc-1 becomes least-recently-used
    await serializeMdx("doc-0")
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES)

    // Inserting one entry past the cap evicts doc-1, keeping doc-0
    await serializeMdx(`doc-${MAX_MDX_CACHE_ENTRIES}`)
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES + 1)

    // doc-0 is still cached
    await serializeMdx("doc-0")
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES + 1)

    // doc-1 was evicted and must recompile
    await serializeMdx("doc-1")
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES + 2)
  })
})

describe("renderServerMdx cache (#653)", () => {
  it("reuses the cached MDXContent function without re-running serialize or Function construction while honoring fresh components", async () => {
    const constructSpy = vi.spyOn(Reflect, "construct")
    const source = "# Wiki Page\n\nHello **world**."

    const el1 = await renderServerMdx(source, {
      h1: ({ children }) =>
        React.createElement("h1", { className: "variant-a" }, children),
    })
    const el2 = await renderServerMdx(source, {
      h1: ({ children }) =>
        React.createElement("h1", { className: "variant-b" }, children),
    })

    expect(serializeSpy).toHaveBeenCalledTimes(1)
    expect(constructSpy).toHaveBeenCalledTimes(1)
    expect(el2).not.toBe(el1)
    expect(el2.type).toBe(el1.type)

    const html1 = renderToStaticMarkup(el1)
    const html2 = renderToStaticMarkup(el2)
    expect(html1).toContain('class="variant-a"')
    expect(html2).toContain('class="variant-b"')
    expect(html1).not.toContain("variant-b")
    expect(html2).not.toContain("variant-a")
  })

  it("coalesces concurrent cold misses into a single serialize + Function construction", async () => {
    const constructSpy = vi.spyOn(Reflect, "construct")
    let resolveCompile!: (
      value: Awaited<ReturnType<typeof actualSerialize>>,
    ) => void
    serializeSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCompile = resolve
        }),
    )

    const p1 = renderServerMdx("# Concurrent SSR", {
      Badge: ({ children }: { children?: React.ReactNode }) =>
        React.createElement("em", null, children),
    })
    const p2 = renderServerMdx("# Concurrent SSR", {
      Badge: ({ children }: { children?: React.ReactNode }) =>
        React.createElement("strong", null, children),
    })

    await Promise.resolve()
    expect(serializeSpy).toHaveBeenCalledTimes(1)

    resolveCompile({
      compiledSource: makeStubCompiledComponentSource("concurrent-ssr"),
      scope: {},
      frontmatter: {},
    })

    const [el1, el2] = await Promise.all([p1, p2])
    expect(serializeSpy).toHaveBeenCalledTimes(1)
    expect(constructSpy).toHaveBeenCalledTimes(1)
    expect(el2.type).toBe(el1.type)
    expect(renderToStaticMarkup(el1)).toBe("<em>concurrent-ssr</em>")
    expect(renderToStaticMarkup(el2)).toBe("<strong>concurrent-ssr</strong>")
  })

  it("does not cache rejected server MDX compilations", async () => {
    serializeSpy.mockRejectedValueOnce(new Error("RSC MDX error"))

    await expect(renderServerMdx("# Recoverable SSR")).rejects.toThrow(
      "RSC MDX error",
    )

    const el = await renderServerMdx("# Recoverable SSR")
    expect(serializeSpy).toHaveBeenCalledTimes(2)
    expect(renderToStaticMarkup(el)).toContain("Recoverable SSR")
  })

  it("enforces bounded LRU eviction for compiled server MDX components", async () => {
    serializeSpy.mockImplementation(async (source: string) => ({
      compiledSource: makeStubCompiledComponentSource(source),
      scope: {},
      frontmatter: {},
    }))

    for (let i = 0; i < MAX_MDX_CACHE_ENTRIES; i++) {
      await renderServerMdx(`ssr-doc-${i}`)
    }
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES)

    // Promote ssr-doc-0 to most-recently-used
    const cached0 = await renderServerMdx("ssr-doc-0")
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES)

    // Evict ssr-doc-1 by adding entry #512
    await renderServerMdx(`ssr-doc-${MAX_MDX_CACHE_ENTRIES}`)
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES + 1)

    // ssr-doc-0 still hits cache with the same compiled component reference
    const stillCached0 = await renderServerMdx("ssr-doc-0")
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES + 1)
    expect(stillCached0.type).toBe(cached0.type)

    // ssr-doc-1 was evicted and must recompile
    await renderServerMdx("ssr-doc-1")
    expect(serializeSpy).toHaveBeenCalledTimes(MAX_MDX_CACHE_ENTRIES + 2)
  })
})

describe("Server Action MDX caching integration (#620 & #653)", () => {
  it("getWikiConcept hits the server MDX cache on repeated concept and guide calls", async () => {
    const firstConcept = await getWikiConcept("command-substitution")
    const secondConcept = await getWikiConcept("command-substitution")

    expect(firstConcept).not.toBeNull()
    expect(secondConcept?.serialized).toBe(firstConcept?.serialized)
    expect(serializeSpy).toHaveBeenCalledTimes(1)

    const guidePage = {
      title: "LFCS Study Guide: Essential Commands",
      body: "## Commands\n\n```bash\nfind /etc -name '*.conf'\n```",
      type: "guide" as const,
      lastEdited: new Date("2026-12-01T00:00:00.000Z"),
    }
    getWikiFullMock.mockResolvedValue(guidePage)

    const firstGuide = await getWikiConcept("lfcs-guide-essential-commands")
    const secondGuide = await getWikiConcept("lfcs-guide-essential-commands")

    expect(firstGuide).not.toBeNull()
    expect(secondGuide?.serialized).toBe(firstGuide?.serialized)
    expect(serializeSpy).toHaveBeenCalledTimes(2)
  })

  it("getProblemEditorial hits the server MDX cache on repeated calls for the same editorial", async () => {
    const editorialPage = {
      title: "Nginx 502 Bad Upstream",
      body: "## Root Cause\n\n```nginx\nupstream app { server 127.0.0.1:8080; }\n```",
      type: "editorial" as const,
      lastEdited: new Date("2026-12-17T04:14:11.158Z"),
    }
    getWikiFullMock.mockResolvedValue(editorialPage)

    const first = await getProblemEditorial("sre-nginx-502-bad-upstream")
    const second = await getProblemEditorial("sre-nginx-502-bad-upstream")

    expect(first).not.toBeNull()
    expect(second?.serialized).toBe(first?.serialized)
    expect(serializeSpy).toHaveBeenCalledTimes(1)
  })
})
