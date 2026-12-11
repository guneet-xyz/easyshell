"use client"

import { getOrCreateCorrelationId } from "@/lib/client/diagnostics"
import type { TelemetryEventName, TelemetryProperties } from "@/lib/telemetry"

export function trackEvent(
  eventName: TelemetryEventName,
  options?: {
    route?: string
    problemSlug?: string | null
    properties?: TelemetryProperties
  },
): void {
  if (typeof window === "undefined") return

  try {
    const route = options?.route ?? window.location.pathname ?? "/"
    const correlationId =
      typeof options?.properties?.correlationId === "string" &&
      options.properties.correlationId.length > 0
        ? options.properties.correlationId
        : getOrCreateCorrelationId()

    const properties: TelemetryProperties = {
      ...options?.properties,
      correlationId,
    }

    const payload = JSON.stringify({
      eventName,
      route: route.slice(0, 255),
      ...(options?.problemSlug ? { problemSlug: options.problemSlug } : {}),
      properties,
    })

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function"
    ) {
      const blob = new Blob([payload], { type: "application/json" })
      const queued = navigator.sendBeacon("/api/telemetry", blob)
      if (queued) return
    }

    void fetch("/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // Non-fatal: telemetry must never interrupt user flows.
    })
  } catch {
    // Non-fatal: telemetry must never throw.
  }
}
