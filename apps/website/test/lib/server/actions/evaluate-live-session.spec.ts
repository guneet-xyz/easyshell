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

const events: string[] = []
const txDeleteWhereSpy = vi.fn()
const txSelectLimitSpy = vi.fn()
const txInsertValuesSpy = vi.fn()
const dbDeleteWhereSpy = vi.fn()

const mockTx = {
  delete: vi.fn(() => ({
    where: vi.fn(async (arg: unknown) => {
      events.push("tx.delete")
      return txDeleteWhereSpy(arg)
    }),
  })),
  select: vi.fn(() => ({
    from: vi.fn(() => ({
      where: vi.fn(() => ({
        limit: vi.fn(async (n: number) => {
          events.push("tx.select")
          return txSelectLimitSpy(n)
        }),
      })),
    })),
  })),
  update: vi.fn(() => ({
    set: vi.fn((values: unknown) => ({
      where: vi.fn(async () => {
        events.push("tx.update")
        txUpdateSetSpy(values)
      }),
    })),
  })),
  insert: vi.fn(() => ({
    values: vi.fn(async (vals: unknown) => {
      events.push("tx.insert")
      return txInsertValuesSpy(vals)
    }),
  })),
}

const isAcceptingExamAnswerMock = vi.fn()
const linkExamAnswerMock = vi.fn()
const txUpdateSetSpy = vi.fn()
const authMock = vi.fn()
const coordinatorEvaluateSessionMock = vi.fn()
const recordUserDailySolveMock = vi.fn()
const isFirstTrySubmissionMock = vi.fn()
const checkSubmissionRateLimitMock = vi.fn()
const withUserLockMock = vi.fn()

vi.mock("@/env", () => ({
  env: envState,
}))

vi.mock("@easyshell/db/schema", () => ({
  submissions: { id: "id" },
  terminalSessions: { id: "id", problemId: "problem_id" },
  verification: {
    id: "id",
    identifier: "identifier",
    value: "value",
    createdAt: "created_at",
    updatedAt: "updated_at",
    expiresAt: "expires_at",
  },
}))

vi.mock("@/db", () => ({
  db: {
    transaction: (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx),
    delete: vi.fn(() => ({
      where: vi.fn(async (arg: unknown) => {
        events.push("db.delete")
        return dbDeleteWhereSpy(arg)
      }),
    })),
  },
}))

vi.mock("@/lib/server/exam-attempts", () => ({
  EXAM_ENDED_MESSAGE: "ended",
  isAcceptingExamAnswer: isAcceptingExamAnswerMock,
  linkExamAnswer: linkExamAnswerMock,
  liveEvaluationLeaseIdentifier: (userId: string) => `live-eval-lock:${userId}`,
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/coordinator", () => ({
  coordinatorEvaluateSession: vi.fn(async (args: unknown) => {
    events.push("coordinatorEvaluateSession")
    return coordinatorEvaluateSessionMock(args)
  }),
}))

vi.mock("@/lib/server/daily-activity", () => ({
  recordUserDailySolve: recordUserDailySolveMock,
}))

vi.mock("@/lib/server/daily-challenge", () => ({
  getUtcDateString: () => "2026-12-10",
}))

vi.mock("@/lib/server/queries", () => ({
  isFirstTrySubmission: isFirstTrySubmissionMock,
}))

vi.mock("@/lib/server/rate-limit", () => ({
  checkSubmissionRateLimit: checkSubmissionRateLimitMock,
}))

vi.mock("@/lib/server/user-limits", () => ({
  withUserLock: withUserLockMock,
}))

// ─── SUT import (dynamic, after mocks) ──────────────────────────────────────
const { evaluateLiveSession } =
  await import("@/lib/server/actions/evaluate-live-session")

beforeEach(() => {
  vi.clearAllMocks()
  events.length = 0
  authMock.mockResolvedValue({ user: { id: "u-1", isAnonymous: false } })
  recordUserDailySolveMock.mockResolvedValue(undefined)
  isFirstTrySubmissionMock.mockResolvedValue(false)
  txDeleteWhereSpy.mockResolvedValue([])
  txSelectLimitSpy.mockResolvedValue([])
  txInsertValuesSpy.mockResolvedValue([])
  dbDeleteWhereSpy.mockResolvedValue([])
  checkSubmissionRateLimitMock.mockResolvedValue({
    allowed: true,
    remaining: 59,
    limit: 60,
    windowMs: 60 * 60 * 1000,
  })
  withUserLockMock.mockImplementation(
    async (
      _userId: string,
      _scope: string,
      fn: (tx: typeof mockTx) => Promise<unknown>,
    ) => {
      events.push("lock.begin")
      const res = await fn(mockTx)
      events.push("lock.commit")
      return res
    },
  )
})

describe("evaluateLiveSession", () => {
  it("acquires a short-transaction lease, releases the DB transaction before calling coordinatorEvaluateSession, cleans up the lease, and records daily solve", async () => {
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
    expect(withUserLockMock).toHaveBeenCalledWith(
      "u-1",
      "live-evaluation",
      expect.any(Function),
    )
    expect(checkSubmissionRateLimitMock).toHaveBeenCalledWith("u-1", {
      executor: mockTx,
      isAnonymous: false,
    })
    expect(txInsertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: "live-eval-lock:u-1",
        id: expect.any(String),
        value: expect.any(String),
        expiresAt: expect.any(Date),
      }),
    )
    // Verify the short lock transaction committed BEFORE coordinatorEvaluateSession ran,
    // and the lease row was deleted in `finally` AFTER coordinatorEvaluateSession returned.
    expect(events).toEqual([
      "lock.begin",
      "tx.delete",
      "tx.select",
      "tx.insert",
      "lock.commit",
      "coordinatorEvaluateSession",
      "db.delete",
    ])
    expect(coordinatorEvaluateSessionMock).toHaveBeenCalledWith({
      sessionId: 42,
      userId: "u-1",
    })
    expect(dbDeleteWhereSpy).toHaveBeenCalledTimes(1)
    expect(recordUserDailySolveMock).toHaveBeenCalledWith("u-1", "2026-12-10")
  })

  it("evicts expired stale leases and allows a fresh evaluation to proceed (#528)", async () => {
    // Expired rows are pruned by tx.delete first, leaving tx.select empty.
    txDeleteWhereSpy.mockResolvedValueOnce([{ id: "stale-lease-id" }])
    txSelectLimitSpy.mockResolvedValueOnce([])
    const result = {
      passed: true,
      score: 1,
      max_score: 1,
      checks: [{ name: "Check A", passed: true }],
    }
    coordinatorEvaluateSessionMock.mockResolvedValueOnce({
      status: "success",
      submission_id: 905,
      testcase_id: 1,
      result,
    })

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "success",
      submissionId: 905,
      testcaseId: 1,
      result,
    })
    expect(txDeleteWhereSpy).toHaveBeenCalledTimes(1)
    expect(txInsertValuesSpy).toHaveBeenCalledTimes(1)
    expect(dbDeleteWhereSpy).toHaveBeenCalledTimes(1)
  })

  it("rejects with evaluation_in_progress when an active lease already exists without calling coordinatorEvaluateSession (#528)", async () => {
    txSelectLimitSpy.mockResolvedValueOnce([{ id: "active-lease-1" }])

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "error",
      type: "evaluation_in_progress",
      message:
        "An evaluation is already in progress. Please wait for it to finish.",
    })
    expect(checkSubmissionRateLimitMock).not.toHaveBeenCalled()
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
    expect(dbDeleteWhereSpy).not.toHaveBeenCalled()
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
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

  it("rejects with rate_limited without inserting a lease or calling coordinatorEvaluateSession (#528)", async () => {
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
    expect(txInsertValuesSpy).not.toHaveBeenCalled()
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
    expect(dbDeleteWhereSpy).not.toHaveBeenCalled()
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
  })

  it("still releases the lease in finally when coordinatorEvaluateSession throws", async () => {
    coordinatorEvaluateSessionMock.mockRejectedValueOnce(
      new Error("coordinator connection reset"),
    )

    await expect(evaluateLiveSession({ sessionId: 42 })).rejects.toThrow(
      "coordinator connection reset",
    )

    expect(txInsertValuesSpy).toHaveBeenCalledTimes(1)
    expect(dbDeleteWhereSpy).toHaveBeenCalledTimes(1)
    expect(events).toEqual([
      "lock.begin",
      "tx.delete",
      "tx.select",
      "tx.insert",
      "lock.commit",
      "coordinatorEvaluateSession",
      "db.delete",
    ])
  })

  it("does not mask evaluation results if lease cleanup fails in finally", async () => {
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
    dbDeleteWhereSpy.mockRejectedValueOnce(new Error("transient db error"))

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
    expect(withUserLockMock).not.toHaveBeenCalled()
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
  })

  it("returns invalid_session for non-positive sessionId", async () => {
    const resp = await evaluateLiveSession({ sessionId: -1 })

    expect(resp.status).toBe("error")
    if (resp.status === "error") {
      expect(resp.type).toBe("invalid_session")
    }
    expect(withUserLockMock).not.toHaveBeenCalled()
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
  })

  it("propagates coordinator error responses and releases the lease", async () => {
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
    expect(dbDeleteWhereSpy).toHaveBeenCalledTimes(1)
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
  })

  it("includes firstTry: true when a passing live verification is the user's first graded attempt", async () => {
    const result = {
      passed: true,
      score: 100,
      max_score: 100,
      checks: [{ name: "Service active", passed: true }],
    }
    coordinatorEvaluateSessionMock.mockResolvedValueOnce({
      status: "success",
      submission_id: 910,
      testcase_id: 1,
      result,
    })
    isFirstTrySubmissionMock.mockResolvedValueOnce(true)

    const resp = await evaluateLiveSession({ sessionId: 42 })

    expect(resp).toEqual({
      status: "success",
      submissionId: 910,
      testcaseId: 1,
      result,
      firstTry: true,
    })
    expect(isFirstTrySubmissionMock).toHaveBeenCalledWith("u-1", 910)
  })

  it("counts an exam answer from when it was asked for, and says it is being checked until it is stored", async () => {
    txSelectLimitSpy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ problemId: 91 }])
    isAcceptingExamAnswerMock.mockResolvedValueOnce(true)
    let evaluationStarted = 0
    coordinatorEvaluateSessionMock.mockImplementationOnce(async () => {
      evaluationStarted = Date.now()
      await new Promise((resolve) => setTimeout(resolve, 20))
      return {
        status: "success",
        submission_id: 900,
        testcase_id: 1,
        result: { passed: false, score: 1, max_score: 2, checks: [] },
      }
    })

    await evaluateLiveSession({ sessionId: 42, examQuestionId: 9 })

    const { receivedAt } = isAcceptingExamAnswerMock.mock.calls[0]![1] as {
      receivedAt: Date
    }
    expect(receivedAt.getTime()).toBeLessThanOrEqual(evaluationStarted)
    expect(isAcceptingExamAnswerMock).toHaveBeenCalledWith(mockTx, {
      questionId: 9,
      userId: "u-1",
      problemId: 91,
      receivedAt,
    })
    expect(txInsertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({ value: "9" }),
    )
    expect(txUpdateSetSpy).toHaveBeenCalledWith({ submittedAt: receivedAt })
    expect(linkExamAnswerMock).toHaveBeenCalledWith(mockTx, {
      submissionId: 900,
      questionId: 9,
    })
    expect(events.slice(-3)).toEqual([
      "coordinatorEvaluateSession",
      "tx.update",
      "db.delete",
    ])
  })

  it("doesn't evaluate an answer once the exam has ended", async () => {
    txSelectLimitSpy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ problemId: 91 }])
    isAcceptingExamAnswerMock.mockResolvedValueOnce(false)
    expect(
      await evaluateLiveSession({ sessionId: 42, examQuestionId: 9 }),
    ).toEqual({ status: "error", type: "exam_ended", message: "ended" })
    expect(coordinatorEvaluateSessionMock).not.toHaveBeenCalled()
  })
})
