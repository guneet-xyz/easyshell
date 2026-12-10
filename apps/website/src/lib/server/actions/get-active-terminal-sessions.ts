"use server"

import { and, desc, eq, gt, isNull } from "drizzle-orm"

import { terminalSessions } from "@easyshell/db/schema"

import { db } from "@/db"
import { auth } from "@/lib/server/auth"
import {
  getProblemSlugFromId,
  getPublicProblemInfo,
} from "@/lib/server/problems"

export type ActiveTerminalSessionSummary = {
  id: number
  problemId: number
  problemSlug: string
  problemTitle: string
  testcaseId: number
  createdAt: Date
  expiresAt: Date
}

export async function getActiveTerminalSessions(): Promise<
  ActiveTerminalSessionSummary[] | null
> {
  const user = (await auth())?.user
  if (!user) return null

  const rows = await db
    .select({
      id: terminalSessions.id,
      problemId: terminalSessions.problemId,
      testcaseId: terminalSessions.testcaseId,
      createdAt: terminalSessions.createdAt,
      expiresAt: terminalSessions.expiresAt,
    })
    .from(terminalSessions)
    .where(
      and(
        eq(terminalSessions.userId, user.id),
        isNull(terminalSessions.deletedAt),
        gt(terminalSessions.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(terminalSessions.createdAt))

  return Promise.all(
    rows.map(async (row) => {
      let problemSlug = `problem-${row.problemId}`
      let problemTitle = `Problem #${row.problemId}`
      try {
        problemSlug = await getProblemSlugFromId(row.problemId)
        const info = await getPublicProblemInfo(problemSlug)
        problemTitle = info.title
      } catch {
        // Fall back to IDs if the problem is no longer in the catalog.
      }
      return {
        id: row.id,
        problemId: row.problemId,
        problemSlug,
        problemTitle,
        testcaseId: row.testcaseId,
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
      }
    }),
  )
}
