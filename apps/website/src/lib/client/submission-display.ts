import type { GradingMode, LiveVerifyResult } from "@easyshell/problems/schema"

export const LIVE_VERIFY_INPUT_PREFIX = "[live verification"

export function isLiveVerifyInput(input: string | null | undefined): boolean {
  return typeof input === "string" && input.startsWith(LIVE_VERIFY_INPUT_PREFIX)
}

export function getInlineVerificationResult(
  testcases: ReadonlyArray<{
    verificationResult?: LiveVerifyResult | null
  }>,
): LiveVerifyResult | null {
  for (const tc of testcases) {
    if (tc.verificationResult) {
      return tc.verificationResult
    }
  }
  return null
}

export function isLiveVerifySubmission({
  input,
  testcases,
}: {
  input: string | null | undefined
  testcases: ReadonlyArray<{
    verificationResult?: LiveVerifyResult | null
  }>
}): boolean {
  return (
    isLiveVerifyInput(input) || getInlineVerificationResult(testcases) !== null
  )
}

export function formatSubmissionCommandPreview(
  input: string | null | undefined,
): string | null {
  if (!input || isLiveVerifyInput(input)) return null
  const normalized = input.replace(/\s+/g, " ").trim()
  return normalized.length > 0 ? normalized : null
}

export type TestcaseOutcome = "passed" | "wrong" | "not_graded" | "unfinished"

/**
 * A testcase with status `failed` couldn't be graded: easyshell failed, not the
 * answer. A wrong answer is `finished` without having passed.
 */
export function getTestcaseOutcome(testcase: {
  status: string
  passed?: boolean | null
}): TestcaseOutcome {
  if (testcase.status === "failed") return "not_graded"
  if (testcase.status !== "finished") return "unfinished"
  return testcase.passed ? "passed" : "wrong"
}

export function canRetrySubmission(gradingMode: GradingMode): boolean {
  return gradingMode !== "live_verify"
}
