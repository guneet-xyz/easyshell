import { NextResponse } from "next/server"

import {
  bugReports,
  type BugReportBreadcrumbRecord,
  type BugReportMetadataRecord,
} from "@easyshell/db/schema"

import { db } from "@/db"
import { env } from "@/env"
import {
  createBugReportSchema,
  MAX_BUG_REPORT_BODY_BYTES,
  utf8ByteLength,
} from "@/lib/bug-reports"
import { auth } from "@/lib/server/auth"
import {
  AUTH_IP_ADDRESS_HEADERS,
  checkAndRecordBugReportRateLimit,
  parseTrustedProxies,
  resolveClientIp,
} from "@/lib/server/rate-limit"
import { recordServerTelemetryEvent } from "@/lib/server/telemetry"

function extractRouteFromUrl(pageUrl: string): string {
  try {
    const parsed = new URL(pageUrl, "https://easyshell.local")
    return parsed.pathname || "/"
  } catch {
    return pageUrl.startsWith("/") ? pageUrl.slice(0, 255) : "/"
  }
}

export async function POST(request: Request) {
  const contentLengthHeader = request.headers.get("content-length")
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10)
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_BUG_REPORT_BODY_BYTES
    ) {
      return NextResponse.json(
        { error: "Bug report payload is too large." },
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

  if (utf8ByteLength(rawBody) > MAX_BUG_REPORT_BODY_BYTES) {
    return NextResponse.json(
      { error: "Bug report payload is too large." },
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

  const parsed = createBugReportSchema.safeParse(json)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    return NextResponse.json(
      {
        error: firstIssue?.message ?? "Invalid bug report payload.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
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

  const rateLimit = await checkAndRecordBugReportRateLimit({ userId, ip })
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

  const data = parsed.data
  const userAgentHeader = request.headers.get("user-agent")
  const metadata: BugReportMetadataRecord = {
    ...(data.metadata ?? {}),
    ...(userAgentHeader && !data.metadata?.userAgent
      ? { userAgent: userAgentHeader.slice(0, 512) }
      : {}),
  }

  const breadcrumbs: BugReportBreadcrumbRecord[] | null =
    data.breadcrumbs && data.breadcrumbs.length > 0 ? data.breadcrumbs : null

  const inserted = (
    await db
      .insert(bugReports)
      .values({
        userId,
        category: data.category,
        description: data.description,
        pageUrl: data.pageUrl,
        problemSlug: data.problemSlug,
        terminalSessionId: data.terminalSessionId,
        status: "open",
        metadata: Object.keys(metadata).length > 0 ? metadata : null,
        breadcrumbs,
        replayEvents: data.replayEvents,
      })
      .returning({ id: bugReports.id })
  )[0]

  if (!inserted) {
    return NextResponse.json(
      { error: "Failed to save bug report." },
      { status: 500 },
    )
  }

  await recordServerTelemetryEvent({
    userId,
    eventName: "bug_report.submit",
    route: extractRouteFromUrl(data.pageUrl),
    problemSlug: data.problemSlug,
    properties: {
      category: data.category,
      hasReplay: Boolean(data.replayEvents),
      breadcrumbCount: breadcrumbs?.length ?? 0,
    },
  })

  return NextResponse.json({ id: inserted.id }, { status: 201 })
}
