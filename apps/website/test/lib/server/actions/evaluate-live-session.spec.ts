import { beforeEach, describe, expect, it, vi } from "vitest"

const authMock = vi.fn()
const coordinatorEvaluateSessionMock = vi.fn()
const recordUserDailySolveMock = vi.fn()

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/coordinator", () => ({
  coordinatorEvaluateSession: coordinatorEvaluateSessionMock,
}))

vi.mock("@/lib/server/daily-activity", () => ({
  recordUserDailySolve: recordUserDailySolveMock,
}))

vi.mock("@/lib/server/daily-challenge", () => ({
  getUtcDateString: () => "2026-12-10",
}))

const { evaluateLiveSession } =
  await import("@/lib/server/actions/evaluate-live-session")

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: "u-1" } })
  recordUserDailySolveMock.mockResolvedValue(undefined)
})

describe("evaluateLiveSession", () => {
  it("returns structured checks and records daily solve when passed", async () => {
    const result = {
      passed: true,
      score: 2,
      max_score: 2,
      checks: [
        { name: "Check A", passed: true },
        { name: "Check B", passed: true },
      ],
    }
    coordinatorEvaluateSessionMock.mockResolvedValueOnce({
      status: "success",
      submission_id: 900,
      testcase_id: 1,
      result,
    })

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "success",
      submissionId: 900,
      testcaseId: 1,
      result,
    })
    expect(coordinatorEvaluateSessionMock).toHaveBeenCalledWith({
      sessionId: 42,
      userId: "u-1",
    })
    expect(recordUserDailySolveMock).toHaveBeenCalledWith("u-1", "2026-12-10")
  })

  it("does not record daily solve when verification fails", async () => {
    const result = {
      passed: false,
      score: 1,
      max_score: 2,
      checks: [
        { name: "Check A", passed: true },
        { name: "Check B", passed: false, message: "missing file" },
      ],
    }
    coordinatorEvaluateSessionMock.mockResolvedValueOnce({
      status: "success",
      submission_id: 901,
      testcase_id: 1,
      result,
    })

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "success",
      submissionId: 901,
      testcaseId: 1,
      result,
    })
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
  })

  it("returns not_authenticated when signed out", async () => {
    authMock.mockResolvedValueOnce(null)

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp.status).toBe("error")
    if (resp.status === "error") {
      expect(resp.type).toBe("not_authenticated")
    }
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
  })

  it("returns invalid_session for non-positive sessionId", async () => {
    const resp = await evaluateLiveSession({ sessionId: -1 })

    expect(resp.status).toBe("error")
    if (resp.status === "error") {
      expect(resp.type).toBe("invalid_session")
    }
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
  })

  it("propagates coordinator error responses", async () => {
    coordinatorEvaluateSessionMock.mockResolvedValueOnce({
      status: "error",
      type: "took_too_long",
      message: "verification timed out",
    })

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "error",
      type: "took_too_long",
      message: "verification timed out",
    })
  })
})
