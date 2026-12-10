import type { Metadata } from "next"

import { auth } from "@/lib/server/auth"
import {
  getProblemInfo,
  getProblems,
  getPublicTestcaseInfo,
} from "@/lib/server/problems"
import { getUserSubmissions } from "@/lib/server/queries"

import { ProblemNotFound } from "./_components/not-found-page"
import { Problem } from "./_components/problem"
import { WorkspaceView } from "./_components/workspace-view"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ problemSlug: string }>
}): Promise<Metadata> {
  const { problemSlug } = await params
  return {
    title: `easyshell - ${problemSlug}`,
  }
}

export default async function Page({
  params,
}: {
  params: Promise<{ problemSlug: string }>
}) {
  const { problemSlug } = await params

  const valid = (await getProblems()).includes(problemSlug)

  if (!valid) {
    return <ProblemNotFound />
  }

  const [{ id: problemId }, session, testcases] = await Promise.all([
    getProblemInfo(problemSlug),
    auth(),
    getPublicTestcaseInfo(problemSlug),
  ])

  const user = session?.user
  const testcaseIds = testcases.map((testcase) => testcase.id)
  const submissions = user
    ? await getUserSubmissions({ problemId, userId: user.id })
    : null

  return (
    <WorkspaceView
      problemId={problemId}
      problemSlug={problemSlug}
      problemContent={<Problem slug={problemSlug} />}
      testcaseIds={testcaseIds}
      submissions={submissions}
      isAuthenticated={Boolean(user)}
    />
  )
}
