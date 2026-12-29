import { beforeEach, describe, expect, it, vi } from "vitest"

const authMock = vi.fn().mockResolvedValue({ user: { id: "u-1" } })
const isKnownProblemMock = vi.fn().mockResolvedValue(true)
const getProblemSlugFromIdMock = vi.fn().mockResolvedValue("sample-problem")
const getProblemInfoMock = vi.fn().mockResolvedValue({
  id: 1,
  slug: "sample-problem",
  testcases: [{ id: 1 }, { id: 2 }],
})
const countPendingTestcasesMock = vi.fn().mockResolvedValue(0)
const checkSubmissionRateLimitMock = vi.fn()
const isAcceptingExamAnswerMock = vi.fn()
const linkExamAnswerMock = vi.fn()
const insertSubmissionValuesSpy = vi.fn()
const insertReturningSpy = vi.fn().mockResolvedValue([{ id: 77 }])
const insertQueueValuesSpy = vi.fn().mockResolvedValue([])

const mockTx = {
  insert: vi.fn((table: unknown) => {
    if (table === "submissions_table") {
      return {
        values: vi.fn((values: unknown) => {
          insertSubmissionValuesSpy(values)
          return { returning: insertReturningSpy }
        }),
      }
    }
    return {
      values: insertQueueValuesSpy,
    }
  }),
}

vi.mock("@easyshell/db/schema", () => ({
  submissions: "submissions_table",
  submissionTestcaseQueue: "queue_table",
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/exam-attempts", () => ({
  EXAM_ENDED_MESSAGE: "ended",
  isAcceptingExamAnswer: isAcceptingExamAnswerMock,
  linkExamAnswer: linkExamAnswerMock,
}))

vi.mock("@/lib/server/problems", () => ({
  isKnownProblem: isKnownProblemMock,
  getProblemSlugFromId: getProblemSlugFromIdMock,
  getProblemInfo: getProblemInfoMock,
}))

vi.mock("@/lib/server/rate-limit", () => ({
  checkSubmissionRateLimit: checkSubmissionRateLimitMock,
}))

vi.mock("@/lib/server/user-limits", () => ({
  MAX_PENDING_TESTCASES: 20,
  ANONYMOUS_MAX_PENDING_TESTCASES: 5,
  getMaxPendingTestcases: (isAnonymous = false) => (isAnonymous ? 5 : 20),
  countPendingTestcases: countPendingTestcasesMock,
  withUserLock: vi.fn(
    async <T>(
      _userId: string,
      _scope: string,
      fn: (tx: typeof mockTx) => Promise<T>,
    ): Promise<T> => fn(mockTx),
  ),
}))

const { newSubmission } = await import("@/lib/server/actions/new-submission")

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: "u-1" } })
  isKnownProblemMock.mockResolvedValue(true)
  getProblemSlugFromIdMock.mockResolvedValue("sample-problem")
  getProblemInfoMock.mockResolvedValue({
    id: 1,
    slug: "sample-problem",
    testcases: [{ id: 1 }, { id: 2 }],
  })
  countPendingTestcasesMock.mockResolvedValue(0)
  checkSubmissionRateLimitMock.mockResolvedValue({
    allowed: true,
    remaining: 59,
    limit: 60,
    windowMs: 60 * 60 * 1000,
  })
  insertReturningSpy.mockResolvedValue([{ id: 77 }])
  insertQueueValuesSpy.mockResolvedValue([])
})

describe("newSubmission", () => {
  it("creates a submission and enqueues testcases when allowed", async () => {
    const res = await newSubmission({ problemId: 1, input: "ls -la" })

    expect(res).toEqual({ submissionId: 77 })
    expect(checkSubmissionRateLimitMock).toHaveBeenCalledWith("u-1", {
      executor: mockTx,
      isAnonymous: false,
    })
    expect(insertQueueValuesSpy).toHaveBeenCalledWith([
      { submissionId: 77, testcaseId: 1, status: "pending" },
      { submissionId: 77, testcaseId: 2, status: "pending" },
    ])
  })

  it("enforces stricter pending testcase cap (5) and anonymous rate limit for guest users", async () => {
    authMock.mockResolvedValueOnce({
      user: { id: "anon-1", isAnonymous: true },
    })
    // 4 pending + 2 new testcases = 6 > 5 (anonymous cap), even though < 20 (registered cap)
    countPendingTestcasesMock.mockResolvedValueOnce(4)

    const res = await newSubmission({ problemId: 1, input: "ls -la" })

    expect(checkSubmissionRateLimitMock).toHaveBeenCalledWith("anon-1", {
      executor: mockTx,
      isAnonymous: true,
    })
    expect(res).toBeNull()
    expect(mockTx.insert).not.toHaveBeenCalled()
  })

  it("returns rate_limited without inserting rows when hourly limit is exceeded", async () => {
    checkSubmissionRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      limit: 60,
      windowMs: 60 * 60 * 1000,
      retryAfterSeconds: 600,
      message:
        "You have reached the submission rate limit (60 per hour). Please wait about 10 minutes and try again.",
    })

    const res = await newSubmission({ problemId: 1, input: "ls -la" })

    expect(res).toEqual({
      error: "rate_limited",
      retryAfterSeconds: 600,
      message:
        "You have reached the submission rate limit (60 per hour). Please wait about 10 minutes and try again.",
    })
    expect(countPendingTestcasesMock).not.toHaveBeenCalled()
    expect(mockTx.insert).not.toHaveBeenCalled()
  })

  it("returns null when pending testcase cap would be exceeded", async () => {
    countPendingTestcasesMock.mockResolvedValueOnce(19)

    const res = await newSubmission({ problemId: 1, input: "ls -la" })

    expect(res).toBeNull()
    expect(mockTx.insert).not.toHaveBeenCalled()
  })

  it("returns null for unauthenticated callers or blank input", async () => {
    authMock.mockResolvedValueOnce(null)
    expect(await newSubmission({ problemId: 1, input: "ls" })).toBeNull()
    expect(await newSubmission({ problemId: 1, input: "   " })).toBeNull()
    expect(checkSubmissionRateLimitMock).not.toHaveBeenCalled()
  })

  it("rejects live_verify problems cleanly without locking or enqueuing batch jobs", async () => {
    getProblemInfoMock.mockResolvedValueOnce({
      id: 1,
      slug: "sample-problem",
      grading_mode: "live_verify",
      testcases: [{ id: 1 }],
    })

    const res = await newSubmission({ problemId: 1, input: "ls -la" })

    // Deliberate copy update: aligned error copy with the renamed "Submit & Evaluate" button.
    expect(res).toEqual({
      error: "unsupported_grading_mode",
      message:
        "This problem uses live environment verification. Open the terminal and click Submit & Evaluate instead.",
    })
    expect(checkSubmissionRateLimitMock).not.toHaveBeenCalled()
    expect(countPendingTestcasesMock).not.toHaveBeenCalled()
    expect(mockTx.insert).not.toHaveBeenCalled()
  })

  it("links an exam answer, and stores when it was received", async () => {
    isAcceptingExamAnswerMock.mockResolvedValueOnce(true)
    const before = Date.now()
    expect(
      await newSubmission({ problemId: 1, input: "ls", examQuestionId: 9 }),
    ).toEqual({ submissionId: 77 })

    const { receivedAt } = isAcceptingExamAnswerMock.mock.calls[0]![1] as {
      receivedAt: Date
    }
    expect(receivedAt.getTime()).toBeGreaterThanOrEqual(before)
    expect(isAcceptingExamAnswerMock).toHaveBeenCalledWith(mockTx, {
      questionId: 9,
      userId: "u-1",
      problemId: 1,
      receivedAt,
    })
    expect(insertSubmissionValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({ submittedAt: receivedAt }),
    )
    expect(linkExamAnswerMock).toHaveBeenCalledWith(mockTx, {
      submissionId: 77,
      questionId: 9,
    })
  })

  it("refuses an exam answer once the exam has ended", async () => {
    isAcceptingExamAnswerMock.mockResolvedValueOnce(false)
    expect(
      await newSubmission({ problemId: 1, input: "ls", examQuestionId: 9 }),
    ).toEqual({ error: "exam_ended", message: "ended" })
    expect(mockTx.insert).not.toHaveBeenCalled()
  })
})
