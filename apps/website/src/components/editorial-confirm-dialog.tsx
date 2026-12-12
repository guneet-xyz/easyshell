"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useRef, useState, useSyncExternalStore } from "react"
import { PiBookOpenDuotone, PiWarningCircleDuotone } from "react-icons/pi"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  readEditorialConfirmed,
  shouldConfirmEditorial,
  subscribeEditorialConfirmed,
  writeEditorialConfirmed,
} from "@/lib/client/spoiler-confirm"
import { trackEvent } from "@/lib/client/telemetry"

export function useEditorialConfirmed(
  slug: string,
  isSolved: boolean,
): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (isSolved) return () => {}
      return subscribeEditorialConfirmed(slug, onStoreChange)
    },
    [slug, isSolved],
  )

  return useSyncExternalStore(
    subscribe,
    () => (isSolved ? true : readEditorialConfirmed(slug)),
    () => isSolved,
  )
}

export function EditorialConfirmDialog({
  open,
  title,
  onOpenChange,
  onConfirm,
  onCancel,
  returnFocusToRef,
}: {
  open: boolean
  title: string
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  onCancel: () => void
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}) {
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)
  const confirmedRef = useRef(false)

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          confirmedRef.current = false
        } else if (!confirmedRef.current) {
          onCancel()
        }
        onOpenChange(nextOpen)
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          confirmedRef.current = false
          event.preventDefault()
          cancelButtonRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (!confirmedRef.current && returnFocusToRef?.current) {
            event.preventDefault()
            returnFocusToRef.current.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-left">
            <PiWarningCircleDuotone
              className="size-5 shrink-0 text-amber-500"
              aria-hidden="true"
            />
            <span>Open Editorial &amp; Full Solution?</span>
          </DialogTitle>
          <DialogDescription className="pt-1 text-left">
            The editorial for{" "}
            <span className="font-medium text-foreground">{title}</span>{" "}
            contains the complete solution and step-by-step walkthrough (major
            spoilers).
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          If you only want a small nudge, consider checking the hints first.
          Editorial views are not recorded in your problem or Daily Challenge
          hint-usage status.
        </div>

        <DialogFooter className="gap-2">
          <Button
            ref={cancelButtonRef}
            type="button"
            variant="outline"
            onClick={() => {
              onCancel()
              onOpenChange(false)
            }}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600"
            onClick={() => {
              confirmedRef.current = true
              onConfirm()
            }}
          >
            <PiBookOpenDuotone className="size-4" aria-hidden="true" />
            <span>Open Editorial</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function EditorialConfirmTrigger({
  slug,
  title,
  isSolved,
  className,
  children,
}: {
  slug: string
  title: string
  isSolved: boolean
  className?: string
  children?: React.ReactNode
}) {
  const router = useRouter()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const storedConfirmed = useEditorialConfirmed(slug, isSolved)
  const [localConfirmed, setLocalConfirmed] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)

  const hasConfirmed = storedConfirmed || localConfirmed
  const needsConfirmation = shouldConfirmEditorial({ isSolved, hasConfirmed })

  if (!needsConfirmation) {
    return (
      <Link
        href={`/wiki/${slug}`}
        prefetch={true}
        className={className}
        onClick={() =>
          trackEvent("editorial.view", {
            problemSlug: slug,
            properties: { stage: "open", solved: isSolved },
          })
        }
      >
        {children}
      </Link>
    )
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        className={className}
        onClick={() => setDialogOpen(true)}
      >
        {children}
      </button>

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
    </>
  )
}
