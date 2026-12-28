"use server"

import { and, eq } from "drizzle-orm"

import { submissions, submissionTestcases } from "@easyshell/db/schema"

import { db } from "@/db"
import {
  getTestcaseOutcome,
  isLiveVerifyInput,
} from "@/lib/client/submission-display"
import { getProblemInfo, getProblemSlugFromId } from "@/lib/server/problems"

import { getSubmissionInfo } from "./get-submission-info"

export async function getTestcaseInfo({
  submissionId,
  testcaseId,
}: {
  submissionId: number
  testcaseId: number
}) {
  // Checks that the caller owns the submission before any data is returned.
  const submission = await getSubmissionInfo({ submissionId })

  const _dataFromDb = await db
    .select({
      input: submissions.input,
      stdout: submissionTestcases.stdout,
      stderr: submissionTestcases.stderr,
      exitCode: submissionTestcases.exitCode,
      fs: submissionTestcases.fs,
      startedAt: submissionTestcases.startedAt,
      finishedAt: submissionTestcases.finishedAt,
      passed: submissionTestcases.passed,
      verificationResult: submissionTestcases.verificationResult,
    })
    .from(submissionTestcases)
    .where(
      and(
        eq(submissionTestcases.submissionId, submissionId),
        eq(submissionTestcases.testcaseId, testcaseId),
      ),
    )
    .limit(1)
    .innerJoin(
      submissions,
      eq(submissions.id, submissionTestcases.submissionId),
    )

  if (_dataFromDb.length === 0) {
    throw new Error("Testcase not found")
  }

  const dataFromDb = _dataFromDb[0]!

  const problemSlug = await getProblemSlugFromId(
    submission.submission.problemId,
  )

  const problem = await getProblemInfo(problemSlug)
  const testcase = problem.testcases.find((t) => t.id === testcaseId)
  // Historical `script` submissions can reference testcases (#2-#5) that no
  // longer exist after a problem migrates to single-testcase `live_verify`,
  // or testcase #1 whose live_verify config no longer carries script
  // expected_* snapshots. Fail closed on expected outputs while preserving
  // the user's recorded result.
  const isArchived =
    testcase === undefined ||
    (problem.grading_mode === "live_verify" &&
      !dataFromDb.verificationResult &&
      !isLiveVerifyInput(dataFromDb.input))
  const isPublic = testcase?.public === true

  // The stored row is then the coordinator's own error, not the learner's result.
  const notGraded = submission.testcases.some(
    (t) => t.id === testcaseId && getTestcaseOutcome(t) === "not_graded",
  )

  const testcaseInfo = {
    input: dataFromDb.input,
    stdout: dataFromDb.stdout,
    stderr: dataFromDb.stderr,
    exitCode: dataFromDb.exitCode,
    fs: dataFromDb.fs,
    passed: dataFromDb.passed,
    ...(isArchived ? { archived: true as const } : {}),
    ...(notGraded
      ? {
          notGraded: true as const,
          wrongCount: submission.testcases.filter(
            (t) => getTestcaseOutcome(t) === "wrong",
          ).length,
        }
      : {}),
    ...(dataFromDb.verificationResult
      ? { verificationResult: dataFromDb.verificationResult }
      : {}),
    ...(isPublic && !isArchived && testcase
      ? {
          expected_stdout: testcase.expected_stdout,
          expected_stderr: testcase.expected_stderr,
          expected_exit_code: testcase.expected_exit_code,
          expected_fs: testcase.expected_fs,
        }
      : {}),
  }

  return testcaseInfo
}
