"use server"

import { and, count, eq, lte } from "drizzle-orm"

import {
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
} from "@easyshell/db/schema"

import { db } from "@/db"
import { auth } from "@/lib/server/auth"
import { recordUserDailySolve } from "@/lib/server/daily-activity"
import { getUtcDateString } from "@/lib/server/daily-challenge"

export async function getSubmissionInfo({
  submissionId,
}: {
  submissionId: number
}) {
  const submission = (
    await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .limit(1)
  )[0]

  // Submissions (including their input) are private to their author.
  const userId = (await auth())?.user.id
  if (!submission || submission.userId !== userId)
    throw new Error("Submission not found")

  const attempt_number = (
    await db
      .select({
        attempt: count(),
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, submission.userId),
          eq(submissions.problemId, submission.problemId),
          lte(submissions.id, submission.id),
        ),
      )
  )[0]!.attempt

  const testcases = await db
    .select({
      id: submissionTestcaseQueue.testcaseId,
      status: submissionTestcaseQueue.status,
      passed: submissionTestcases.passed,
    })
    .from(submissionTestcaseQueue)
    .leftJoin(
      submissionTestcases,
      and(
        eq(submissionTestcaseQueue.testcaseId, submissionTestcases.testcaseId),
        eq(
          submissionTestcaseQueue.submissionId,
          submissionTestcases.submissionId,
        ),
      ),
    )
    .where(eq(submissionTestcaseQueue.submissionId, submission.id))

  const allPassed =
    testcases.length > 0 &&
    testcases.every(
      (testcase) => testcase.status === "finished" && testcase.passed === true,
    )

  if (allPassed) {
    try {
      await recordUserDailySolve(
        submission.userId,
        getUtcDateString(submission.submittedAt),
      )
    } catch {
      // Non-fatal: daily activity will also be reconciled from passed submissions.
    }
  }

  return {
    submission: {
      ...submission,
      attempt: attempt_number,
    },
    testcases,
  }
}
