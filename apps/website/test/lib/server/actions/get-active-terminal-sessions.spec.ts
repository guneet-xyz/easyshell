import { beforeEach, describe, expect, it, vi } from "vitest"

const authMock = vi.fn().mockResolvedValue({ user: { id: "u-1" } })
const getProblemSlugFromIdMock = vi.fn().mockResolvedValue("list-files")
const getPublicProblemInfoMock = vi.fn().mockResolvedValue({
  id: 1,
  slug: "list-files",
  title: "List Files",
})

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/problems", () => ({
  getProblemSlugFromId: getProblemSlugFromIdMock,
  getPublicProblemInfo: getPublicProblemInfoMock,
}))

vi.mock("@easyshell/db/schema", () => ({
  terminalSessions: {},
}))

const createdAt = new Date("2026-12-10T10:00:00Z")
const expiresAt = new Date("2026-12-10T11:00:00Z")

const orderBySpy = vi.fn().mockResolvedValue([
  {
    id: 42,
    problemId: 1,
    testcaseId: 2,
    createdAt,
    expiresAt,
  },
])

vi.mock("@/db", () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: orderBySpy,
        }),
      }),
    }),
  },
}))

const { getActiveTerminalSessions } =
  await import("@/lib/server/actions/get-active-terminal-sessions")

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: "u-1" } })
  getProblemSlugFromIdMock.mockResolvedValue("list-files")
  getPublicProblemInfoMock.mockResolvedValue({
    id: 1,
    slug: "list-files",
    title: "List Files",
  })
  orderBySpy.mockResolvedValue([
    {
      id: 42,
      problemId: 1,
      testcaseId: 2,
      createdAt,
      expiresAt,
    },
  ])
})

describe("getActiveTerminalSessions", () => {
  it("returns null when unauthenticated", async () => {
    authMock.mockResolvedValueOnce(null)

    const result = await getActiveTerminalSessions()

    expect(result).toBeNull()
    expect(orderBySpy).not.toHaveBeenCalled()
  })

  it("returns active sessions enriched with problem slug and title", async () => {
    const result = await getActiveTerminalSessions()

    expect(result).toEqual([
      {
        id: 42,
        problemId: 1,
        problemSlug: "list-files",
        problemTitle: "List Files",
        testcaseId: 2,
        createdAt,
        expiresAt,
      },
    ])
  })

  it("falls back to IDs when problem metadata lookup fails", async () => {
    getProblemSlugFromIdMock.mockRejectedValueOnce(
      new Error("Problem not found"),
    )

    const result = await getActiveTerminalSessions()

    expect(result).toEqual([
      {
        id: 42,
        problemId: 1,
        problemSlug: "problem-1",
        problemTitle: "Problem #1",
        testcaseId: 2,
        createdAt,
        expiresAt,
      },
    ])
  })
})
