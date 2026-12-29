import crypto from "node:crypto"
import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm"

import {
  EXAM_ANSWER_LINK_PREFIX,
  EXAM_GRADING_LIMIT_MS,
} from "@easyshell/db/exam-grading"
import {
  examAttemptQuestions,
  examAttempts,
  executionJobs,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  verification,
} from "@easyshell/db/schema"

import { db } from "@/db"
import {
  computeExamScore,
  gradeExamAnswer,
  scoreExamQuestion,
  SCRIPT_FAILURE,
  type ExamAnswerTestcase,
  type GradedExamAnswer,
} from "@/lib/exams"
import { recordServerTelemetryEvent } from "@/lib/server/telemetry"

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Attempt = typeof examAttempts.$inferSelect
type Question = typeof examAttemptQuestions.$inferSelect

export type ScoredExamQuestion = Question & {
  answers: Array<GradedExamAnswer>
  /** An answer for this task doesn't have its final result yet. */
  grading: boolean
}

export const EXAM_ENDED_MESSAGE =
  "This exam has ended, so this answer can't be counted."

const ANSWER_LINK_TTL_MS = 10 * 365 * 24 * 60 * 60 * 1000
const LIVE_EVALUATION_LEASE_PREFIX = "live-eval-lock:"

/** Identifies the lease that a learner's live evaluation holds while it runs. */
export function liveEvaluationLeaseIdentifier(userId: string): string {
  return `${LIVE_EVALUATION_LEASE_PREFIX}${userId}`
}

export function isExamScoreFinal(
  attempt: Pick<Attempt, "status" | "domainScores">,
): boolean {
  return attempt.status !== "in_progress" && attempt.domainScores !== null
}

export function examGradingEndsAt(
  attempt: Pick<Attempt, "submittedAt" | "expiresAt">,
): Date {
  const end = attempt.submittedAt ?? attempt.expiresAt
  return new Date(end.getTime() + EXAM_GRADING_LIMIT_MS)
}

/**
 * Checks that an answer received at `receivedAt` belongs to an exam of this
 * learner that was running then. If its time has run out since, the answer still
 * counts unless the score is final. The exam can't be finished until the
 * transaction ends, so its score can't miss the answer.
 */
export async function isAcceptingExamAnswer(
  tx: Tx,
  answer: {
    questionId: number
    userId: string
    problemId: number
    receivedAt: Date
  },
): Promise<boolean> {
  const rows = await tx
    .select({ id: examAttempts.id })
    .from(examAttempts)
    .innerJoin(
      examAttemptQuestions,
      eq(examAttemptQuestions.attemptId, examAttempts.id),
    )
    .where(
      and(
        eq(examAttemptQuestions.id, answer.questionId),
        eq(examAttemptQuestions.problemId, answer.problemId),
        eq(examAttempts.userId, answer.userId),
        or(
          eq(examAttempts.status, "in_progress"),
          and(
            eq(examAttempts.status, "expired"),
            isNull(examAttempts.domainScores),
          ),
        ),
        lte(examAttempts.startedAt, answer.receivedAt),
        gte(examAttempts.expiresAt, answer.receivedAt),
      ),
    )
    .for("share", { of: examAttempts })
  return rows.length > 0
}

/**
 * Notes which exam task a submission answers. Only submissions with this count in
 * an exam, and only in that one, so it is kept long enough for any exam that is
 * opened again later.
 */
export async function linkExamAnswer(
  tx: Tx,
  { submissionId, questionId }: { submissionId: number; questionId: number },
): Promise<void> {
  await tx.insert(verification).values({
    id: crypto.randomUUID(),
    identifier: `${EXAM_ANSWER_LINK_PREFIX}${submissionId}`,
    value: String(questionId),
    expiresAt: new Date(Date.now() + ANSWER_LINK_TTL_MS),
  })
}

async function getTestcases(
  tx: Tx,
  submissionIds: Array<number>,
): Promise<Map<number, Array<ExamAnswerTestcase>>> {
  const bySubmission = new Map<number, Array<ExamAnswerTestcase>>(
    submissionIds.map((id) => [id, []]),
  )
  if (submissionIds.length === 0) return bySubmission
  // Of all runs, because the queue row only has the last error, which a retry or
  // a busy runner replaces. Once may be bad luck, so a second run has to fail too.
  const scriptFailures = await tx
    .select({
      submissionId: executionJobs.submissionId,
      testcaseId: executionJobs.testcaseId,
    })
    .from(executionJobs)
    .where(
      and(
        inArray(executionJobs.submissionId, submissionIds),
        sql`${executionJobs.errorMessage} ~ ${SCRIPT_FAILURE.source}`,
      ),
    )
    .groupBy(executionJobs.submissionId, executionJobs.testcaseId)
    .having(gte(count(), 2))
  const failedByScript = new Set(
    scriptFailures.map((job) => `${job.submissionId}:${job.testcaseId}`),
  )
  const rows = await tx
    .select({
      submissionId: submissionTestcaseQueue.submissionId,
      testcaseId: submissionTestcaseQueue.testcaseId,
      status: submissionTestcaseQueue.status,
      passed: submissionTestcases.passed,
      verificationResult: submissionTestcases.verificationResult,
    })
    .from(submissionTestcaseQueue)
    .leftJoin(
      submissionTestcases,
      and(
        eq(
          submissionTestcaseQueue.submissionId,
          submissionTestcases.submissionId,
        ),
        eq(submissionTestcaseQueue.testcaseId, submissionTestcases.testcaseId),
      ),
    )
    .where(inArray(submissionTestcaseQueue.submissionId, submissionIds))
  for (const row of rows) {
    const scriptFailure = failedByScript.has(
      `${row.submissionId}:${row.testcaseId}`,
    )
    bySubmission.get(row.submissionId)?.push({ ...row, scriptFailure })
  }
  return bySubmission
}

/** The answers given to each question of this exam while it was running. */
async function getAnswers(
  tx: Tx,
  attempt: Attempt,
  questions: Array<Question>,
): Promise<Map<number, Array<GradedExamAnswer>>> {
  const received = await tx
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, attempt.userId),
        inArray(
          submissions.problemId,
          questions.map((question) => question.problemId),
        ),
        gte(submissions.submittedAt, attempt.startedAt),
        lte(submissions.submittedAt, attempt.submittedAt ?? attempt.expiresAt),
      ),
    )
    .orderBy(asc(submissions.submittedAt), asc(submissions.id))

  const links = new Map<string, string>()
  if (received.length > 0) {
    const rows = await tx
      .select({
        identifier: verification.identifier,
        value: verification.value,
      })
      .from(verification)
      .where(
        inArray(
          verification.identifier,
          received.map(({ id }) => `${EXAM_ANSWER_LINK_PREFIX}${id}`),
        ),
      )
    for (const row of rows) links.set(row.identifier, row.value)
  }

  const testcases = await getTestcases(
    tx,
    received.map(({ id }) => id),
  )
  return new Map(
    questions.map((question) => [
      question.id,
      received
        .filter(
          ({ id }) =>
            links.get(`${EXAM_ANSWER_LINK_PREFIX}${id}`) ===
            String(question.id),
        )
        .map(({ id }) =>
          gradeExamAnswer(id, testcases.get(id) ?? [], question.maxPoints),
        ),
    ]),
  )
}

/** The question whose answer is being checked in a live terminal, if any. */
async function getLiveEvaluatedQuestionId(
  tx: Tx,
  attempt: Attempt,
  now: Date,
): Promise<number | null> {
  const [lease] = await tx
    .select({ value: verification.value })
    .from(verification)
    .where(
      and(
        eq(
          verification.identifier,
          liveEvaluationLeaseIdentifier(attempt.userId),
        ),
        gt(verification.expiresAt, now),
      ),
    )
    .limit(1)
  return lease ? Number(lease.value) : null
}

/**
 * Brings an exam attempt up to date with the results stored so far. Ends it if
 * its time is up or `finish` is set, and makes the score final once every answer
 * is graded or `EXAM_GRADING_LIMIT_MS` has passed.
 *
 * `domainScores` stays null until the score is final. A question left out of the
 * score has no `maxPoints`.
 */
export async function updateExamAttempt(
  attemptId: number,
  { finish = false }: { finish?: boolean } = {},
): Promise<{ attempt: Attempt; questions: Array<ScoredExamQuestion> }> {
  const { becameFinal, ...result } = await db.transaction(async (tx) => {
    const locked = (
      await tx
        .select()
        .from(examAttempts)
        .where(eq(examAttempts.id, attemptId))
        .for("update")
    )[0]
    if (!locked) throw new Error("Exam attempt not found")
    const questions = await tx
      .select()
      .from(examAttemptQuestions)
      .where(eq(examAttemptQuestions.attemptId, attemptId))
      .orderBy(asc(examAttemptQuestions.position))

    if (isExamScoreFinal(locked)) {
      const testcases = await getTestcases(
        tx,
        questions.flatMap((question) => question.submissionId ?? []),
      )
      return {
        attempt: locked,
        questions: questions.map((question) => ({
          ...question,
          grading: false,
          answers:
            question.submissionId === null
              ? []
              : [
                  gradeExamAnswer(
                    question.submissionId,
                    testcases.get(question.submissionId) ?? [],
                    question.maxPoints,
                  ),
                ],
        })),
        becameFinal: false,
      }
    }

    // Read after the lock is held, so no answer can be received before this and
    // stored after it.
    const now = new Date()
    let attempt = locked
    if (locked.status === "in_progress") {
      const expired = now.getTime() > locked.expiresAt.getTime()
      if (expired || finish) {
        attempt = {
          ...locked,
          status: expired ? "expired" : "completed",
          submittedAt: expired ? locked.expiresAt : now,
        }
      }
    }
    const ended = attempt.status !== "in_progress"
    const timeIsUp = now.getTime() >= examGradingEndsAt(attempt).getTime()

    // In this order: the lease is removed after the answer is stored, so an
    // answer that is too late for `getAnswers` still has its lease here.
    const liveQuestionId = await getLiveEvaluatedQuestionId(tx, attempt, now)
    const answers = await getAnswers(tx, attempt, questions)
    const scored = questions.map((question) => {
      const questionAnswers = answers.get(question.id) ?? []
      return {
        ...question,
        ...scoreExamQuestion(question, questionAnswers, {
          ended,
          timeIsUp,
          liveEvaluation: question.id === liveQuestionId,
        }),
        answers: questionAnswers,
      }
    })

    for (const [i, question] of scored.entries()) {
      const { submissionId, earnedPoints, maxPoints, passed } = question
      const before = questions[i]!
      if (
        submissionId !== before.submissionId ||
        earnedPoints !== before.earnedPoints ||
        maxPoints !== before.maxPoints ||
        passed !== before.passed
      ) {
        await tx
          .update(examAttemptQuestions)
          .set({ submissionId, earnedPoints, maxPoints, passed })
          .where(eq(examAttemptQuestions.id, question.id))
      }
    }

    const becameFinal = ended && scored.every((question) => !question.grading)
    if (becameFinal) {
      const score = computeExamScore(scored, attempt.passingScore)
      attempt = {
        ...attempt,
        totalScore: score.totalScore,
        maxScore: score.maxScore,
        domainScores: score.domainScores,
      }
    }
    if (attempt !== locked) {
      const { status, submittedAt, totalScore, maxScore, domainScores } =
        attempt
      await tx
        .update(examAttempts)
        .set({ status, submittedAt, totalScore, maxScore, domainScores })
        .where(eq(examAttempts.id, attemptId))
    }
    return { attempt, questions: scored, becameFinal }
  })

  if (becameFinal) {
    const { attempt, questions } = result
    const score = computeExamScore(questions, attempt.passingScore)
    await recordServerTelemetryEvent({
      userId: attempt.userId,
      eventName: "exam.complete",
      route: `/exams/${attempt.id}`,
      properties: {
        examSlug: attempt.examSlug,
        trackSlug: attempt.trackSlug,
        status: attempt.status,
        percentage: score.percentage,
        passed: score.passed,
      },
    })
  }
  return result
}

/** Updates the attempts that are over but don't have their final score yet. */
export async function updateEndedExamAttempts<
  T extends Pick<Attempt, "id" | "status" | "expiresAt" | "domainScores">,
>(attempts: ReadonlyArray<T>): Promise<Array<T | Attempt>> {
  const updated: Array<T | Attempt> = []
  for (const attempt of attempts) {
    const running =
      attempt.status === "in_progress" &&
      attempt.expiresAt.getTime() >= Date.now()
    updated.push(
      running || isExamScoreFinal(attempt)
        ? attempt
        : (await updateExamAttempt(attempt.id)).attempt,
    )
  }
  return updated
}
