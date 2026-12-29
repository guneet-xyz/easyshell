import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  FileCheck2,
  ShieldCheck,
  Timer,
  XCircle,
} from "lucide-react"
import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"

import { Footer } from "@/components/footer"
import {
  formatCountdown,
  getAllExamTemplates,
  resolveExamTemplateCatalog,
} from "@/lib/exams"
import { buildExamsCatalogMetadata } from "@/lib/seo"
import { listUserExamAttempts } from "@/lib/server/actions/exams"
import { auth } from "@/lib/server/auth"
import { getProblems } from "@/lib/server/problems"
import { cn } from "@/lib/utils"

import { ExamTemplateCard } from "./_components/exam-template-card"

export const dynamic = "force-dynamic"

export function generateMetadata(): Metadata {
  return buildExamsCatalogMetadata()
}

export default async function ExamsCatalogPage() {
  const session = await auth()
  const isAuthenticated = Boolean(session?.user)
  const isAnonymous = Boolean(session?.user.isAnonymous)

  const [availableProblems, recentAttempts] = await Promise.all([
    getProblems(),
    isAuthenticated ? listUserExamAttempts() : Promise.resolve([]),
  ])

  const templates = getAllExamTemplates()
  const catalog = resolveExamTemplateCatalog(templates, availableProblems)
  const singleTrack =
    catalog.resolvedTracks.length === 1 ? catalog.resolvedTracks[0]! : null

  const uniquePassingScores = Array.from(
    new Set(templates.map((template) => template.passingScore)),
  ).sort((a, b) => a - b)

  const passingThresholdHeading =
    uniquePassingScores.length === 1
      ? `${uniquePassingScores[0]}% to Pass`
      : uniquePassingScores.length > 1
        ? `${uniquePassingScores[0]}%–${uniquePassingScores[uniquePassingScores.length - 1]}% to Pass`
        : "Official Passing Threshold"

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
            {singleTrack
              ? `Simulate the real ${singleTrack.code} exam under time pressure.`
              : "Simulate real certification exams under time pressure."}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-300">
            Solve performance-based tasks in real browser containers, Linux VMs,
            and Kubernetes clusters against a server-authoritative countdown,
            then review your weighted domain score report. Completely free — no
            sign-up required to start.
          </p>

          {/* Exam Rules Summary */}
          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            <div className="flex items-start gap-3 rounded-xl border border-neutral-200/80 bg-white/80 p-4 dark:border-neutral-800 dark:bg-neutral-950/60">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="size-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-neutral-950 dark:text-white">
                  {passingThresholdHeading}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Matches each certification&apos;s official passing threshold
                  across 100 weighted points.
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
                  Pinpoint weak areas across every official exam domain with
                  links to practice labs and editorials.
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
                {singleTrack
                  ? `Tasks are dynamically sampled from live ${singleTrack.code} labs (${catalog.totalAvailableLabs} labs currently available in the pool).`
                  : `Tasks are dynamically sampled from live certification labs (${catalog.totalAvailableLabs} labs currently available across ${catalog.resolvedTracks.length} tracks).`}
              </p>
            </div>
            <Link
              href={singleTrack ? `/tracks/${singleTrack.slug}` : "/tracks"}
              prefetch={true}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 transition-colors hover:text-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              {singleTrack
                ? `Study ${singleTrack.code} Syllabus`
                : "Explore All Syllabi"}
              <ArrowRight className="size-4" />
            </Link>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {catalog.entries.map((entry) => {
              const activeAttempt = activeAttemptBySlug.get(entry.template.slug)
              return (
                <ExamTemplateCard
                  key={entry.template.slug}
                  entry={entry}
                  activeAttempt={
                    activeAttempt
                      ? {
                          id: activeAttempt.id,
                          remainingSeconds: activeAttempt.remainingSeconds,
                        }
                      : undefined
                  }
                  isAuthenticated={isAuthenticated}
                />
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
                Start a Quick Practice drill or a Full Mock Exam above. Your
                attempts and domain score reports will appear here.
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
                          ) : attempt.grading ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-amber-700 dark:text-amber-300">
                              <Clock className="size-3" />
                              Being graded
                            </span>
                          ) : attempt.maxScore === 0 ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/50 dark:text-orange-300">
                              <AlertTriangle className="size-3.5" />
                              Not graded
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
                          {isInProgress ||
                          attempt.grading ||
                          attempt.maxScore === 0 ? (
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
                                ? "bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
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
