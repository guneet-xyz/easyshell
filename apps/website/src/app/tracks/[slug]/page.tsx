import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Info,
  Layers,
  Play,
  ShieldCheck,
  Terminal,
  Timer,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import type {
  GradingMode,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { FirstTryBadge } from "@/components/first-try-badge"
import { Footer } from "@/components/footer"
import { Progress } from "@/components/ui/progress"
import { buildProblemHref } from "@/lib/problem-navigation"
import { buildTrackMetadata, stripInlineMarkdown } from "@/lib/seo"
import { auth } from "@/lib/server/auth"
import { getProblemInfo, getProblems } from "@/lib/server/problems"
import { getUserSubmissionStats } from "@/lib/server/queries"
import { computeTrackProgress, getTrackBySlug } from "@/lib/tracks"
import { cn } from "@/lib/utils"

import { DomainStudyNotes } from "./_components/domain-study-notes"
import { TrackViewTracker } from "./_components/track-view-tracker"

interface LabMeta {
  id: number
  slug: string
  title: string
  description: string
  difficulty: "easy" | "medium" | "hard"
  runtime: ProblemRuntime
  terminal_mode: TerminalMode
  grading_mode: GradingMode
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const track = getTrackBySlug(slug) ?? null
  return buildTrackMetadata(track)
}

export default async function TrackDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const track = getTrackBySlug(slug)
  if (!track) {
    notFound()
  }

  const session = await auth()
  const userId = session?.user.id

  const [availableProblems, submissionStats] = await Promise.all([
    getProblems(),
    userId ? getUserSubmissionStats(userId) : Promise.resolve(null),
  ])

  const solvedSlugs = submissionStats
    ? Object.entries(submissionStats.problems)
        .filter(([, status]) => status === "solved")
        .map(([problemSlug]) => problemSlug)
    : []

  const progress = computeTrackProgress(track, availableProblems, solvedSlugs)

  const uniqueAvailableSlugs = Array.from(
    new Set(progress.domains.flatMap((domain) => domain.availableSlugs)),
  )

  const labEntries = await Promise.all(
    uniqueAvailableSlugs.map(
      async (problemSlug): Promise<[string, LabMeta]> => {
        const info = await getProblemInfo(problemSlug)
        return [
          problemSlug,
          {
            id: info.id,
            slug: info.slug,
            title: info.title,
            description: info.description,
            difficulty: info.difficulty,
            runtime: info.runtime,
            terminal_mode: info.terminal_mode,
            grading_mode: info.grading_mode,
          },
        ]
      },
    ),
  )

  const labMap = new Map<string, LabMeta>(labEntries)
  const nextLab = progress.nextProblem
    ? (labMap.get(progress.nextProblem) ?? null)
    : null

  return (
    <div className="flex min-h-full w-full flex-col">
      <TrackViewTracker trackSlug={track.slug} />
      {/* Top Hero / Header */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.06),transparent_50%)]"
        />
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-12">
          <Link
            href="/tracks"
            prefetch={true}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
          >
            <ArrowLeft className="size-3.5" />
            All Certification Tracks
          </Link>

          <div className="mt-5 grid gap-8 lg:grid-cols-12 lg:items-start">
            {/* Track summary */}
            <div className="lg:col-span-8">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <Award className="size-3.5" />
                  {track.code}
                </span>
                <span className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {track.provider}
                </span>
              </div>

              <h1 className="mt-3 font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl lg:text-5xl dark:text-white">
                {track.title}
              </h1>

              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-neutral-600 sm:text-base dark:text-neutral-300">
                {track.description}
              </p>

              {/* Exam facts */}
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white/80 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-300">
                  <Clock className="size-3.5 text-emerald-500" />
                  {track.exam.duration}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white/80 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-300">
                  <Terminal className="size-3.5 text-emerald-500" />
                  {track.exam.format}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white/80 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-300">
                  <ShieldCheck className="size-3.5 text-emerald-500" />
                  {track.exam.passingScoreLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white/80 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-300">
                  <Layers className="size-3.5 text-emerald-500" />
                  {track.exam.domainCountLabel}
                </span>
              </div>
            </div>

            {/* Progress & Next Lab card */}
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm lg:col-span-4 dark:border-neutral-800 dark:bg-neutral-950/90">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-clash-display text-lg font-semibold text-neutral-950 dark:text-white">
                  Track Progress
                </span>
                <span className="font-geist-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  {progress.solved}/{progress.total} labs
                </span>
              </div>

              <Progress
                value={progress.overallPercentage}
                className="mt-3 h-2.5 bg-emerald-100 *:bg-emerald-600 dark:bg-emerald-950 dark:*:bg-emerald-500"
              />

              <div className="mt-3 flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-400">
                <span>Weighted readiness</span>
                <span className="font-geist-mono font-semibold text-neutral-900 dark:text-neutral-100">
                  {progress.weightedReadiness}%{" "}
                  <span className="font-normal text-neutral-400">
                    (pass: {track.exam.passingScore}%)
                  </span>
                </span>
              </div>

              {nextLab ? (
                <div className="mt-5 border-t border-neutral-200/80 pt-4 dark:border-neutral-800/80">
                  <div className="font-geist-mono text-[11px] font-medium tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                    {progress.solved > 0
                      ? "Continue Next Lab"
                      : "Start Next Lab"}
                  </div>
                  <div className="mt-1 truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                    #{nextLab.id} {nextLab.title}
                  </div>
                  <Link
                    href={buildProblemHref(nextLab.slug, { track: track.slug })}
                    prefetch={true}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
                  >
                    <Play className="size-4 fill-current" />
                    {progress.solved > 0 ? "Continue Lab" : "Start First Lab"}
                  </Link>
                </div>
              ) : progress.total > 0 ? (
                <div className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  All {progress.total} available labs in this track completed!
                </div>
              ) : null}

              <Link
                href="/exams"
                prefetch={true}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
              >
                <Timer className="size-4" />
                Take {track.code} Mock Exam
              </Link>

              {!submissionStats ? (
                <p className="mt-3 text-center text-xs text-neutral-500 dark:text-neutral-400">
                  <Link
                    href={`/login?callback=/tracks/${track.slug}`}
                    prefetch={true}
                    className="font-medium text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
                  >
                    Sign in
                  </Link>{" "}
                  to save your solved labs and readiness score.
                </p>
              ) : null}
            </div>
          </div>

          {/* Quick-jump domain strip */}
          <nav
            aria-label="Exam domains"
            className="mt-8 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5"
          >
            {track.domains.map((domain, idx) => {
              const dp = progress.domains[idx]
              return (
                <a
                  key={domain.slug}
                  href={`#domain-${domain.slug}`}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-neutral-200/80 bg-white/80 px-3.5 py-2.5 transition-colors hover:border-emerald-500/60 dark:border-neutral-800 dark:bg-neutral-900/60 dark:hover:border-emerald-500/50"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-neutral-900 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
                      {domain.name}
                    </div>
                    <div className="font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                      {dp?.solved ?? 0}/{dp?.total ?? 0} solved
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    {domain.weight}%
                  </span>
                </a>
              )
            })}
          </nav>
        </div>
      </section>

      {/* 5-Domain Weighted Syllabus Cards */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-12">
        <div className="flex flex-col gap-8">
          {track.domains.map((domain, idx) => {
            const domainProgress = progress.domains[idx]
            const availableLabs = (domainProgress?.availableSlugs ?? [])
              .map((problemSlug) => labMap.get(problemSlug))
              .filter((lab): lab is LabMeta => lab !== undefined)

            return (
              <section
                key={domain.slug}
                id={`domain-${domain.slug}`}
                className="scroll-mt-6 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-950/70"
              >
                {/* Domain Header */}
                <div className="border-b border-neutral-200/80 p-5 sm:p-6 dark:border-neutral-800/80">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-geist-mono text-xs font-semibold text-neutral-400 dark:text-neutral-500">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <h2 className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                          {domain.name}
                        </h2>
                        <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          {domain.weight}% weight
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                        {domain.description}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col sm:w-48 sm:items-end">
                      <div className="flex w-full items-center justify-between gap-3 font-geist-mono text-xs">
                        <span className="text-neutral-500 dark:text-neutral-400">
                          {domainProgress?.solved ?? 0}/
                          {domainProgress?.total ?? 0}{" "}
                          {(domainProgress?.total ?? 0) === 1 ? "lab" : "labs"}
                        </span>
                        <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                          {domainProgress?.percentage ?? 0}%
                        </span>
                      </div>
                      <Progress
                        value={domainProgress?.percentage ?? 0}
                        className="mt-2 h-2 w-full bg-neutral-100 *:bg-emerald-600 dark:bg-neutral-900 dark:*:bg-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Collapsible Quick Study Notes / Key Commands + Domain Study Guide link */}
                  <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <DomainStudyNotes
                        domainSlug={domain.slug}
                        concepts={domain.keyConcepts}
                      />
                    </div>
                    {domain.studyGuideSlug ? (
                      <Link
                        href={`/wiki/${domain.studyGuideSlug}`}
                        prefetch={true}
                        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                      >
                        <BookOpen className="size-4" />
                        <span>Read Study Guide &rarr;</span>
                      </Link>
                    ) : null}
                  </div>
                </div>

                {/* Labs List */}
                <div className="p-5 sm:p-6">
                  {availableLabs.length > 0 ? (
                    <div className="divide-y divide-neutral-200/70 overflow-hidden rounded-xl border border-neutral-200/80 dark:divide-neutral-800/80 dark:border-neutral-800">
                      {availableLabs.map((lab) => {
                        const status = submissionStats?.problems[lab.slug]
                        return (
                          <LabRow
                            key={lab.slug}
                            lab={lab}
                            trackSlug={track.slug}
                            status={status}
                            firstTry={Boolean(
                              submissionStats?.firstTryProblems[lab.slug],
                            )}
                          />
                        )
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50/70 p-5 text-center dark:border-neutral-800 dark:bg-neutral-900/40">
                      <div className="font-clash-display text-base font-medium text-neutral-800 dark:text-neutral-200">
                        Labs for {domain.name} are arriving soon
                      </div>
                      <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                        Use the Quick Study Notes above to review the official
                        exam commands while Stage A interactive Ubuntu labs roll
                        out.
                      </p>
                    </div>
                  )}

                  {/* Honest Stage A / Stage B & Growing Notes */}
                  {domain.growingNote || domain.stageNote ? (
                    <div className="mt-4 flex flex-col gap-2">
                      {domain.growingNote ? (
                        <div className="flex items-start gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                          <Info className="mt-0.5 size-3.5 shrink-0" />
                          <span>{domain.growingNote}</span>
                        </div>
                      ) : null}
                      {domain.stageNote ? (
                        <div className="flex items-start gap-2 rounded-lg border border-neutral-200/80 bg-neutral-50 px-3.5 py-2.5 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-400">
                          <Layers className="mt-0.5 size-3.5 shrink-0 text-neutral-400" />
                          <span>{domain.stageNote}</span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </section>
            )
          })}
        </div>
      </main>

      <Footer className="mt-auto" />
    </div>
  )
}

function LabRow({
  lab,
  trackSlug,
  status,
  firstTry = false,
}: {
  lab: LabMeta
  trackSlug: string
  status?: "solved" | "attempted"
  firstTry?: boolean
}) {
  const isSolved = status === "solved"
  const isAttempted = status === "attempted"

  return (
    <Link
      href={buildProblemHref(lab.slug, { track: trackSlug })}
      prefetch={true}
      className="group flex flex-col justify-between gap-3 bg-white px-4 py-3.5 transition-colors hover:bg-neutral-50 sm:flex-row sm:items-center dark:bg-neutral-950/40 dark:hover:bg-neutral-900/70"
    >
      <div className="flex min-w-0 items-start gap-3 sm:items-center">
        <div
          className="mt-0.5 shrink-0 sm:mt-0"
          aria-label={status ?? "Not started"}
        >
          {isSolved ? (
            <CheckCircle2 className="size-5 text-emerald-500" />
          ) : isAttempted ? (
            <Circle className="size-5 text-amber-500" />
          ) : (
            <Circle className="size-5 text-neutral-300 dark:text-neutral-700" />
          )}
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-geist-mono text-xs text-neutral-400 dark:text-neutral-500">
              #{lab.id}
            </span>
            <span className="font-medium text-neutral-950 transition-colors group-hover:text-emerald-600 dark:text-neutral-100 dark:group-hover:text-emerald-400">
              {lab.title}
            </span>
            {isSolved && firstTry ? <FirstTryBadge size="xs" /> : null}
          </div>
          <p className="mt-0.5 line-clamp-1 text-xs text-neutral-500 dark:text-neutral-400">
            {stripInlineMarkdown(lab.description)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-8 sm:pl-0">
        {/* Runtime / Mode Badges */}
        {lab.runtime === "linux-container" ? (
          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-amber-700 dark:text-amber-300">
            Ubuntu
          </span>
        ) : lab.runtime === "linux-systemd" ? (
          <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-purple-700 dark:text-purple-300">
            Linux VM
          </span>
        ) : (
          <span className="rounded-md border border-neutral-200 bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
            Alpine
          </span>
        )}

        {lab.grading_mode === "live_verify" ? (
          <span className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-violet-700 dark:text-violet-300">
            Live Verify
          </span>
        ) : null}

        {lab.terminal_mode === "pty" ? (
          <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-sky-700 dark:text-sky-300">
            PTY
          </span>
        ) : (
          <span className="rounded-md border border-neutral-200 bg-neutral-100 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
            Shell
          </span>
        )}

        {/* Difficulty Badge */}
        <span
          className={cn(
            "rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
            {
              "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":
                lab.difficulty === "easy",
              "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300":
                lab.difficulty === "medium",
              "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300":
                lab.difficulty === "hard",
            },
          )}
        >
          {lab.difficulty}
        </span>

        <ArrowRight className="ml-1 hidden size-4 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-500 sm:block" />
      </div>
    </Link>
  )
}
