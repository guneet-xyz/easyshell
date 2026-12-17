"use client"

import { ArrowRight, Eye, Terminal } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { PiCheckCircleDuotone, PiLockSimpleDuotone } from "react-icons/pi"

import { useEditorialConfirmed } from "@/components/editorial-confirm-dialog"
import { Button } from "@/components/ui/button"
import { writeEditorialConfirmed } from "@/lib/client/spoiler-confirm"
import { trackEvent } from "@/lib/client/telemetry"
import { cn } from "@/lib/utils"

function difficultyBadgeClass(difficulty: "easy" | "medium" | "hard"): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300"
    case "medium":
      return "border-amber-600/30 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/70 dark:text-amber-300"
    case "hard":
      return "border-rose-600/30 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/70 dark:text-rose-300 gruvbox:text-rose-200"
  }
}

/**
 * Applies `inert` to the blurred preview container while locked so real SSR
 * HTML stays intact for SEO without allowing keyboard Tab focus or Copy
 * activation on obscured code blocks.
 */
export function applyEditorialPreviewInert(
  element: Pick<HTMLElement, "inert"> | null,
  locked: boolean,
): void {
  if (!element) return
  element.inert = locked
}

export function WikiEditorialGate({
  slug,
  title,
  isSolved,
  problemId,
  problemTitle,
  difficulty,
  children,
}: {
  slug: string
  title: string
  isSolved: boolean
  problemId?: number
  problemTitle?: string
  difficulty?: "easy" | "medium" | "hard"
  children?: React.ReactNode
}) {
  const storedConfirmed = useEditorialConfirmed(slug, isSolved)
  const [localConfirmed, setLocalConfirmed] = useState(false)
  const trackedRef = useRef<string | null>(null)
  const previewRef = useRef<HTMLDivElement | null>(null)

  const isUnlocked = isSolved || storedConfirmed || localConfirmed
  const displayProblemLabel =
    problemId !== undefined
      ? `#${problemId} ${problemTitle ?? title}`
      : (problemTitle ?? title)

  const trackViewOnce = useCallback(
    (options: { solved: boolean; confirmed: boolean }) => {
      if (trackedRef.current === slug) return
      trackedRef.current = slug
      trackEvent("editorial.view", {
        problemSlug: slug,
        properties: {
          stage: "open",
          source: "wiki-page",
          solved: options.solved,
          confirmed: options.confirmed,
        },
      })
    },
    [slug],
  )

  useEffect(() => {
    applyEditorialPreviewInert(previewRef.current, !isUnlocked)
  }, [isUnlocked])

  useEffect(() => {
    if (!isUnlocked) return
    trackViewOnce({
      solved: isSolved,
      confirmed: !isSolved,
    })
  }, [isUnlocked, isSolved, trackViewOnce])

  const handleConfirm = () => {
    writeEditorialConfirmed(slug)
    setLocalConfirmed(true)
    trackViewOnce({ solved: false, confirmed: true })
  }

  return (
    <div className="mt-6">
      {!isUnlocked ? (
        <div
          data-testid="wiki-editorial-confirm-card"
          className="mb-6 rounded-xl border border-amber-500/35 bg-amber-50/70 p-5 shadow-xs dark:border-amber-500/30 dark:bg-amber-950/30"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/35 bg-amber-100/80 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/80 dark:text-amber-300">
              <PiLockSimpleDuotone className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-clash-display text-base font-bold text-neutral-950 dark:text-neutral-100">
                  {displayProblemLabel}
                </h2>
                {difficulty ? (
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
                      difficultyBadgeClass(difficulty),
                    )}
                  >
                    {difficulty}
                  </span>
                ) : null}
              </div>
              <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                This walkthrough reveals the full solution. Practice it live
                first, or confirm to view. Solving the problem unlocks
                editorials automatically.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5 sm:pl-12">
            <Button
              type="button"
              size="sm"
              data-testid="wiki-show-editorial-btn"
              className="gap-1.5 bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-700 dark:hover:bg-emerald-600"
              onClick={handleConfirm}
            >
              <Eye className="size-3.5" aria-hidden="true" />
              <span>Show Editorial</span>
            </Button>
            <Link
              href={`/problems/${slug}`}
              prefetch={true}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-neutral-300 bg-background px-3 text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <Terminal className="size-3.5" aria-hidden="true" />
              <span>Practice in Live Terminal</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : (
        <div
          data-testid="wiki-editorial-unlocked-bar"
          className="mb-6 flex flex-col justify-between gap-3 rounded-xl border border-emerald-600/25 bg-emerald-50/55 px-4 py-3 sm:flex-row sm:items-center dark:border-emerald-500/25 dark:bg-emerald-950/30"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {isSolved ? (
                <span
                  data-testid="wiki-solved-unlocked-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-100/80 px-2.5 py-0.5 text-xs font-medium text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-950/80 dark:text-emerald-300"
                >
                  <PiCheckCircleDuotone
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Solved — Editorial Unlocked</span>
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-950 dark:text-neutral-100">
                <Terminal
                  className="size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>{displayProblemLabel}</span>
              </span>
              {difficulty ? (
                <span
                  className={cn(
                    "inline-flex items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
                    difficultyBadgeClass(difficulty),
                  )}
                >
                  {difficulty}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Follow along or test these commands in a live container.
            </p>
          </div>

          <Link
            href={`/problems/${slug}`}
            prefetch={true}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
          >
            <span>Open in Live Terminal</span>
            <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div
        className={cn("relative", !isUnlocked && "overflow-hidden rounded-lg")}
      >
        <div
          ref={previewRef}
          data-testid="wiki-editorial-content"
          data-locked={isUnlocked ? "false" : "true"}
          aria-hidden={!isUnlocked || undefined}
          className={cn(
            "transition-all duration-300",
            !isUnlocked
              ? "pointer-events-none max-h-[30rem] overflow-hidden opacity-45 blur-md select-none"
              : "opacity-100",
          )}
        >
          {children}
        </div>
        {!isUnlocked ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-linear-to-t from-background via-background/85 to-transparent"
          />
        ) : null}
      </div>
    </div>
  )
}
