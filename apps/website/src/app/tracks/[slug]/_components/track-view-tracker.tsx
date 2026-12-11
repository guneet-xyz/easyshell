"use client"

import { useEffect } from "react"

import { trackEvent } from "@/lib/client/telemetry"

export function TrackViewTracker({ trackSlug }: { trackSlug: string }) {
  useEffect(() => {
    trackEvent("track.view", {
      properties: { trackSlug },
    })
  }, [trackSlug])

  return null
}
