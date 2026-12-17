"use server"

import { and, eq, like } from "drizzle-orm"

import {
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
} from "@easyshell/db/schema"

import { auth } from "@/lib/server/auth"
import { getProblemInfo, getProblemSlugFromId } from "@/lib/server/problems"
import {
  countPendingTestcases,
  getMaxPendingTestcases,
  withUserLock,
} from "@/lib/server/user-limits"

export async function retryFailedTestcase({
  submissionId,
  testcaseId,
}: {
  submissionId: number
  testcaseId: number
}) {
  const user = (await auth())?.user
  if (!user) return null
  if (
    !Number.isInteger(submissionId) ||
    submissionId <= 0 ||
    !Number.isInteger(testcaseId) ||
    testcaseId <= 0
  ) {
    throw new Error("submission not found")
  }

  const maxPendingTestcases = getMaxPendingTestcases(Boolean(user.isAnonymous))

  // Count pending testcases and requeue atomically under the same per-user
  // "queue" lock as newSubmission so concurrent requests cannot overshoot the cap.
  const result = await withUserLock(user.id, "queue", async (tx) => {
    const submission = (
      await tx
        .select({
          userId: submissions.userId,
          problemId: submissions.problemId,
        })
        .from(submissions)
        .where(eq(submissions.id, submissionId))
        .limit(1)
    )[0]

    if (!submission) return { status: "not_found" as const }
    if (submission.userId !== user.id) return { status: "forbidden" as const }

    const problem = await getProblemInfo(
      await getProblemSlugFromId(submission.problemId),
    )
    if (problem.grading_mode === "live_verify") {
      return { status: "unsupported_grading_mode" as const }
    }

    const row = (
      await tx
        .select({ status: submissionTestcaseQueue.status })
        .from(submissionTestcaseQueue)
        .where(
          and(
            eq(submissionTestcaseQueue.submissionId, submissionId),
            eq(submissionTestcaseQueue.testcaseId, testcaseId),
          ),
        )
        .limit(1)
    )[0]

    if (!row) return { status: "not_found" as const }
    if (row.status !== "failed") return { status: "not_failed" as const }

    const pending = await countPendingTestcases(user.id, tx)
    if (pending + 1 > maxPendingTestcases) {
      return { status: "queue_cap_exceeded" as const }
    }

    const updated = await tx
      .update(submissionTestcaseQueue)
      .set({
        status: "pending",
        attempts: 0,
        lastError: null,
        claimedAt: null,
        claimedBy: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(submissionTestcaseQueue.submissionId, submissionId),
          eq(submissionTestcaseQueue.testcaseId, testcaseId),
          eq(submissionTestcaseQueue.status, "failed"),
        ),
      )
      .returning({ testcaseId: submissionTestcaseQueue.testcaseId })

    if (updated.length === 0) return { status: "not_failed" as const }

    // Clear any synthetic coordinator MAX_ATTEMPTS failure row so the UI
    // immediately reflects the pending retry and the real runner result writes
    // cleanly.
    await tx
      .delete(submissionTestcases)
      .where(
        and(
          eq(submissionTestcases.submissionId, submissionId),
          eq(submissionTestcases.testcaseId, testcaseId),
          eq(submissionTestcases.exitCode, -1),
          eq(submissionTestcases.passed, false),
          like(
            submissionTestcases.stderr,
            "coordinator: max attempts exceeded%",
          ),
        ),
      )

    return { status: "queued" as const }
  })

  if (result.status === "queue_cap_exceeded") return null
  if (result.status === "forbidden") throw new Error("forbidden")
  if (result.status === "not_found") throw new Error("submission not found")
  if (result.status === "unsupported_grading_mode")
    throw new Error("cannot retry: problem uses live environment verification")
  if (result.status === "not_failed")
    throw new Error("cannot retry: testcase is not in failed state")

  return result
}
