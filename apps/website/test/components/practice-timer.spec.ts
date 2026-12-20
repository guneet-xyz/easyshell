import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUTs ───────────────────────

const { searchParamsState, pathnameState } = vi.hoisted(() => ({
  searchParamsState: {
    current: new URLSearchParams(),
  },
  pathnameState: {
    current: "/problems/say-hello",
  },
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    prefetch: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => pathnameState.current,
  useSearchParams: () => searchParamsState.current,
}))

// ── Import SUTs AFTER mocks are registered ───────────────────────────────────

const {
  COUNTDOWN_PRESETS,
  DEFAULT_COUNTDOWN_SECONDS,
  PILL_TONE_CLASSES,
  PracticeTimer,
  READOUT_TONE_CLASSES,
  STATUS_BADGE_TONE_CLASSES,
  applyPracticeTimerUpdateForSlug,
  createInitialPracticeTimerEntry,
  createInitialPracticeTimerState,
  finishCountdownIfOvertime,
  getDisplaySeconds,
  getElapsedMs,
  getElapsedSeconds,
  getPracticeTimerPopoverSubtitle,
  getPracticeTimerSnapshot,
  getPracticeTimerStorageKey,
  getRemainingSeconds,
  hydratePracticeTimerEntry,
  loadPracticeTimerState,
  parsePracticeTimerState,
  pausePracticeTimer,
  pausePracticeTimerOnSolve,
  persistPracticeTimerEntryIfHydrated,
  resetPracticeTimer,
  resolvePracticeTimerForSlug,
  savePracticeTimerState,
  selectCountdownPreset,
  serializePracticeTimerState,
  setPracticeTimerMode,
  shouldAutoPauseForStatusEvent,
  startPracticeTimer,
  togglePracticeTimer,
  togglePracticeTimerHidden,
} = await import("@/app/problems/[problemSlug]/_components/practice-timer")

const { ProblemPageTabs } =
  await import("@/app/problems/[problemSlug]/_components/tabs")

const {
  PROBLEM_STATUS_EVENT,
  notifyProblemStatusChange,
  resetProblemStatusSyncForTest,
} = await import("@/lib/client/problem-status-sync")

function createMemoryStorage() {
  const store = new Map<string, string>()
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null
    },
    setItem(key: string, value: string) {
      store.set(key, value)
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  searchParamsState.current = new URLSearchParams()
  pathnameState.current = "/problems/say-hello"
  resetProblemStatusSyncForTest()
})

afterEach(() => {
  resetProblemStatusSyncForTest()
})

describe("PracticeTimer stopwatch math (Date.now anchored)", () => {
  it("starts paused at 00:00 in stopwatch mode by default", () => {
    const initial = createInitialPracticeTimerState()
    expect(initial).toEqual({
      mode: "stopwatch",
      targetSeconds: DEFAULT_COUNTDOWN_SECONDS,
      accumulatedMs: 0,
      startedAtMs: null,
      hidden: false,
      solvedPaused: false,
    })

    const snap = getPracticeTimerSnapshot(initial, 10_000)
    expect(snap.isRunning).toBe(false)
    expect(snap.displaySeconds).toBe(0)
    expect(snap.displayText).toBe("00:00")
    expect(snap.pillText).toBe("00:00")
    expect(snap.status).toBe("idle")
    expect(snap.statusLabel).toBe("Idle")
    expect(snap.tone).toBe("neutral")
  })

  it("handles start, pause, resume, background-tab jumps, >= 1h formatting, and reset without drift", () => {
    const t0 = 1_700_000_000_000
    const initial = createInitialPracticeTimerState()

    // Start at t0
    const started = startPracticeTimer(initial, t0)
    expect(started.startedAtMs).toBe(t0)
    // Repeated start is idempotent
    expect(startPracticeTimer(started, t0 + 5_000)).toBe(started)

    // 95.8 seconds later -> 01:35
    const runningSnap = getPracticeTimerSnapshot(started, t0 + 95_800)
    expect(runningSnap.elapsedSeconds).toBe(95)
    expect(runningSnap.displayText).toBe("01:35")
    expect(runningSnap.status).toBe("running")
    expect(runningSnap.statusLabel).toBe("Running")
    expect(runningSnap.tone).toBe("running")

    // Pause at t0 + 95_800 -> freezes elapsed ms even as wall clock moves forward
    const paused = pausePracticeTimer(started, t0 + 95_800)
    expect(paused.startedAtMs).toBeNull()
    expect(paused.accumulatedMs).toBe(95_800)
    expect(getElapsedSeconds(paused, t0 + 500_000)).toBe(95)
    const pausedSnap = getPracticeTimerSnapshot(paused, t0 + 500_000)
    expect(pausedSnap.status).toBe("paused")
    expect(pausedSnap.statusLabel).toBe("Paused")
    expect(pausedSnap.tone).toBe("neutral")
    // Repeated pause is idempotent
    expect(pausePracticeTimer(paused, t0 + 600_000)).toBe(paused)

    // Resume at t0 + 500_000, then jump forward 1 full hour (background tab)
    const resumed = togglePracticeTimer(paused, t0 + 500_000)
    expect(resumed.startedAtMs).toBe(t0 + 500_000)
    const afterOneHour = getPracticeTimerSnapshot(
      resumed,
      t0 + 500_000 + 3_600_000,
    )
    expect(afterOneHour.elapsedSeconds).toBe(3_695)
    expect(afterOneHour.displayText).toBe("01:01:35")

    // Clock skew protection (nowMs < startedAtMs never yields negative elapsed)
    expect(getElapsedMs(resumed, t0)).toBe(95_800)

    // Reset clears elapsed time & running state while preserving mode/target/hidden
    const hiddenResumed = togglePracticeTimerHidden(resumed)
    const reset = resetPracticeTimer(hiddenResumed)
    expect(reset.accumulatedMs).toBe(0)
    expect(reset.startedAtMs).toBeNull()
    expect(reset.solvedPaused).toBe(false)
    expect(reset.hidden).toBe(true)
    expect(reset.mode).toBe("stopwatch")
  })

  it("masks the pill readout with ••:•• when hidden while continuing to track elapsed time", () => {
    const t0 = 1_700_000_000_000
    const running = startPracticeTimer(createInitialPracticeTimerState(), t0)
    const hidden = togglePracticeTimerHidden(running)
    expect(hidden.hidden).toBe(true)

    const snap = getPracticeTimerSnapshot(hidden, t0 + 125_000)
    expect(snap.isRunning).toBe(true)
    expect(snap.displayText).toBe("02:05")
    expect(snap.pillText).toBe("••:••")

    const unhidden = togglePracticeTimerHidden(hidden)
    expect(getPracticeTimerSnapshot(unhidden, t0 + 125_000).pillText).toBe(
      "02:05",
    )
  })

  it("surfaces solved and overtime context in the popover subtitle even when the clock is hidden", () => {
    const t0 = 1_700_000_000_000

    // Hidden + solved
    const hiddenSolved = pausePracticeTimerOnSolve(
      togglePracticeTimerHidden(
        startPracticeTimer(createInitialPracticeTimerState(), t0),
      ),
      t0 + 45_000,
    )
    expect(
      getPracticeTimerPopoverSubtitle(
        hiddenSolved,
        getPracticeTimerSnapshot(hiddenSolved, t0 + 50_000),
      ),
    ).toEqual({
      text: "Clock hidden — auto-paused on solve",
      tone: "solved",
    })

    // Hidden + countdown overtime
    const hiddenOvertime = finishCountdownIfOvertime(
      togglePracticeTimerHidden(
        startPracticeTimer(
          selectCountdownPreset(createInitialPracticeTimerState(), 300),
          t0,
        ),
      ),
      t0 + 305_000,
    )
    expect(
      getPracticeTimerPopoverSubtitle(
        hiddenOvertime,
        getPracticeTimerSnapshot(hiddenOvertime, t0 + 305_000),
      ),
    ).toEqual({
      text: "Clock hidden — target reached",
      tone: "overtime",
    })

    // Hidden + running vs idle
    const hiddenRunning = togglePracticeTimerHidden(
      startPracticeTimer(createInitialPracticeTimerState(), t0),
    )
    expect(
      getPracticeTimerPopoverSubtitle(
        hiddenRunning,
        getPracticeTimerSnapshot(hiddenRunning, t0 + 5_000),
      ),
    ).toEqual({
      text: "Clock hidden — still timing in background",
      tone: "neutral",
    })

    const hiddenIdle = togglePracticeTimerHidden(
      createInitialPracticeTimerState(),
    )
    expect(
      getPracticeTimerPopoverSubtitle(
        hiddenIdle,
        getPracticeTimerSnapshot(hiddenIdle, t0),
      ),
    ).toEqual({
      text: "Clock hidden",
      tone: "neutral",
    })
  })
})

describe("PracticeTimer countdown presets, warning & overtime classification", () => {
  it("exposes 5m, 10m, 15m, and 30m exam-pacing presets and switches cleanly between modes", () => {
    expect(COUNTDOWN_PRESETS).toEqual([
      { label: "5m", seconds: 300 },
      { label: "10m", seconds: 600 },
      { label: "15m", seconds: 900 },
      { label: "30m", seconds: 1800 },
    ])

    let state = createInitialPracticeTimerState()
    for (const preset of COUNTDOWN_PRESETS) {
      state = selectCountdownPreset(state, preset.seconds)
      expect(state.mode).toBe("countdown")
      expect(state.targetSeconds).toBe(preset.seconds)
      expect(state.accumulatedMs).toBe(0)
      expect(state.startedAtMs).toBeNull()
      expect(getDisplaySeconds(state, 0)).toBe(preset.seconds)
    }

    // Switching back to stopwatch resets elapsed & running state cleanly
    const stopwatch = setPracticeTimerMode(state, "stopwatch")
    expect(stopwatch.mode).toBe("stopwatch")
    expect(stopwatch.accumulatedMs).toBe(0)
    expect(stopwatch.startedAtMs).toBeNull()
    expect(setPracticeTimerMode(stopwatch, "stopwatch")).toBe(stopwatch)
  })

  it("classifies normal (>= 20%), warning (< 20%), and overtime (00:00) states accurately and restarts cleanly from overtime", () => {
    const t0 = 1_700_000_000_000
    // 5m = 300s -> 20% threshold is 60s (< 60s = warning)
    const preset5m = selectCountdownPreset(
      createInitialPracticeTimerState(),
      300,
    )
    const running = startPracticeTimer(preset5m, t0)

    // At exactly 20% left (60s remaining): still normal running tone
    const atTwentyPercent = getPracticeTimerSnapshot(running, t0 + 240_000)
    expect(atTwentyPercent.remainingSeconds).toBe(60)
    expect(atTwentyPercent.displayText).toBe("01:00")
    expect(atTwentyPercent.isWarning).toBe(false)
    expect(atTwentyPercent.isOvertime).toBe(false)
    expect(atTwentyPercent.tone).toBe("running")
    expect(atTwentyPercent.statusLabel).toBe("Running")

    // At 59s remaining (< 20%): amber warning tone
    const underTwentyPercent = getPracticeTimerSnapshot(running, t0 + 241_000)
    expect(underTwentyPercent.remainingSeconds).toBe(59)
    expect(underTwentyPercent.displayText).toBe("00:59")
    expect(underTwentyPercent.isWarning).toBe(true)
    expect(underTwentyPercent.isOvertime).toBe(false)
    expect(underTwentyPercent.tone).toBe("warning")
    expect(underTwentyPercent.status).toBe("running")

    // At 300s+ elapsed (0s remaining): rose overtime / Time's up (non-locking!)
    const overtime = getPracticeTimerSnapshot(running, t0 + 315_000)
    expect(overtime.remainingSeconds).toBe(0)
    expect(overtime.displayText).toBe("00:00")
    expect(overtime.isWarning).toBe(false)
    expect(overtime.isOvertime).toBe(true)
    expect(overtime.status).toBe("overtime")
    expect(overtime.statusLabel).toBe("Time's up")
    expect(overtime.tone).toBe("overtime")

    // finishCountdownIfOvertime clamps elapsed & stops interval cleanly
    const notYetFinished = finishCountdownIfOvertime(running, t0 + 100_000)
    expect(notYetFinished).toBe(running)
    const finished = finishCountdownIfOvertime(running, t0 + 315_000)
    expect(finished.startedAtMs).toBeNull()
    expect(finished.accumulatedMs).toBe(300_000)
    expect(getRemainingSeconds(finished, t0 + 400_000)).toBe(0)
    expect(getPracticeTimerSnapshot(finished, t0 + 400_000).status).toBe(
      "overtime",
    )

    // Clicking Start after Time's up restarts fresh from full 5m target
    const restarted = startPracticeTimer(finished, t0 + 400_000)
    expect(restarted.accumulatedMs).toBe(0)
    expect(restarted.startedAtMs).toBe(t0 + 400_000)
    expect(getPracticeTimerSnapshot(restarted, t0 + 400_000).displayText).toBe(
      "05:00",
    )
    expect(getPracticeTimerSnapshot(restarted, t0 + 400_000).status).toBe(
      "running",
    )
  })
})

describe("PracticeTimer sessionStorage persistence & safe fallback", () => {
  it("serializes and hydrates per-slug state via easyshell:practice-timer:${problemSlug}", () => {
    const storage = createMemoryStorage()
    expect(getPracticeTimerStorageKey("say-hello")).toBe(
      "easyshell:practice-timer:say-hello",
    )

    const customState = createInitialPracticeTimerState({
      mode: "countdown",
      targetSeconds: 600,
      accumulatedMs: 42_500,
      startedAtMs: 1_700_000_000_000,
      hidden: true,
      solvedPaused: false,
    })

    savePracticeTimerState("say-hello", customState, storage)
    expect(storage.store.has("easyshell:practice-timer:say-hello")).toBe(true)

    const hydrated = loadPracticeTimerState("say-hello", storage)
    expect(hydrated).toEqual(customState)

    // Other problem slugs stay isolated
    expect(loadPracticeTimerState("grep-basics", storage)).toEqual(
      createInitialPracticeTimerState(),
    )
  })

  it("falls back safely on corrupted JSON, wrong shapes, out-of-range fields, and throwing storage", () => {
    const fallback = createInitialPracticeTimerState()

    expect(parsePracticeTimerState(null)).toEqual(fallback)
    expect(parsePracticeTimerState("")).toEqual(fallback)
    expect(parsePracticeTimerState("{not-valid-json")).toEqual(fallback)
    expect(parsePracticeTimerState("[]")).toEqual(fallback)
    expect(parsePracticeTimerState("42")).toEqual(fallback)

    // Out-of-range / inconsistent fields are sanitized defensively
    const sanitized = parsePracticeTimerState(
      JSON.stringify({
        mode: "unknown",
        targetSeconds: -10,
        accumulatedMs: -500,
        startedAtMs: 123_456,
        hidden: "yes",
        solvedPaused: true, // cannot be solvedPaused while running (startedAtMs !== null)
      }),
    )
    expect(sanitized).toEqual({
      mode: "stopwatch",
      targetSeconds: DEFAULT_COUNTDOWN_SECONDS,
      accumulatedMs: 0,
      startedAtMs: 123_456,
      hidden: false,
      solvedPaused: false,
    })

    // Roundtrip of paused solved state preserves solvedPaused: true
    const solvedRaw = serializePracticeTimerState(
      createInitialPracticeTimerState({
        accumulatedMs: 90_000,
        startedAtMs: null,
        solvedPaused: true,
      }),
    )
    expect(parsePracticeTimerState(solvedRaw).solvedPaused).toBe(true)

    // Throwing storage never crashes load or save
    const brokenStorage = {
      getItem: () => {
        throw new Error("SecurityError")
      },
      setItem: () => {
        throw new Error("QuotaExceededError")
      },
    }
    expect(loadPracticeTimerState("say-hello", brokenStorage)).toEqual(fallback)
    expect(() =>
      savePracticeTimerState("say-hello", fallback, brokenStorage),
    ).not.toThrow()
  })

  it("never clobbers saved sessionStorage on initial mount (incl. StrictMode) or leaks state across slug-a -> slug-b switches", () => {
    const t0 = 1_700_000_000_000
    const storage = createMemoryStorage()
    const setItemSpy = vi.spyOn(storage, "setItem")

    const savedSlugA = createInitialPracticeTimerState({
      mode: "stopwatch",
      accumulatedMs: 125_000,
      startedAtMs: null,
    })
    const savedSlugB = createInitialPracticeTimerState({
      mode: "countdown",
      targetSeconds: 600,
      accumulatedMs: 30_000,
      startedAtMs: null,
      hidden: true,
    })

    // Seed pre-existing saved sessions for both slugs
    savePracticeTimerState("slug-a", savedSlugA, storage)
    savePracticeTimerState("slug-b", savedSlugB, storage)
    setItemSpy.mockClear()

    // ── Commit 1 (initial mount on slug-a) ──────────────────────────────────
    // Render 1 starts with slug: null (SSR-safe 00:00)
    const initialEntry = createInitialPracticeTimerEntry()
    expect(resolvePracticeTimerForSlug(initialEntry, "slug-a")).toEqual(
      createInitialPracticeTimerState(),
    )

    // Effect 1 queues hydration, then Effect 2 runs in the SAME commit with stale entry (slug: null)
    const queuedHydrationA = hydratePracticeTimerEntry("slug-a", t0, storage)
    expect(
      persistPracticeTimerEntryIfHydrated(initialEntry, "slug-a", storage),
    ).toBe(false)
    // StrictMode double-effect pass before Render 2: Effect 1 re-reads intact storage, Effect 2 still skips
    const strictModeHydrationA = hydratePracticeTimerEntry(
      "slug-a",
      t0,
      storage,
    )
    expect(
      persistPracticeTimerEntryIfHydrated(initialEntry, "slug-a", storage),
    ).toBe(false)
    expect(setItemSpy).not.toHaveBeenCalled()
    expect(queuedHydrationA).toEqual({ slug: "slug-a", timer: savedSlugA })
    expect(strictModeHydrationA).toEqual({ slug: "slug-a", timer: savedSlugA })

    // ── Commit 2 (post-hydration render on slug-a) ──────────────────────────
    let activeEntry = strictModeHydrationA
    expect(resolvePracticeTimerForSlug(activeEntry, "slug-a")).toEqual(
      savedSlugA,
    )
    expect(
      persistPracticeTimerEntryIfHydrated(activeEntry, "slug-a", storage),
    ).toBe(true)
    expect(loadPracticeTimerState("slug-a", storage)).toEqual(savedSlugA)

    // User starts slug-a timer
    activeEntry = applyPracticeTimerUpdateForSlug(
      activeEntry,
      "slug-a",
      (prev) => startPracticeTimer(prev, t0 + 1_000),
    )
    persistPracticeTimerEntryIfHydrated(activeEntry, "slug-a", storage)
    expect(loadPracticeTimerState("slug-a", storage).startedAtMs).toBe(
      t0 + 1_000,
    )
    setItemSpy.mockClear()

    // ── Transition commit: slug-a -> slug-b ─────────────────────────────────
    // Render 1 on slug-b sees entry.slug === "slug-a" -> derives clean 00:00 (no 1-frame slug-a flash!)
    expect(resolvePracticeTimerForSlug(activeEntry, "slug-b")).toEqual(
      createInitialPracticeTimerState(),
    )

    // Effect 1 loads slug-b; Effect 2 runs in SAME commit with stale entry (slug: "slug-a") -> MUST NOT write!
    const queuedHydrationB = hydratePracticeTimerEntry(
      "slug-b",
      t0 + 2_000,
      storage,
    )
    expect(
      persistPracticeTimerEntryIfHydrated(activeEntry, "slug-b", storage),
    ).toBe(false)
    expect(setItemSpy).not.toHaveBeenCalled()

    // Verify slug-b storage was NEVER overwritten with slug-a's state
    expect(queuedHydrationB).toEqual({ slug: "slug-b", timer: savedSlugB })
    expect(loadPracticeTimerState("slug-b", storage)).toEqual(savedSlugB)

    // Commit 2 on slug-b persists only slug-b's state, leaving slug-a untouched
    activeEntry = queuedHydrationB
    expect(
      persistPracticeTimerEntryIfHydrated(activeEntry, "slug-b", storage),
    ).toBe(true)
    expect(loadPracticeTimerState("slug-b", storage)).toEqual(savedSlugB)
    expect(loadPracticeTimerState("slug-a", storage).startedAtMs).toBe(
      t0 + 1_000,
    )
  })
})

describe("PracticeTimer auto-pause on solve & re-practice flow", () => {
  it("auto-pauses a running timer into emerald Solved state and leaves idle/paused timers untouched", () => {
    const t0 = 1_700_000_000_000

    // Idle timer is NOT mutated on solve
    const idle = createInitialPracticeTimerState()
    expect(pausePracticeTimerOnSolve(idle, t0 + 10_000)).toBe(idle)

    // Already manually paused timer is NOT mutated on solve
    const manuallyPaused = pausePracticeTimer(
      startPracticeTimer(idle, t0),
      t0 + 25_000,
    )
    expect(pausePracticeTimerOnSolve(manuallyPaused, t0 + 30_000)).toBe(
      manuallyPaused,
    )

    // Running timer auto-pauses cleanly with solvedPaused: true
    const running = startPracticeTimer(idle, t0)
    const solved = pausePracticeTimerOnSolve(running, t0 + 142_000)
    expect(solved.startedAtMs).toBeNull()
    expect(solved.accumulatedMs).toBe(142_000)
    expect(solved.solvedPaused).toBe(true)

    const solvedSnap = getPracticeTimerSnapshot(solved, t0 + 500_000)
    expect(solvedSnap.displayText).toBe("02:22")
    expect(solvedSnap.status).toBe("solved")
    expect(solvedSnap.statusLabel).toBe("Solved")
    expect(solvedSnap.tone).toBe("solved")

    // Idempotent if both useProblemStatus and PROBLEM_STATUS_EVENT fire
    expect(pausePracticeTimerOnSolve(solved, t0 + 143_000)).toBe(solved)

    // Learner can manually restart for re-practice on an already-solved lab!
    const restarted = startPracticeTimer(solved, t0 + 200_000)
    expect(restarted.startedAtMs).toBe(t0 + 200_000)
    expect(restarted.solvedPaused).toBe(false)
    expect(getPracticeTimerSnapshot(restarted, t0 + 210_000).status).toBe(
      "running",
    )

    // Re-practice solve event pauses again cleanly
    const solvedAgain = pausePracticeTimerOnSolve(restarted, t0 + 230_000)
    expect(solvedAgain.startedAtMs).toBeNull()
    expect(solvedAgain.solvedPaused).toBe(true)
    expect(solvedAgain.accumulatedMs).toBe(172_000)
  })

  it("matches PROBLEM_STATUS_EVENT only for solved events on the active problem slug", () => {
    expect(
      shouldAutoPauseForStatusEvent(
        { problemSlug: "say-hello", status: "solved" },
        "say-hello",
      ),
    ).toBe(true)
    expect(
      shouldAutoPauseForStatusEvent(
        { problemSlug: " say-hello ", status: "solved", firstTry: true },
        "say-hello",
      ),
    ).toBe(true)
    expect(
      shouldAutoPauseForStatusEvent(
        { problemSlug: "say-hello", status: "attempted" },
        "say-hello",
      ),
    ).toBe(false)
    expect(
      shouldAutoPauseForStatusEvent(
        { problemSlug: "other-problem", status: "solved" },
        "say-hello",
      ),
    ).toBe(false)
    expect(shouldAutoPauseForStatusEvent(null, "say-hello")).toBe(false)
    expect(shouldAutoPauseForStatusEvent(undefined, "say-hello")).toBe(false)

    // Verify PROBLEM_STATUS_EVENT integration with notifyProblemStatusChange
    expect(PROBLEM_STATUS_EVENT).toBe("easyshell:problem-solved")
    expect(notifyProblemStatusChange("say-hello", "solved")).toBe(true)
    // Re-practice call returns false from store upgrade check, while still safe
    expect(notifyProblemStatusChange("say-hello", "solved")).toBe(false)
  })
})

describe("PracticeTimer & ProblemPageTabs SSR rendering and Light/Dark/Gruvbox tokens", () => {
  it("renders PracticeTimer pill with h-9, tabular-nums, aria-live='off', accessible labels, and Gruvbox tokens", () => {
    const html = renderToStaticMarkup(
      React.createElement(PracticeTimer, {
        problemSlug: "say-hello",
        initialProblemStatus: null,
        userId: null,
      }),
    )

    expect(html).toContain('data-testid="practice-timer"')
    expect(html).toContain('data-status="idle"')
    expect(html).toContain('data-mode="stopwatch"')
    expect(html).toContain("h-9")
    expect(html).toContain("font-geist-mono")
    expect(html).toContain("tabular-nums")
    expect(html).toContain('aria-live="off"')
    expect(html).toContain('aria-label="Start practice timer"')
    expect(html).toContain(
      'aria-label="Practice timer 00:00 (stopwatch, idle) — open timer controls"',
    )
    expect(html).toContain(">00:00<")
    // Desktop quick toggle hidden on < sm mobile, single compact pill on mobile
    expect(html).toContain('data-testid="practice-timer-quick-toggle"')
    expect(html).toContain("hidden")
    expect(html).toContain("sm:inline-flex")
    // Light, Dark, and Gruvbox border/text tokens
    expect(html).toContain("border-neutral-200/90")
    expect(html).toContain("dark:border-neutral-800")
    expect(html).toContain("gruvbox:border-neutral-700")
  })

  it("defines Light, Dark, and Gruvbox high-contrast tokens across every visual tone including overtime", () => {
    for (const tone of [
      "neutral",
      "running",
      "warning",
      "overtime",
      "solved",
    ] as const) {
      expect(PILL_TONE_CLASSES[tone]).toContain("dark:")
      expect(PILL_TONE_CLASSES[tone]).toContain("gruvbox:")
      expect(STATUS_BADGE_TONE_CLASSES[tone]).toContain("dark:")
      expect(STATUS_BADGE_TONE_CLASSES[tone]).toContain("gruvbox:")
      expect(READOUT_TONE_CLASSES[tone]).toContain("dark:")
      expect(READOUT_TONE_CLASSES[tone]).toContain("gruvbox:")
    }

    expect(PILL_TONE_CLASSES.neutral).toContain("gruvbox:border-neutral-700")
    expect(PILL_TONE_CLASSES.overtime).toContain("gruvbox:text-rose-200")
    expect(STATUS_BADGE_TONE_CLASSES.overtime).toContain(
      "gruvbox:text-rose-200",
    )
    expect(READOUT_TONE_CLASSES.overtime).toContain("gruvbox:text-rose-200")
  })

  it("renders ProblemPageTabs with headerAction in an h-9 flex row beside a min-w-0 flex-1 TabsList", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProblemPageTabs, {
        defaultValue: "testcases",
        headerAction: React.createElement(PracticeTimer, {
          problemSlug: "say-hello",
          initialProblemStatus: "solved",
          userId: "user-123",
        }),
        tabs: [
          {
            title: "Problem",
            value: "problem",
            scrollable: false,
            content: React.createElement("div", null, "Problem content"),
          },
          {
            title: "Terminal & Tests",
            value: "testcases",
            scrollable: false,
            content: React.createElement("div", null, "Terminal pane"),
          },
          {
            title: "Submissions",
            value: "submissions",
            scrollable: true,
            content: React.createElement("div", null, "Submissions list"),
          },
        ],
      }),
    )

    expect(html).toContain('data-testid="problem-tabs-header"')
    expect(html).toContain("flex h-9 w-full shrink-0 items-center")
    expect(html).toContain("min-w-0 flex-1")
    expect(html).toContain('data-testid="practice-timer"')
    expect(html).toContain('<span class="truncate">Problem</span>')
    expect(html).toContain('<span class="truncate">Terminal &amp; Tests</span>')
    expect(html).toContain('<span class="truncate">Submissions</span>')
  })
})
