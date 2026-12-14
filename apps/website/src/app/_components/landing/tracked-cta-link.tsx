"use client"

import Link from "next/link"
import type { ComponentProps } from "react"

import { trackEvent } from "@/lib/client/telemetry"
import type { LandingCta } from "@/lib/telemetry"

interface TrackedCtaLinkProps extends ComponentProps<typeof Link> {
  cta: LandingCta
  problemSlug?: string | null
}

/**
 * Lightweight client wrapper around Next.js `<Link>` for homepage CTAs so
 * `apps/website/src/app/page.tsx` stays a Server Component while recording
 * bounded `landing.cta_click` funnel events.
 */
export function TrackedCtaLink({
  cta,
  problemSlug,
  onClick,
  ...linkProps
}: TrackedCtaLinkProps) {
  return (
    <Link
      {...linkProps}
      onClick={(event) => {
        trackEvent("landing.cta_click", {
          route: "/",
          problemSlug: problemSlug ?? null,
          properties: { cta },
        })
        onClick?.(event)
      }}
    />
  )
}
