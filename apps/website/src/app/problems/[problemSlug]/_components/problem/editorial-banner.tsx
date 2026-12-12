"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useRef, useState } from "react"
import {
  PiArrowRight,
  PiBookOpenDuotone,
  PiCheckCircleDuotone,
  PiLockSimpleDuotone,
} from "react-icons/pi"

import {
  EditorialConfirmDialog,
  useEditorialConfirmed,
} from "@/components/editorial-confirm-dialog"
import { Button } from "@/components/ui/button"
import {
  shouldConfirmEditorial,
  writeEditorialConfirmed,
} from "@/lib/client/spoiler-confirm"
import { trackEvent } from "@/lib/client/telemetry"
import { cn } from "@/lib/utils"

export function EditorialBanner({
  slug,
  title,
  isSolved = false,
}: {
  slug: string
  title: string
  isSolved?: boolean
}) {
  const router = useRouter()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const storedConfirmed = useEditorialConfirmed(slug, isSolved)
  const [localConfirmed, setLocalConfirmed] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)

  const hasConfirmed = storedConfirmed || localConfirmed
  const needsConfirmation = shouldConfirmEditorial({ isSolved, hasConfirmed })

  return (
    <div className="mx-4 mt-6 border-t pt-6">
      <div
        className={cn(
          "rounded-lg border px-4 py-3 text-sm transition-colors",
          isSolved
            ? "border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20"
            : "border-neutral-200 bg-neutral-50/80 dark:border-neutral-800 dark:bg-neutral-950/60",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-neutral-700 dark:text-neutral-300">
              <PiBookOpenDuotone
                className={cn(
                  "size-4 shrink-0",
                  needsConfirmation
                    ? "text-neutral-500 dark:text-neutral-400"
                    : "text-emerald-600 dark:text-emerald-400",
                )}
                aria-hidden="true"
              />
              <span className="font-clash-display font-medium">
                Editorial / Walkthrough
              </span>
              {isSolved ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                  <PiCheckCircleDuotone
                    className="size-3.5"
                    aria-hidden="true"
                  />
                  Solved
                </span>
              ) : needsConfirmation ? (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                  Full Solution · Spoilers
                </span>
              ) : (
                <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                  Unlocked
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {isSolved
                ? "Compare your approach with the official step-by-step walkthrough."
                : needsConfirmation
                  ? "Contains the complete solution. Confirmation is required before opening."
                  : "Editorial unlocked for this session."}
            </p>
          </div>

          {needsConfirmation ? (
            <Button
              ref={triggerRef}
              type="button"
              variant="outline"
              size="sm"
              aria-haspopup="dialog"
              className="h-8 gap-1.5 text-xs"
              onClick={() => setDialogOpen(true)}
            >
              <PiLockSimpleDuotone className="size-3.5" aria-hidden="true" />
              <span>View Editorial</span>
            </Button>
          ) : (
            <Link
              href={`/wiki/${slug}`}
              prefetch={true}
              onClick={() =>
                trackEvent("editorial.view", {
                  problemSlug: slug,
                  properties: { stage: "open", solved: isSolved },
                })
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              <span>Read {title} Editorial</span>
              <PiArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>

      <EditorialConfirmDialog
        open={dialogOpen}
        title={title}
        onOpenChange={setDialogOpen}
        returnFocusToRef={triggerRef}
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => {
          writeEditorialConfirmed(slug)
          setLocalConfirmed(true)
          setDialogOpen(false)
          trackEvent("editorial.view", {
            problemSlug: slug,
            properties: { stage: "open", confirmed: true },
          })
          router.push(`/wiki/${slug}`)
        }}
      />
    </div>
  )
}
