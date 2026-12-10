"use server"

import { and, eq, isNull } from "drizzle-orm"

import { createCoordinatorClient } from "@easyshell/coordinator/client"
import { terminalSessions } from "@easyshell/db/schema"

import { db } from "@/db"
import { env } from "@/env"
import { auth } from "@/lib/server/auth"

export async function killTerminalSession({
  sessionId,
}: {
  sessionId: number
}) {
  const user = (await auth())?.user
  if (!user) return null
  if (!Number.isInteger(sessionId) || sessionId <= 0) return null

  const updated = await db
    .update(terminalSessions)
    .set({
      deletedAt: new Date(),
    })
    .where(
      and(
        eq(terminalSessions.id, sessionId),
        eq(terminalSessions.userId, user.id),
        isNull(terminalSessions.deletedAt),
      ),
    )
    .returning({ id: terminalSessions.id })

  // Kill the actual container via Coordinator (non-blocking — DB cleanup is authoritative)
  if (updated.length > 0) {
    const client = createCoordinatorClient({
      url: env.COORDINATOR_URL,
      token: env.WEBSITE_TOKEN,
    })
    await Promise.allSettled(
      updated.map((s) =>
        client.terminalSessions.kill.mutate({ terminal_session_id: s.id }),
      ),
    )
  }

  return {
    deleted: updated.length > 0,
  }
}
