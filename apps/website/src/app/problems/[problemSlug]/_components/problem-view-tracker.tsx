"use client"

import { useEffect, useRef } from "react"

import { trackEvent } from "@/lib/client/telemetry"

/**
 * Fires `problem.view` once per visited problem slug without turning the
 * `/problems/[problemSlug]` page into a client component.
 */
export function ProblemViewTracker({ slug }: { slug: string }) {
  const trackedSlugRef = useRef<string | null>(null)

  useEffect(() => {
    if (trackedSlugRef.current === slug) return
    trackedSlugRef.current = slug
    trackEvent("problem.view", {
      route: `/problems/${slug}`,
      problemSlug: slug,
    })
  }, [slug])

  return null
}
