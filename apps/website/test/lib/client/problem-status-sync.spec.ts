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
  clearProblemStatusOverrides,
  clearSubmissionRefreshed,
  getProblemFirstTryOverridesSnapshot,
  getProblemStatusOverridesSnapshot,
  getProblemStatusOwner,
  hasSubmissionRefreshed,
  isNewlyCreatedSubmission,
  markNewlyCreatedSubmission,
  markSubmissionRefreshed,
  mergeProblemFirstTry,
  mergeProblemStatus,
  notifyProblemStatusChange,
  resetProblemStatusSyncForTest,
  subscribeProblemStatusOverrides,
  syncProblemStatusOwner,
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

  it("clears overrides on explicit clearProblemStatusOverrides() (logout)", () => {
    const onUpdate = vi.fn()
    const unsubscribe = subscribeProblemStatusOverrides(onUpdate)

    syncProblemStatusOwner("user-a")
    notifyProblemStatusChange("say-hello", "solved")
    markNewlyCreatedSubmission(101)
    markSubmissionRefreshed(101)

    expect(getProblemStatusOwner()).toBe("user-a")
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "say-hello": "solved",
    })
    expect(onUpdate).toHaveBeenCalledTimes(1)

    clearProblemStatusOverrides()

    expect(getProblemStatusOwner()).toBeNull()
    expect(getProblemStatusOverridesSnapshot()).toEqual({})
    expect(isNewlyCreatedSubmission(101)).toBe(false)
    expect(hasSubmissionRefreshed(101)).toBe(false)
    expect(onUpdate).toHaveBeenCalledTimes(2)

    // Calling clear when already empty is a clean no-op
    clearProblemStatusOverrides()
    expect(onUpdate).toHaveBeenCalledTimes(2)

    unsubscribe()
  })

  it("syncProblemStatusOwner clears overrides on userA -> null and userA -> userB, while preserving null -> anonUser", () => {
    const onUpdate = vi.fn()
    const unsubscribe = subscribeProblemStatusOverrides(onUpdate)

    // 1. Unauthenticated -> guest auto-creation (null -> anonUser) preserves in-flight solve!
    expect(getProblemStatusOwner()).toBeNull()
    notifyProblemStatusChange("say-hello", "solved")
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "say-hello": "solved",
    })

    syncProblemStatusOwner("anon-user-1")
    expect(getProblemStatusOwner()).toBe("anon-user-1")
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "say-hello": "solved",
    })

    // Same user is a no-op
    syncProblemStatusOwner("anon-user-1")
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "say-hello": "solved",
    })

    // 2. Account switch (anon-user-1 -> user-b) clears previous user's overrides
    syncProblemStatusOwner("user-b")
    expect(getProblemStatusOwner()).toBe("user-b")
    expect(getProblemStatusOverridesSnapshot()).toEqual({})

    // 3. User B solves, then logs out (user-b -> null) -> clears overrides
    notifyProblemStatusChange("grep-version", "solved")
    markNewlyCreatedSubmission(202)
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "grep-version": "solved",
    })

    syncProblemStatusOwner(null)
    expect(getProblemStatusOwner()).toBeNull()
    expect(getProblemStatusOverridesSnapshot()).toEqual({})
    expect(isNewlyCreatedSubmission(202)).toBe(false)

    unsubscribe()
  })

  it("tracks and broadcasts optional firstTry flag monotonically and clears it on logout/switch", () => {
    expect(mergeProblemFirstTry(false, false)).toBe(false)
    expect(mergeProblemFirstTry(true, false)).toBe(true)
    expect(mergeProblemFirstTry(false, true)).toBe(true)

    const onUpdate = vi.fn()
    const unsubscribe = subscribeProblemStatusOverrides(onUpdate)

    // Attempted never records firstTry even if passed
    notifyProblemStatusChange("prob-x", "attempted", { firstTry: true })
    expect(getProblemFirstTryOverridesSnapshot()).toEqual({})

    // Solved on first try records both solved and firstTry
    expect(
      notifyProblemStatusChange("prob-first", "solved", { firstTry: true }),
    ).toBe(true)
    expect(getProblemStatusOverridesSnapshot()).toEqual({
      "prob-x": "attempted",
      "prob-first": "solved",
    })
    expect(getProblemFirstTryOverridesSnapshot()).toEqual({
      "prob-first": true,
    })

    // Subsequent non-first-try solve event does NOT downgrade firstTry
    expect(notifyProblemStatusChange("prob-first", "solved")).toBe(false)
    expect(getProblemFirstTryOverridesSnapshot()).toEqual({
      "prob-first": true,
    })

    // Logout clears firstTry overrides too
    clearProblemStatusOverrides()
    expect(getProblemFirstTryOverridesSnapshot()).toEqual({})

    unsubscribe()
  })
})
