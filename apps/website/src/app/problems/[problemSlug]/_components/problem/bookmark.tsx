"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { PiBookmarkSimple, PiBookmarkSimpleDuotone } from "react-icons/pi"
import { toast } from "sonner"

import { EasyTooltip } from "@/components/ui/tooltip"
import { toggleBookmark } from "@/lib/server/actions/toggle-bookmark"
import { cn } from "@/lib/utils"

export function ProblemBookmark({
  problemId,
  isBookmarked,
  className,
  refreshOnToggle = false,
  onToggle,
}: {
  problemId: number
  isBookmarked: boolean
  className?: string
  refreshOnToggle?: boolean
  onToggle?: (newBookmarkState: boolean) => void
}) {
  const router = useRouter()
  const [prevIsBookmarked, setPrevIsBookmarked] = useState(isBookmarked)
  const [bookmarked, setBookmarked] = useState(isBookmarked)
  const [inBetween, setInBetween] = useState(false)

  if (prevIsBookmarked !== isBookmarked) {
    setPrevIsBookmarked(isBookmarked)
    setBookmarked(isBookmarked)
  }

  const label = bookmarked
    ? inBetween
      ? "Removing Bookmark..."
      : "Remove Bookmark"
    : inBetween
      ? "Adding Bookmark..."
      : "Add Bookmark"

  async function handle() {
    if (inBetween) return
    setInBetween(true)
    try {
      const resp = await toggleBookmark(problemId)
      if (!resp) {
        toast.error("Failed to toggle bookmark", {
          description: "Unauthenticated",
        })
        setInBetween(false)
        return
      }
      const { newBookmarkState } = resp
      if (newBookmarkState) toast.success("Problem Bookmarked")
      else toast.success("Bookmark Removed")
      setBookmarked(newBookmarkState)
      setInBetween(false)
      onToggle?.(newBookmarkState)
      if (refreshOnToggle) {
        router.refresh()
      }
    } catch {
      toast.error("Failed to toggle bookmark")
      setInBetween(false)
    }
  }

  return (
    <EasyTooltip tip={label}>
      <button
        type="button"
        disabled={inBetween}
        aria-label={label}
        aria-pressed={bookmarked}
        className="group relative inline-flex h-fit w-fit cursor-pointer items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-wait"
        onClick={handle}
      >
        <PiBookmarkSimple className={cn("text-3xl", className)} />
        <PiBookmarkSimpleDuotone
          className={cn(
            "absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-3xl transition-opacity",
            {
              "opacity-0": !bookmarked,
              "opacity-25": inBetween && bookmarked,
              "opacity-75": inBetween && !bookmarked,
              "opacity-100": bookmarked,
            },
            className,
          )}
        />
      </button>
    </EasyTooltip>
  )
}
