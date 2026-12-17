import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────
// Behavior change (#345 Item #7): retryAllFailedTestcases now counts both
// existing pending testcases and the exact failed testcase count atomically
// inside `withUserLock(user.id, "queue", ...)` before resetting those rows.
// Behavior change (Phase 0 #561): retryAllFailedTestcases now checks the
// submission's problem grading_mode and rejects retries on `live_verify` problems.

const {
  envState,
  authMock,
  getProblemSlugFromIdMock,
  getProblemInfoMock,
  pendingMock,
  submissionSelectLimitSpy,
  failedRowsSelectWhereSpy,
  queueUpdateSetSpy,
  queueUpdateReturningSpy,
  countPendingTestcasesMock,
  withUserLockMock,
} = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://localhost:4100",
    WEBSITE_TOKEN: "tok",
    NODE_ENV: "test",
  },
  authMock: vi.fn(),
  getProblemSlugFromIdMock: vi.fn(),
  getProblemInfoMock: vi.fn(),
  pendingMock: { count: 0 },
  submissionSelectLimitSpy: vi.fn(),
  failedRowsSelectWhereSpy: vi.fn(),
  queueUpdateSetSpy: vi.fn(),
  queueUpdateReturningSpy: vi.fn(),
  countPendingTestcasesMock: vi.fn(),
  withUserLockMock: vi.fn(),
}))

const mockTx = {
  select: vi.fn(() => ({
    from: vi.fn((table: unknown) => {
      if (table === "submissions_table") {
        return {
          where: vi.fn(() => ({
            limit: submissionSelectLimitSpy,
          })),
        }
      }
      return {
        where: failedRowsSelectWhereSpy,
      }
    }),
  })),
  update: vi.fn(() => ({
    set: vi.fn((values: unknown) => {
      queueUpdateSetSpy(values)
      return {
        where: vi.fn(() => ({
          returning: queueUpdateReturningSpy,
        })),
      }
    }),
  })),
  delete: vi.fn(() => ({
    where: vi.fn().mockResolvedValue([]),
  })),
}

vi.mock("@/env", () => ({
  env: envState,
}))

vi.mock("@easyshell/db/schema", () => ({
  submissions: "submissions_table",
  submissionTestcaseQueue: "queue_table",
  submissionTestcases: "submission_testcases_table",
}))

vi.mock("@/lib/server/user-limits", () => ({
  MAX_PENDING_TESTCASES: 20,
  ANONYMOUS_MAX_PENDING_TESTCASES: 5,
  getMaxPendingTestcases: (isAnonymous = false) => (isAnonymous ? 5 : 20),
  countPendingTestcases: countPendingTestcasesMock,
  withUserLock: withUserLockMock,
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/problems", () => ({
  getProblemSlugFromId: getProblemSlugFromIdMock,
  getProblemInfo: getProblemInfoMock,
}))

// ─── SUT import (dynamic, after mocks) ──────────────────────────────────────
const { retryAllFailedTestcases } =
  await import("@/lib/server/actions/retry-all-failed-testcases")

beforeEach(() => {
  vi.clearAllMocks()
  pendingMock.count = 0
  authMock.mockResolvedValue({ user: { id: "u-1", isAnonymous: false } })
  getProblemSlugFromIdMock.mockResolvedValue("sample-problem")
  getProblemInfoMock.mockResolvedValue({
    id: 1,
    slug: "sample-problem",
    grading_mode: "script",
  })
  submissionSelectLimitSpy.mockResolvedValue([{ userId: "u-1", problemId: 1 }])
  failedRowsSelectWhereSpy.mockResolvedValue([
    { testcaseId: 1 },
    { testcaseId: 2 },
  ])
  queueUpdateReturningSpy.mockResolvedValue([
    { testcaseId: 1 },
    { testcaseId: 2 },
  ])
  countPendingTestcasesMock.mockImplementation(async () => pendingMock.count)
  withUserLockMock.mockImplementation(
    async <T>(
      _userId: string,
      _scope: string,
      fn: (tx: typeof mockTx) => Promise<T>,
    ): Promise<T> => fn(mockTx),
  )
})

describe("retryAllFailedTestcases", () => {
  it("happy path: checks pending + failedCount inside withUserLock and requeues failed rows", async () => {
    pendingMock.count = 18 // 18 + 2 failed = 20 (exact cap boundary)

    const result = await retryAllFailedTestcases({ submissionId: 42 })

    expect(authMock).toHaveBeenCalledTimes(1)
    expect(withUserLockMock).toHaveBeenCalledWith(
      "u-1",
      "queue",
      expect.any(Function),
    )
    expect(countPendingTestcasesMock).toHaveBeenCalledWith("u-1", mockTx)
    expect(queueUpdateSetSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "pending",
        attempts: 0,
        lastError: null,
        claimedAt: null,
        claimedBy: null,
        updatedAt: expect.any(Date),
      }),
    )
    expect(mockTx.delete).toHaveBeenCalledWith("submission_testcases_table")
    expect(result).toEqual({ status: "queued", requeued_count: 2 })
  })

  it("rejects (returns null) without updating when pendingCount + failedCount > maxPendingTestcases", async () => {
    // 18 pending + 3 failed = 21 > 20: previously slipped past `pending >= 20`.
    pendingMock.count = 18
    failedRowsSelectWhereSpy.mockResolvedValueOnce([
      { testcaseId: 1 },
      { testcaseId: 2 },
      { testcaseId: 3 },
    ])

    const result = await retryAllFailedTestcases({ submissionId: 42 })

    expect(result).toBeNull()
    expect(withUserLockMock).toHaveBeenCalledWith(
      "u-1",
      "queue",
      expect.any(Function),
    )
    expect(countPendingTestcasesMock).toHaveBeenCalledWith("u-1", mockTx)
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("enforces stricter anonymous queue cap (5) using pendingCount + failedCount", async () => {
    authMock.mockResolvedValueOnce({
      user: { id: "anon-1", isAnonymous: true },
    })
    submissionSelectLimitSpy.mockResolvedValueOnce([
      { userId: "anon-1", problemId: 1 },
    ])
    pendingMock.count = 4
    // 4 pending + 2 failed = 6 > 5 (anonymous cap)

    const result = await retryAllFailedTestcases({ submissionId: 42 })

    expect(result).toBeNull()
    expect(withUserLockMock).toHaveBeenCalledWith(
      "anon-1",
      "queue",
      expect.any(Function),
    )
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("returns requeued_count=0 cleanly without updating when submission has 0 failed testcases", async () => {
    pendingMock.count = 20
    failedRowsSelectWhereSpy.mockResolvedValueOnce([])

    const result = await retryAllFailedTestcases({ submissionId: 42 })

    expect(result).toEqual({ status: "queued", requeued_count: 0 })
    expect(countPendingTestcasesMock).not.toHaveBeenCalled()
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("returns null (no throw) when auth() returns null", async () => {
    authMock.mockResolvedValueOnce(null)

    const result = await retryAllFailedTestcases({ submissionId: 42 })

    expect(result).toBeNull()
    expect(withUserLockMock).not.toHaveBeenCalled()
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("throws Error('forbidden') when submission belongs to another user", async () => {
    submissionSelectLimitSpy.mockResolvedValueOnce([{ userId: "other-user" }])

    await expect(retryAllFailedTestcases({ submissionId: 42 })).rejects.toThrow(
      "forbidden",
    )
    expect(countPendingTestcasesMock).not.toHaveBeenCalled()
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("throws Error('submission not found') when submission does not exist or ID is invalid", async () => {
    submissionSelectLimitSpy.mockResolvedValueOnce([])
    await expect(retryAllFailedTestcases({ submissionId: 42 })).rejects.toThrow(
      "submission not found",
    )

    await expect(retryAllFailedTestcases({ submissionId: -5 })).rejects.toThrow(
      "submission not found",
    )
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("rejects retries on problems migrated to live_verify without updating the queue", async () => {
    getProblemInfoMock.mockResolvedValueOnce({
      id: 1,
      slug: "sample-problem",
      grading_mode: "live_verify",
    })

    await expect(retryAllFailedTestcases({ submissionId: 42 })).rejects.toThrow(
      "cannot retry: problem uses live environment verification",
    )
    expect(failedRowsSelectWhereSpy).not.toHaveBeenCalled()
    expect(countPendingTestcasesMock).not.toHaveBeenCalled()
    expect(mockTx.update).not.toHaveBeenCalled()
  })
})
