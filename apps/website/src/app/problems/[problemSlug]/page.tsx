import type { Metadata } from "next"

import {
  applyDrawerStatusesById,
  buildProblemNavDrawer,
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
  hasProblem,
} from "@/lib/server/problems"
import {
  getAllUserProblemStatuses,
  getUserFirstTryProblemIds,
  getUserProblemStatuses,
  getUserSubmissions,
} from "@/lib/server/queries"
import { getAllSeries } from "@/lib/server/series"
import { getAllTracks } from "@/lib/tracks"

import { ProblemNotFound } from "./_components/not-found-page"
import { Problem } from "./_components/problem"
import { ProblemViewTracker } from "./_components/problem-view-tracker"
import { WorkspaceView } from "./_components/workspace-view"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ problemSlug: string }>
}): Promise<Metadata> {
  const { problemSlug } = await params
  const valid = await hasProblem(problemSlug)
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

  const [valid, allSlugs] = await Promise.all([
    hasProblem(problemSlug),
    getProblems(),
  ])

  if (!valid) {
    return <ProblemNotFound />
  }

  const [
    {
      id: problemId,
      runtime,
      terminal_mode: terminalMode,
      grading_mode: gradingMode,
    },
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

  const baseDrawer = buildProblemNavDrawer({
    currentSlug: problemSlug,
    problems: allProblemInfos,
    seriesList: allSeries,
    tracks,
    requestedSeriesSlug,
    requestedTrackSlug,
  })

  // Compute recommendations first (candidate selection is pure & status-independent)
  // so we only query statuses for the active navigation context + <= 8 related IDs.
  const baseRelations = resolveProblemRelations({
    currentSlug: problemSlug,
    problems: allProblemInfos,
    seriesList: allSeries,
    tracks,
    requestedSeriesSlug,
    requestedTrackSlug,
  })

  const relationProblemIds = [
    problemId,
    ...baseRelations.prerequisites.map((p) => p.id),
    ...baseRelations.related.map((p) => p.id),
  ]

  const targetProblemIds = [
    ...relationProblemIds,
    ...(baseDrawer?.problemIds ?? []),
  ]

  const user = session?.user
  const testcaseIds = testcases.map((testcase) => testcase.id)
  const [submissions, statusByProblemId, firstTryProblemIds] = user
    ? await Promise.all([
        getUserSubmissions({ problemId, userId: user.id }),
        navigation?.kind === "catalog"
          ? getAllUserProblemStatuses(user.id)
          : getUserProblemStatuses(user.id, targetProblemIds),
        navigation?.kind === "catalog"
          ? getUserFirstTryProblemIds(user.id)
          : getUserFirstTryProblemIds(user.id, targetProblemIds),
      ])
    : [
        { submissions: [], totalCount: 0, hasMore: false },
        {} as Record<number, "solved" | "attempted">,
        new Set<number>(),
      ]

  const currentProblemStatus = statusByProblemId[problemId] ?? null
  const isCurrentSolved = currentProblemStatus === "solved"

  const drawer = baseDrawer
    ? applyDrawerStatusesById(baseDrawer, statusByProblemId, firstTryProblemIds)
    : null

  const relations = user
    ? (() => {
        const slugById = new Map(allProblemInfos.map((p) => [p.id, p.slug]))
        const problemStatusesBySlug: Record<string, "solved" | "attempted"> = {}
        for (const id of relationProblemIds) {
          const slug = slugById.get(id)
          const status = statusByProblemId[id]
          if (slug && status) {
            problemStatusesBySlug[slug] = status
          }
        }
        return resolveProblemRelations({
          currentSlug: problemSlug,
          problems: allProblemInfos,
          seriesList: allSeries,
          tracks,
          requestedSeriesSlug,
          requestedTrackSlug,
          problemStatuses: problemStatusesBySlug,
          isSolved: isCurrentSolved,
        })
      })()
    : baseRelations

  return (
    <>
      <ProblemViewTracker slug={problemSlug} />
      <WorkspaceView
        problemId={problemId}
        problemSlug={problemSlug}
        problemContent={
          <Problem
            slug={problemSlug}
            navigation={navigation}
            drawer={drawer}
            relations={relations}
            problemStatus={currentProblemStatus}
            isAuthenticated={Boolean(user)}
            userId={user?.id ?? null}
          />
        }
        testcaseIds={testcaseIds}
        submissions={submissions}
        runtime={runtime}
        terminalMode={terminalMode}
        gradingMode={gradingMode}
        isAuthenticated={Boolean(user)}
        isAnonymous={Boolean(user?.isAnonymous)}
        initialProblemStatus={currentProblemStatus}
        userId={user?.id ?? null}
      />
    </>
  )
}
