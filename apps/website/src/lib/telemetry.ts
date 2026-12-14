import { z } from "zod"

export const TELEMETRY_EVENT_NAMES = [
  "landing.cta_click",
  "problem.view",
  "terminal.launch",
  "terminal.reset",
  "terminal.error",
  "submission.evaluate",
  "submission.submit",
  "hint.reveal",
  "editorial.view",
  "exam.start",
  "exam.complete",
  "track.view",
  "daily.share",
  "auth.signup",
  "auth.guest_to_registered",
  "bug_report.open",
] as const

export type TelemetryEventName = (typeof TELEMETRY_EVENT_NAMES)[number]

export const SERVER_ONLY_TELEMETRY_EVENT_NAMES = [
  "auth.signup",
  "auth.guest_to_registered",
] as const

export type ServerOnlyTelemetryEventName =
  (typeof SERVER_ONLY_TELEMETRY_EVENT_NAMES)[number]

const SERVER_ONLY_EVENT_SET = new Set<string>(SERVER_ONLY_TELEMETRY_EVENT_NAMES)

export function isServerOnlyTelemetryEvent(eventName: string): boolean {
  return SERVER_ONLY_EVENT_SET.has(eventName)
}

export const LANDING_CTA_VALUES = [
  "hero_live_sandbox",
  "hero_browse",
  "hero_lfcs",
  "preview_try_lab",
  "daily_solve",
  "daily_hub",
  "exam_start",
  "lfcs_track_start",
  "bottom_live_sandbox",
  "bottom_browse",
] as const

export type LandingCta = (typeof LANDING_CTA_VALUES)[number]
export const landingCtaSchema = z.enum(LANDING_CTA_VALUES)

const LANDING_CTA_SET = new Set<string>(LANDING_CTA_VALUES)

export function isValidLandingCta(value: unknown): value is LandingCta {
  return typeof value === "string" && LANDING_CTA_SET.has(value)
}

export const MAX_TELEMETRY_BATCH_SIZE = 20
export const MAX_TELEMETRY_PROPERTIES_BYTES = 2048 // 2 KiB
export const MAX_TELEMETRY_PROPERTIES_KEYS = 20
export const MAX_TELEMETRY_ROUTE_LENGTH = 255
export const MAX_TELEMETRY_PROBLEM_SLUG_LENGTH = 255
export const MAX_TELEMETRY_BODY_BYTES = 64 * 1024 // 64 KiB

export type TelemetryPropertyValue = string | number | boolean | null
export type TelemetryProperties = Record<string, TelemetryPropertyValue>

const textEncoder = new TextEncoder()

export function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

export const telemetryEventNameSchema = z.enum(TELEMETRY_EVENT_NAMES)

const telemetryPropertyValueSchema = z.union([
  z.string().max(256),
  z.number().finite(),
  z.boolean(),
  z.null(),
])

export function sanitizeTelemetryProperties(
  raw: unknown,
): TelemetryProperties | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }

  const sanitized: TelemetryProperties = {}
  let keyCount = 0

  for (const [rawKey, rawVal] of Object.entries(raw)) {
    if (keyCount >= MAX_TELEMETRY_PROPERTIES_KEYS) break
    const key = rawKey.trim().slice(0, 64)
    if (!key) continue

    let value: TelemetryPropertyValue | undefined
    if (rawVal === null) {
      value = null
    } else if (typeof rawVal === "boolean") {
      value = rawVal
    } else if (typeof rawVal === "number") {
      if (!Number.isFinite(rawVal)) continue
      value = rawVal
    } else if (typeof rawVal === "string") {
      value = rawVal.slice(0, 256)
    } else {
      // Skip nested objects/arrays/functions to keep properties strictly flat.
      continue
    }

    const candidate: TelemetryProperties = { ...sanitized, [key]: value }
    if (
      utf8ByteLength(JSON.stringify(candidate)) > MAX_TELEMETRY_PROPERTIES_BYTES
    ) {
      break
    }

    sanitized[key] = value
    keyCount += 1
  }

  return keyCount > 0 ? sanitized : null
}

export const telemetryPropertiesSchema = z
  .record(z.string().min(1).max(64), telemetryPropertyValueSchema)
  .refine((obj) => Object.keys(obj).length <= MAX_TELEMETRY_PROPERTIES_KEYS, {
    message: `Telemetry properties may have at most ${MAX_TELEMETRY_PROPERTIES_KEYS} keys.`,
  })
  .refine(
    (obj) =>
      utf8ByteLength(JSON.stringify(obj)) <= MAX_TELEMETRY_PROPERTIES_BYTES,
    {
      message: `Telemetry properties must be at most ${MAX_TELEMETRY_PROPERTIES_BYTES} bytes.`,
    },
  )

export const telemetryEventInputSchema = z
  .object({
    eventName: telemetryEventNameSchema,
    route: z
      .string()
      .trim()
      .min(1)
      .max(MAX_TELEMETRY_ROUTE_LENGTH)
      .transform((r) => (r.startsWith("/") ? r : `/${r}`)),
    problemSlug: z
      .string()
      .trim()
      .max(MAX_TELEMETRY_PROBLEM_SLUG_LENGTH)
      .nullish()
      .transform((val) => (val && val.length > 0 ? val : null)),
    properties: z
      .record(z.string(), z.unknown())
      .nullish()
      .transform((raw) => sanitizeTelemetryProperties(raw)),
  })
  .superRefine((event, ctx) => {
    if (
      event.eventName === "landing.cta_click" &&
      event.properties &&
      "cta" in event.properties &&
      !isValidLandingCta(event.properties.cta)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["properties", "cta"],
        message: "Invalid landing CTA identifier.",
      })
    }
  })

export type TelemetryEventInput = z.infer<typeof telemetryEventInputSchema>

export const telemetryPayloadSchema = z.union([
  telemetryEventInputSchema.transform((event) => [event]),
  z
    .object({
      events: z
        .array(telemetryEventInputSchema)
        .min(1, "At least one telemetry event is required.")
        .max(
          MAX_TELEMETRY_BATCH_SIZE,
          `At most ${MAX_TELEMETRY_BATCH_SIZE} events may be sent in a single batch.`,
        ),
    })
    .transform((batch) => batch.events),
])
