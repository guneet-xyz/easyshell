import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState, recordHintRevealMock, trackEventMock } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  recordHintRevealMock: vi.fn(),
  trackEventMock: vi.fn(),
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("@/lib/client/telemetry", () => ({
  trackEvent: trackEventMock,
}))

vi.mock("@/lib/server/actions/record-hint-reveal", () => ({
  recordHintReveal: recordHintRevealMock,
}))

const { HintsAccordion } =
  await import("@/app/problems/[problemSlug]/_components/problem/hints-accordion")
const {
  getProblemStatusOverridesSnapshot,
  mergeProblemStatus,
  notifyProblemStatusChange,
  resetProblemStatusSyncForTest,
} = await import("@/lib/client/problem-status-sync")
const { createHintRevealState, requestHintToggle } =
  await import("@/lib/client/spoiler-confirm")

const SAMPLE_HINTS = [
  {
    hint: 1,
    node: React.createElement("p", null, "HINT ONE BODY"),
  },
  {
    hint: 2,
    node: React.createElement("p", null, "HINT TWO BODY"),
  },
]

beforeEach(() => {
  vi.clearAllMocks()
  resetProblemStatusSyncForTest()
})

afterEach(() => {
  resetProblemStatusSyncForTest()
})

describe("HintsAccordion solved auto-unlock", () => {
  it("unlocks all hints immediately on load when isSolved is true with zero confirm dialog or hint-reveal side effects", () => {
    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 42,
        problemSlug: "say-hello",
        hints: SAMPLE_HINTS,
        initialRevealedHints: [1],
        isAuthenticated: true,
        isSolved: true,
      }),
    )

    expect(html).toContain('data-testid="hints-unlocked-pill"')
    expect(html).toContain("All hints unlocked")
    expect(html).toContain("Solved — click any hint to view")
    // Hint #1 preserves Viewed badge; Hint #2 gets emerald Unlocked badge (never Locked)
    expect(html).toContain("Viewed")
    expect(html).toContain("Unlocked")
    expect(html).not.toContain(">Locked<")
    expect(html).not.toContain('aria-haspopup="dialog"')
    expect(recordHintRevealMock).not.toHaveBeenCalled()
    expect(trackEventMock).not.toHaveBeenCalled()
  })

  it("still gates unrevealed hints behind confirmation dialog when unsolved", () => {
    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 42,
        problemSlug: "say-hello",
        hints: SAMPLE_HINTS,
        initialRevealedHints: [],
        isAuthenticated: true,
        isSolved: false,
      }),
    )

    expect(html).not.toContain('data-testid="hints-unlocked-pill"')
    expect(html).toContain("Confirmation required before revealing")
    expect(html).toContain("Locked")
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).not.toContain("HINT ONE BODY")
    expect(html).not.toContain("HINT TWO BODY")

    const state = createHintRevealState([])
    const toggle = requestHintToggle(state, "1", { isSolved: false })
    expect(toggle.action).toBe("prompt-confirm")
    expect(toggle.state.pendingHint).toBe(1)
    expect(toggle.state.openHint).toBe("")
  })

  it("instantly unlocks hints when notifyProblemStatusChange('solved') fires without calling recordHintReveal", () => {
    notifyProblemStatusChange("say-hello", "solved")
    const overrides = getProblemStatusOverridesSnapshot()
    const mergedStatus = mergeProblemStatus(null, overrides["say-hello"])
    expect(mergedStatus).toBe("solved")

    // With solved status active, toggling any hint opens directly without confirmation
    const state = createHintRevealState([])
    const toggle = requestHintToggle(state, "2", {
      isSolved: mergedStatus === "solved",
    })
    expect(toggle.action).toBe("open-revealed")
    expect(toggle.state.openHint).toBe("2")
    expect(toggle.state.pendingHint).toBeNull()
    expect(recordHintRevealMock).not.toHaveBeenCalled()
    expect(trackEventMock).not.toHaveBeenCalled()

    // Rendered view reflects unlocked state immediately
    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 42,
        problemSlug: "say-hello",
        hints: SAMPLE_HINTS,
        initialRevealedHints: [],
        isAuthenticated: true,
        isSolved: mergedStatus === "solved",
      }),
    )
    expect(html).toContain('data-testid="hints-unlocked-pill"')
    expect(html).toContain("All hints unlocked")
    expect(html).not.toContain('aria-haspopup="dialog"')
  })
})
