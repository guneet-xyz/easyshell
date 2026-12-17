import {
  ArrowRight,
  Award,
  Clock,
  Layers,
  ShieldCheck,
  Timer,
} from "lucide-react"
import Link from "next/link"

import { formatCountdown, type ExamTemplateCatalogEntry } from "@/lib/exams"
import { cn } from "@/lib/utils"

import { StartExamButton } from "./start-exam-button"

const DOMAIN_BAR_COLORS = [
  "bg-emerald-500",
  "bg-teal-500",
  "bg-cyan-500",
  "bg-sky-500",
  "bg-indigo-500",
] as const

export interface ActiveExamAttemptSummary {
  id: number
  remainingSeconds: number
}

export function ExamTemplateCard({
  entry,
  activeAttempt,
  isAuthenticated,
}: {
  entry: ExamTemplateCatalogEntry
  activeAttempt?: ActiveExamAttemptSummary
  isAuthenticated: boolean
}) {
  const { template, track, trackCode, syllabusHref, syllabusLabel } = entry
  const remainingSeconds = activeAttempt?.remainingSeconds ?? 0

  return (
    <article
      data-exam-slug={template.slug}
      data-track-slug={template.trackSlug}
      className="flex flex-col justify-between overflow-hidden rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm transition-colors hover:border-emerald-500/50 dark:border-neutral-800 dark:bg-neutral-950/70 dark:hover:border-emerald-500/40"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <Award className="size-3.5" />
              {trackCode}
            </span>
            <span className="rounded-full border border-neutral-200 bg-neutral-100 px-2.5 py-0.5 font-geist-mono text-xs font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              {template.badge}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={syllabusHref}
              prefetch={true}
              className="inline-flex items-center gap-1 font-geist-mono text-[11px] font-medium text-emerald-700 transition-colors hover:text-emerald-600 hover:underline dark:text-emerald-300 dark:hover:text-emerald-200"
            >
              {syllabusLabel}
              <ArrowRight className="size-3" />
            </Link>
            <span className="rounded-full border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-0.5 font-geist-mono text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              Free
            </span>
          </div>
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
        {track ? (
          <div className="mt-5 rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-3.5 dark:border-neutral-800/80 dark:bg-neutral-900/50">
            <div className="flex items-center justify-between font-geist-mono text-[11px] font-medium text-neutral-500 uppercase dark:text-neutral-400">
              <span>{track.code} Domain Weights</span>
              <span>100 pts</span>
            </div>
            <div
              aria-hidden="true"
              className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
            >
              {track.domains.map((domain, idx) => (
                <div
                  key={domain.slug}
                  style={{ width: `${domain.weight}%` }}
                  className={DOMAIN_BAR_COLORS[idx % DOMAIN_BAR_COLORS.length]}
                />
              ))}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
              {track.domains.map((domain, idx) => (
                <span
                  key={domain.slug}
                  className="inline-flex items-center gap-1.5"
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      DOMAIN_BAR_COLORS[idx % DOMAIN_BAR_COLORS.length],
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
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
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
}
