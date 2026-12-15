import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks registered before SUT import ─────────────────────────────────────
vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const {
  PROBLEM_STATUS_EVENT,
  clearSubmissionRefreshed,
  getProblemStatusOverridesSnapshot,
  hasSubmissionRefreshed,
  isNewlyCreatedSubmission,
  markNewlyCreatedSubmission,
  markSubmissionRefreshed,
  mergeProblemStatus,
  notifyProblemStatusChange,
  resetProblemStatusSyncForTest,
  subscribeProblemStatusOverrides,
} = await import("@/lib/client/problem-status-sync")

beforeEach(() => {
  resetProblemStatusSyncForTest()
})

afterEach(() => {
  resetProblemStatusSyncForTest()
  vi.unstubAllGlobals()
})

describe("problem-status-sync", () => {
  it("merges server and optimistic statuses monotonically (solved > attempted > null)", () => {
    expect(mergeProblemStatus(null, null)).toBeNull()
    expect(mergeProblemStatus(undefined, "attempted")).toBe("attempted")
    expect(mergeProblemStatus("attempted", null)).toBe("attempted")
    expect(mergeProblemStatus("attempted", "solved")).toBe("solved")
    expect(mergeProblemStatus("solved", "attempted")).toBe("solved")
    expect(mergeProblemStatus("solved", null)).toBe("solved")
  })

  it("updates snapshot, notifies subscribers, and broadcasts easyshell:problem-solved event on window", () => {
    const dispatchedEvents: Array<CustomEvent> = []
    const windowListeners = new Map<string, Set<EventListener>>()

    vi.stubGlobal("window", {
      addEventListener: (type: string, listener: EventListener) => {
        if (!windowListeners.has(type)) {
          windowListeners.set(type, new Set())
        }
        windowListeners.get(type)!.add(listener)
      },
      removeEventListener: (type: string, listener: EventListener) => {
        windowListeners.get(type)?.delete(listener)
      },
      dispatchEvent: (event: Event) => {
        dispatchedEvents.push(event as CustomEvent)
        for (const listener of windowListeners.get(event.type) ?? []) {
          listener(event)
        }
        return true
      },
    })

    const onUpdate = vi.fn()
    const unsubscribe = subscribeProblemStatusOverrides(onUpdate)

    // Attempted -> upgrades snapshot
    expect(notifyProblemStatusChange("say-hello", "attempted")).toBe(true)
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "say-hello": "attempted",
    })
    expect(onUpdate).toHaveBeenCalledTimes(1)

    // Solved -> upgrades snapshot and emits CustomEvent
    expect(notifyProblemStatusChange("say-hello", "solved")).toBe(true)
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "say-hello": "solved",
    })
    expect(onUpdate).toHaveBeenCalledTimes(2)
    expect(dispatchedEvents).toHaveLength(2)
    expect(dispatchedEvents[1]?.type).toBe(PROBLEM_STATUS_EVENT)
    expect(dispatchedEvents[1]?.detail).toEqual({
      problemSlug: "say-hello",
      status: "solved",
    })

    // Downgrade attempt (attempted after solved) is ignored cleanly
    const prevSnapshot = getProblemStatusOverridesSnapshot()
    expect(notifyProblemStatusChange("say-hello", "attempted")).toBe(false)
    expect(getProblemStatusOverridesSnapshot()).toBe(prevSnapshot)
    expect(onUpdate).toHaveBeenCalledTimes(2)

    // External CustomEvent dispatched on window also syncs the store
    window.dispatchEvent(
      new CustomEvent(PROBLEM_STATUS_EVENT, {
        detail: { problemSlug: "grep-version", status: "solved" },
      }),
    )
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "say-hello": "solved",
      "grep-version": "solved",
    })
    expect(onUpdate).toHaveBeenCalledTimes(3)

    unsubscribe()
  })

  it("failure/edge paths: ignores blank slugs, malformed window events, and invalid submission IDs", () => {
    const windowListeners = new Map<string, Set<EventListener>>()
    vi.stubGlobal("window", {
      addEventListener: (type: string, listener: EventListener) => {
        if (!windowListeners.has(type)) {
          windowListeners.set(type, new Set())
        }
        windowListeners.get(type)!.add(listener)
      },
      removeEventListener: (type: string, listener: EventListener) => {
        windowListeners.get(type)?.delete(listener)
      },
      dispatchEvent: (event: Event) => {
        for (const listener of windowListeners.get(event.type) ?? []) {
          listener(event)
        }
        return true
      },
    })

    const onUpdate = vi.fn()
    const unsubscribe = subscribeProblemStatusOverrides(onUpdate)

    expect(notifyProblemStatusChange("   ", "solved")).toBe(false)
    window.dispatchEvent(
      new CustomEvent(PROBLEM_STATUS_EVENT, {
        detail: { problemSlug: "say-hello", status: "invalid-status" },
      }),
    )
    window.dispatchEvent(
      new CustomEvent(PROBLEM_STATUS_EVENT, { detail: null }),
    )

    expect(getProblemStatusOverridesSnapshot()).toEqual({})
    expect(onUpdate).not.toHaveBeenCalled()

    // Submission tracking ignores non-positive / non-integer IDs
    markNewlyCreatedSubmission(0)
    markNewlyCreatedSubmission(-5)
    markNewlyCreatedSubmission(1.5)
    markNewlyCreatedSubmission(Number.NaN)
    expect(isNewlyCreatedSubmission(0)).toBe(false)
    expect(isNewlyCreatedSubmission(-5)).toBe(false)

    markNewlyCreatedSubmission(42)
    expect(isNewlyCreatedSubmission(42)).toBe(true)

    markSubmissionRefreshed(0)
    expect(hasSubmissionRefreshed(0)).toBe(false)
    markSubmissionRefreshed(42)
    expect(hasSubmissionRefreshed(42)).toBe(true)
    clearSubmissionRefreshed(42)
    expect(hasSubmissionRefreshed(42)).toBe(false)

    unsubscribe()
  })
})
