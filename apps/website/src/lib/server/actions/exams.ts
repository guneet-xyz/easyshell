"use server"

import { and, asc, desc, eq, inArray } from "drizzle-orm"

import {
  examAttemptQuestions,
  examAttempts,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  type ExamDomainScoreRecord,
} from "@easyshell/db/schema"
import type {
  GradingMode,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { db } from "@/db"
import { getTestcaseOutcome } from "@/lib/client/submission-display"
import {
  assembleExamQuestions,
  computeExamScore,
  computeQuestionPoints,
  getExamTemplateBySlug,
  type DomainScoreSummary,
  type ExamProblemCandidate,
  type ExamScoreSummary,
} from "@/lib/exams"
import { auth } from "@/lib/server/auth"
import { getProblemInfo, getProblems } from "@/lib/server/problems"
import { recordServerTelemetryEvent } from "@/lib/server/telemetry"
import { getWikiMetadata } from "@/lib/server/wiki"
import { getTrackBySlug } from "@/lib/tracks"

export type ExamAttemptStatus = "in_progress" | "completed" | "expired"

export interface ExamAttemptRecord {
  id: number
  userId: string
  examSlug: string
  trackSlug: string
  title: string
  durationSeconds: number
  passingScore: number
  startedAt: Date
  expiresAt: Date
  submittedAt: Date | null
  status: ExamAttemptStatus
  totalScore: number
  maxScore: number
  domainScores: Array<DomainScoreSummary> | null
}

export interface ExamAttemptQuestionRecord {
  id: number
  attemptId: number
  position: number
  problemId: number
  problemSlug: string
  domainSlug: string
  domainTitle: string
  weight: number
  flagged: boolean
  submissionId: number | null
  earnedPoints: number
  maxPoints: number
  passed: boolean
}

export interface EnrichedExamQuestion extends ExamAttemptQuestionRecord {
  title: string
  description: string
  difficulty: "easy" | "medium" | "hard"
  runtime: ProblemRuntime
  terminalMode: TerminalMode
  gradingMode: GradingMode
  publicTestcaseIds: Array<number>
  hasEditorial: boolean
  /** The answer earned no points, but no testcase was wrong. */
  notGraded: boolean
}

export type StartExamAttemptResponse =
  | { status: "success"; attemptId: number }
  | {
      status: "error"
      type:
        "not_authenticated" | "invalid_exam" | "no_problems" | "server_error"
      message: string
    }

export type ToggleExamQuestionFlagResponse =
  | { status: "success"; questionId: number; flagged: boolean }
  | {
      status: "error"
      type:
        | "not_authenticated"
        | "invalid_input"
        | "not_found"
        | "forbidden"
        | "not_in_progress"
      message: string
    }

export type RecordExamQuestionSubmissionResponse =
  | {
      status: "success"
      questionId: number
      submissionId: number
      earnedPoints: number
      maxPoints: number
      passed: boolean
      notGraded: boolean
      latestEarnedPoints: number
      latestPassed: boolean
      latestNotGraded: boolean
    }
  | {
      status: "pending"
      message: string
    }
  | {
      status: "error"
      type:
        | "not_authenticated"
        | "invalid_input"
        | "not_found"
        | "forbidden"
        | "exam_expired"
        | "problem_mismatch"
      message: string
    }

export type FinishExamAttemptResponse =
  | {
      status: "success"
      attempt: ExamAttemptRecord
      score: ExamScoreSummary
      questions: Array<ExamAttemptQuestionRecord>
    }
  | {
      status: "error"
      type: "not_authenticated" | "invalid_input" | "not_found" | "forbidden"
      message: string
    }

export type GetExamAttemptResponse =
  | {
      status: "success"
      attempt: ExamAttemptRecord
      questions: Array<EnrichedExamQuestion>
      score: ExamScoreSummary
      serverNowIso: string
    }
  | {
      status: "error"
      type: "not_authenticated" | "invalid_input" | "not_found" | "forbidden"
      message: string
    }

export interface UserExamAttemptListItem {
  id: number
  examSlug: string
  trackSlug: string
  title: string
  durationSeconds: number
  passingScore: number
  startedAt: Date
  expiresAt: Date
  submittedAt: Date | null
  status: ExamAttemptStatus
  totalScore: number
  maxScore: number
  percentage: number
  passed: boolean
  remainingSeconds: number
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
}

async function finalizeAttemptInDb(
  attempt: ExamAttemptRecord,
  questions: ReadonlyArray<ExamAttemptQuestionRecord>,
  now: Date,
): Promise<{ attempt: ExamAttemptRecord; score: ExamScoreSummary }> {
  const score = computeExamScore(questions, attempt.passingScore)
  const finalStatus: ExamAttemptStatus =
    now.getTime() > attempt.expiresAt.getTime() ? "expired" : "completed"
  const submittedAt =
    finalStatus === "expired"
      ? new Date(Math.min(now.getTime(), attempt.expiresAt.getTime()))
      : now

  const updated = (
    await db
      .update(examAttempts)
      .set({
        status: finalStatus,
        submittedAt,
        totalScore: score.totalScore,
        maxScore: score.maxScore,
        domainScores: score.domainScores as Array<ExamDomainScoreRecord>,
      })
      .where(
        and(
          eq(examAttempts.id, attempt.id),
          eq(examAttempts.status, "in_progress"),
        ),
      )
      .returning()
  )[0]

  if (updated) {
    await recordServerTelemetryEvent({
      userId: attempt.userId,
      eventName: "exam.complete",
      route: `/exams/${attempt.id}`,
      properties: {
        examSlug: attempt.examSlug,
        trackSlug: attempt.trackSlug,
        status: finalStatus,
        percentage: score.percentage,
        passed: score.passed,
      },
    })
    return {
      attempt: updated as ExamAttemptRecord,
      score,
    }
  }

  // Concurrent finalization already won; re-read canonical persisted row.
  const latest = (
    await db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.id, attempt.id))
      .limit(1)
  )[0]

  const finalAttempt = (latest ?? {
    ...attempt,
    status: finalStatus,
    submittedAt,
    totalScore: score.totalScore,
    maxScore: score.maxScore,
    domainScores: score.domainScores,
  }) as ExamAttemptRecord

  return {
    attempt: finalAttempt,
    score: computeExamScore(questions, finalAttempt.passingScore),
  }
}

export async function startExamAttempt({
  examSlug,
}: {
  examSlug: string
}): Promise<StartExamAttemptResponse> {
  const user = (await auth())?.user
  if (!user) {
    return {
      status: "error",
      type: "not_authenticated",
      message: "Sign in or start a guest session before beginning an exam.",
    }
  }

  const template = getExamTemplateBySlug(examSlug)
  if (!template) {
    return {
      status: "error",
      type: "invalid_exam",
      message: "The selected mock exam does not exist.",
    }
  }

  const track = getTrackBySlug(template.trackSlug)
  if (!track) {
    return {
      status: "error",
      type: "invalid_exam",
      message: "Certification track configuration could not be loaded.",
    }
  }

  const availableSlugs = new Set(await getProblems())
  const trackSlugs = Array.from(
    new Set(
      track.domains.flatMap((domain) =>
        domain.problemSlugs.filter((slug) => availableSlugs.has(slug)),
      ),
    ),
  )

  const candidates: Array<ExamProblemCandidate> = await Promise.all(
    trackSlugs.map(async (slug) => {
      const info = await getProblemInfo(slug)
      return {
        id: info.id,
        slug: info.slug,
        runtime: info.runtime,
        grading_mode: info.grading_mode,
      }
    }),
  )

  const assembled = assembleExamQuestions(template, track, candidates)
  if (assembled.length === 0) {
    return {
      status: "error",
      type: "no_problems",
      message: "No exam tasks are currently available for this mock exam.",
    }
  }

  const startedAt = new Date()
  const expiresAt = new Date(
    startedAt.getTime() + template.durationSeconds * 1000,
  )
  const maxScore = assembled.reduce((sum, q) => sum + q.maxPoints, 0)

  const createdAttemptId = await db.transaction(async (tx) => {
    const inserted = (
      await tx
        .insert(examAttempts)
        .values({
          userId: user.id,
          examSlug: template.slug,
          trackSlug: template.trackSlug,
          title: template.title,
          durationSeconds: template.durationSeconds,
          passingScore: template.passingScore,
          startedAt,
          expiresAt,
          status: "in_progress",
          totalScore: 0,
          maxScore,
        })
        .returning({ id: examAttempts.id })
    )[0]

    if (!inserted) {
      throw new Error("Failed to insert exam attempt")
    }

    await tx.insert(examAttemptQuestions).values(
      assembled.map((q) => ({
        attemptId: inserted.id,
        position: q.position,
        problemId: q.problemId,
        problemSlug: q.problemSlug,
        domainSlug: q.domainSlug,
        domainTitle: q.domainTitle,
        weight: q.weight,
        flagged: false,
        earnedPoints: 0,
        maxPoints: q.maxPoints,
        passed: false,
      })),
    )

    return inserted.id
  })

  await recordServerTelemetryEvent({
    userId: user.id,
    eventName: "exam.start",
    route: `/exams/${createdAttemptId}`,
    properties: {
      examSlug: template.slug,
      trackSlug: template.trackSlug,
      questionCount: assembled.length,
    },
  })

  return {
    status: "success",
    attemptId: createdAttemptId,
  }
}

export async function toggleExamQuestionFlag({
  attemptId,
  questionId,
}: {
  attemptId: number
  questionId: number
}): Promise<ToggleExamQuestionFlagResponse> {
  const user = (await auth())?.user
  if (!user) {
    return {
      status: "error",
      type: "not_authenticated",
      message: "Authentication required.",
    }
  }

  if (!isPositiveInt(attemptId) || !isPositiveInt(questionId)) {
    return {
      status: "error",
      type: "invalid_input",
      message: "Invalid exam attempt or question identifier.",
    }
  }

  const attempt = (
    await db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.id, attemptId))
      .limit(1)
  )[0]

  if (!attempt) {
    return {
      status: "error",
      type: "not_found",
      message: "Exam attempt not found.",
    }
  }

  if (attempt.userId !== user.id) {
    return {
      status: "error",
      type: "forbidden",
      message: "You do not have access to this exam attempt.",
    }
  }

  const now = new Date()
  if (
    attempt.status !== "in_progress" ||
    now.getTime() > attempt.expiresAt.getTime()
  ) {
    return {
      status: "error",
      type: "not_in_progress",
      message: "This exam attempt is no longer active.",
    }
  }

  const question = (
    await db
      .select()
      .from(examAttemptQuestions)
      .where(
        and(
          eq(examAttemptQuestions.id, questionId),
          eq(examAttemptQuestions.attemptId, attemptId),
        ),
      )
      .limit(1)
  )[0]

  if (!question) {
    return {
      status: "error",
      type: "not_found",
      message: "Exam question not found.",
    }
  }

  const nextFlagged = !question.flagged
  await db
    .update(examAttemptQuestions)
    .set({ flagged: nextFlagged })
    .where(eq(examAttemptQuestions.id, question.id))

  return {
    status: "success",
    questionId: question.id,
    flagged: nextFlagged,
  }
}

export async function recordExamQuestionSubmission({
  attemptId,
  questionId,
  submissionId,
}: {
  attemptId: number
  questionId: number
  submissionId: number
}): Promise<RecordExamQuestionSubmissionResponse> {
  const user = (await auth())?.user
  if (!user) {
    return {
      status: "error",
      type: "not_authenticated",
      message: "Authentication required.",
    }
  }

  if (
    !isPositiveInt(attemptId) ||
    !isPositiveInt(questionId) ||
    !isPositiveInt(submissionId)
  ) {
    return {
      status: "error",
      type: "invalid_input",
      message: "Invalid exam submission parameters.",
    }
  }

  const attempt = (
    await db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.id, attemptId))
      .limit(1)
  )[0]

  if (!attempt) {
    return {
      status: "error",
      type: "not_found",
      message: "Exam attempt not found.",
    }
  }

  if (attempt.userId !== user.id) {
    return {
      status: "error",
      type: "forbidden",
      message: "You do not have access to this exam attempt.",
    }
  }

  const now = new Date()
  if (
    attempt.status !== "in_progress" ||
    now.getTime() > attempt.expiresAt.getTime()
  ) {
    return {
      status: "error",
      type: "exam_expired",
      message: "This exam attempt has ended and cannot accept new submissions.",
    }
  }

  const question = (
    await db
      .select()
      .from(examAttemptQuestions)
      .where(
        and(
          eq(examAttemptQuestions.id, questionId),
          eq(examAttemptQuestions.attemptId, attemptId),
        ),
      )
      .limit(1)
  )[0]

  if (!question) {
    return {
      status: "error",
      type: "not_found",
      message: "Exam question not found.",
    }
  }

  const submission = (
    await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .limit(1)
  )[0]

  if (!submission) {
    return {
      status: "error",
      type: "not_found",
      message: "Submission not found.",
    }
  }

  if (submission.userId !== user.id) {
    return {
      status: "error",
      type: "forbidden",
      message: "You do not own this submission.",
    }
  }

  if (submission.problemId !== question.problemId) {
    return {
      status: "error",
      type: "problem_mismatch",
      message: "Submission does not match this exam question.",
    }
  }

  const testcaseRows = await db
    .select({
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
    .where(eq(submissionTestcaseQueue.submissionId, submissionId))

  if (testcaseRows.length === 0) {
    return {
      status: "pending",
      message: "Submission results are not ready yet.",
    }
  }

  const stillRunning = testcaseRows.some(
    (row) => row.status === "pending" || row.status === "running",
  )
  if (stillRunning) {
    return {
      status: "pending",
      message: "Submission is still being graded.",
    }
  }

  const liveVerifyRow = testcaseRows.find(
    (row) =>
      row.verificationResult !== null && row.verificationResult !== undefined,
  )

  const { earnedPoints: latestEarnedPoints, passed: latestPassed } =
    liveVerifyRow?.verificationResult
      ? computeQuestionPoints({
          weight: question.maxPoints,
          verificationResult: liveVerifyRow.verificationResult,
        })
      : computeQuestionPoints({
          weight: question.maxPoints,
          allTestcasesPassed: testcaseRows.every(
            (row) => row.status === "finished" && row.passed === true,
          ),
        })

  const latestNotGraded = !latestPassed && hasNoWrongTestcase(testcaseRows)

  // Keep the user's highest recorded score for this exam task while always
  // linking at least the first submission.
  const shouldUpdate =
    question.submissionId === null ||
    latestEarnedPoints >= question.earnedPoints ||
    (latestPassed && !question.passed)

  const savedEarnedPoints = shouldUpdate
    ? Math.max(question.earnedPoints, latestEarnedPoints)
    : question.earnedPoints
  const savedPassed = shouldUpdate
    ? question.passed || latestPassed
    : question.passed
  const savedSubmissionId = shouldUpdate
    ? submissionId
    : (question.submissionId ?? submissionId)

  if (shouldUpdate) {
    await db
      .update(examAttemptQuestions)
      .set({
        submissionId: savedSubmissionId,
        earnedPoints: savedEarnedPoints,
        passed: savedPassed,
      })
      .where(eq(examAttemptQuestions.id, question.id))
  }

  return {
    status: "success",
    questionId: question.id,
    submissionId: savedSubmissionId,
    earnedPoints: savedEarnedPoints,
    maxPoints: question.maxPoints,
    passed: savedPassed,
    notGraded: savedEarnedPoints === 0 && !savedPassed && latestNotGraded,
    latestEarnedPoints,
    latestPassed,
    latestNotGraded,
  }
}

function hasNoWrongTestcase(
  testcases: Array<{ status: string; passed: boolean | null }>,
): boolean {
  return (
    testcases.length > 0 &&
    testcases.every((testcase) => getTestcaseOutcome(testcase) !== "wrong")
  )
}

/**
 * Of these answers that earned no points, the ones without a wrong testcase.
 * That includes one that was retried after the exam recorded it, and passed.
 */
async function findNotGraded(
  submissionIds: Array<number>,
): Promise<ReadonlySet<number | null>> {
  if (submissionIds.length === 0) return new Set()
  const rows = await db
    .select({
      submissionId: submissionTestcaseQueue.submissionId,
      status: submissionTestcaseQueue.status,
      passed: submissionTestcases.passed,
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
  return new Set(
    submissionIds.filter((id) =>
      hasNoWrongTestcase(rows.filter((row) => row.submissionId === id)),
    ),
  )
}

export async function finishExamAttempt({
  attemptId,
}: {
  attemptId: number
}): Promise<FinishExamAttemptResponse> {
  const user = (await auth())?.user
  if (!user) {
    return {
      status: "error",
      type: "not_authenticated",
      message: "Authentication required.",
    }
  }

  if (!isPositiveInt(attemptId)) {
    return {
      status: "error",
      type: "invalid_input",
      message: "Invalid exam attempt identifier.",
    }
  }

  const attempt = (
    await db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.id, attemptId))
      .limit(1)
  )[0] as ExamAttemptRecord | undefined

  if (!attempt) {
    return {
      status: "error",
      type: "not_found",
      message: "Exam attempt not found.",
    }
  }

  if (attempt.userId !== user.id) {
    return {
      status: "error",
      type: "forbidden",
      message: "You do not have access to this exam attempt.",
    }
  }

  const questions = (await db
    .select()
    .from(examAttemptQuestions)
    .where(eq(examAttemptQuestions.attemptId, attemptId))
    .orderBy(
      asc(examAttemptQuestions.position),
    )) as Array<ExamAttemptQuestionRecord>

  if (attempt.status !== "in_progress") {
    const score = computeExamScore(questions, attempt.passingScore)
    return {
      status: "success",
      attempt,
      score,
      questions,
    }
  }

  const finalized = await finalizeAttemptInDb(attempt, questions, new Date())
  return {
    status: "success",
    attempt: finalized.attempt,
    score: finalized.score,
    questions,
  }
}

export async function getExamAttempt({
  attemptId,
}: {
  attemptId: number
}): Promise<GetExamAttemptResponse> {
  const user = (await auth())?.user
  if (!user) {
    return {
      status: "error",
      type: "not_authenticated",
      message: "Authentication required.",
    }
  }

  if (!isPositiveInt(attemptId)) {
    return {
      status: "error",
      type: "invalid_input",
      message: "Invalid exam attempt identifier.",
    }
  }

  const attempt = (
    await db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.id, attemptId))
      .limit(1)
  )[0] as ExamAttemptRecord | undefined

  if (!attempt) {
    return {
      status: "error",
      type: "not_found",
      message: "Exam attempt not found.",
    }
  }

  if (attempt.userId !== user.id) {
    return {
      status: "error",
      type: "forbidden",
      message: "You do not have access to this exam attempt.",
    }
  }

  const rawQuestions = (await db
    .select()
    .from(examAttemptQuestions)
    .where(eq(examAttemptQuestions.attemptId, attemptId))
    .orderBy(
      asc(examAttemptQuestions.position),
    )) as Array<ExamAttemptQuestionRecord>

  const now = new Date()
  let resolvedAttempt = attempt
  let score: ExamScoreSummary

  if (
    attempt.status === "in_progress" &&
    now.getTime() > attempt.expiresAt.getTime()
  ) {
    const finalized = await finalizeAttemptInDb(attempt, rawQuestions, now)
    resolvedAttempt = finalized.attempt
    score = finalized.score
  } else {
    score = computeExamScore(rawQuestions, attempt.passingScore)
  }

  const notGradedSubmissionIds = await findNotGraded(
    rawQuestions
      .filter((q) => !q.passed && q.earnedPoints === 0)
      .flatMap((q) => q.submissionId ?? []),
  )

  const enrichedQuestions: Array<EnrichedExamQuestion> = await Promise.all(
    rawQuestions.map(async (q) => {
      try {
        const [info, wiki] = await Promise.all([
          getProblemInfo(q.problemSlug),
          getWikiMetadata(q.problemSlug),
        ])
        const publicTestcaseIds = info.testcases
          .filter((tc) => tc.public)
          .map((tc) => tc.id)
        return {
          ...q,
          notGraded: notGradedSubmissionIds.has(q.submissionId),
          title: info.title,
          description: info.description,
          difficulty: info.difficulty,
          runtime: info.runtime,
          terminalMode: info.terminal_mode,
          gradingMode: info.grading_mode,
          publicTestcaseIds:
            publicTestcaseIds.length > 0 ? publicTestcaseIds : [1],
          hasEditorial: wiki !== null,
        }
      } catch {
        return {
          ...q,
          notGraded: notGradedSubmissionIds.has(q.submissionId),
          title: q.problemSlug,
          description: "",
          difficulty: "medium" as const,
          runtime: "alpine-shell" as const,
          terminalMode: "pty" as const,
          gradingMode: "script" as const,
          publicTestcaseIds: [1],
          hasEditorial: false,
        }
      }
    }),
  )

  return {
    status: "success",
    attempt: resolvedAttempt,
    questions: enrichedQuestions,
    score,
    serverNowIso: now.toISOString(),
  }
}

export async function listUserExamAttempts(): Promise<
  Array<UserExamAttemptListItem>
> {
  const user = (await auth())?.user
  if (!user) return []

  const rows = (await db
    .select()
    .from(examAttempts)
    .where(eq(examAttempts.userId, user.id))
    .orderBy(desc(examAttempts.startedAt))
    .limit(20)) as Array<ExamAttemptRecord>

  const now = new Date()
  const items: Array<UserExamAttemptListItem> = []

  for (const row of rows) {
    let resolved = row
    if (
      row.status === "in_progress" &&
      now.getTime() > row.expiresAt.getTime()
    ) {
      const qs = (await db
        .select()
        .from(examAttemptQuestions)
        .where(eq(examAttemptQuestions.attemptId, row.id))
        .orderBy(
          asc(examAttemptQuestions.position),
        )) as Array<ExamAttemptQuestionRecord>
      const finalized = await finalizeAttemptInDb(row, qs, now)
      resolved = finalized.attempt
    }

    const percentage =
      resolved.maxScore > 0
        ? Math.round((resolved.totalScore / resolved.maxScore) * 100)
        : 0

    const remainingSeconds =
      resolved.status === "in_progress"
        ? Math.max(
            0,
            Math.floor((resolved.expiresAt.getTime() - now.getTime()) / 1000),
          )
        : 0

    items.push({
      id: resolved.id,
      examSlug: resolved.examSlug,
      trackSlug: resolved.trackSlug,
      title: resolved.title,
      durationSeconds: resolved.durationSeconds,
      passingScore: resolved.passingScore,
      startedAt: resolved.startedAt,
      expiresAt: resolved.expiresAt,
      submittedAt: resolved.submittedAt,
      status: resolved.status,
      totalScore: resolved.totalScore,
      maxScore: resolved.maxScore,
      percentage,
      passed:
        resolved.status !== "in_progress" &&
        percentage >= resolved.passingScore,
      remainingSeconds,
    })
  }

  return items
}
