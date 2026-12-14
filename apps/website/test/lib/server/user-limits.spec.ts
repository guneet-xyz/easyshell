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

const { tryWithUserLock, withUserLock } =
  await import("@/lib/server/user-limits")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("withUserLock", () => {
  it("acquires a blocking advisory lock and returns the callback value", async () => {
    txExecuteSpy.mockResolvedValueOnce([])

    const res = await withUserLock("u-1", "queue", async () => "ok")

    expect(res).toBe("ok")
    expect(txExecuteSpy).toHaveBeenCalledTimes(1)
  })
})

describe("tryWithUserLock", () => {
  it("runs the callback and returns acquired=true when pg_try_advisory_xact_lock succeeds", async () => {
    txExecuteSpy.mockResolvedValueOnce([{ acquired: true }])
    const fn = vi.fn(async () => ({ submissionId: 123 }))

    const res = await tryWithUserLock("u-1", "live-evaluation", fn)

    expect(res).toEqual({ acquired: true, value: { submissionId: 123 } })
    expect(fn).toHaveBeenCalledWith(mockTx)
  })

  it("skips the callback and returns acquired=false when lock is already held", async () => {
    txExecuteSpy.mockResolvedValueOnce([{ acquired: false }])
    const fn = vi.fn(async () => "should-not-run")

    const res = await tryWithUserLock("u-1", "live-evaluation", fn)

    expect(res).toEqual({ acquired: false })
    expect(fn).not.toHaveBeenCalled()
  })

  it("supports driver responses wrapped in { rows: [...] }", async () => {
    txExecuteSpy.mockResolvedValueOnce({ rows: [{ acquired: true }] })

    const res = await tryWithUserLock("u-2", "live-evaluation", async () => 42)

    expect(res).toEqual({ acquired: true, value: 42 })
  })
})
