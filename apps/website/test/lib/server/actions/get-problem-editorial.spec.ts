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

const { getProblemEditorial } =
  await import("@/lib/server/actions/get-problem-editorial")

const fakeSerializedMdx = {
  compiledSource: "/* compiled editorial hljs language-bash */",
  scope: {},
  frontmatter: {},
}

beforeEach(() => {
  vi.clearAllMocks()
  serializeMdxMock.mockResolvedValue(fakeSerializedMdx)
})

describe("getProblemEditorial", () => {
  it("happy path: validates slug, compiles editorial MDX, and returns editorial payload", async () => {
    const editedAt = new Date("2026-12-17T04:14:11.158Z")
    getWikiFullMock.mockResolvedValueOnce({
      title: "Nginx 502 Bad Upstream",
      body: "## Approach\n\n```bash\nnginx -t\n```",
      type: "editorial",
      lastEdited: editedAt,
    })

    const result = await getProblemEditorial("sre-nginx-502-bad-upstream")

    expect(getWikiFullMock).toHaveBeenCalledWith("sre-nginx-502-bad-upstream")
    expect(serializeMdxMock).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      slug: "sre-nginx-502-bad-upstream",
      title: "Nginx 502 Bad Upstream",
      lastEdited: editedAt.toISOString(),
      standaloneHref: "/wiki/sre-nginx-502-bad-upstream",
      serialized: fakeSerializedMdx,
    })
  })

  it("rejects non-editorial study guide slugs without compiling MDX", async () => {
    getWikiFullMock.mockResolvedValueOnce({
      title: "LFCS Study Guide: Storage (20%)",
      body: "## Exam Overview",
      type: "guide",
      lastEdited: new Date("2026-12-01T00:00:00.000Z"),
    })

    const result = await getProblemEditorial("lfcs-guide-storage")

    expect(getWikiFullMock).toHaveBeenCalledWith("lfcs-guide-storage")
    expect(result).toBeNull()
    expect(serializeMdxMock).not.toHaveBeenCalled()
  })

  it("rejects unknown, blank, malformed, and unsafe slugs cleanly", async () => {
    getWikiFullMock.mockResolvedValue(null)

    expect(await getProblemEditorial("unknown-slug")).toBeNull()
    expect(await getProblemEditorial("")).toBeNull()
    expect(await getProblemEditorial("   ")).toBeNull()
    expect(await getProblemEditorial("../etc/passwd")).toBeNull()
    expect(await getProblemEditorial("UPPERCASE_SLUG")).toBeNull()
    expect(await getProblemEditorial("__proto__")).toBeNull()
    expect(await getProblemEditorial(null as unknown as string)).toBeNull()
    expect(serializeMdxMock).not.toHaveBeenCalled()
  })

  it("propagates MDX serialization failures so the workspace tab can show a retry fallback", async () => {
    getWikiFullMock.mockResolvedValueOnce({
      title: "Broken Editorial",
      body: "<Unclosed",
      type: "editorial",
      lastEdited: new Date("2026-12-01T00:00:00.000Z"),
    })
    serializeMdxMock.mockRejectedValueOnce(new Error("MDX compile error"))

    await expect(getProblemEditorial("broken-editorial")).rejects.toThrow(
      "MDX compile error",
    )
  })
})
