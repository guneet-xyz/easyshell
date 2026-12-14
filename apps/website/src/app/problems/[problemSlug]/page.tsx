import type { Metadata } from "next"

import {
  extractSingleSearchParam,
  resolveProblemNavigation,
} from "@/lib/problem-navigation"
import { resolveProblemRelations } from "@/lib/problem-relations"
import { buildProblemMetadata } from "@/lib/seo"
import { auth } from "@/lib/server/auth"
import {
  getProblemInfo,
  getProblems,
  getPublicProblemInfo,
  getPublicTestcaseInfo,
} from "@/lib/server/problems"
import {
  getUserSubmissions,
  getUserSubmissionStats,
} from "@/lib/server/queries"
import { getAllSeries } from "@/lib/server/series"
import { getAllTracks } from "@/lib/tracks"

import { ProblemNotFound } from "./_components/not-found-page"
import { Problem } from "./_components/problem"
import { WorkspaceView } from "./_components/workspace-view"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ problemSlug: string }>
}): Promise<Metadata> {
  const { problemSlug } = await params
  const valid = (await getProblems()).includes(problemSlug)
  if (!valid) {
    return buildProblemMetadata(null)
  }
  const info = await getPublicProblemInfo(problemSlug)
  return buildProblemMetadata(info)
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ problemSlug: string }>
  searchParams: Promise<{
    series?: string | string[]
    track?: string | string[]
  }>
}) {
  const [{ problemSlug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ])

  const allSlugs = await getProblems()
  const valid = allSlugs.includes(problemSlug)

  if (!valid) {
    return <ProblemNotFound />
  }

  const [
    { id: problemId, terminal_mode: terminalMode, grading_mode: gradingMode },
    session,
    testcases,
    allSeries,
    allProblemInfos,
  ] = await Promise.all([
    getProblemInfo(problemSlug),
    auth(),
    getPublicTestcaseInfo(problemSlug),
    getAllSeries(),
    Promise.all(allSlugs.map((slug) => getPublicProblemInfo(slug))),
  ])

  const tracks = getAllTracks()
  const requestedSeriesSlug = extractSingleSearchParam(
    resolvedSearchParams.series,
  )
  const requestedTrackSlug = extractSingleSearchParam(
    resolvedSearchParams.track,
  )

  const navigation = resolveProblemNavigation({
    currentSlug: problemSlug,
    problems: allProblemInfos,
    seriesList: allSeries,
    tracks,
    requestedSeriesSlug,
    requestedTrackSlug,
  })

  const user = session?.user
  const testcaseIds = testcases.map((testcase) => testcase.id)
  const [submissions, submissionStats] = user
    ? await Promise.all([
        getUserSubmissions({ problemId, userId: user.id }),
        getUserSubmissionStats(user.id),
      ])
    : [
        { submissions: [], totalCount: 0, hasMore: false },
        { problems: {} as Record<string, "solved" | "attempted"> },
      ]

  const relations = resolveProblemRelations({
    currentSlug: problemSlug,
    problems: allProblemInfos,
    seriesList: allSeries,
    tracks,
    requestedSeriesSlug,
    requestedTrackSlug,
    problemStatuses: submissionStats.problems,
  })

  return (
    <WorkspaceView
      problemId={problemId}
      problemSlug={problemSlug}
      problemContent={
        <Problem
          slug={problemSlug}
          navigation={navigation}
          relations={relations}
          problemStatus={submissionStats.problems[problemSlug] ?? null}
        />
      }
      testcaseIds={testcaseIds}
      submissions={submissions}
      terminalMode={terminalMode}
      gradingMode={gradingMode}
      isAuthenticated={Boolean(user)}
      isAnonymous={Boolean(user?.isAnonymous)}
    />
  )
}
