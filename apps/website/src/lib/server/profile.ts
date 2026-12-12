import { and, desc, eq, gt, sql } from "drizzle-orm"

import {
  examAttempts,
  submissions,
  submissionTestcases,
  userDailyActivity,
} from "@easyshell/db/schema"

import { db } from "@/db"
import {
  buildActivityHeatmap,
  computeDifficultyBreakdown,
  computeSeriesProgress,
  mergeDailyActivityCounts,
  summarizeExamAttempts,
  type ActivityHeatmapData,
  type DifficultyBreakdown,
  type ProfileExamSummary,
  type RecentSubmissionItem,
  type SeriesProgressItem,
} from "@/lib/profile-stats"
import {
  calculateStreak,
  getUtcDateString,
  type StreakSummary,
} from "@/lib/server/daily-challenge"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getAllSeries } from "@/lib/server/series"
import {
  computeTrackProgress,
  getTrackBySlug,
  type CertificationTrack,
  type TrackProgress,
} from "@/lib/tracks"

export const PROFILE_SUBMISSIONS_PAGE_SIZE = 20

export type SubmissionFilterStatus = "all" | "passed" | "failed"

export interface ProfileTrackSummary {
  slug: string
  code: string
  shortTitle: string
  passingScore: number
  progress: TrackProgress
  domainNames: Record<string, string>
}

export interface ProfileData {
  difficulty: DifficultyBreakdown
  streak: StreakSummary
  heatmap: ActivityHeatmapData
  series: Array<SeriesProgressItem>
  lfcsTrack: ProfileTrackSummary | null
  totalSubmissions: number
  acceptedSubmissions: number
  passRate: number
  recentSubmissions: Array<RecentSubmissionItem>
  hasMoreSubmissions: boolean
  examSummary: ProfileExamSummary | null
}

async function loadProblemCatalog() {
  const slugs = await getProblems()
  const infos = await Promise.all(
    slugs.map((slug) => getPublicProblemInfo(slug)),
  )
  const byId = new Map<number, (typeof infos)[number]>()
  for (const info of infos) {
    byId.set(info.id, info)
  }
  return { slugs, infos, byId }
}

async function queryGradedSubmissions(
  userId: string,
  options?: {
    offset?: number
    limit?: number
    status?: SubmissionFilterStatus
  },
) {
  const userSubmissions = db.$with("profile_user_submissions").as(
    db
      .select({
        submissionId: submissions.id,
        problemId: submissions.problemId,
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .where(eq(submissions.userId, userId)),
  )

  const gradedSubmissions = db.$with("profile_graded_submissions").as(
    db
      .with(userSubmissions)
      .select({
        submissionId: userSubmissions.submissionId,
        problemId: userSubmissions.problemId,
        submittedAt: userSubmissions.submittedAt,
        passed:
          sql<boolean>`cast(bool_and(${submissionTestcases.passed}) as boolean)`.as(
            "passed",
          ),
      })
      .from(userSubmissions)
      .innerJoin(
        submissionTestcases,
        eq(userSubmissions.submissionId, submissionTestcases.submissionId),
      )
      .groupBy(
        userSubmissions.submissionId,
        userSubmissions.problemId,
        userSubmissions.submittedAt,
      ),
  )

  const baseQuery = db
    .with(gradedSubmissions)
    .select({
      submissionId: gradedSubmissions.submissionId,
      problemId: gradedSubmissions.problemId,
      submittedAt: gradedSubmissions.submittedAt,
      passed: gradedSubmissions.passed,
    })
    .from(gradedSubmissions)

  const filteredQuery =
    options?.status === "passed"
      ? baseQuery.where(eq(gradedSubmissions.passed, true))
      : options?.status === "failed"
        ? baseQuery.where(eq(gradedSubmissions.passed, false))
        : baseQuery

  const orderedQuery = filteredQuery.orderBy(
    desc(gradedSubmissions.submittedAt),
    desc(gradedSubmissions.submissionId),
  )

  if (options?.limit !== undefined) {
    return orderedQuery.limit(options.limit).offset(options.offset ?? 0)
  }

  return orderedQuery
}

function buildTrackSummary(
  track: CertificationTrack | undefined,
  availableSlugs: ReadonlyArray<string>,
  solvedSlugs: Iterable<string>,
): ProfileTrackSummary | null {
  if (!track) return null
  const progress = computeTrackProgress(track, availableSlugs, solvedSlugs)
  const domainNames: Record<string, string> = {}
  for (const domain of track.domains) {
    domainNames[domain.slug] = domain.name
  }
  return {
    slug: track.slug,
    code: track.code,
    shortTitle: track.shortTitle,
    passingScore: track.exam.passingScore,
    progress,
    domainNames,
  }
}

export async function getProfileData(
  userId: string,
  options: {
    isOwnProfile: boolean
    todayStr?: string
  },
): Promise<ProfileData> {
  const todayStr = options.todayStr ?? getUtcDateString()

  const [catalog, allSeries, gradedRows, dailyActivityRows, examRows] =
    await Promise.all([
      loadProblemCatalog(),
      getAllSeries(),
      queryGradedSubmissions(userId),
      db
        .select({
          activityDate: userDailyActivity.activityDate,
          solvesCount: userDailyActivity.solvesCount,
        })
        .from(userDailyActivity)
        .where(
          and(
            eq(userDailyActivity.userId, userId),
            gt(userDailyActivity.solvesCount, 0),
          ),
        ),
      options.isOwnProfile
        ? db
            .select({
              id: examAttempts.id,
              title: examAttempts.title,
              status: examAttempts.status,
              totalScore: examAttempts.totalScore,
              maxScore: examAttempts.maxScore,
              passingScore: examAttempts.passingScore,
              startedAt: examAttempts.startedAt,
            })
            .from(examAttempts)
            .where(eq(examAttempts.userId, userId))
            .orderBy(desc(examAttempts.startedAt))
            .limit(20)
        : Promise.resolve([]),
    ])

  const solvedSlugs = new Set<string>()
  const knownSubmissionItems: Array<RecentSubmissionItem> = []
  let acceptedSubmissions = 0

  for (const row of gradedRows) {
    if (row.passed) {
      acceptedSubmissions++
    }
    const info = catalog.byId.get(row.problemId)
    if (!info) continue

    if (row.passed) {
      solvedSlugs.add(info.slug)
    }
    knownSubmissionItems.push({
      submissionId: row.submissionId,
      problemId: row.problemId,
      problemSlug: info.slug,
      problemTitle: info.title,
      difficulty: info.difficulty,
      passed: row.passed,
      submittedAtIso: row.submittedAt.toISOString(),
    })
  }

  const totalSubmissions = gradedRows.length
  const passRate =
    totalSubmissions > 0
      ? Math.round((acceptedSubmissions / totalSubmissions) * 100)
      : 0

  const difficulty = computeDifficultyBreakdown(catalog.infos, solvedSlugs)
  const { byDate, solveDates } = mergeDailyActivityCounts(
    dailyActivityRows,
    gradedRows,
  )
  const streak = calculateStreak(solveDates, todayStr)
  const heatmap = buildActivityHeatmap(byDate, { weeks: 52, todayStr })
  const series = computeSeriesProgress(allSeries, catalog.slugs, solvedSlugs)
  const lfcsTrack = buildTrackSummary(
    getTrackBySlug("lfcs"),
    catalog.slugs,
    solvedSlugs,
  )

  const recentSubmissions = knownSubmissionItems.slice(
    0,
    PROFILE_SUBMISSIONS_PAGE_SIZE,
  )
  const hasMoreSubmissions =
    knownSubmissionItems.length > PROFILE_SUBMISSIONS_PAGE_SIZE

  const examSummary = options.isOwnProfile
    ? summarizeExamAttempts(examRows)
    : null

  return {
    difficulty,
    streak,
    heatmap,
    series,
    lfcsTrack,
    totalSubmissions,
    acceptedSubmissions,
    passRate,
    recentSubmissions,
    hasMoreSubmissions,
    examSummary,
  }
}

export async function getProfileSubmissionsPage({
  userId,
  offset = 0,
  limit = PROFILE_SUBMISSIONS_PAGE_SIZE,
  status = "all",
}: {
  userId: string
  offset?: number
  limit?: number
  status?: SubmissionFilterStatus
}): Promise<{
  items: Array<RecentSubmissionItem>
  hasMore: boolean
}> {
  const normalizedOffset = Number.isFinite(offset) ? offset : 0
  const normalizedLimit = Number.isFinite(limit)
    ? limit
    : PROFILE_SUBMISSIONS_PAGE_SIZE
  const safeOffset = Math.max(0, Math.floor(normalizedOffset))
  const safeLimit = Math.max(1, Math.min(50, Math.floor(normalizedLimit)))

  const [catalog, rows] = await Promise.all([
    loadProblemCatalog(),
    queryGradedSubmissions(userId, {
      offset: safeOffset,
      limit: safeLimit + 1,
      status,
    }),
  ])

  const hasMore = rows.length > safeLimit
  const pageRows = rows.slice(0, safeLimit)

  const items: Array<RecentSubmissionItem> = []
  for (const row of pageRows) {
    const info = catalog.byId.get(row.problemId)
    if (!info) continue
    items.push({
      submissionId: row.submissionId,
      problemId: row.problemId,
      problemSlug: info.slug,
      problemTitle: info.title,
      difficulty: info.difficulty,
      passed: row.passed,
      submittedAtIso: row.submittedAt.toISOString(),
    })
  }

  return { items, hasMore }
}
