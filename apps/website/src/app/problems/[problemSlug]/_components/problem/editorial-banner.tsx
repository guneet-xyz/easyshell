"use client"

import Link from "next/link"
import { useState } from "react"
import { PiArrowRight, PiBookOpenDuotone, PiEyeDuotone } from "react-icons/pi"

import { Button } from "@/components/ui/button"
import { trackEvent } from "@/lib/client/telemetry"

export function EditorialBanner({
  slug,
  title,
}: {
  slug: string
  title: string
}) {
  const [revealed, setRevealed] = useState(false)

  return (
    <div className="mx-4 mt-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm dark:border-neutral-800 dark:bg-neutral-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-400">
          <PiBookOpenDuotone className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="font-clash-display font-medium">
            Editorial / Walkthrough
          </span>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
            Spoilers
          </span>
        </div>
        {!revealed ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            onClick={() => {
              setRevealed(true)
              trackEvent("editorial.view", {
                problemSlug: slug,
                properties: { stage: "reveal" },
              })
            }}
          >
            <PiEyeDuotone className="size-3.5" />
            Reveal Editorial Link
          </Button>
        ) : (
          <Link
            href={`/wiki/${slug}`}
            prefetch={true}
            onClick={() =>
              trackEvent("editorial.view", {
                problemSlug: slug,
                properties: { stage: "open" },
              })
            }
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600"
          >
            <span>Read {title} Editorial</span>
            <PiArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
    </div>
  )
}
