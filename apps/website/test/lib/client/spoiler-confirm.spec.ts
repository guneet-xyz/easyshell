import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

// ── Import the SUT after mocks are registered ────────────────────────────────

const {
  EDITORIAL_CONFIRMED_CHANGE_EVENT,
  EDITORIAL_CONFIRMED_STORAGE_PREFIX,
  cancelEditorialOpen,
  cancelHintReveal,
  confirmEditorialOpen,
  confirmHintReveal,
  createEditorialConfirmState,
  createHintRevealState,
  executeHintRevealSideEffects,
  formatHintsUsedBadge,
  formatHintsViewedSummary,
  getEditorialStorageKey,
  getHintPrerequisite,
  mergeServerRevealedHints,
  parseHintIndex,
  readEditorialConfirmed,
  requestEditorialOpen,
  requestHintToggle,
  shouldConfirmEditorial,
  subscribeEditorialConfirmed,
  writeEditorialConfirmed,
} = await import("@/lib/client/spoiler-confirm")

class MemoryStorage implements Pick<Storage, "getItem" | "setItem"> {
  private readonly store = new Map<string, string>()

  getItem(key: string): string | null {
    return this.store.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
}

class FakeEventTarget implements Pick<
  Window,
  "addEventListener" | "removeEventListener" | "dispatchEvent"
> {
  private readonly listeners = new Map<string, Set<EventListener>>()

  addEventListener(type: string, listener: EventListener): void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener)
  }

  dispatchEvent(event: Event): boolean {
    const set = this.listeners.get(event.type)
    if (!set) return true
    for (const listener of set) {
      listener(event)
    }
    return true
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("Hint reveal confirmation gate", () => {
  it("parses only positive integer hint indices", () => {
    expect(parseHintIndex("1")).toBe(1)
    expect(parseHintIndex(" 12 ")).toBe(12)
    expect(parseHintIndex("")).toBeNull()
    expect(parseHintIndex("0")).toBeNull()
    expect(parseHintIndex("-2")).toBeNull()
    expect(parseHintIndex("1.5")).toBeNull()
    expect(parseHintIndex("1abc")).toBeNull()
    expect(parseHintIndex("NaN")).toBeNull()
  })

  it("gates unrevealed hints behind explicit confirmation without expanding immediately", () => {
    const initial = createHintRevealState([])
    const toggleResult = requestHintToggle(initial, "1")

    expect(toggleResult.action).toBe("prompt-confirm")
    expect(toggleResult.hintIndex).toBe(1)
    expect(toggleResult.state.pendingHint).toBe(1)
    expect(toggleResult.state.openHint).toBe("")
    expect(toggleResult.state.revealedHints.has(1)).toBe(false)
  })

  it("cancelling or dismissing confirmation leaves hint closed and unrevealed", () => {
    const prompted = requestHintToggle(createHintRevealState([]), "1").state
    const cancelled = cancelHintReveal(prompted)

    expect(cancelled.pendingHint).toBeNull()
    expect(cancelled.openHint).toBe("")
    expect(cancelled.revealedHints.size).toBe(0)
    // Cancelling when nothing is pending is a stable no-op
    expect(cancelHintReveal(cancelled)).toBe(cancelled)
  })

  it("confirming marks the hint as revealed, expands it, and clears pendingHint", () => {
    const prompted = requestHintToggle(createHintRevealState([]), "1").state
    const { state: confirmed, revealedHintIndex } = confirmHintReveal(prompted)

    expect(revealedHintIndex).toBe(1)
    expect(confirmed.pendingHint).toBeNull()
    expect(confirmed.openHint).toBe("1")
    expect(confirmed.revealedHints.has(1)).toBe(true)

    // Confirming when nothing is pending is a safe no-op
    const noop = confirmHintReveal(confirmed)
    expect(noop.revealedHintIndex).toBeNull()
    expect(noop.state).toBe(confirmed)
  })

  it("enforces sequential unlocking (Hint #1 -> Hint #2 -> Hint #3) on unsolved problems", () => {
    const initial = createHintRevealState([])

    // Hint #2 and Hint #3 are blocked on Hint #1
    expect(getHintPrerequisite(1, initial.revealedHints)).toBeNull()
    expect(getHintPrerequisite(2, initial.revealedHints)).toBe(1)
    expect(getHintPrerequisite(3, initial.revealedHints)).toBe(1)

    const blocked2 = requestHintToggle(initial, "2")
    expect(blocked2.action).toBe("blocked-prerequisite")
    expect(blocked2.hintIndex).toBe(2)
    expect(blocked2.requiredHint).toBe(1)
    expect(blocked2.state).toBe(initial)
    expect(blocked2.state.openHint).toBe("")
    expect(blocked2.state.pendingHint).toBeNull()

    const blocked3 = requestHintToggle(initial, "3")
    expect(blocked3.action).toBe("blocked-prerequisite")
    expect(blocked3.hintIndex).toBe(3)
    expect(blocked3.requiredHint).toBe(1)
    expect(blocked3.state).toBe(initial)

    // Reveal Hint #1 -> Hint #2 unlocks for confirmation, Hint #3 now requires Hint #2
    const prompt1 = requestHintToggle(initial, "1")
    expect(prompt1.action).toBe("prompt-confirm")
    const afterHint1 = confirmHintReveal(prompt1.state).state

    expect(getHintPrerequisite(2, afterHint1.revealedHints)).toBeNull()
    expect(getHintPrerequisite(3, afterHint1.revealedHints)).toBe(2)

    const blocked3After1 = requestHintToggle(afterHint1, "3")
    expect(blocked3After1.action).toBe("blocked-prerequisite")
    expect(blocked3After1.hintIndex).toBe(3)
    expect(blocked3After1.requiredHint).toBe(2)
    expect(blocked3After1.state).toBe(afterHint1)

    const prompt2 = requestHintToggle(afterHint1, "2")
    expect(prompt2.action).toBe("prompt-confirm")
    expect(prompt2.hintIndex).toBe(2)
    expect(prompt2.requiredHint).toBeNull()
    expect(prompt2.state.pendingHint).toBe(2)

    // Confirm Hint #2 -> Hint #3 unlocks for confirmation
    const afterHint2 = confirmHintReveal(prompt2.state).state
    expect(getHintPrerequisite(3, afterHint2.revealedHints)).toBeNull()

    const prompt3 = requestHintToggle(afterHint2, "3")
    expect(prompt3.action).toBe("prompt-confirm")
    expect(prompt3.hintIndex).toBe(3)
    expect(prompt3.requiredHint).toBeNull()
    expect(prompt3.state.pendingHint).toBe(3)
  })

  it("keeps legacy out-of-order revealed hints viewable without locking users out", () => {
    const legacy = createHintRevealState([3])

    expect(getHintPrerequisite(3, legacy.revealedHints)).toBeNull()
    expect(getHintPrerequisite(1, legacy.revealedHints)).toBeNull()
    expect(getHintPrerequisite(2, legacy.revealedHints)).toBe(1)

    // Already-revealed Hint #3 still opens with one click
    const openLegacy3 = requestHintToggle(legacy, "3")
    expect(openLegacy3.action).toBe("open-revealed")
    expect(openLegacy3.hintIndex).toBe(3)
    expect(openLegacy3.state.openHint).toBe("3")

    // Unrevealed Hint #2 still requires Hint #1 first
    const blocked2 = requestHintToggle(legacy, "2")
    expect(blocked2.action).toBe("blocked-prerequisite")
    expect(blocked2.requiredHint).toBe(1)

    // Hint #1 is still available to confirm
    const prompt1 = requestHintToggle(legacy, "1")
    expect(prompt1.action).toBe("prompt-confirm")
    expect(prompt1.hintIndex).toBe(1)
  })

  it("allows single-click expand and collapse for already-revealed hints without confirmation", () => {
    const initial = createHintRevealState([1, 3])

    const opened = requestHintToggle(initial, "1")
    expect(opened.action).toBe("open-revealed")
    expect(opened.hintIndex).toBe(1)
    expect(opened.state.openHint).toBe("1")
    expect(opened.state.pendingHint).toBeNull()

    // Collapsing an open revealed hint works in a single click
    const collapsed = requestHintToggle(opened.state, "")
    expect(collapsed.action).toBe("collapse")
    expect(collapsed.state.openHint).toBe("")
    expect(collapsed.state.pendingHint).toBeNull()

    // Requesting an unrevealed hint while another revealed hint is open keeps
    // the revealed hint open until the user confirms the new one
    const openHint1 = requestHintToggle(initial, "1").state
    const promptHint2 = requestHintToggle(openHint1, "2")
    expect(promptHint2.action).toBe("prompt-confirm")
    expect(promptHint2.state.openHint).toBe("1")
    expect(promptHint2.state.pendingHint).toBe(2)

    const cancelledHint2 = cancelHintReveal(promptHint2.state)
    expect(cancelledHint2.openHint).toBe("1")
    expect(cancelledHint2.revealedHints.has(2)).toBe(false)
  })

  it("ignores malformed hint values and merges server-revealed hints cleanly", () => {
    const initial = createHintRevealState([1, 0, -3])
    expect(Array.from(initial.revealedHints)).toEqual([1])

    const invalid = requestHintToggle(initial, "not-a-number")
    expect(invalid.action).toBe("noop")
    expect(invalid.state).toBe(initial)

    // Merging identical hints preserves reference identity
    expect(mergeServerRevealedHints(initial, [1])).toBe(initial)

    // Merging new server hints adds them without dropping existing state
    const merged = mergeServerRevealedHints(initial, [1, 2])
    expect(Array.from(merged.revealedHints)).toEqual([1, 2])
  })

  it("opens all unrevealed hints directly without confirmation or prerequisite blocking when isSolved is true", () => {
    const initial = createHintRevealState([])
    expect(
      getHintPrerequisite(2, initial.revealedHints, { isSolved: true }),
    ).toBeNull()
    expect(
      getHintPrerequisite(3, initial.revealedHints, { isSolved: true }),
    ).toBeNull()

    const opened = requestHintToggle(initial, "3", { isSolved: true })

    expect(opened.action).toBe("open-revealed")
    expect(opened.hintIndex).toBe(3)
    expect(opened.requiredHint).toBeNull()
    expect(opened.state.openHint).toBe("3")
    expect(opened.state.pendingHint).toBeNull()
    // Does not falsely mark hints as used during the solve
    expect(opened.state.revealedHints.size).toBe(0)

    const collapsed = requestHintToggle(opened.state, "", { isSolved: true })
    expect(collapsed.action).toBe("collapse")
    expect(collapsed.state.openHint).toBe("")
  })
})

describe("executeHintRevealSideEffects", () => {
  it("happy path: tracks telemetry and records reveal for authenticated users", async () => {
    const recordHintRevealFn = vi.fn().mockResolvedValue({ recorded: true })
    const trackEventFn = vi.fn()

    const result = await executeHintRevealSideEffects({
      problemId: 42,
      problemSlug: "say-hello",
      hintIndex: 2,
      isAuthenticated: true,
      recordHintRevealFn,
      trackEventFn,
    })

    expect(result).toEqual({ tracked: true, recorded: true })
    expect(trackEventFn).toHaveBeenCalledTimes(1)
    expect(trackEventFn).toHaveBeenCalledWith("hint.reveal", {
      problemSlug: "say-hello",
      properties: { hintIndex: 2 },
    })
    expect(recordHintRevealFn).toHaveBeenCalledTimes(1)
    expect(recordHintRevealFn).toHaveBeenCalledWith({
      problemId: 42,
      hintIndex: 2,
    })
  })

  it("tracks telemetry without calling recordHintReveal for unauthenticated users", async () => {
    const recordHintRevealFn = vi.fn().mockResolvedValue({ recorded: true })
    const trackEventFn = vi.fn()

    const result = await executeHintRevealSideEffects({
      problemId: 42,
      problemSlug: "say-hello",
      hintIndex: 1,
      isAuthenticated: false,
      recordHintRevealFn,
      trackEventFn,
    })

    expect(result).toEqual({ tracked: true, recorded: false })
    expect(trackEventFn).toHaveBeenCalledTimes(1)
    expect(recordHintRevealFn).not.toHaveBeenCalled()
  })

  it("failure path: handles recordHintReveal rejection and telemetry errors non-fatally", async () => {
    const failingRecord = vi.fn().mockRejectedValue(new Error("network error"))
    const trackEventFn = vi.fn()

    const recordErrorResult = await executeHintRevealSideEffects({
      problemId: 42,
      problemSlug: "say-hello",
      hintIndex: 1,
      isAuthenticated: true,
      recordHintRevealFn: failingRecord,
      trackEventFn,
    })
    expect(recordErrorResult).toEqual({ tracked: true, recorded: false })

    const throwingTrack = vi.fn(() => {
      throw new Error("telemetry blocked")
    })
    const succeedingRecord = vi.fn().mockResolvedValue({ recorded: true })
    const telemetryErrorResult = await executeHintRevealSideEffects({
      problemId: 42,
      problemSlug: "say-hello",
      hintIndex: 1,
      isAuthenticated: true,
      recordHintRevealFn: succeedingRecord,
      trackEventFn: throwingTrack,
    })
    expect(telemetryErrorResult).toEqual({ tracked: false, recorded: true })
  })

  it("failure path: refuses invalid problemId, hintIndex, or blank slug", async () => {
    const recordHintRevealFn = vi.fn()
    const trackEventFn = vi.fn()

    await expect(
      executeHintRevealSideEffects({
        problemId: 0,
        problemSlug: "say-hello",
        hintIndex: 1,
        isAuthenticated: true,
        recordHintRevealFn,
        trackEventFn,
      }),
    ).resolves.toEqual({ tracked: false, recorded: false })

    await expect(
      executeHintRevealSideEffects({
        problemId: 1,
        problemSlug: "   ",
        hintIndex: 1,
        isAuthenticated: true,
        recordHintRevealFn,
        trackEventFn,
      }),
    ).resolves.toEqual({ tracked: false, recorded: false })

    expect(trackEventFn).not.toHaveBeenCalled()
    expect(recordHintRevealFn).not.toHaveBeenCalled()
  })
})

describe("Editorial confirmation gate & session storage", () => {
  it("requires confirmation for unsolved unconfirmed problems and supports cancel + confirm", () => {
    expect(
      shouldConfirmEditorial({ isSolved: false, hasConfirmed: false }),
    ).toBe(true)

    const initial = createEditorialConfirmState({ isSolved: false })
    const prompted = requestEditorialOpen(initial)
    expect(prompted.action).toBe("prompt-confirm")
    expect(prompted.state.dialogOpen).toBe(true)
    expect(prompted.state.hasConfirmed).toBe(false)

    // Cancelling closes the dialog without confirming
    const cancelled = cancelEditorialOpen(prompted.state)
    expect(cancelled.dialogOpen).toBe(false)
    expect(cancelled.hasConfirmed).toBe(false)

    // Confirming unlocks direct access without redundant prompts
    const confirmed = confirmEditorialOpen(prompted.state)
    expect(confirmed.dialogOpen).toBe(false)
    expect(confirmed.hasConfirmed).toBe(true)

    const subsequent = requestEditorialOpen(confirmed)
    expect(subsequent.action).toBe("open-direct")
    expect(subsequent.state.dialogOpen).toBe(false)
  })

  it("skips confirmation friction when the problem is already solved", () => {
    expect(
      shouldConfirmEditorial({ isSolved: true, hasConfirmed: false }),
    ).toBe(false)

    const solvedState = createEditorialConfirmState({ isSolved: true })
    const result = requestEditorialOpen(solvedState)
    expect(result.action).toBe("open-direct")
    expect(result.state.dialogOpen).toBe(false)
  })

  it("persists editorial confirmation in sessionStorage and syncs matching slug events", () => {
    const storage = new MemoryStorage()
    const events = new FakeEventTarget()
    const confirmedSpy = vi.fn()

    expect(getEditorialStorageKey("find-files")).toBe(
      `${EDITORIAL_CONFIRMED_STORAGE_PREFIX}find-files`,
    )
    expect(readEditorialConfirmed("find-files", storage)).toBe(false)

    const unsubscribe = subscribeEditorialConfirmed(
      "find-files",
      confirmedSpy,
      events,
    )

    // Unrelated slug does not trigger callback
    expect(writeEditorialConfirmed("other-problem", storage, events)).toBe(true)
    expect(confirmedSpy).not.toHaveBeenCalled()

    // Matching slug persists and notifies subscribers
    expect(writeEditorialConfirmed("find-files", storage, events)).toBe(true)
    expect(readEditorialConfirmed("find-files", storage)).toBe(true)
    expect(confirmedSpy).toHaveBeenCalledTimes(1)

    // Unsubscribe stops notifications
    unsubscribe()
    writeEditorialConfirmed("find-files", storage, events)
    expect(confirmedSpy).toHaveBeenCalledTimes(1)
    expect(EDITORIAL_CONFIRMED_CHANGE_EVENT).toBe(
      "easyshell:editorial-confirmed-change",
    )
  })

  it("failure path: handles blank slugs, null storage, and throwing storage safely", () => {
    const throwingStorage: Pick<Storage, "getItem" | "setItem"> = {
      getItem() {
        throw new Error("storage blocked")
      },
      setItem() {
        throw new Error("storage blocked")
      },
    }

    expect(readEditorialConfirmed("", throwingStorage)).toBe(false)
    expect(readEditorialConfirmed("say-hello", null)).toBe(false)
    expect(readEditorialConfirmed("say-hello", throwingStorage)).toBe(false)
    expect(writeEditorialConfirmed("", throwingStorage, null)).toBe(false)
    expect(writeEditorialConfirmed("say-hello", null, null)).toBe(false)
    expect(writeEditorialConfirmed("say-hello", throwingStorage, null)).toBe(
      false,
    )
  })
})

describe("Hint status formatting helpers", () => {
  it("formats viewed summaries and Daily Challenge badges consistently", () => {
    expect(formatHintsViewedSummary(0, 3)).toBe("No hints used yet")
    expect(formatHintsViewedSummary(1, 3)).toBe("1 of 3 hints viewed")
    expect(formatHintsViewedSummary(1, 1)).toBe("1 of 1 hint viewed")
    expect(formatHintsViewedSummary(2, 0)).toBe("2 hints viewed")
    expect(formatHintsViewedSummary(-1, 3)).toBe("No hints used yet")
    expect(formatHintsViewedSummary(Number.NaN, 3)).toBe("No hints used yet")

    expect(formatHintsUsedBadge(0)).toBe("No hints used")
    expect(formatHintsUsedBadge(1)).toBe("1 hint used")
    expect(formatHintsUsedBadge(4)).toBe("4 hints used")
    expect(formatHintsUsedBadge(-5)).toBe("No hints used")
  })
})
