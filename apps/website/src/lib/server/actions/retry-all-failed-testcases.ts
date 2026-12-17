"use server"

import { and, eq, inArray, like } from "drizzle-orm"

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

export async function retryAllFailedTestcases({
  submissionId,
}: {
  submissionId: number
}) {
  const user = (await auth())?.user
  if (!user) return null
  if (!Number.isInteger(submissionId) || submissionId <= 0) {
    throw new Error("submission not found")
  }

  const maxPendingTestcases = getMaxPendingTestcases(Boolean(user.isAnonymous))

  // Count existing pending work and the exact failed testcases to requeue
  // atomically under the same per-user "queue" lock as newSubmission so retries
  // cannot overshoot maxPendingTestcases.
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

    const failedRows = await tx
      .select({ testcaseId: submissionTestcaseQueue.testcaseId })
      .from(submissionTestcaseQueue)
      .where(
        and(
          eq(submissionTestcaseQueue.submissionId, submissionId),
          eq(submissionTestcaseQueue.status, "failed"),
        ),
      )

    if (failedRows.length === 0) {
      return { status: "queued" as const, requeued_count: 0 }
    }

    const pending = await countPendingTestcases(user.id, tx)
    if (pending + failedRows.length > maxPendingTestcases) {
      return { status: "queue_cap_exceeded" as const }
    }

    const failedTestcaseIds = failedRows.map((row) => row.testcaseId)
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
          inArray(submissionTestcaseQueue.testcaseId, failedTestcaseIds),
          eq(submissionTestcaseQueue.status, "failed"),
        ),
      )
      .returning({ testcaseId: submissionTestcaseQueue.testcaseId })

    if (updated.length > 0) {
      await tx.delete(submissionTestcases).where(
        and(
          eq(submissionTestcases.submissionId, submissionId),
          inArray(
            submissionTestcases.testcaseId,
            updated.map((row) => row.testcaseId),
          ),
          eq(submissionTestcases.exitCode, -1),
          eq(submissionTestcases.passed, false),
          like(
            submissionTestcases.stderr,
            "coordinator: max attempts exceeded%",
          ),
        ),
      )
    }

    return { status: "queued" as const, requeued_count: updated.length }
  })

  if (result.status === "queue_cap_exceeded") return null
  if (result.status === "forbidden") throw new Error("forbidden")
  if (result.status === "not_found") throw new Error("submission not found")
  if (result.status === "unsupported_grading_mode")
    throw new Error("cannot retry: problem uses live environment verification")

  return result
}
