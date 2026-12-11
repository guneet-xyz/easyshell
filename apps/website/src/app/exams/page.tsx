import {
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  FileCheck2,
  Layers,
  ShieldCheck,
  Timer,
  XCircle,
} from "lucide-react"
import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"

import { Footer } from "@/components/footer"
import { formatCountdown, getAllExamTemplates } from "@/lib/exams"
import { buildExamsCatalogMetadata } from "@/lib/seo"
import { listUserExamAttempts } from "@/lib/server/actions/exams"
import { auth } from "@/lib/server/auth"
import { getProblems } from "@/lib/server/problems"
import { computeTrackProgress, getTrackBySlug } from "@/lib/tracks"
import { cn } from "@/lib/utils"

import { StartExamButton } from "./_components/start-exam-button"

export const dynamic = "force-dynamic"

export function generateMetadata(): Metadata {
  return buildExamsCatalogMetadata()
}

const DOMAIN_BAR_COLORS = [
  "bg-emerald-500",
  "bg-teal-500",
  "bg-cyan-500",
  "bg-sky-500",
  "bg-indigo-500",
] as const

export default async function ExamsCatalogPage() {
  const session = await auth()
  const isAuthenticated = Boolean(session?.user)
  const isAnonymous = Boolean(session?.user.isAnonymous)

  const [availableProblems, recentAttempts] = await Promise.all([
    getProblems(),
    isAuthenticated ? listUserExamAttempts() : Promise.resolve([]),
  ])

  const templates = getAllExamTemplates()
  const lfcsTrack = getTrackBySlug("lfcs")
  const trackProgress = lfcsTrack
    ? computeTrackProgress(lfcsTrack, availableProblems, [])
    : null

  const activeAttemptBySlug = new Map<string, (typeof recentAttempts)[number]>()
  for (const attempt of recentAttempts) {
    if (
      attempt.status === "in_progress" &&
      !activeAttemptBySlug.has(attempt.examSlug)
    ) {
      activeAttemptBySlug.set(attempt.examSlug, attempt)
    }
  }

  return (
    <div className="flex min-h-full w-full flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.06),transparent_50%)]"
        />
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <Timer className="size-3.5" />
            Free Timed Mock Exams
          </div>

          <h1 className="mt-4 max-w-3xl font-clash-display text-3xl font-semibold tracking-tight text-neutral-950 sm:text-5xl dark:text-white">
            Simulate the real LFCS exam under time pressure.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-300">
            Solve performance-based Linux tasks in real browser containers
            against a server-authoritative countdown, then review your weighted
            5-domain score report. Completely free — no sign-up required to
            start.
          </p>

          {/* Exam Rules Summary */}
          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            <div className="flex items-start gap-3 rounded-xl border border-neutral-200/80 bg-white/80 p-4 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="size-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-neutral-950 dark:text-white">
                  67% to Pass
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Matches the official Linux Foundation passing threshold across
                  100 weighted points.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-neutral-200/80 bg-white/80 p-4 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Clock className="size-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-neutral-950 dark:text-white">
                  Server-Authoritative Timer
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Countdown stays synced with the server and auto-grades when
                  the clock reaches 00:00.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-neutral-200/80 bg-white/80 p-4 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <BarChart3 className="size-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-neutral-950 dark:text-white">
                  Domain Score Breakdown
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Pinpoint weak areas across all 5 LFCS domains with links to
                  practice labs and editorials.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-12">
        {/* Exam Cards */}
        <section aria-labelledby="mock-exams-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2
                id="mock-exams-heading"
                className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white"
              >
                Available Mock Exams
              </h2>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                Tasks are dynamically sampled from live LFCS labs (
                {trackProgress?.total ?? 0} labs currently available in the
                pool).
              </p>
            </div>
            <Link
              href="/tracks/lfcs"
              prefetch={true}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              Study LFCS Syllabus
              <ArrowRight className="size-4" />
            </Link>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {templates.map((template) => {
              const activeAttempt = activeAttemptBySlug.get(template.slug)
              const remainingSeconds = activeAttempt?.remainingSeconds ?? 0

              return (
                <article
                  key={template.slug}
                  className="flex flex-col justify-between overflow-hidden rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm transition-colors hover:border-emerald-500/50 dark:border-neutral-800 dark:bg-neutral-950/70 dark:hover:border-emerald-500/40"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <Award className="size-3.5" />
                          LFCS
                        </span>
                        <span className="rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {template.badge}
                        </span>
                      </div>
                      <span className="rounded-full border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-0.5 font-geist-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        Free
                      </span>
                    </div>

                    <h3 className="mt-4 font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white">
                      {template.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                      {template.description}
                    </p>

                    {/* Key Specs */}
                    <div className="mt-5 flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                        <Clock className="size-3.5 text-emerald-500" />
                        {template.durationMinutes} min
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                        <Layers className="size-3.5 text-emerald-500" />
                        {template.questionCount} tasks
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 font-geist-mono text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
                        <ShieldCheck className="size-3.5 text-emerald-500" />
                        {template.passingScore}% pass
                      </span>
                    </div>

                    {/* Domain Weight Distribution */}
                    {lfcsTrack ? (
                      <div className="mt-5 rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-3.5 dark:border-neutral-800/80 dark:bg-neutral-900/50">
                        <div className="flex items-center justify-between font-geist-mono text-[11px] font-medium text-neutral-500 uppercase dark:text-neutral-400">
                          <span>Domain Weights</span>
                          <span>100 pts</span>
                        </div>
                        <div
                          aria-hidden="true"
                          className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
                        >
                          {lfcsTrack.domains.map((domain, idx) => (
                            <div
                              key={domain.slug}
                              style={{ width: `${domain.weight}%` }}
                              className={
                                DOMAIN_BAR_COLORS[
                                  idx % DOMAIN_BAR_COLORS.length
                                ]
                              }
                            />
                          ))}
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                          {lfcsTrack.domains.map((domain, idx) => (
                            <span
                              key={domain.slug}
                              className="inline-flex items-center gap-1.5"
                            >
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  DOMAIN_BAR_COLORS[
                                    idx % DOMAIN_BAR_COLORS.length
                                  ],
                                )}
                              />
                              <span>{domain.name}</span>
                              <span className="font-geist-mono text-[11px] text-neutral-400">
                                {domain.weight}%
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* Actions */}
                  <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-neutral-200/80 pt-5 dark:border-neutral-800/80">
                    {activeAttempt ? (
                      <>
                        <Link
                          href={`/exams/${activeAttempt.id}`}
                          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
                        >
                          <Timer className="size-4" />
                          Resume ({formatCountdown(remainingSeconds)} left)
                        </Link>
                        <StartExamButton
                          examSlug={template.slug}
                          isAuthenticated={isAuthenticated}
                          label="Start New"
                          variant="outline"
                        />
                      </>
                    ) : (
                      <StartExamButton
                        examSlug={template.slug}
                        isAuthenticated={isAuthenticated}
                        label="Start Exam"
                        className="w-full"
                      />
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        {/* Recent Exam Attempts */}
        <section
          aria-labelledby="recent-attempts-heading"
          className="mt-12 border-t border-neutral-200/80 pt-10 dark:border-neutral-800/80"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2
                id="recent-attempts-heading"
                className="font-clash-display text-2xl font-semibold text-neutral-950 dark:text-white"
              >
                Recent Exam Attempts
              </h2>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                Resume active attempts or review your past score reports.
              </p>
            </div>
            {!isAuthenticated || isAnonymous ? (
              <Link
                href="/login?callback=/exams"
                prefetch={true}
                className="text-xs font-medium text-emerald-600 underline-offset-4 hover:underline dark:text-emerald-400"
              >
                Sign in to keep exam history across devices
              </Link>
            ) : null}
          </div>

          {recentAttempts.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-neutral-300 bg-neutral-50/70 p-8 text-center dark:border-neutral-800 dark:bg-neutral-950/40">
              <FileCheck2 className="mx-auto size-8 text-neutral-400" />
              <div className="mt-3 font-clash-display text-lg font-medium text-neutral-900 dark:text-neutral-100">
                No mock exam attempts yet
              </div>
              <p className="mx-auto mt-1 max-w-md text-sm text-neutral-500 dark:text-neutral-400">
                Start a 45-minute Quick Practice Exam or a full 2-hour LFCS
                simulation above. Your attempts and domain score reports will
                appear here.
              </p>
            </div>
          ) : (
            <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-950/70">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50/80 font-geist-mono text-xs text-neutral-500 uppercase dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-400">
                    <th className="px-5 py-3 font-medium">Exam</th>
                    <th className="px-5 py-3 font-medium">Started</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Score</th>
                    <th className="px-5 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200/70 dark:divide-neutral-800/80">
                  {recentAttempts.map((attempt) => {
                    const isInProgress = attempt.status === "in_progress"
                    const remaining = attempt.remainingSeconds

                    return (
                      <tr
                        key={attempt.id}
                        className="transition-colors hover:bg-neutral-50/80 dark:hover:bg-neutral-900/50"
                      >
                        <td className="px-5 py-4">
                          <div className="font-medium text-neutral-950 dark:text-white">
                            {attempt.title}
                          </div>
                          <div className="font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
                            Attempt #{attempt.id} ·{" "}
                            {Math.round(attempt.durationSeconds / 60)} min
                          </div>
                        </td>
                        <td className="px-5 py-4 text-neutral-600 dark:text-neutral-400">
                          {moment(attempt.startedAt).fromNow()}
                        </td>
                        <td className="px-5 py-4">
                          {isInProgress ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-amber-700 dark:text-amber-300">
                              <Clock className="size-3" />
                              In Progress ({formatCountdown(remaining)})
                            </span>
                          ) : attempt.passed ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="size-3.5" />
                              Passed
                              {attempt.status === "expired" ? " (Expired)" : ""}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-rose-700 dark:text-rose-300">
                              <XCircle className="size-3.5" />
                              {attempt.status === "expired"
                                ? "Expired · Fail"
                                : "Did Not Pass"}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 font-geist-mono font-semibold text-neutral-900 dark:text-neutral-100">
                          {isInProgress ? (
                            <span className="text-neutral-400">—</span>
                          ) : (
                            <span>
                              {attempt.totalScore} / {attempt.maxScore}{" "}
                              <span className="font-normal text-neutral-500">
                                ({attempt.percentage}%)
                              </span>
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <Link
                            href={`/exams/${attempt.id}`}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                              isInProgress
                                ? "bg-emerald-600 text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
                                : "border border-neutral-200 bg-white text-neutral-800 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800",
                            )}
                          >
                            {isInProgress ? "Resume" : "View Score Report"}
                            <ArrowRight className="size-3.5" />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <Footer className="mt-auto" />
    </div>
  )
}
