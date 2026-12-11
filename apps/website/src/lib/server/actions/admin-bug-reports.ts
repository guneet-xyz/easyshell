"use server"

import { count, desc, eq, sql } from "drizzle-orm"
import { revalidatePath } from "next/cache"

import {
  bugReports,
  users,
  type BugReportBreadcrumbRecord,
  type BugReportMetadataRecord,
} from "@easyshell/db/schema"

import { db } from "@/db"
import {
  updateBugReportStatusSchema,
  type BugReportCategory,
  type BugReportStatus,
} from "@/lib/bug-reports"
import { requireAdmin } from "@/lib/server/admin"

export interface AdminBugReportListItem {
  id: number
  userId: string | null
  reporterUsername: string | null
  reporterEmail: string | null
  reporterIsAnonymous: boolean
  category: BugReportCategory
  description: string
  pageUrl: string
  problemSlug: string | null
  terminalSessionId: number | null
  status: BugReportStatus
  breadcrumbCount: number
  hasReplay: boolean
  replayBytes: number
  createdAt: string
  updatedAt: string
}

export interface AdminBugReportDetail extends AdminBugReportListItem {
  metadata: BugReportMetadataRecord | null
  breadcrumbs: BugReportBreadcrumbRecord[]
  replayEvents: string | null
}

export interface AdminBugReportListResponse {
  reports: AdminBugReportListItem[]
  counts: {
    all: number
    open: number
    triaged: number
    resolved: number
  }
}

export async function listBugReports(options?: {
  status?: BugReportStatus | "all"
  limit?: number
}): Promise<AdminBugReportListResponse> {
  await requireAdmin("/admin/bug-reports")

  const statusFilter = options?.status ?? "all"
  const limit = Math.min(200, Math.max(1, options?.limit ?? 100))

  const [countRows, rows] = await Promise.all([
    db
      .select({
        status: bugReports.status,
        total: count(),
      })
      .from(bugReports)
      .groupBy(bugReports.status),
    db
      .select({
        id: bugReports.id,
        userId: bugReports.userId,
        reporterUsername: users.username,
        reporterEmail: users.email,
        reporterIsAnonymous: users.isAnonymous,
        category: bugReports.category,
        description: bugReports.description,
        pageUrl: bugReports.pageUrl,
        problemSlug: bugReports.problemSlug,
        terminalSessionId: bugReports.terminalSessionId,
        status: bugReports.status,
        breadcrumbCount: sql<number>`COALESCE(jsonb_array_length(${bugReports.breadcrumbs}), 0)`,
        replayBytes: sql<number>`COALESCE(octet_length(${bugReports.replayEvents}), 0)`,
        createdAt: bugReports.createdAt,
        updatedAt: bugReports.updatedAt,
      })
      .from(bugReports)
      .leftJoin(users, eq(bugReports.userId, users.id))
      .where(
        statusFilter !== "all"
          ? eq(bugReports.status, statusFilter)
          : undefined,
      )
      .orderBy(desc(bugReports.createdAt))
      .limit(limit),
  ])

  const counts = {
    all: 0,
    open: 0,
    triaged: 0,
    resolved: 0,
  }
  for (const row of countRows) {
    const n = Number(row.total ?? 0)
    counts[row.status] = n
    counts.all += n
  }

  return {
    counts,
    reports: rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      reporterUsername: row.reporterUsername ?? null,
      reporterEmail: row.reporterEmail ?? null,
      reporterIsAnonymous: Boolean(row.reporterIsAnonymous),
      category: row.category,
      description: row.description,
      pageUrl: row.pageUrl,
      problemSlug: row.problemSlug ?? null,
      terminalSessionId: row.terminalSessionId ?? null,
      status: row.status,
      breadcrumbCount: Number(row.breadcrumbCount ?? 0),
      hasReplay: Number(row.replayBytes ?? 0) > 0,
      replayBytes: Number(row.replayBytes ?? 0),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
  }
}

export async function getBugReportDetail(
  id: number,
): Promise<AdminBugReportDetail | null> {
  await requireAdmin("/admin/bug-reports")

  if (!Number.isInteger(id) || id <= 0) {
    return null
  }

  const row = (
    await db
      .select({
        id: bugReports.id,
        userId: bugReports.userId,
        reporterUsername: users.username,
        reporterEmail: users.email,
        reporterIsAnonymous: users.isAnonymous,
        category: bugReports.category,
        description: bugReports.description,
        pageUrl: bugReports.pageUrl,
        problemSlug: bugReports.problemSlug,
        terminalSessionId: bugReports.terminalSessionId,
        status: bugReports.status,
        metadata: bugReports.metadata,
        breadcrumbs: bugReports.breadcrumbs,
        replayEvents: bugReports.replayEvents,
        createdAt: bugReports.createdAt,
        updatedAt: bugReports.updatedAt,
      })
      .from(bugReports)
      .leftJoin(users, eq(bugReports.userId, users.id))
      .where(eq(bugReports.id, id))
      .limit(1)
  )[0]

  if (!row) return null

  const breadcrumbs = Array.isArray(row.breadcrumbs) ? row.breadcrumbs : []
  const replayBytes = row.replayEvents
    ? Buffer.byteLength(row.replayEvents, "utf8")
    : 0

  return {
    id: row.id,
    userId: row.userId,
    reporterUsername: row.reporterUsername ?? null,
    reporterEmail: row.reporterEmail ?? null,
    reporterIsAnonymous: Boolean(row.reporterIsAnonymous),
    category: row.category,
    description: row.description,
    pageUrl: row.pageUrl,
    problemSlug: row.problemSlug ?? null,
    terminalSessionId: row.terminalSessionId ?? null,
    status: row.status,
    metadata: row.metadata ?? null,
    breadcrumbs,
    breadcrumbCount: breadcrumbs.length,
    hasReplay: replayBytes > 0,
    replayBytes,
    replayEvents: row.replayEvents ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function updateBugReportStatus(input: {
  id: number
  status: BugReportStatus
}): Promise<
  | { ok: true; id: number; status: BugReportStatus; updatedAt: string }
  | { ok: false; error: string }
> {
  await requireAdmin("/admin/bug-reports")

  const parsed = updateBugReportStatusSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: "Invalid bug report status update." }
  }

  const updated = (
    await db
      .update(bugReports)
      .set({
        status: parsed.data.status,
        updatedAt: new Date(),
      })
      .where(eq(bugReports.id, parsed.data.id))
      .returning({
        id: bugReports.id,
        status: bugReports.status,
        updatedAt: bugReports.updatedAt,
      })
  )[0]

  if (!updated) {
    return { ok: false, error: "Bug report not found." }
  }

  revalidatePath("/admin/bug-reports")
  return {
    ok: true,
    id: updated.id,
    status: updated.status,
    updatedAt: updated.updatedAt.toISOString(),
  }
}
