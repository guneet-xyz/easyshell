import { telemetryEvents } from "@easyshell/db/schema"

import { db } from "@/db"
import {
  MAX_TELEMETRY_PROBLEM_SLUG_LENGTH,
  MAX_TELEMETRY_ROUTE_LENGTH,
  sanitizeTelemetryProperties,
  type TelemetryEventName,
} from "@/lib/telemetry"

/**
 * Best-effort server-side telemetry recorder. Never throws so business flows
 * (bug reports, exams, submissions) cannot fail due to telemetry writes.
 */
export async function recordServerTelemetryEvent({
  userId,
  eventName,
  route,
  problemSlug,
  properties,
}: {
  userId?: string | null
  eventName: TelemetryEventName
  route: string
  problemSlug?: string | null
  properties?: Record<string, unknown> | null
}): Promise<void> {
  try {
    const cleanRoute = (route.startsWith("/") ? route : `/${route}`).slice(
      0,
      MAX_TELEMETRY_ROUTE_LENGTH,
    )
    const cleanProblemSlug =
      problemSlug && problemSlug.trim().length > 0
        ? problemSlug.trim().slice(0, MAX_TELEMETRY_PROBLEM_SLUG_LENGTH)
        : null

    await db.insert(telemetryEvents).values({
      userId: userId ?? null,
      eventName,
      route: cleanRoute,
      problemSlug: cleanProblemSlug,
      properties: sanitizeTelemetryProperties(properties),
    })
  } catch {
    // Non-fatal: telemetry failures must never break user flows.
  }
}
