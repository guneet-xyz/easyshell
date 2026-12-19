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
const { confirmHintReveal, createHintRevealState, requestHintToggle } =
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
  {
    hint: 3,
    node: React.createElement("p", null, "HINT THREE BODY"),
  },
]

function extractTriggerMarkup(html: string): string[] {
  return html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
}

beforeEach(() => {
  vi.clearAllMocks()
  resetProblemStatusSyncForTest()
})

afterEach(() => {
  resetProblemStatusSyncForTest()
})

describe("HintsAccordion sequential unlocking & solved auto-unlock", () => {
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
    // Hint #1 preserves Viewed badge; Hints #2 & #3 get emerald Unlocked badge (never Locked or prerequisite-blocked)
    expect(html).toContain("Viewed")
    expect(html).toContain("Unlocked")
    expect(html).not.toContain(">Locked<")
    expect(html).not.toContain("Unlock Hint #")
    expect(html).not.toContain('aria-haspopup="dialog"')

    const triggers = extractTriggerMarkup(html)
    expect(triggers).toHaveLength(3)
    for (const trigger of triggers) {
      expect(trigger).not.toContain("disabled=")
      expect(trigger).not.toContain('aria-haspopup="dialog"')
    }

    expect(recordHintRevealMock).not.toHaveBeenCalled()
    expect(trackEventMock).not.toHaveBeenCalled()
  })

  it("gates Hint #1 behind confirmation and disables Hints #2 and #3 with prerequisite cues when unsolved", () => {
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
    expect(html).toContain("Reveal hints in order — confirmation required")
    expect(html).not.toContain("HINT ONE BODY")
    expect(html).not.toContain("HINT TWO BODY")
    expect(html).not.toContain("HINT THREE BODY")

    const triggers = extractTriggerMarkup(html)
    expect(triggers).toHaveLength(3)

    // Hint #1: enabled next available hint with confirmation dialog trigger
    expect(triggers[0]).toContain("Hint #1")
    expect(triggers[0]).toContain(">Locked<")
    expect(triggers[0]).toContain('aria-haspopup="dialog"')
    expect(triggers[0]).not.toContain("disabled=")

    // Hint #2 & Hint #3: disabled, no dialog popup, explicit prerequisite cue
    expect(triggers[1]).toContain("Hint #2")
    expect(triggers[1]).toContain("Unlock Hint #1 first")
    expect(triggers[1]).toContain("disabled=")
    expect(triggers[1]).not.toContain('aria-haspopup="dialog"')

    expect(triggers[2]).toContain("Hint #3")
    expect(triggers[2]).toContain("Unlock Hint #1 first")
    expect(triggers[2]).toContain("disabled=")
    expect(triggers[2]).not.toContain('aria-haspopup="dialog"')

    const state = createHintRevealState([])
    const blocked2 = requestHintToggle(state, "2", { isSolved: false })
    expect(blocked2.action).toBe("blocked-prerequisite")
    expect(blocked2.requiredHint).toBe(1)

    const toggle1 = requestHintToggle(state, "1", { isSolved: false })
    expect(toggle1.action).toBe("prompt-confirm")
    expect(toggle1.state.pendingHint).toBe(1)
    expect(toggle1.state.openHint).toBe("")
  })

  it("unlocks Hint #2 for confirmation and updates Hint #3 cue to Hint #2 after Hint #1 is revealed", () => {
    const initial = createHintRevealState([])
    const prompted1 = requestHintToggle(initial, "1", { isSolved: false })
    const afterHint1 = confirmHintReveal(prompted1.state).state

    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 42,
        problemSlug: "say-hello",
        hints: SAMPLE_HINTS,
        initialRevealedHints: Array.from(afterHint1.revealedHints),
        isAuthenticated: true,
        isSolved: false,
      }),
    )

    const triggers = extractTriggerMarkup(html)
    expect(triggers).toHaveLength(3)

    // Hint #1: Viewed (1-click toggle)
    expect(triggers[0]).toContain("Hint #1")
    expect(triggers[0]).toContain(">Viewed<")
    expect(triggers[0]).not.toContain("disabled=")
    expect(triggers[0]).not.toContain('aria-haspopup="dialog"')

    // Hint #2: Unlocked for confirmation dialog
    expect(triggers[1]).toContain("Hint #2")
    expect(triggers[1]).toContain(">Locked<")
    expect(triggers[1]).toContain('aria-haspopup="dialog"')
    expect(triggers[1]).not.toContain("disabled=")

    // Hint #3: Disabled until Hint #2 is revealed
    expect(triggers[2]).toContain("Hint #3")
    expect(triggers[2]).toContain("Unlock Hint #2 first")
    expect(triggers[2]).toContain("disabled=")
    expect(triggers[2]).not.toContain('aria-haspopup="dialog"')
  })

  it("preserves access to legacy out-of-order revealed hints without locking the learner out", () => {
    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 42,
        problemSlug: "say-hello",
        hints: SAMPLE_HINTS,
        initialRevealedHints: [3],
        isAuthenticated: true,
        isSolved: false,
      }),
    )

    const triggers = extractTriggerMarkup(html)
    expect(triggers).toHaveLength(3)

    // Hint #1: available for confirmation
    expect(triggers[0]).toContain(">Locked<")
    expect(triggers[0]).toContain('aria-haspopup="dialog"')
    expect(triggers[0]).not.toContain("disabled=")

    // Hint #2: still requires Hint #1
    expect(triggers[1]).toContain("Unlock Hint #1 first")
    expect(triggers[1]).toContain("disabled=")

    // Hint #3: already revealed in legacy DB -> remains viewable!
    expect(triggers[2]).toContain(">Viewed<")
    expect(triggers[2]).not.toContain("disabled=")
    expect(triggers[2]).not.toContain('aria-haspopup="dialog"')
  })

  it("shows one-click toggle helper copy once all hints have been viewed", () => {
    const html = renderToStaticMarkup(
      React.createElement(HintsAccordion, {
        problemId: 42,
        problemSlug: "say-hello",
        hints: SAMPLE_HINTS,
        initialRevealedHints: [1, 2, 3],
        isAuthenticated: true,
        isSolved: false,
      }),
    )

    expect(html).toContain("3 of 3 hints viewed")
    expect(html).toContain("Viewed hints toggle with one click")
    expect(html).not.toContain(">Locked<")
    expect(html).not.toContain("Unlock Hint #")
    for (const trigger of extractTriggerMarkup(html)) {
      expect(trigger).toContain(">Viewed<")
      expect(trigger).not.toContain("disabled=")
      expect(trigger).not.toContain('aria-haspopup="dialog"')
    }
  })

  it("instantly unlocks all hints when notifyProblemStatusChange('solved') fires without calling recordHintReveal", () => {
    notifyProblemStatusChange("say-hello", "solved")
    const overrides = getProblemStatusOverridesSnapshot()
    const mergedStatus = mergeProblemStatus(null, overrides["say-hello"])
    expect(mergedStatus).toBe("solved")

    // With solved status active, toggling any hint (#1..#3) opens directly without confirmation
    const state = createHintRevealState([])
    for (const hint of [1, 2, 3]) {
      const toggle = requestHintToggle(state, String(hint), {
        isSolved: mergedStatus === "solved",
      })
      expect(toggle.action).toBe("open-revealed")
      expect(toggle.state.openHint).toBe(String(hint))
      expect(toggle.state.pendingHint).toBeNull()
    }
    expect(recordHintRevealMock).not.toHaveBeenCalled()
    expect(trackEventMock).not.toHaveBeenCalled()

    // Rendered view reflects full unlocked state immediately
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
    expect(html).not.toContain("Unlock Hint #")
    expect(html).not.toContain('aria-haspopup="dialog"')
    for (const trigger of extractTriggerMarkup(html)) {
      expect(trigger).not.toContain("disabled=")
    }
  })
})
