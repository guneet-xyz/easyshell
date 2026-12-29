"use server"

import { and, desc, eq } from "drizzle-orm"

import { examAttemptQuestions, examAttempts } from "@easyshell/db/schema"
import type {
  GradingMode,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { db } from "@/db"
import {
  assembleExamQuestions,
  computeExamScore,
  getExamTemplateBySlug,
  type DomainScoreSummary,
  type ExamProblemCandidate,
  type ExamScoreSummary,
  type GradedExamAnswer,
} from "@/lib/exams"
import { auth } from "@/lib/server/auth"
import {
  examGradingEndsAt,
  isExamScoreFinal,
  updateEndedExamAttempts,
  updateExamAttempt,
  type ScoredExamQuestion,
} from "@/lib/server/exam-attempts"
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
  progress: ExamQuestionProgress
}

/** How far the grading of an exam question is. */
export interface ExamQuestionProgress {
  questionId: number
  submissionId: number | null
  earnedPoints: number
  passed: boolean
  /** An answer is still being graded, so the points can go up. */
  grading: boolean
  /** The answer earned no points, but no testcase was wrong. */
  notGraded: boolean
  /** The answer counts as wrong, as its own script may be why it wasn't graded. */
  scriptFailure: boolean
  /** The question doesn't count, as easyshell couldn't grade the answer. */
  leftOut: boolean
  latestAnswer: GradedExamAnswer | null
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

export type GetExamProgressResponse =
  | {
      status: "success"
      running: boolean
      questions: Array<ExamQuestionProgress>
    }
  | {
      status: "error"
      type: "not_authenticated" | "invalid_input" | "not_found" | "forbidden"
      message: string
    }

export type FinishExamAttemptResponse =
  | {
      status: "success"
      attempt: ExamAttemptRecord
      /** Answers are still being graded, so there is no final score yet. */
      grading: boolean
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
      /** Until when answers can still be graded, or null if the score is final. */
      gradingEndsAt: Date | null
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
  /** The exam is over, but answers are still being graded. */
  grading: boolean
  remainingSeconds: number
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
}

function getQuestionProgress(
  question: ScoredExamQuestion,
): ExamQuestionProgress {
  const { answers, grading, passed, earnedPoints, maxPoints } = question
  const counted = answers.find(
    (answer) => answer.submissionId === question.submissionId,
  )
  const noPoints = !passed && earnedPoints === 0
  const leftOut = maxPoints === 0
  const scriptFailure =
    noPoints &&
    !grading &&
    !leftOut &&
    counted !== undefined &&
    !counted.wrong &&
    counted.scriptFailure
  return {
    questionId: question.id,
    submissionId: question.submissionId,
    earnedPoints,
    passed,
    grading,
    notGraded:
      noPoints &&
      !grading &&
      counted !== undefined &&
      counted.totalCount > 0 &&
      !counted.wrong &&
      !scriptFailure,
    scriptFailure,
    leftOut,
    latestAnswer: answers.at(-1) ?? null,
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

type OwnAttempt =
  | { status: "success"; attempt: ExamAttemptRecord }
  | {
      status: "error"
      type: "not_authenticated" | "invalid_input" | "not_found" | "forbidden"
      message: string
    }

async function findOwnAttempt(attemptId: number): Promise<OwnAttempt> {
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

  return { status: "success", attempt }
}

export async function getExamProgress({
  attemptId,
}: {
  attemptId: number
}): Promise<GetExamProgressResponse> {
  const own = await findOwnAttempt(attemptId)
  if (own.status === "error") return own

  const { attempt, questions } = await updateExamAttempt(attemptId)
  return {
    status: "success",
    running: attempt.status === "in_progress",
    questions: questions.map(getQuestionProgress),
  }
}

export async function finishExamAttempt({
  attemptId,
}: {
  attemptId: number
}): Promise<FinishExamAttemptResponse> {
  const own = await findOwnAttempt(attemptId)
  if (own.status === "error") return own

  const { attempt } = await updateExamAttempt(attemptId, { finish: true })
  return { status: "success", attempt, grading: !isExamScoreFinal(attempt) }
}

export async function getExamAttempt({
  attemptId,
}: {
  attemptId: number
}): Promise<GetExamAttemptResponse> {
  const own = await findOwnAttempt(attemptId)
  if (own.status === "error") return own

  const { attempt, questions } = await updateExamAttempt(attemptId)

  const enrichedQuestions: Array<EnrichedExamQuestion> = await Promise.all(
    questions.map(async ({ answers, grading, ...q }) => {
      const progress = getQuestionProgress({ ...q, answers, grading })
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
          progress,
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
          progress,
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
    attempt,
    questions: enrichedQuestions,
    score: computeExamScore(questions, attempt.passingScore),
    gradingEndsAt: isExamScoreFinal(attempt)
      ? null
      : examGradingEndsAt(attempt),
    serverNowIso: new Date().toISOString(),
  }
}

export async function listUserExamAttempts(): Promise<
  Array<UserExamAttemptListItem>
> {
  const user = (await auth())?.user
  if (!user) return []

  const rows = await updateEndedExamAttempts(
    await db
      .select()
      .from(examAttempts)
      .where(eq(examAttempts.userId, user.id))
      .orderBy(desc(examAttempts.startedAt))
      .limit(20),
  )

  const now = new Date()
  const items: Array<UserExamAttemptListItem> = []

  for (const resolved of rows) {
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
      grading: resolved.status !== "in_progress" && !isExamScoreFinal(resolved),
      remainingSeconds,
    })
  }

  return items
}
