import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const getUserByUsernameMock = vi.fn()
const getProfileSubmissionsPageMock = vi.fn()

vi.mock("@/lib/server/auth", () => ({
  getUserByUsername: getUserByUsernameMock,
}))

vi.mock("@/lib/server/profile", () => ({
  PROFILE_SUBMISSIONS_PAGE_SIZE: 20,
  getProfileSubmissionsPage: getProfileSubmissionsPageMock,
}))

const { getProfileSubmissions } =
  await import("@/lib/server/actions/get-profile-submissions")

describe("getProfileSubmissions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("fails cleanly on empty username, missing user, or anonymous user", async () => {
    expect(await getProfileSubmissions({ username: "" })).toMatchObject({
      success: false,
      items: [],
      hasMore: false,
    })

    getUserByUsernameMock.mockResolvedValueOnce(null)
    expect(await getProfileSubmissions({ username: "nobody" })).toMatchObject({
      success: false,
      items: [],
      hasMore: false,
    })

    getUserByUsernameMock.mockResolvedValueOnce({
      id: "guest-1",
      isAnonymous: true,
    })
    expect(
      await getProfileSubmissions({ username: "guest-123" }),
    ).toMatchObject({
      success: false,
      items: [],
      hasMore: false,
    })
    expect(getProfileSubmissionsPageMock).not.toHaveBeenCalled()
  })

  it("returns paginated submissions for a valid non-anonymous user", async () => {
    getUserByUsernameMock.mockResolvedValue({
      id: "user-1",
      username: "alice",
      isAnonymous: false,
    })
    getProfileSubmissionsPageMock.mockResolvedValue({
      items: [
        {
          submissionId: 10,
          problemId: 1,
          problemSlug: "say-hello",
          problemTitle: "Say Hello",
          difficulty: "easy",
          passed: true,
          submittedAtIso: "2026-12-10T12:00:00.000Z",
        },
      ],
      hasMore: true,
    })

    const res = await getProfileSubmissions({
      username: "alice",
      offset: 20,
      limit: 20,
      status: "passed",
    })

    expect(res).toEqual({
      success: true,
      items: [
        {
          submissionId: 10,
          problemId: 1,
          problemSlug: "say-hello",
          problemTitle: "Say Hello",
          difficulty: "easy",
          passed: true,
          submittedAtIso: "2026-12-10T12:00:00.000Z",
        },
      ],
      hasMore: true,
    })
    expect(getProfileSubmissionsPageMock).toHaveBeenCalledWith({
      userId: "user-1",
      offset: 20,
      limit: 20,
      status: "passed",
    })
  })

  it("normalizes unknown status values to 'all' and propagates page errors", async () => {
    getUserByUsernameMock.mockResolvedValue({
      id: "user-1",
      username: "alice",
      isAnonymous: false,
    })
    getProfileSubmissionsPageMock.mockResolvedValueOnce({
      items: [],
      hasMore: false,
    })

    const res = await getProfileSubmissions({
      username: "alice",
      status: "unexpected" as never,
    })
    expect(res).toEqual({ success: true, items: [], hasMore: false })
    expect(getProfileSubmissionsPageMock).toHaveBeenCalledWith({
      userId: "user-1",
      offset: 0,
      limit: 20,
      status: "all",
    })

    getProfileSubmissionsPageMock.mockRejectedValueOnce(new Error("db down"))
    await expect(
      getProfileSubmissions({ username: "alice", status: "failed" }),
    ).rejects.toThrow("db down")
  })
})
