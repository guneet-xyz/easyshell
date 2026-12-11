import { NextResponse } from "next/server"

import { telemetryEvents } from "@easyshell/db/schema"

import { db } from "@/db"
import { env } from "@/env"
import { utf8ByteLength } from "@/lib/bug-reports"
import { auth } from "@/lib/server/auth"
import {
  AUTH_IP_ADDRESS_HEADERS,
  parseTrustedProxies,
  resolveClientIp,
  SlidingWindowRateLimiter,
  TELEMETRY_RATE_LIMIT,
} from "@/lib/server/rate-limit"
import {
  MAX_TELEMETRY_BODY_BYTES,
  telemetryPayloadSchema,
} from "@/lib/telemetry"

const telemetryRateLimiter = new SlidingWindowRateLimiter({
  max: TELEMETRY_RATE_LIMIT.max,
  windowMs: TELEMETRY_RATE_LIMIT.windowMs,
})

export async function POST(request: Request) {
  const contentLengthHeader = request.headers.get("content-length")
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10)
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_TELEMETRY_BODY_BYTES
    ) {
      return NextResponse.json(
        { error: "Telemetry payload is too large." },
        { status: 413 },
      )
    }
  }

  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return NextResponse.json(
      { error: "Failed to read request body." },
      { status: 400 },
    )
  }

  if (utf8ByteLength(rawBody) > MAX_TELEMETRY_BODY_BYTES) {
    return NextResponse.json(
      { error: "Telemetry payload is too large." },
      { status: 413 },
    )
  }

  let json: unknown
  try {
    json = JSON.parse(rawBody)
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 },
    )
  }

  const parsed = telemetryPayloadSchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid telemetry payload.",
      },
      { status: 400 },
    )
  }

  const session = await auth().catch(() => null)
  const userId = session?.user.id ?? null

  const trustedProxies = parseTrustedProxies(env.TRUSTED_PROXIES)
  const ip = resolveClientIp(request.headers, {
    ipAddressHeaders: AUTH_IP_ADDRESS_HEADERS,
    trustedProxies,
  })

  const actorKey = userId ? `user:${userId}` : `ip:${ip ?? "unknown"}`
  const rateLimit = telemetryRateLimiter.check(actorKey)
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: rateLimit.message },
      {
        status: 429,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      },
    )
  }

  const events = parsed.data
  await db.insert(telemetryEvents).values(
    events.map((event) => ({
      userId,
      eventName: event.eventName,
      route: event.route,
      problemSlug: event.problemSlug,
      properties: event.properties,
    })),
  )

  return NextResponse.json({ accepted: events.length }, { status: 202 })
}
