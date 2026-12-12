import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────

vi.mock("@/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const revalidatePathMock = vi.fn()
vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
}))

const authMock = vi.fn()
vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

const isProblemBookmarkedMock = vi.fn()
vi.mock("@/lib/server/queries", () => ({
  isProblemBookmarked: isProblemBookmarkedMock,
}))

const deleteWhereMock = vi.fn()
const deleteMock = vi.fn(() => ({
  where: deleteWhereMock,
}))
const insertValuesMock = vi.fn()
const insertMock = vi.fn(() => ({
  values: insertValuesMock,
}))

vi.mock("@/db", () => ({
  db: {
    delete: deleteMock,
    insert: insertMock,
  },
}))

// ── Import SUT AFTER mocks ────────────────────────────────────────────────
const { toggleBookmark } = await import("@/lib/server/actions/toggle-bookmark")

beforeEach(() => {
  vi.clearAllMocks()
  deleteWhereMock.mockResolvedValue(undefined)
  insertValuesMock.mockResolvedValue(undefined)
})

describe("toggleBookmark", () => {
  it("happy path: adds a bookmark and revalidates /browse", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isProblemBookmarkedMock.mockResolvedValue(false)

    const result = await toggleBookmark(42)

    expect(result).toEqual({ newBookmarkState: true })
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(insertValuesMock).toHaveBeenCalledWith({
      problemId: 42,
      userId: "user-1",
    })
    expect(deleteMock).not.toHaveBeenCalled()
    expect(revalidatePathMock).toHaveBeenCalledWith("/browse")
  })

  it("happy path: removes an existing bookmark and revalidates /browse", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isProblemBookmarkedMock.mockResolvedValue(true)

    const result = await toggleBookmark(42)

    expect(result).toEqual({ newBookmarkState: false })
    expect(deleteMock).toHaveBeenCalledTimes(1)
    expect(deleteWhereMock).toHaveBeenCalledTimes(1)
    expect(insertMock).not.toHaveBeenCalled()
    expect(revalidatePathMock).toHaveBeenCalledWith("/browse")
  })

  it("returns null without mutating or revalidating when unauthenticated", async () => {
    authMock.mockResolvedValue(null)

    const result = await toggleBookmark(42)

    expect(result).toBeNull()
    expect(isProblemBookmarkedMock).not.toHaveBeenCalled()
    expect(insertMock).not.toHaveBeenCalled()
    expect(deleteMock).not.toHaveBeenCalled()
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })

  it("failure path: propagates database errors without revalidating /browse", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isProblemBookmarkedMock.mockResolvedValue(true)
    deleteWhereMock.mockRejectedValue(new Error("db write failed"))

    await expect(toggleBookmark(42)).rejects.toThrow(/db write failed/)
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })
})
