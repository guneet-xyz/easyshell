import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const authMock = vi.fn()
const limitMock = vi.fn()
const whereMock = vi.fn(() => ({ limit: limitMock }))
const fromMock = vi.fn(() => ({ where: whereMock }))
const selectMock = vi.fn(() => ({ from: fromMock }))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/db", () => ({
  db: {
    select: selectMock,
  },
}))

const { checkUsernameAvailability } =
  await import("@/lib/server/actions/check-username")

describe("checkUsernameAvailability", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    limitMock.mockResolvedValue([])
  })

  it("rejects unauthenticated and anonymous users", async () => {
    authMock.mockResolvedValue(null)
    expect(await checkUsernameAvailability("alice")).toMatchObject({
      available: false,
      reason: "not-authenticated",
    })
    expect(selectMock).not.toHaveBeenCalled()
  })

  it("rejects locally invalid handles without querying the database", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", username: "alice", isAnonymous: false },
    })

    expect(await checkUsernameAvailability("ab")).toMatchObject({
      available: false,
      reason: "too-short",
    })
    expect(await checkUsernameAvailability("-bad-")).toMatchObject({
      available: false,
      reason: "invalid-characters",
    })
    expect(selectMock).not.toHaveBeenCalled()
  })

  it("recognizes the user's current handle (case-insensitively)", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", username: "Alice", isAnonymous: false },
    })

    expect(await checkUsernameAvailability("alice")).toEqual({
      available: true,
      isCurrent: true,
      message: "This is your current username.",
    })
    expect(selectMock).not.toHaveBeenCalled()
  })

  it("reports taken handles owned by another user", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", username: "alice", isAnonymous: false },
    })
    limitMock.mockResolvedValue([{ userId: "user-2" }])

    expect(await checkUsernameAvailability("bob")).toEqual({
      available: false,
      reason: "already-exists",
      message: "Username is already taken.",
    })
  })

  it("reports available handles when unused", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", username: "alice", isAnonymous: false },
    })
    limitMock.mockResolvedValue([])

    expect(await checkUsernameAvailability("new_handle")).toEqual({
      available: true,
      isCurrent: false,
      message: "Username is available.",
    })
  })
})
