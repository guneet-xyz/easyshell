import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const authMock = vi.fn()
const isUsernameValidMock = vi.fn()
const limitMock = vi.fn()
const selectWhereMock = vi.fn(() => ({ limit: limitMock }))
const selectFromMock = vi.fn(() => ({ where: selectWhereMock }))
const selectMock = vi.fn(() => ({ from: selectFromMock }))
const updateWhereMock = vi.fn()
const updateSetMock = vi.fn(() => ({ where: updateWhereMock }))
const updateMock = vi.fn(() => ({ set: updateSetMock }))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
  isUsernameValid: isUsernameValidMock,
}))

vi.mock("@/db", () => ({
  db: {
    select: selectMock,
    update: updateMock,
  },
}))

const { changeUsername } = await import("@/lib/server/actions/change-username")

describe("changeUsername", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isUsernameValidMock.mockResolvedValue({ valid: true })
    limitMock.mockResolvedValue([])
    updateWhereMock.mockResolvedValue(undefined)
  })

  it("rejects unauthenticated, unchanged, invalid, and taken usernames", async () => {
    authMock.mockResolvedValue(null)
    expect(await changeUsername("newname")).toEqual({
      success: false,
      message: "Not logged in.",
    })

    authMock.mockResolvedValue({
      user: { id: "user-1", username: "alice", isAnonymous: false },
    })
    expect(await changeUsername("alice")).toEqual({
      success: false,
      message: "You already have that username.",
    })

    isUsernameValidMock.mockResolvedValueOnce({
      valid: false,
      error: "too-short",
    })
    expect(await changeUsername("ab")).toEqual({
      success: false,
      message: "Invalid Username (too-short)",
    })

    limitMock.mockResolvedValueOnce([{ userId: "user-2" }])
    expect(await changeUsername("taken_user")).toEqual({
      success: false,
      message: "Username already taken.",
    })
    expect(updateMock).not.toHaveBeenCalled()
  })

  it("updates username when available or changing casing of own handle", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", username: "alice", isAnonymous: false },
    })
    limitMock.mockResolvedValueOnce([{ userId: "user-1" }])

    expect(await changeUsername("Alice")).toEqual({
      success: true,
      message: "Username updated.",
      username: "Alice",
    })
    expect(updateSetMock).toHaveBeenCalledWith({ username: "Alice" })
  })
})
