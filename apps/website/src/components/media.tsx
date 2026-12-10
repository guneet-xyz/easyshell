"use client"

import { useSyncExternalStore } from "react"

import { cn } from "@/lib/utils"

const MD_MEDIA_QUERY = "(min-width: 768px)"

function subscribeMediaQuery(callback: () => void) {
  const mediaQuery = window.matchMedia(MD_MEDIA_QUERY)
  mediaQuery.addEventListener("change", callback)
  return () => {
    mediaQuery.removeEventListener("change", callback)
  }
}

function getMediaQuerySnapshot() {
  return window.matchMedia(MD_MEDIA_QUERY).matches
}

function getMediaQueryServerSnapshot() {
  return null
}

/**
 * Returns `true` on viewports matching Tailwind's `md` breakpoint (>= 768px),
 * `false` below it, and `null` during SSR / initial hydration so callers can
 * mount a single responsive layout without hydration mismatches.
 */
export function useIsDesktop(): boolean | null {
  return useSyncExternalStore(
    subscribeMediaQuery,
    getMediaQuerySnapshot,
    getMediaQueryServerSnapshot,
  )
}

export function DesktopContainer({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("hidden h-full w-full md:block", className)}>
      {children}
    </div>
  )
}

export function MobileContainer({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("block h-full w-full md:hidden", className)}>
      {children}
    </div>
  )
}
