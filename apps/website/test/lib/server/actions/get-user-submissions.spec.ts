import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

const authMock = vi.fn()
const isKnownProblemMock = vi.fn()
const getUserSubmissionsMock = vi.fn()

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/problems", () => ({
  isKnownProblem: isKnownProblemMock,
}))

vi.mock("@/lib/server/queries", () => ({
  DEFAULT_USER_SUBMISSIONS_LIMIT: 50,
  getUserSubmissions: getUserSubmissionsMock,
}))

// ─── SUT import (dynamic, after mocks) ──────────────────────────────────────
const { getMoreUserSubmissions } =
  await import("@/lib/server/actions/get-user-submissions")

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: "user-1" } })
  isKnownProblemMock.mockResolvedValue(true)
  getUserSubmissionsMock.mockResolvedValue({
    submissions: [],
    totalCount: 0,
    hasMore: false,
  })
})

describe("getMoreUserSubmissions", () => {
  it("happy path: fetches the requested page for the authenticated user", async () => {
    const expectedPage = {
      submissions: [
        {
          id: 12,
          input: "ls -la",
          submittedAt: new Date("2026-12-10T12:00:00Z"),
          status: "passed" as const,
          passedCount: 2,
          totalCount: 2,
          score: null,
          maxScore: null,
          attemptNumber: 10,
        },
      ],
      totalCount: 60,
      hasMore: true,
    }
    getUserSubmissionsMock.mockResolvedValueOnce(expectedPage)

    const result = await getMoreUserSubmissions({
      problemId: 4,
      offset: 50,
    })

    expect(result).toEqual(expectedPage)
    expect(getUserSubmissionsMock).toHaveBeenCalledWith({
      problemId: 4,
      userId: "user-1",
      limit: 50,
      offset: 50,
    })
  })

  it("returns empty page without querying when user is unauthenticated", async () => {
    authMock.mockResolvedValueOnce(null)

    const result = await getMoreUserSubmissions({
      problemId: 4,
      offset: 50,
    })

    expect(result).toEqual({
      submissions: [],
      totalCount: 0,
      hasMore: false,
    })
    expect(isKnownProblemMock).not.toHaveBeenCalled()
    expect(getUserSubmissionsMock).not.toHaveBeenCalled()
  })

  it("returns empty page without querying for an unknown problemId", async () => {
    isKnownProblemMock.mockResolvedValueOnce(false)

    const result = await getMoreUserSubmissions({
      problemId: 999999,
      offset: 0,
    })

    expect(result).toEqual({
      submissions: [],
      totalCount: 0,
      hasMore: false,
    })
    expect(getUserSubmissionsMock).not.toHaveBeenCalled()
  })

  it("failure path: propagates errors thrown by getUserSubmissions", async () => {
    getUserSubmissionsMock.mockRejectedValueOnce(new Error("db unavailable"))

    await expect(
      getMoreUserSubmissions({ problemId: 4, offset: 50, limit: 25 }),
    ).rejects.toThrow("db unavailable")
  })
})
