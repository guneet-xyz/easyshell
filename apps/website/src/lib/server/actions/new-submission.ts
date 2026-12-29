"use server"

import { submissions, submissionTestcaseQueue } from "@easyshell/db/schema"

import { auth } from "@/lib/server/auth"
import {
  EXAM_ENDED_MESSAGE,
  isAcceptingExamAnswer,
  linkExamAnswer,
} from "@/lib/server/exam-attempts"
import {
  getProblemInfo,
  getProblemSlugFromId,
  isKnownProblem,
} from "@/lib/server/problems"
import { checkSubmissionRateLimit } from "@/lib/server/rate-limit"
import {
  countPendingTestcases,
  getMaxPendingTestcases,
  withUserLock,
} from "@/lib/server/user-limits"

const MAX_INPUT_LENGTH = 10_000

export async function newSubmission({
  problemId,
  input,
  examQuestionId,
}: {
  problemId: number
  input: string
  /** Set if this answers a question of a running exam. */
  examQuestionId?: number
}) {
  const receivedAt = new Date()
  const user = (await auth())?.user
  if (!user) return null
  if (!(await isKnownProblem(problemId))) return null
  if (
    typeof input !== "string" ||
    input.trim() === "" ||
    input.length > MAX_INPUT_LENGTH
  )
    return null

  const problem = await getProblemInfo(await getProblemSlugFromId(problemId))
  if (problem.grading_mode === "live_verify") {
    return {
      error: "unsupported_grading_mode" as const,
      message:
        "This problem uses live environment verification. Open the terminal and click Submit & Evaluate instead.",
    }
  }
  if (examQuestionId !== undefined && !Number.isInteger(examQuestionId))
    return null
  const isAnonymous = Boolean(user.isAnonymous)
  const maxPendingTestcases = getMaxPendingTestcases(isAnonymous)

  const result = await withUserLock(user.id, "queue", async (tx) => {
    if (
      examQuestionId !== undefined &&
      !(await isAcceptingExamAnswer(tx, {
        questionId: examQuestionId,
        userId: user.id,
        problemId,
        receivedAt,
      }))
    ) {
      return { error: "exam_ended" as const, message: EXAM_ENDED_MESSAGE }
    }

    const rateLimit = await checkSubmissionRateLimit(user.id, {
      executor: tx,
      isAnonymous,
    })
    if (!rateLimit.allowed) {
      return {
        error: "rate_limited" as const,
        message: rateLimit.message,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      }
    }

    // The new submission's testcases count toward the cap too.
    const pending = await countPendingTestcases(user.id, tx)
    if (pending + problem.testcases.length > maxPendingTestcases) return null

    const id = (
      await tx
        .insert(submissions)
        .values({
          problemId: problemId,
          userId: user.id,
          input: input,
          ...(examQuestionId !== undefined ? { submittedAt: receivedAt } : {}),
        })
        .returning({ id: submissions.id })
    )[0]?.id
    if (!id) throw new Error("Failed to create submission")
    if (examQuestionId !== undefined) {
      await linkExamAnswer(tx, { submissionId: id, questionId: examQuestionId })
    }

    await tx.insert(submissionTestcaseQueue).values(
      problem.testcases.map((testcase) => ({
        submissionId: id,
        testcaseId: testcase.id,
        status: "pending" as const,
      })),
    )
    return { submissionId: id }
  })

  return result
}
