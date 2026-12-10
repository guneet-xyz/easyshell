import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const authMock = vi.fn()
const isKnownProblemMock = vi.fn()
const getProblemSlugFromIdMock = vi.fn()
const getProblemHintCountMock = vi.fn()
const onConflictDoNothingMock = vi.fn()
const valuesMock = vi.fn(() => ({
  onConflictDoNothing: onConflictDoNothingMock,
}))
const insertMock = vi.fn(() => ({
  values: valuesMock,
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/problems", () => ({
  isKnownProblem: isKnownProblemMock,
  getProblemSlugFromId: getProblemSlugFromIdMock,
  getProblemHintCount: getProblemHintCountMock,
}))

vi.mock("@/db", () => ({
  db: {
    insert: insertMock,
  },
}))

const { recordHintReveal } =
  await import("@/lib/server/actions/record-hint-reveal")

describe("recordHintReveal", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    onConflictDoNothingMock.mockResolvedValue(undefined)
  })

  it("returns recorded: false when unauthenticated", async () => {
    authMock.mockResolvedValue(null)
    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 1 }),
    ).resolves.toEqual({ recorded: false })
    expect(insertMock).not.toHaveBeenCalled()
  })

  it("rejects out-of-range hint indices and unknown problems", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isKnownProblemMock.mockResolvedValue(true)
    getProblemSlugFromIdMock.mockResolvedValue("say-hello")
    getProblemHintCountMock.mockResolvedValue(2)

    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 0 }),
    ).resolves.toEqual({ recorded: false })
    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 3 }),
    ).resolves.toEqual({ recorded: false })

    isKnownProblemMock.mockResolvedValue(false)
    await expect(
      recordHintReveal({ problemId: 999, hintIndex: 1 }),
    ).resolves.toEqual({ recorded: false })
    expect(insertMock).not.toHaveBeenCalled()
  })

  it("inserts an idempotent hint reveal record for authenticated users", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isKnownProblemMock.mockResolvedValue(true)
    getProblemSlugFromIdMock.mockResolvedValue("say-hello")
    getProblemHintCountMock.mockResolvedValue(2)

    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 2 }),
    ).resolves.toEqual({ recorded: true })

    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(valuesMock).toHaveBeenCalledWith({
      userId: "user-1",
      problemId: 1,
      hintIndex: 2,
    })
    expect(onConflictDoNothingMock).toHaveBeenCalledTimes(1)
  })
})
