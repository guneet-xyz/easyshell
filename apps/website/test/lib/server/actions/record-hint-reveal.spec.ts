import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const authMock = vi.fn()
const isKnownProblemMock = vi.fn()
const getProblemSlugFromIdMock = vi.fn()
const getProblemHintCountMock = vi.fn()
const whereMock = vi.fn()
const fromMock = vi.fn(() => ({
  where: whereMock,
}))
const selectMock = vi.fn(() => ({
  from: fromMock,
}))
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
    select: selectMock,
    insert: insertMock,
  },
}))

const { recordHintReveal } =
  await import("@/lib/server/actions/record-hint-reveal")

describe("recordHintReveal", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    whereMock.mockResolvedValue([])
    onConflictDoNothingMock.mockResolvedValue(undefined)
  })

  it("returns recorded: false when unauthenticated", async () => {
    authMock.mockResolvedValue(null)
    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 1 }),
    ).resolves.toEqual({ recorded: false })
    expect(selectMock).not.toHaveBeenCalled()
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
    expect(selectMock).not.toHaveBeenCalled()
    expect(insertMock).not.toHaveBeenCalled()
  })

  it("records Hint #1 directly without querying prior hints", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isKnownProblemMock.mockResolvedValue(true)
    getProblemSlugFromIdMock.mockResolvedValue("say-hello")
    getProblemHintCountMock.mockResolvedValue(3)

    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 1 }),
    ).resolves.toEqual({ recorded: true })

    expect(selectMock).not.toHaveBeenCalled()
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(valuesMock).toHaveBeenCalledWith({
      userId: "user-1",
      problemId: 1,
      hintIndex: 1,
    })
    expect(onConflictDoNothingMock).toHaveBeenCalledTimes(1)
  })

  it("rejects out-of-order hint reveals when prerequisite hints are missing", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isKnownProblemMock.mockResolvedValue(true)
    getProblemSlugFromIdMock.mockResolvedValue("say-hello")
    getProblemHintCountMock.mockResolvedValue(3)

    // Trying to record Hint #2 when Hint #1 has not been revealed
    whereMock.mockResolvedValueOnce([])
    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 2 }),
    ).resolves.toEqual({ recorded: false })

    // Trying to record Hint #3 when only Hint #1 has been revealed
    whereMock.mockResolvedValueOnce([{ hintIndex: 1 }])
    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 3 }),
    ).resolves.toEqual({ recorded: false })

    expect(selectMock).toHaveBeenCalledTimes(2)
    expect(insertMock).not.toHaveBeenCalled()
  })

  it("records Hint #2 and Hint #3 idempotently once all prior hints exist", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } })
    isKnownProblemMock.mockResolvedValue(true)
    getProblemSlugFromIdMock.mockResolvedValue("say-hello")
    getProblemHintCountMock.mockResolvedValue(3)

    whereMock.mockResolvedValueOnce([{ hintIndex: 1 }])
    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 2 }),
    ).resolves.toEqual({ recorded: true })

    expect(selectMock).toHaveBeenCalledTimes(1)
    expect(insertMock).toHaveBeenCalledTimes(1)
    expect(valuesMock).toHaveBeenCalledWith({
      userId: "user-1",
      problemId: 1,
      hintIndex: 2,
    })
    expect(onConflictDoNothingMock).toHaveBeenCalledTimes(1)

    whereMock.mockResolvedValueOnce([{ hintIndex: 1 }, { hintIndex: 2 }])
    await expect(
      recordHintReveal({ problemId: 1, hintIndex: 3 }),
    ).resolves.toEqual({ recorded: true })

    expect(selectMock).toHaveBeenCalledTimes(2)
    expect(insertMock).toHaveBeenCalledTimes(2)
    expect(valuesMock).toHaveBeenLastCalledWith({
      userId: "user-1",
      problemId: 1,
      hintIndex: 3,
    })
    expect(onConflictDoNothingMock).toHaveBeenCalledTimes(2)
  })
})
