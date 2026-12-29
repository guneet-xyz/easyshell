import { Lock } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { Button } from "@/components/ui/button"
import { getExamAttempt } from "@/lib/server/actions/exams"
import { auth } from "@/lib/server/auth"
import { serializeMdx } from "@/lib/server/mdx"
import { getProblemBody } from "@/lib/server/problems"

import { ExamScoreReport } from "./_components/exam-score-report"
import {
  ExamWorkspace,
  type ExamWorkspaceQuestion,
} from "./_components/exam-workspace"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Mock Exam Attempt",
  description:
    "Timed certification mock exam workspace and weighted score report.",
  robots: { index: false, follow: false },
}

export default async function ExamAttemptPage({
  params,
}: {
  params: Promise<{ attemptId: string }>
}) {
  const { attemptId: rawAttemptId } = await params
  if (!/^\d+$/.test(rawAttemptId)) {
    notFound()
  }
  const attemptId = Number.parseInt(rawAttemptId, 10)
  if (!Number.isSafeInteger(attemptId) || attemptId <= 0) {
    notFound()
  }

  const session = await auth()
  if (!session?.user) {
    return (
      <div className="flex min-h-[70vh] w-full items-center justify-center px-4 py-12">
        <div className="flex max-w-md flex-col items-center rounded-2xl border border-neutral-200 bg-white p-8 text-center shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
          <div className="flex size-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Lock className="size-5" />
          </div>
          <h1 className="mt-4 font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
            Sign in to view this exam attempt
          </h1>
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
            Exam attempts are private to the session that created them. Sign in
            to resume your exam, or start a new free mock exam from the catalog.
          </p>
          <div className="mt-6 flex w-full flex-col gap-2.5 sm:flex-row">
            <Link
              href={`/login?callback=/exams/${attemptId}`}
              prefetch={true}
              className="flex-1"
            >
              <Button className="w-full bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400">
                Sign In
              </Button>
            </Link>
            <Link href="/exams" prefetch={true} className="flex-1">
              <Button variant="outline" className="w-full">
                All Mock Exams
              </Button>
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const resp = await getExamAttempt({ attemptId })
  if (resp.status === "error") {
    notFound()
  }

  const { attempt, questions, score, gradingEndsAt, serverNowIso } = resp

  if (attempt.status !== "in_progress") {
    return (
      <ExamScoreReport
        attempt={attempt}
        questions={questions}
        score={score}
        gradingMinutesLeft={
          gradingEndsAt &&
          Math.max(
            1,
            Math.ceil(
              (gradingEndsAt.getTime() - new Date(serverNowIso).getTime()) /
                60_000,
            ),
          )
        }
        isAuthenticated={true}
      />
    )
  }

  const workspaceQuestions: Array<ExamWorkspaceQuestion> = await Promise.all(
    questions.map(async (q) => {
      let bodyText = ""
      try {
        bodyText = await getProblemBody(q.problemSlug)
      } catch {
        bodyText = q.description || "Problem statement unavailable."
      }
      const serializedBody = await serializeMdx(bodyText)
      return {
        ...q,
        serializedBody,
      }
    }),
  )

  return (
    <ExamWorkspace
      attemptId={attempt.id}
      examTitle={attempt.title}
      passingScore={attempt.passingScore}
      expiresAtIso={attempt.expiresAt.toISOString()}
      serverNowIso={serverNowIso}
      initialQuestions={workspaceQuestions}
      userId={session.user.id}
      isAnonymous={Boolean(session.user.isAnonymous)}
    />
  )
}
