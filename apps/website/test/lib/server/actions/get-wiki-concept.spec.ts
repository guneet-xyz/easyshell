import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState, getWikiFullMock, serializeMdxMock } = vi.hoisted(() => ({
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
  serializeMdxMock: vi.fn(),
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("@/lib/server/wiki", () => ({
  getWikiFull: getWikiFullMock,
}))

vi.mock("@/lib/server/mdx", () => ({
  serializeMdx: serializeMdxMock,
}))

// ── Import the SUT after mocks are registered ────────────────────────────────

const { getWikiConcept } = await import("@/lib/server/actions/get-wiki-concept")

const fakeSerializedMdx = {
  compiledSource: "/* compiled hljs language-bash */",
  scope: {},
  frontmatter: {},
}

beforeEach(() => {
  vi.clearAllMocks()
  serializeMdxMock.mockResolvedValue(fakeSerializedMdx)
})

describe("getWikiConcept", () => {
  it("happy path: serializes and returns a non-editorial wiki study guide", async () => {
    const editedAt = new Date("2026-11-10T12:00:00.000Z")
    getWikiFullMock.mockResolvedValueOnce({
      title: "LFCS Study Guide: Essential Commands (20%)",
      body: "## Exam Overview\n\n```bash\nfind /var/log -type f\n```",
      type: "guide",
      lastEdited: editedAt,
    })

    const result = await getWikiConcept("lfcs-guide-essential-commands")

    expect(getWikiFullMock).toHaveBeenCalledWith(
      "lfcs-guide-essential-commands",
    )
    expect(serializeMdxMock).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      slug: "lfcs-guide-essential-commands",
      title: "LFCS Study Guide: Essential Commands (20%)",
      kind: "guide",
      lastEdited: editedAt.toISOString(),
      fullGuideHref: "/wiki/lfcs-guide-essential-commands",
      serialized: fakeSerializedMdx,
    })
  })

  it("happy path: serializes and returns a curated inline concept without querying wiki editorial pages", async () => {
    const result = await getWikiConcept("command-substitution")

    expect(getWikiFullMock).not.toHaveBeenCalled()
    expect(serializeMdxMock).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      slug: "command-substitution",
      title: "Command Substitution",
      kind: "concept",
      category: "Shell Basics",
      fullGuideHref: "/wiki/lfcs-guide-essential-commands",
      serialized: fakeSerializedMdx,
    })
    expect(result?.summary).toContain("$(...)")
  })

  it("security / spoiler guard: strictly rejects editorial wiki pages without serializing MDX", async () => {
    getWikiFullMock.mockResolvedValueOnce({
      title: "Say Hello to the Shell",
      body: "## Full Solution\n\n```bash\necho 'Hello, EasyShell!'\n```",
      type: "editorial",
      lastEdited: new Date("2026-10-01T00:00:00.000Z"),
    })

    const result = await getWikiConcept("say-hello")

    expect(getWikiFullMock).toHaveBeenCalledWith("say-hello")
    expect(result).toBeNull()
    expect(serializeMdxMock).not.toHaveBeenCalled()
  })

  it("failure path: returns null for unknown, empty, or unsafe slugs", async () => {
    getWikiFullMock.mockResolvedValue(null)

    expect(await getWikiConcept("does-not-exist")).toBeNull()
    expect(await getWikiConcept("")).toBeNull()
    expect(await getWikiConcept("   ")).toBeNull()
    expect(await getWikiConcept("../etc/passwd")).toBeNull()
    expect(await getWikiConcept("INVALID_SLUG")).toBeNull()
    expect(await getWikiConcept("__proto__")).toBeNull()
    expect(await getWikiConcept(null as unknown as string)).toBeNull()
    expect(serializeMdxMock).not.toHaveBeenCalled()
  })

  it("error path: propagates MDX serialization failures so the dialog can render its error fallback", async () => {
    getWikiFullMock.mockResolvedValueOnce({
      title: "Broken Guide",
      body: "<UnclosedTag",
      type: "guide",
      lastEdited: new Date("2026-11-01T00:00:00.000Z"),
    })
    serializeMdxMock.mockRejectedValueOnce(new Error("MDX compilation failed"))

    await expect(getWikiConcept("broken-guide")).rejects.toThrow(
      "MDX compilation failed",
    )
  })
})
