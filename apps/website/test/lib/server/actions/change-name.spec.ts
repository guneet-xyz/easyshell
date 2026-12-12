import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const authMock = vi.fn()
const isNameValidMock = vi.fn()
const updateWhereMock = vi.fn()
const updateSetMock = vi.fn(() => ({ where: updateWhereMock }))
const updateMock = vi.fn(() => ({ set: updateSetMock }))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
  isNameValid: isNameValidMock,
}))

vi.mock("@/db", () => ({
  db: {
    update: updateMock,
  },
}))

const { changeName } = await import("@/lib/server/actions/change-name")

describe("changeName", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isNameValidMock.mockResolvedValue({ valid: true })
    updateWhereMock.mockResolvedValue(undefined)
  })

  it("rejects unauthenticated, unchanged, and invalid display names", async () => {
    authMock.mockResolvedValue(null)
    expect(await changeName("Ada")).toEqual({
      success: false,
      message: "Not logged in.",
    })

    authMock.mockResolvedValue({
      user: { id: "user-1", name: "Ada", isAnonymous: false },
    })
    expect(await changeName("Ada")).toEqual({
      success: false,
      message: "You already have that name.",
    })

    const padded = await changeName(" Ada ")
    expect(padded.success).toBe(false)
    expect(updateMock).not.toHaveBeenCalled()
  })

  it("updates display name in the database on valid input", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", name: "Ada", isAnonymous: false },
    })

    expect(await changeName("Ada Lovelace")).toEqual({
      success: true,
      message: "Name updated.",
      name: "Ada Lovelace",
    })
    expect(updateSetMock).toHaveBeenCalledWith({ name: "Ada Lovelace" })
  })
})
