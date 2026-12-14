import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks MUST be registered before importing the SUT ──────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    ADMIN_EMAILS: "admin@test.local",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const mockTx = { __tx: "live-eval-tx" }
const authMock = vi.fn()
const coordinatorEvaluateSessionMock = vi.fn()
const recordUserDailySolveMock = vi.fn()
const checkSubmissionRateLimitMock = vi.fn()
const tryWithUserLockMock = vi.fn()

vi.mock("@/env", () => ({
  env: envState,
}))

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

vi.mock("@/lib/server/rate-limit", () => ({
  checkSubmissionRateLimit: checkSubmissionRateLimitMock,
}))

vi.mock("@/lib/server/user-limits", () => ({
  tryWithUserLock: tryWithUserLockMock,
}))

// ─── SUT import (dynamic, after mocks) ──────────────────────────────────────
const { evaluateLiveSession } =
  await import("@/lib/server/actions/evaluate-live-session")

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: "u-1", isAnonymous: false } })
  recordUserDailySolveMock.mockResolvedValue(undefined)
  checkSubmissionRateLimitMock.mockResolvedValue({
    allowed: true,
    remaining: 59,
    limit: 60,
    windowMs: 60 * 60 * 1000,
  })
  tryWithUserLockMock.mockImplementation(
    async (
      _userId: string,
      _scope: string,
      fn: (tx: typeof mockTx) => Promise<unknown>,
    ) => ({
      acquired: true,
      value: await fn(mockTx),
    }),
  )
})

describe("evaluateLiveSession", () => {
  it("acquires per-user lock, enforces submission rate limit, returns structured checks, and records daily solve when passed", async () => {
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
    expect(tryWithUserLockMock).toHaveBeenCalledWith(
      "u-1",
      "live-evaluation",
      expect.any(Function),
    )
    expect(checkSubmissionRateLimitMock).toHaveBeenCalledWith("u-1", {
      executor: mockTx,
      isAnonymous: false,
    })
    expect(coordinatorEvaluateSessionMock).toHaveBeenCalledWith({
      sessionId: 42,
      userId: "u-1",
    })
    expect(recordUserDailySolveMock).toHaveBeenCalledWith("u-1", "2026-12-10")
  })

  it("passes isAnonymous=true to checkSubmissionRateLimit for guest users (#528)", async () => {
    authMock.mockResolvedValueOnce({
      user: { id: "anon-1", isAnonymous: true },
    })
    const result = {
      passed: false,
      score: 0,
      max_score: 2,
      checks: [{ name: "Check A", passed: false }],
    }
    coordinatorEvaluateSessionMock.mockResolvedValueOnce({
      status: "success",
      submission_id: 902,
      testcase_id: 1,
      result,
    })

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp.status).toBe("success")
    expect(checkSubmissionRateLimitMock).toHaveBeenCalledWith("anon-1", {
      executor: mockTx,
      isAnonymous: true,
    })
  })

  it("rejects with rate_limited and never calls coordinatorEvaluateSession when submission rate limit is exceeded (#528)", async () => {
    checkSubmissionRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      limit: 5,
      windowMs: 60 * 60 * 1000,
      retryAfterSeconds: 600,
      message:
        "You have reached the submission rate limit (5 per hour). Please wait about 10 minutes and try again. Sign in for higher limits.",
    })
    authMock.mockResolvedValueOnce({
      user: { id: "anon-1", isAnonymous: true },
    })

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "error",
      type: "rate_limited",
      retryAfterSeconds: 600,
      message:
        "You have reached the submission rate limit (5 per hour). Please wait about 10 minutes and try again. Sign in for higher limits.",
    })
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
  })

  it("rejects with evaluation_in_progress when a concurrent evaluation lock is already held (#528)", async () => {
    tryWithUserLockMock.mockResolvedValueOnce({ acquired: false })

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "error",
      type: "evaluation_in_progress",
      message:
        "An evaluation is already in progress. Please wait for it to finish.",
    })
    expect(checkSubmissionRateLimitMock).not.toHaveBeenCalled()
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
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
    expect(tryWithUserLockMock).not.toHaveBeenCalled()
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
  })

  it("returns invalid_session for non-positive sessionId", async () => {
    const resp = await evaluateLiveSession({ sessionId: -1 })

    expect(resp.status).toBe("error")
    if (resp.status === "error") {
      expect(resp.type).toBe("invalid_session")
    }
    expect(tryWithUserLockMock).not.toHaveBeenCalled()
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
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
  })
})
