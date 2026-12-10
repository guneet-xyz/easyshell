"use server"

import { and, eq, gt, isNull } from "drizzle-orm"

import { terminalSessions } from "@easyshell/db/schema"

import { db } from "@/db"
import { env } from "@/env"
import { auth } from "@/lib/server/auth"
import { coordinatorIssuePtyTicket } from "@/lib/server/coordinator"
import { buildCoordinatorPtyWsUrl } from "@/lib/server/pty-url"

export type TerminalPtyTicketResponse = {
  wsUrl: string
  expiresAt: string
}

export async function getTerminalPtyTicket({
  sessionId,
}: {
  sessionId: number
}): Promise<TerminalPtyTicketResponse | null> {
  const user = (await auth())?.user
  if (!user) return null
  if (!Number.isInteger(sessionId) || sessionId <= 0) return null

  const session = (
    await db
      .select({ id: terminalSessions.id })
      .from(terminalSessions)
      .where(
        and(
          eq(terminalSessions.id, sessionId),
          eq(terminalSessions.userId, user.id),
          isNull(terminalSessions.deletedAt),
          gt(terminalSessions.expiresAt, new Date()),
        ),
      )
      .limit(1)
  )[0]

  if (!session) return null

  const { ticket, expires_at: expiresAt } = await coordinatorIssuePtyTicket({
    sessionId,
    userId: user.id,
  })

  const wsUrl = buildCoordinatorPtyWsUrl(
    env.COORDINATOR_PUBLIC_URL ?? env.COORDINATOR_URL,
    ticket,
  )

  return { wsUrl, expiresAt }
}
