import {
  Award,
  Calendar,
  CheckCircle2,
  Flame,
  Settings,
  Zap,
} from "lucide-react"
import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { Footer } from "@/components/footer"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { getAvatarInitials } from "@/lib/profile-validation"
import { auth, getUserByUsername } from "@/lib/server/auth"
import { getProfileData } from "@/lib/server/profile"
import { cn } from "@/lib/utils"

import { ActivityHeatmapCard } from "./_components/activity-heatmap-card"
import { DifficultyBreakdownCard } from "./_components/difficulty-breakdown-card"
import { EditProfileDialog } from "./_components/edit-profile-dialog"
import { ExamSummaryCard } from "./_components/exam-summary-card"
import { RecentSubmissionsCard } from "./_components/recent-submissions-card"
import { SeriesBadgesCard } from "./_components/series-badges-card"
import { TracksSeriesProgressCard } from "./_components/tracks-series-progress-card"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>
}): Promise<Metadata> {
  const { username } = await params
  const user = await getUserByUsername(username)
  if (!user || user.isAnonymous) {
    return {
      title: `Profile — @${username}`,
      description: `Learner profile on easyshell.`,
      robots: { index: false, follow: false },
    }
  }
  return {
    title: `${user.name} (@${user.username})`,
    description: `Linux & shell practice progress, streaks, and solved challenges for ${user.name} (@${user.username}) on easyshell.`,
  }
}

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ username: string }>
}) {
  const { username } = await params
  if (username !== username.toLowerCase()) {
    redirect(`/profile/${encodeURIComponent(username.toLowerCase())}`)
  }

  const [user, session] = await Promise.all([
    getUserByUsername(username),
    auth(),
  ])

  if (!user || user.isAnonymous) notFound()

  const isOwnProfile = Boolean(
    session?.user && !session.user.isAnonymous && session.user.id === user.id,
  )

  const profileData = await getProfileData(user.id, { isOwnProfile })
  const initials = getAvatarInitials(user.name, user.username)
  const joinedLabel = moment(user.joinedAt).format("MMMM YYYY")
  const joinedRelative = moment(user.joinedAt).fromNow()
  const featuredTrack =
    profileData.tracks.reduce<(typeof profileData.tracks)[number] | null>(
      (best, candidate) => {
        if (!best) return candidate
        if (
          candidate.progress.weightedReadiness > best.progress.weightedReadiness
        ) {
          return candidate
        }
        if (
          candidate.progress.weightedReadiness ===
            best.progress.weightedReadiness &&
          candidate.progress.solved > best.progress.solved
        ) {
          return candidate
        }
        return best
      },
      null,
    ) ?? profileData.lfcsTrack

  return (
    <div className="flex min-h-full w-full flex-col">
      {/* Redesigned Profile Header Band */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.06),transparent_50%)]"
        />
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            {/* Avatar + Identity */}
            <div className="flex items-center gap-4 sm:gap-5">
              <Avatar className="size-20 shrink-0 border-2 border-white shadow-sm ring-1 ring-neutral-200 sm:size-24 dark:border-neutral-900 dark:ring-neutral-800">
                <AvatarImage
                  src={user.image ?? ""}
                  alt={user.name || user.username}
                  className="object-cover"
                />
                <AvatarFallback className="bg-emerald-500/15 font-clash-display text-2xl font-semibold text-emerald-700 sm:text-3xl dark:bg-emerald-500/20 dark:text-emerald-300">
                  {initials}
                </AvatarFallback>
              </Avatar>

              <div className="min-w-0">
                <h1 className="truncate font-clash-display text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl dark:text-white">
                  {user.name}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-500 dark:text-neutral-400">
                  <span className="font-geist-mono font-medium text-neutral-700 dark:text-neutral-300">
                    @{user.username}
                  </span>
                  <span
                    className="hidden text-neutral-300 sm:inline dark:text-neutral-700"
                    aria-hidden="true"
                  >
                    &middot;
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm"
                    title={`Joined ${joinedRelative}`}
                  >
                    <Calendar
                      className="size-3.5 text-neutral-400"
                      aria-hidden="true"
                    />
                    Joined {joinedLabel}
                  </span>
                </div>

                {/* Streak Badges */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-geist-mono text-xs font-medium",
                      profileData.streak.currentStreak > 0
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-neutral-200 bg-white/80 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-400",
                    )}
                  >
                    <Flame className="size-3.5" aria-hidden="true" />
                    {profileData.streak.currentStreak}-day streak
                  </span>

                  {profileData.streak.longestStreak > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white/80 px-2.5 py-0.5 font-geist-mono text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-400">
                      Best: {profileData.streak.longestStreak}d
                    </span>
                  ) : null}

                  {profileData.badges.earnedCount > 0 ? (
                    <a
                      href="#series-badges-heading"
                      className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-amber-800 transition-colors hover:bg-amber-500/15 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/20"
                    >
                      <Award className="size-3.5" aria-hidden="true" />
                      {profileData.badges.earnedCount}{" "}
                      {profileData.badges.earnedCount === 1
                        ? "badge"
                        : "badges"}
                    </a>
                  ) : null}

                  {profileData.firstTryCount > 0 ? (
                    <a
                      href="#first-try-achievements"
                      className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-amber-800 transition-colors hover:bg-amber-500/15 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/20"
                    >
                      <Zap className="size-3.5" aria-hidden="true" />
                      {profileData.firstTryCount} First Try
                    </a>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Own-Profile Actions */}
            {isOwnProfile ? (
              <div className="flex flex-wrap items-center gap-2 sm:self-start">
                <EditProfileDialog
                  name={user.name}
                  username={user.username}
                  image={user.image ?? null}
                />
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="gap-1.5 text-neutral-600 dark:text-neutral-400"
                >
                  <Link href="/settings" prefetch={true}>
                    <Settings className="size-3.5" aria-hidden="true" />
                    Settings
                  </Link>
                </Button>
              </div>
            ) : null}
          </div>

          {/* 4-Stat Overview Strip */}
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-neutral-200/80 bg-white/85 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                <span>Problems Solved</span>
                <CheckCircle2
                  className="size-3.5 text-emerald-500"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                  {profileData.difficulty.totalSolved}
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  / {profileData.difficulty.totalProblems}
                </span>
              </div>
              {profileData.firstTryCount > 0 ? (
                <p className="mt-1 font-geist-mono text-[11px] text-amber-800 dark:text-amber-300">
                  {profileData.firstTryCount} first try (
                  {profileData.firstTryRate}%)
                </p>
              ) : null}
            </div>

            <div className="rounded-xl border border-neutral-200/80 bg-white/85 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                <span>Current Streak</span>
                <Flame
                  className={cn(
                    "size-3.5",
                    profileData.streak.currentStreak > 0
                      ? "text-emerald-500"
                      : "text-neutral-400",
                  )}
                  aria-hidden="true"
                />
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                  {profileData.streak.currentStreak}
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {profileData.streak.currentStreak === 1 ? "day" : "days"}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200/80 bg-white/85 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                <span>Submissions</span>
                <span className="font-geist-mono text-[11px] text-neutral-400">
                  {profileData.totalSubmissions > 0
                    ? `${profileData.passRate}% pass`
                    : "—"}
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                  {profileData.totalSubmissions}
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {profileData.streak.totalActiveDays} active{" "}
                  {profileData.streak.totalActiveDays === 1 ? "day" : "days"}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200/80 bg-white/85 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                <span>
                  {featuredTrack
                    ? `${featuredTrack.code} Readiness`
                    : "Track Readiness"}
                </span>
                <Award
                  className="size-3.5 text-emerald-500"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                  {featuredTrack?.progress.weightedReadiness ?? 0}%
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {featuredTrack
                    ? `${featuredTrack.progress.solved}/${featuredTrack.progress.total} labs`
                    : "—"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6 lg:py-10">
        {/* Row 1: Difficulty Breakdown + Tracks & Series Progress */}
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <DifficultyBreakdownCard
              difficulty={profileData.difficulty}
              totalSubmissions={profileData.totalSubmissions}
              passRate={profileData.passRate}
              isOwnProfile={isOwnProfile}
            />
          </div>
          <div className="lg:col-span-7">
            <TracksSeriesProgressCard
              tracks={profileData.tracks}
              series={profileData.series}
              isOwnProfile={isOwnProfile}
            />
          </div>
        </div>

        {/* Row 2: Earned Series & Mastery Badges + First Try Achievements */}
        <SeriesBadgesCard
          badgesSummary={profileData.badges}
          firstTryAchievements={profileData.firstTryAchievements}
          isOwnProfile={isOwnProfile}
        />

        {/* Row 3: Activity Heatmap & Streaks */}
        <ActivityHeatmapCard
          heatmap={profileData.heatmap}
          streak={profileData.streak}
          isOwnProfile={isOwnProfile}
        />

        {/* Row 3 (Owner-only): Mock Exam Summary when user has exam attempts */}
        {isOwnProfile &&
        profileData.examSummary &&
        profileData.examSummary.totalAttempts > 0 ? (
          <ExamSummaryCard examSummary={profileData.examSummary} />
        ) : null}

        {/* Row 4: Paginated & Filterable Recent Submissions */}
        <RecentSubmissionsCard
          key={user.id}
          username={user.username}
          initialItems={profileData.recentSubmissions}
          initialHasMore={profileData.hasMoreSubmissions}
          totalSubmissions={profileData.totalSubmissions}
          isOwnProfile={isOwnProfile}
        />
      </main>

      <Footer className="mt-auto" />
    </div>
  )
}
