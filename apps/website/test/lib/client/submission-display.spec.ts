import { describe, expect, it } from "vitest"

import type { LiveVerifyResult } from "@easyshell/problems/schema"

import {
  canRetrySubmission,
  formatSubmissionCommandPreview,
  getInlineVerificationResult,
  getTestcaseOutcome,
  isLiveVerifyInput,
  isLiveVerifySubmission,
} from "@/lib/client/submission-display"

const sampleVerificationResult: LiveVerifyResult = {
  passed: true,
  score: 100,
  max_score: 100,
  checks: [
    { name: "Output file created", passed: true, weight: 50 },
    { name: "Exact content matches", passed: true, weight: 50 },
  ],
}

describe("submission-display helpers", () => {
  it("tells a testcase that couldn't be graded from a wrong answer", () => {
    // A testcase that couldn't be graded is stored with `passed: false` too.
    expect(getTestcaseOutcome({ status: "failed", passed: false })).toBe(
      "not_graded",
    )
    expect(getTestcaseOutcome({ status: "finished", passed: false })).toBe(
      "wrong",
    )
    expect(getTestcaseOutcome({ status: "finished", passed: true })).toBe(
      "passed",
    )
    expect(getTestcaseOutcome({ status: "running", passed: null })).toBe(
      "unfinished",
    )
  })

  it("identifies live verification sentinel inputs and excludes normal script commands", () => {
    expect(isLiveVerifyInput("[live verification — session #123]")).toBe(true)
    expect(isLiveVerifyInput("[live verification]")).toBe(true)
    expect(isLiveVerifyInput("ls -la /home > out.txt")).toBe(false)
    expect(isLiveVerifyInput("")).toBe(false)
    expect(isLiveVerifyInput(null)).toBe(false)
    expect(isLiveVerifyInput(undefined)).toBe(false)
  })

  it("extracts inline verificationResult when present on a submission testcase", () => {
    expect(
      getInlineVerificationResult([
        { verificationResult: null },
        { verificationResult: sampleVerificationResult },
      ]),
    ).toEqual(sampleVerificationResult)

    expect(
      getInlineVerificationResult([
        { verificationResult: null },
        { verificationResult: undefined },
      ]),
    ).toBeNull()
  })

  it("distinguishes live_verify submissions from historical script submissions", () => {
    // Live-verify submission with structured result
    expect(
      isLiveVerifySubmission({
        input: "[live verification — session #42]",
        testcases: [{ verificationResult: sampleVerificationResult }],
      }),
    ).toBe(true)

    // Live-verify submission detected via verificationResult even without sentinel input
    expect(
      isLiveVerifySubmission({
        input: "custom",
        testcases: [{ verificationResult: sampleVerificationResult }],
      }),
    ).toBe(true)

    // Live-verify submission detected via sentinel input before verificationResult is stored
    expect(
      isLiveVerifySubmission({
        input: "[live verification — session #99]",
        testcases: [{ verificationResult: null }],
      }),
    ).toBe(true)

    // Historical script submission (even after the problem migrates to live_verify)
    expect(
      isLiveVerifySubmission({
        input: "find /home -name '*.log' -delete",
        testcases: [{ verificationResult: null }, { verificationResult: null }],
      }),
    ).toBe(false)
  })

  it("formats command previews for script submissions and hides live-verify sentinels", () => {
    expect(
      formatSubmissionCommandPreview("  grep -i   error\n  /home/app.log  "),
    ).toBe("grep -i error /home/app.log")

    expect(
      formatSubmissionCommandPreview("[live verification — session #123]"),
    ).toBeNull()
    expect(formatSubmissionCommandPreview("   \n\t  ")).toBeNull()
    expect(formatSubmissionCommandPreview("")).toBeNull()
    expect(formatSubmissionCommandPreview(null)).toBeNull()
  })

  it("disables retries for live_verify problems and allows retries for script problems", () => {
    expect(canRetrySubmission("script")).toBe(true)
    expect(canRetrySubmission("live_verify")).toBe(false)
  })
})
