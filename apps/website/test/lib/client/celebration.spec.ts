import { beforeEach, describe, expect, it } from "vitest"

import {
  celebrateSubmissionIfEligible,
  hasCelebratedSubmission,
  isReducedMotionPreferred,
  isSubmissionAllPassed,
  isSubmissionInProgress,
  markSubmissionCelebrated,
  resetCelebratedSubmissionsForTest,
  shouldTriggerCelebration,
} from "@/lib/client/celebration"

describe("Solve celebration gating & deduplication", () => {
  beforeEach(() => {
    resetCelebratedSubmissionsForTest()
  })

  it("detects in-progress and all-passed testcase snapshots accurately", () => {
    expect(
      isSubmissionInProgress([
        { status: "finished", passed: true },
        { status: "running", passed: null },
      ]),
    ).toBe(true)
    expect(isSubmissionInProgress([{ status: "pending", passed: null }])).toBe(
      true,
    )
    expect(
      isSubmissionInProgress([
        { status: "finished", passed: true },
        { status: "failed", passed: null },
      ]),
    ).toBe(false)

    expect(isSubmissionAllPassed([])).toBe(false)
    expect(
      isSubmissionAllPassed([
        { status: "finished", passed: true },
        { status: "finished", passed: true },
      ]),
    ).toBe(true)
    expect(
      isSubmissionAllPassed([
        { status: "finished", passed: true },
        { status: "finished", passed: false },
      ]),
    ).toBe(false)
  })

  it("triggers for script-graded submissions ONLY on in-progress -> all-passed transition", () => {
    const passingTestcases = [
      { status: "finished", passed: true },
      { status: "finished", passed: true },
    ]

    // Newly polled submission that transitioned from pending/running -> all passed
    expect(
      shouldTriggerCelebration({
        submissionId: 101,
        sawInProgress: true,
        testcases: passingTestcases,
      }),
    ).toBe(true)

    // Opening a historical already-finished passing submission or reloading a completed URL
    expect(
      shouldTriggerCelebration({
        submissionId: 101,
        sawInProgress: false,
        testcases: passingTestcases,
      }),
    ).toBe(false)

    // Empty testcases never trigger
    expect(
      shouldTriggerCelebration({
        submissionId: 102,
        sawInProgress: true,
        testcases: [],
      }),
    ).toBe(false)

    // Partial pass or execution failure does not trigger
    expect(
      shouldTriggerCelebration({
        submissionId: 103,
        sawInProgress: true,
        testcases: [
          { status: "finished", passed: true },
          { status: "finished", passed: false },
        ],
      }),
    ).toBe(false)

    expect(
      shouldTriggerCelebration({
        submissionId: 104,
        sawInProgress: true,
        testcases: [{ status: "failed", passed: null }],
      }),
    ).toBe(false)
  })

  it("triggers for live_verify practice passes and suppresses in mock exam mode", () => {
    expect(
      shouldTriggerCelebration({
        submissionId: 201,
        passed: true,
        disableCelebration: false,
      }),
    ).toBe(true)

    expect(
      shouldTriggerCelebration({
        submissionId: 202,
        passed: false,
        disableCelebration: false,
      }),
    ).toBe(false)

    // Mock exam mode suppresses celebration
    expect(
      shouldTriggerCelebration({
        submissionId: 203,
        passed: true,
        disableCelebration: true,
      }),
    ).toBe(false)
  })

  it("deduplicates celebration so each submissionId fires at most once", () => {
    const first = celebrateSubmissionIfEligible({
      submissionId: 301,
      passed: true,
    })
    expect(first).not.toBeNull()
    expect(hasCelebratedSubmission(301)).toBe(true)

    // Second attempt for the same submissionId (e.g. re-render or router.refresh) is suppressed
    const second = celebrateSubmissionIfEligible({
      submissionId: 301,
      passed: true,
    })
    expect(second).toBeNull()

    // Explicit Set deduplication in pure helper
    markSubmissionCelebrated(302)
    expect(
      shouldTriggerCelebration({
        submissionId: 302,
        sawInProgress: true,
        testcases: [{ status: "finished", passed: true }],
      }),
    ).toBe(false)

    // A new submissionId is still eligible
    expect(
      shouldTriggerCelebration({
        submissionId: 303,
        sawInProgress: true,
        testcases: [{ status: "finished", passed: true }],
      }),
    ).toBe(true)
  })

  it("respects prefers-reduced-motion: reduce", () => {
    expect(
      shouldTriggerCelebration({
        submissionId: 401,
        passed: true,
        prefersReducedMotion: true,
      }),
    ).toBe(false)

    expect(
      shouldTriggerCelebration({
        submissionId: 402,
        sawInProgress: true,
        testcases: [{ status: "finished", passed: true }],
        prefersReducedMotion: true,
      }),
    ).toBe(false)

    const reducedMotionWindow: Pick<Window, "matchMedia"> = {
      matchMedia: (query: string) =>
        ({
          matches: query === "(prefers-reduced-motion: reduce)",
        }) as MediaQueryList,
    }
    const normalMotionWindow: Pick<Window, "matchMedia"> = {
      matchMedia: () =>
        ({
          matches: false,
        }) as MediaQueryList,
    }

    expect(isReducedMotionPreferred(reducedMotionWindow)).toBe(true)
    expect(isReducedMotionPreferred(normalMotionWindow)).toBe(false)
    expect(isReducedMotionPreferred(null)).toBe(false)
  })
})
