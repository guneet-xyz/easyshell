import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

const authMock = vi.fn()
vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

const recordUserDailySolveMock = vi.fn()
vi.mock("@/lib/server/daily-activity", () => ({
  recordUserDailySolve: recordUserDailySolveMock,
}))

const selectResultQueue: Array<unknown> = []
const selectSpy = vi.fn()
const insertSpy = vi.fn()
const updateSpy = vi.fn()

function nextSelectResult(): Promise<unknown> {
  if (selectResultQueue.length === 0) {
    return Promise.resolve([])
  }
  return Promise.resolve(selectResultQueue.shift())
}

function makeSelectChain() {
  const chain: {
    from: () => typeof chain
    leftJoin: () => typeof chain
    where: () => typeof chain
    limit: () => typeof chain
    then: (
      onResolve: (v: unknown) => unknown,
      onReject?: (e: unknown) => unknown,
    ) => Promise<unknown>
  } = {
    from: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    limit: () => chain,
    then: (onResolve, onReject) => nextSelectResult().then(onResolve, onReject),
  }
  return chain
}

vi.mock("@/db", () => ({
  db: {
    select: (...args: unknown[]) => {
      selectSpy(...args)
      return makeSelectChain()
    },
    insert: (...args: unknown[]) => {
      insertSpy(...args)
      return { values: vi.fn() }
    },
    update: (...args: unknown[]) => {
      updateSpy(...args)
      return { set: vi.fn() }
    },
  },
}))

// ── Import SUT AFTER mocks are registered ─────────────────────────────────
const { getSubmissionInfo } =
  await import("../../../../src/lib/server/actions/get-submission-info")

beforeEach(() => {
  vi.clearAllMocks()
  selectResultQueue.length = 0
  authMock.mockResolvedValue({ user: { id: "user-1" } })
})

describe("getSubmissionInfo", () => {
  it("happy path: returns a fully-passed submission with ZERO DB writes (no write-on-read)", async () => {
    const submittedAt = new Date("2026-12-14T10:00:00.000Z")
    // 1st select: submission row; 2nd select: attempt count; 3rd select: testcases
    selectResultQueue.push(
      [
        {
          id: 101,
          userId: "user-1",
          problemId: 7,
          input: "echo ok",
          submittedAt,
        },
      ],
      [{ attempt: 3 }],
      [
        { id: 1, status: "finished", passed: true },
        { id: 2, status: "finished", passed: true },
      ],
    )

    const result = await getSubmissionInfo({ submissionId: 101 })

    expect(result).toEqual({
      submission: {
        id: 101,
        userId: "user-1",
        problemId: 7,
        input: "echo ok",
        submittedAt,
        attempt: 3,
      },
      testcases: [
        { id: 1, status: "finished", passed: true },
        { id: 2, status: "finished", passed: true },
      ],
    })

    // Pure read-only: strictly 3 SELECTs, zero writes, zero recordUserDailySolve calls.
    expect(selectSpy).toHaveBeenCalledTimes(3)
    expect(insertSpy).not.toHaveBeenCalled()
    expect(updateSpy).not.toHaveBeenCalled()
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
  })

  it("happy path: returns pending/failed submissions cleanly without writes", async () => {
    const submittedAt = new Date("2026-12-14T11:00:00.000Z")
    selectResultQueue.push(
      [
        {
          id: 102,
          userId: "user-1",
          problemId: 7,
          input: "echo nope",
          submittedAt,
        },
      ],
      [{ attempt: 4 }],
      [
        { id: 1, status: "finished", passed: false },
        { id: 2, status: "running", passed: null },
      ],
    )

    const result = await getSubmissionInfo({ submissionId: 102 })

    expect(result.submission.attempt).toBe(4)
    expect(result.testcases).toHaveLength(2)
    expect(insertSpy).not.toHaveBeenCalled()
    expect(updateSpy).not.toHaveBeenCalled()
    expect(recordUserDailySolveMock).not.toHaveBeenCalled()
  })

  it("happy path: returns verificationResult on live_verify testcases for inline rendering", async () => {
    const submittedAt = new Date("2026-12-14T12:00:00.000Z")
    const verificationResult = {
      passed: true,
      score: 100,
      max_score: 100,
      checks: [{ name: "Output file exists", passed: true, weight: 100 }],
    }
    selectResultQueue.push(
      [
        {
          id: 105,
          userId: "user-1",
          problemId: 7,
          input: "[live verification — session #9]",
          submittedAt,
        },
      ],
      [{ attempt: 1 }],
      [{ id: 1, status: "finished", passed: true, verificationResult }],
    )

    const result = await getSubmissionInfo({ submissionId: 105 })

    expect(result.testcases).toEqual([
      { id: 1, status: "finished", passed: true, verificationResult },
    ])
    expect(selectSpy).toHaveBeenCalledTimes(3)
    expect(insertSpy).not.toHaveBeenCalled()
  })

  it("failure path: throws when the submission does not exist", async () => {
    selectResultQueue.push([])

    await expect(getSubmissionInfo({ submissionId: 999 })).rejects.toThrow(
      "Submission not found",
    )
    expect(selectSpy).toHaveBeenCalledTimes(1)
    expect(insertSpy).not.toHaveBeenCalled()
  })

  it("failure path: throws when the caller does not own the submission or is unauthenticated", async () => {
    selectResultQueue.push([
      {
        id: 103,
        userId: "other-user",
        problemId: 7,
        input: "secret",
        submittedAt: new Date("2026-12-14T10:00:00.000Z"),
      },
    ])

    await expect(getSubmissionInfo({ submissionId: 103 })).rejects.toThrow(
      "Submission not found",
    )
    expect(selectSpy).toHaveBeenCalledTimes(1)

    authMock.mockResolvedValueOnce(null)
    selectResultQueue.push([
      {
        id: 104,
        userId: "user-1",
        problemId: 7,
        input: "secret",
        submittedAt: new Date("2026-12-14T10:00:00.000Z"),
      },
    ])

    await expect(getSubmissionInfo({ submissionId: 104 })).rejects.toThrow(
      "Submission not found",
    )
    expect(insertSpy).not.toHaveBeenCalled()
  })
})
