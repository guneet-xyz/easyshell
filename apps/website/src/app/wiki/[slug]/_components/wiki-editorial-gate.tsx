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

export function WikiEditorialGate({
  slug,
  title,
  isSolved,
  children,
}: {
  slug: string
  title: string
  isSolved: boolean
  children?: React.ReactNode
}) {
  const storedConfirmed = useEditorialConfirmed(slug, isSolved)
  const [localConfirmed, setLocalConfirmed] = useState(false)
  const trackedRef = useRef<string | null>(null)

  const isUnlocked = isSolved || storedConfirmed || localConfirmed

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
    <div className="mt-8">
      {isSolved ? (
        <div
          data-testid="wiki-solved-unlocked-badge"
          className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300"
        >
          <PiCheckCircleDuotone
            className="size-4 shrink-0"
            aria-hidden="true"
          />
          <span>Solved — Editorial Unlocked</span>
        </div>
      ) : null}

      {!isUnlocked ? (
        <div className="relative">
          <div
            data-testid="wiki-editorial-confirm-card"
            className="mb-6 rounded-xl border border-amber-500/35 bg-amber-50/70 p-5 shadow-xs dark:border-amber-500/30 dark:bg-amber-950/30"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/35 bg-amber-100/80 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/80 dark:text-amber-300">
                  <PiLockSimpleDuotone className="size-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-clash-display text-base font-bold text-neutral-950 dark:text-neutral-100">
                    Confirm to view the {title} walkthrough
                  </h2>
                  <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                    This walkthrough reveals the full solution. Practice it live
                    first, or confirm to view. Solving the problem unlocks
                    editorials automatically.
                  </p>
                </div>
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

          <div className="relative overflow-hidden rounded-lg">
            <div
              data-testid="wiki-editorial-content"
              data-locked="true"
              aria-hidden="true"
              className="pointer-events-none max-h-[30rem] overflow-hidden opacity-45 blur-md transition-all duration-300 select-none"
            >
              {children}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-linear-to-t from-background via-background/85 to-transparent"
            />
          </div>
        </div>
      ) : (
        <div
          data-testid="wiki-editorial-content"
          data-locked="false"
          className={cn("transition-opacity duration-200")}
        >
          {children}
        </div>
      )}
    </div>
  )
}
