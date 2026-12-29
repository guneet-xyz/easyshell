import { and, desc, eq, gt, sql } from "drizzle-orm"

import {
  examAttempts,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  userDailyActivity,
} from "@easyshell/db/schema"

import { db } from "@/db"
import {
  buildActivityHeatmap,
  computeDifficultyBreakdown,
  computeSeriesProgress,
  mergeAggregatedDailyActivityCounts,
  summarizeExamAttempts,
  type ActivityHeatmapData,
  type DifficultyBreakdown,
  type ProfileExamSummary,
  type RecentSubmissionItem,
  type SeriesProgressItem,
} from "@/lib/profile-stats"
import {
  computeFirstTryAchievements,
  computeSeriesBadges,
  type FirstTryAchievementsSummary,
  type SeriesBadgesSummary,
} from "@/lib/series-badges"
import {
  calculateStreak,
  getUtcDateString,
  parseUtcDayNumber,
  type StreakSummary,
} from "@/lib/server/daily-challenge"
import {
  isExamScoreFinal,
  updateEndedExamAttempts,
} from "@/lib/server/exam-attempts"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getUserFirstTryProblemIds } from "@/lib/server/queries"
import { getAllSeries } from "@/lib/server/series"
import {
  computeTrackProgress,
  getAllTracks,
  type CertificationTrack,
  type TrackProgress,
} from "@/lib/tracks"

export const PROFILE_SUBMISSIONS_PAGE_SIZE = 20
// 53 full weeks covers every Sunday-aligned 52-week heatmap window with margin.
export const PROFILE_HEATMAP_LOOKBACK_DAYS = 371

const MS_PER_DAY = 86_400_000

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
  badges: SeriesBadgesSummary
  firstTryCount: number
  firstTryRate: number
  firstTryProblemIds: Array<number>
  firstTryAchievements: FirstTryAchievementsSummary
  tracks: Array<ProfileTrackSummary>
  lfcsTrack: ProfileTrackSummary | null
  totalSubmissions: number
  acceptedSubmissions: number
  passRate: number
  recentSubmissions: Array<RecentSubmissionItem>
  hasMoreSubmissions: boolean
  examSummary: ProfileExamSummary | null
}

async function loadProblemCatalog(options?: { includeRetired?: boolean }) {
  const slugs = options?.includeRetired
    ? await getProblems({ includeRetired: true })
    : await getProblems()
  const infos = await Promise.all(
    slugs.map((slug) => getPublicProblemInfo(slug)),
  )
  const byId = new Map<number, (typeof infos)[number]>()
  for (const info of infos) {
    byId.set(info.id, info)
  }
  return { slugs, infos, byId }
}

const testcaseQueueRow = and(
  eq(submissionTestcaseQueue.submissionId, submissionTestcases.submissionId),
  eq(submissionTestcaseQueue.testcaseId, submissionTestcases.testcaseId),
)

/**
 * Builds the SQL query for a single page of graded user submissions.
 *
 * - For `status === "all"`, `ORDER BY submitted_at DESC, id DESC LIMIT ... OFFSET ...`
 *   is pushed into the `profile_user_submissions` CTE (with an `EXISTS` check
 *   excluding 0-testcase ungraded rows) so Postgres uses
 *   `submissions_user_submitted_at_id_idx` and only joins `submission_testcase`
 *   for the requested page (`limit` rows) instead of scanning full history.
 * - For `status === "passed"` and `status === "failed"`, correlated `EXISTS` /
 *   `NOT EXISTS` predicates against `submission_testcase`'s PK allow Postgres to
 *   stream `submissions_user_submitted_at_id_idx` and stop after `offset + limit`
 *   matching rows without grouping or sorting historical submissions.
 */
export function buildProfileSubmissionsPageQuery(
  userId: string,
  options: {
    offset: number
    limit: number
    status: SubmissionFilterStatus
  },
  dbClient: typeof db = db,
) {
  if (options.status === "passed") {
    return dbClient
      .select({
        submissionId: submissions.id,
        problemId: submissions.problemId,
        submittedAt: submissions.submittedAt,
        passed: sql<boolean>`true`.as("passed"),
        notGraded: sql<boolean>`false`.as("not_graded"),
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          sql`exists (select 1 from ${submissionTestcases} where ${submissionTestcases.submissionId} = ${submissions.id})`,
          sql`not exists (select 1 from ${submissionTestcases} where ${submissionTestcases.submissionId} = ${submissions.id} and ${submissionTestcases.passed} = false)`,
        ),
      )
      .orderBy(desc(submissions.submittedAt), desc(submissions.id))
      .limit(options.limit)
      .offset(options.offset)
  }

  if (options.status === "failed") {
    return dbClient
      .select({
        submissionId: submissions.id,
        problemId: submissions.problemId,
        submittedAt: submissions.submittedAt,
        passed: sql<boolean>`false`.as("passed"),
        notGraded: sql<boolean>`false`.as("not_graded"),
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          // Not one that only has testcases that couldn't be graded.
          sql`exists (select 1 from ${submissionTestcases} left join ${submissionTestcaseQueue} on ${testcaseQueueRow} where ${submissionTestcases.submissionId} = ${submissions.id} and ${submissionTestcases.passed} = false and ${submissionTestcaseQueue.status} is distinct from 'failed')`,
        ),
      )
      .orderBy(desc(submissions.submittedAt), desc(submissions.id))
      .limit(options.limit)
      .offset(options.offset)
  }

  const userSubmissions = dbClient.$with("profile_user_submissions").as(
    dbClient
      .select({
        submissionId: submissions.id,
        problemId: submissions.problemId,
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          sql`exists (select 1 from ${submissionTestcases} where ${submissionTestcases.submissionId} = ${submissions.id})`,
        ),
      )
      .orderBy(desc(submissions.submittedAt), desc(submissions.id))
      .limit(options.limit)
      .offset(options.offset),
  )

  return dbClient
    .with(userSubmissions)
    .select({
      submissionId: userSubmissions.submissionId,
      problemId: userSubmissions.problemId,
      submittedAt: userSubmissions.submittedAt,
      passed:
        sql<boolean>`coalesce(bool_and(${submissionTestcases.passed}), false)`.as(
          "passed",
        ),
      notGraded:
        sql<boolean>`not bool_and(${submissionTestcases.passed}) and bool_and(${submissionTestcases.passed} or ${submissionTestcaseQueue.status} is not distinct from 'failed')`.as(
          "not_graded",
        ),
    })
    .from(userSubmissions)
    .innerJoin(
      submissionTestcases,
      eq(userSubmissions.submissionId, submissionTestcases.submissionId),
    )
    .leftJoin(submissionTestcaseQueue, testcaseQueueRow)
    .groupBy(
      userSubmissions.submissionId,
      userSubmissions.problemId,
      userSubmissions.submittedAt,
    )
    .orderBy(
      desc(userSubmissions.submittedAt),
      desc(userSubmissions.submissionId),
    )
}

/**
 * Builds the SQL aggregate query returning per-problem submission counts and
 * solve status (at most one row per attempted problem instead of all historical
 * submissions).
 */
export function buildProfileProblemSummaryQuery(
  userId: string,
  dbClient: typeof db = db,
) {
  const gradedSubmissions = dbClient
    .$with("profile_summary_graded_submissions")
    .as(
      dbClient
        .select({
          submissionId: submissions.id,
          problemId: submissions.problemId,
          passed:
            sql<boolean>`coalesce(bool_and(${submissionTestcases.passed}), false)`.as(
              "passed",
            ),
        })
        .from(submissions)
        .innerJoin(
          submissionTestcases,
          eq(submissions.id, submissionTestcases.submissionId),
        )
        .where(eq(submissions.userId, userId))
        .groupBy(submissions.id, submissions.problemId),
    )

  return dbClient
    .with(gradedSubmissions)
    .select({
      problemId: gradedSubmissions.problemId,
      totalSubmissions: sql<number>`count(*)::int`.as("total_submissions"),
      acceptedSubmissions:
        sql<number>`count(*) filter (where ${gradedSubmissions.passed})::int`.as(
          "accepted_submissions",
        ),
      solved:
        sql<boolean>`coalesce(bool_or(${gradedSubmissions.passed}), false)`.as(
          "solved",
        ),
    })
    .from(gradedSubmissions)
    .groupBy(gradedSubmissions.problemId)
}

/**
 * Builds the SQL aggregate query returning per-UTC-date submission counts
 * (bounded to the 52-week heatmap lookback window) and all-time distinct solve
 * counts (preserving exact all-time streak calculation).
 */
export function buildProfileDailyActivityQuery(
  userId: string,
  heatmapCutoff: Date,
  dbClient: typeof db = db,
) {
  const cutoffIso = heatmapCutoff.toISOString()

  const gradedSubmissions = dbClient
    .$with("profile_daily_graded_submissions")
    .as(
      dbClient
        .select({
          submissionId: submissions.id,
          problemId: submissions.problemId,
          submittedAt: submissions.submittedAt,
          passed:
            sql<boolean>`coalesce(bool_and(${submissionTestcases.passed}), false)`.as(
              "passed",
            ),
        })
        .from(submissions)
        .innerJoin(
          submissionTestcases,
          eq(submissions.id, submissionTestcases.submissionId),
        )
        .where(eq(submissions.userId, userId))
        .groupBy(
          submissions.id,
          submissions.problemId,
          submissions.submittedAt,
        ),
    )

  const activityDateExpr = sql<string>`to_char(${gradedSubmissions.submittedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`

  return dbClient
    .with(gradedSubmissions)
    .select({
      activityDate: activityDateExpr.as("activity_date"),
      submissionsCount:
        sql<number>`count(*) filter (where ${gradedSubmissions.submittedAt} >= ${cutoffIso}::timestamptz)::int`.as(
          "submissions_count",
        ),
      solvesCount:
        sql<number>`count(distinct ${gradedSubmissions.problemId}) filter (where ${gradedSubmissions.passed})::int`.as(
          "solves_count",
        ),
    })
    .from(gradedSubmissions)
    .where(
      sql`${gradedSubmissions.submittedAt} >= ${cutoffIso}::timestamptz or ${gradedSubmissions.passed} = true`,
    )
    .groupBy(activityDateExpr)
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
  const todayDay = parseUtcDayNumber(todayStr)
  if (todayDay === null) {
    throw new Error(`Invalid UTC date string: ${todayStr}`)
  }
  const heatmapCutoff = new Date(
    (todayDay - PROFILE_HEATMAP_LOOKBACK_DAYS) * MS_PER_DAY,
  )

  const [
    catalog,
    allSeries,
    problemSummaryRows,
    firstTryIdSet,
    dailySubmissionRows,
    recentPage,
    dailyActivityRows,
    examRows,
  ] = await Promise.all([
    loadProblemCatalog(),
    getAllSeries(),
    buildProfileProblemSummaryQuery(userId),
    getUserFirstTryProblemIds(userId),
    buildProfileDailyActivityQuery(userId, heatmapCutoff),
    getProfileSubmissionsPage({
      userId,
      offset: 0,
      limit: PROFILE_SUBMISSIONS_PAGE_SIZE,
      status: "all",
    }),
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
            expiresAt: examAttempts.expiresAt,
            domainScores: examAttempts.domainScores,
          })
          .from(examAttempts)
          .where(eq(examAttempts.userId, userId))
          .orderBy(desc(examAttempts.startedAt))
          .limit(20)
          .then(updateEndedExamAttempts)
      : Promise.resolve([]),
  ])

  const solvedSlugs = new Set<string>()
  const firstTryProblemIds: Array<number> = []
  let totalSubmissions = 0
  let acceptedSubmissions = 0

  for (const row of problemSummaryRows) {
    totalSubmissions += Number(row.totalSubmissions) || 0
    acceptedSubmissions += Number(row.acceptedSubmissions) || 0

    const info = catalog.byId.get(row.problemId)
    if (!info) continue

    if (Boolean(row.solved)) {
      solvedSlugs.add(info.slug)
      if (firstTryIdSet.has(row.problemId)) {
        firstTryProblemIds.push(row.problemId)
      }
    }
  }

  firstTryProblemIds.sort((a, b) => a - b)

  const passRate =
    totalSubmissions > 0
      ? Math.round((acceptedSubmissions / totalSubmissions) * 100)
      : 0

  const difficulty = computeDifficultyBreakdown(catalog.infos, solvedSlugs)
  const firstTryCount = firstTryProblemIds.length
  const firstTryRate =
    difficulty.totalSolved > 0
      ? Math.round((firstTryCount / difficulty.totalSolved) * 100)
      : 0
  const firstTryAchievements = computeFirstTryAchievements(firstTryCount)
  const { byDate, solveDates } = mergeAggregatedDailyActivityCounts(
    dailyActivityRows,
    dailySubmissionRows.map((row) => ({
      activityDate: row.activityDate,
      submissionsCount: Number(row.submissionsCount) || 0,
      solvesCount: Number(row.solvesCount) || 0,
    })),
  )
  const streak = calculateStreak(solveDates, todayStr)
  const heatmap = buildActivityHeatmap(byDate, { weeks: 52, todayStr })
  const series = computeSeriesProgress(allSeries, catalog.slugs, solvedSlugs)
  const badges = computeSeriesBadges(allSeries, solvedSlugs, {
    availableSlugs: catalog.slugs,
  })
  const tracks = getAllTracks()
    .map((track) => buildTrackSummary(track, catalog.slugs, solvedSlugs))
    .filter((summary): summary is ProfileTrackSummary => summary !== null)
  const lfcsTrack = tracks.find((t) => t.slug === "lfcs") ?? null

  const examSummary = options.isOwnProfile
    ? summarizeExamAttempts(
        examRows.map((attempt) => ({
          ...attempt,
          grading:
            attempt.status !== "in_progress" && !isExamScoreFinal(attempt),
        })),
      )
    : null

  return {
    difficulty,
    streak,
    heatmap,
    series,
    badges,
    firstTryCount,
    firstTryRate,
    firstTryProblemIds,
    firstTryAchievements,
    tracks,
    lfcsTrack,
    totalSubmissions,
    acceptedSubmissions,
    passRate,
    recentSubmissions: recentPage.items,
    hasMoreSubmissions: recentPage.hasMore,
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
    loadProblemCatalog({ includeRetired: true }),
    buildProfileSubmissionsPageQuery(userId, {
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
      passed: Boolean(row.passed),
      notGraded: Boolean(row.notGraded),
      submittedAtIso: row.submittedAt.toISOString(),
    })
  }

  return { items, hasMore }
}
