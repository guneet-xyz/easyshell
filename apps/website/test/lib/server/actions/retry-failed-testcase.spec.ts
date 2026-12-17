import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────
// Behavior change (#345 Item #7): retryFailedTestcase now enforces the pending
// testcase cap and resets the queue row atomically inside `withUserLock(user.id, "queue", ...)`
// instead of counting outside a lock and calling the coordinator RPC.
// Behavior change (Phase 0 #561): retryFailedTestcase now checks the submission's
// problem grading_mode and rejects retries on `live_verify` problems.

const {
  envState,
  authMock,
  getProblemSlugFromIdMock,
  getProblemInfoMock,
  pendingMock,
  submissionSelectLimitSpy,
  queueSelectLimitSpy,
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
  queueSelectLimitSpy: vi.fn(),
  queueUpdateSetSpy: vi.fn(),
  queueUpdateReturningSpy: vi.fn(),
  countPendingTestcasesMock: vi.fn(),
  withUserLockMock: vi.fn(),
}))

const mockTx = {
  select: vi.fn(() => ({
    from: vi.fn((table: unknown) => ({
      where: vi.fn(() => ({
        limit:
          table === "submissions_table"
            ? submissionSelectLimitSpy
            : queueSelectLimitSpy,
      })),
    })),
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
const { retryFailedTestcase } =
  await import("@/lib/server/actions/retry-failed-testcase")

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
  queueSelectLimitSpy.mockResolvedValue([{ status: "failed" }])
  queueUpdateReturningSpy.mockResolvedValue([{ testcaseId: 20 }])
  countPendingTestcasesMock.mockImplementation(async () => pendingMock.count)
  withUserLockMock.mockImplementation(
    async <T>(
      _userId: string,
      _scope: string,
      fn: (tx: typeof mockTx) => Promise<T>,
    ): Promise<T> => fn(mockTx),
  )
})

describe("retryFailedTestcase", () => {
  it("happy path: checks cap and resets queue row atomically under the per-user queue lock", async () => {
    pendingMock.count = 19

    const result = await retryFailedTestcase({
      submissionId: 10,
      testcaseId: 20,
    })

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
    expect(result).toEqual({ status: "queued" })
  })

  it("returns null without updating when registered user is at maxPendingTestcases", async () => {
    pendingMock.count = 20

    const result = await retryFailedTestcase({
      submissionId: 10,
      testcaseId: 20,
    })

    expect(result).toBeNull()
    expect(withUserLockMock).toHaveBeenCalledWith(
      "u-1",
      "queue",
      expect.any(Function),
    )
    expect(countPendingTestcasesMock).toHaveBeenCalledWith("u-1", mockTx)
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("enforces stricter anonymous queue cap (5) inside withUserLock", async () => {
    authMock.mockResolvedValueOnce({
      user: { id: "anon-1", isAnonymous: true },
    })
    submissionSelectLimitSpy.mockResolvedValueOnce([
      { userId: "anon-1", problemId: 1 },
    ])
    pendingMock.count = 5

    const result = await retryFailedTestcase({
      submissionId: 10,
      testcaseId: 20,
    })

    expect(result).toBeNull()
    expect(withUserLockMock).toHaveBeenCalledWith(
      "anon-1",
      "queue",
      expect.any(Function),
    )
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("returns null (no throw) when auth() returns null", async () => {
    authMock.mockResolvedValueOnce(null)

    const result = await retryFailedTestcase({
      submissionId: 10,
      testcaseId: 20,
    })

    expect(result).toBeNull()
    expect(withUserLockMock).not.toHaveBeenCalled()
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("throws Error('forbidden') when submission belongs to another user", async () => {
    submissionSelectLimitSpy.mockResolvedValueOnce([{ userId: "other-user" }])

    await expect(
      retryFailedTestcase({ submissionId: 10, testcaseId: 20 }),
    ).rejects.toThrow("forbidden")
    expect(countPendingTestcasesMock).not.toHaveBeenCalled()
    expect(mockTx.update).not.toHaveBeenCalled()
  })

  it("throws when submission or queue row is not found or IDs are invalid", async () => {
    submissionSelectLimitSpy.mockResolvedValueOnce([])
    await expect(
      retryFailedTestcase({ submissionId: 10, testcaseId: 20 }),
    ).rejects.toThrow("submission not found")

    queueSelectLimitSpy.mockResolvedValueOnce([])
    await expect(
      retryFailedTestcase({ submissionId: 10, testcaseId: 20 }),
    ).rejects.toThrow("submission not found")

    await expect(
      retryFailedTestcase({ submissionId: 0, testcaseId: 20 }),
    ).rejects.toThrow("submission not found")
  })

  it("throws when testcase is not in failed state (initial check or concurrent update)", async () => {
    queueSelectLimitSpy.mockResolvedValueOnce([{ status: "pending" }])
    await expect(
      retryFailedTestcase({ submissionId: 10, testcaseId: 20 }),
    ).rejects.toThrow("cannot retry: testcase is not in failed state")
    expect(mockTx.update).not.toHaveBeenCalled()

    queueSelectLimitSpy.mockResolvedValueOnce([{ status: "failed" }])
    queueUpdateReturningSpy.mockResolvedValueOnce([])
    await expect(
      retryFailedTestcase({ submissionId: 10, testcaseId: 20 }),
    ).rejects.toThrow("cannot retry: testcase is not in failed state")
  })

  it("rejects retries on problems migrated to live_verify without updating the queue", async () => {
    getProblemInfoMock.mockResolvedValueOnce({
      id: 1,
      slug: "sample-problem",
      grading_mode: "live_verify",
    })

    await expect(
      retryFailedTestcase({ submissionId: 10, testcaseId: 20 }),
    ).rejects.toThrow(
      "cannot retry: problem uses live environment verification",
    )
    expect(queueSelectLimitSpy).not.toHaveBeenCalled()
    expect(countPendingTestcasesMock).not.toHaveBeenCalled()
    expect(mockTx.update).not.toHaveBeenCalled()
  })
})
