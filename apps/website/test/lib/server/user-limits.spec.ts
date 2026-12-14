import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks MUST be registered before importing the SUT ──────────────────────

const txExecuteSpy = vi.fn()

const mockTx = {
  execute: txExecuteSpy,
}

vi.mock("@easyshell/db/schema", () => ({
  submissions: { id: "id", userId: "user_id" },
  submissionTestcaseQueue: { submissionId: "submission_id", status: "status" },
}))

vi.mock("@/db", () => ({
  db: {
    transaction: vi.fn(
      async <T>(fn: (tx: typeof mockTx) => Promise<T>): Promise<T> =>
        fn(mockTx),
    ),
  },
}))

const { withUserLock } = await import("@/lib/server/user-limits")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("withUserLock", () => {
  it("acquires an advisory lock inside a transaction and returns the callback value", async () => {
    txExecuteSpy.mockResolvedValueOnce([])

    const res = await withUserLock("u-1", "queue", async () => "ok")

    expect(res).toBe("ok")
    expect(txExecuteSpy).toHaveBeenCalledTimes(1)
  })

  it("propagates errors thrown inside the locked callback", async () => {
    txExecuteSpy.mockResolvedValueOnce([])

    await expect(
      withUserLock("u-1", "queue", async () => {
        throw new Error("boom")
      }),
    ).rejects.toThrow("boom")
  })
})
