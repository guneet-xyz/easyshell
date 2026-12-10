"use server"

import { and, eq, isNull } from "drizzle-orm"

import { terminalSessions } from "@easyshell/db/schema"

import { db } from "@/db"
import { auth } from "@/lib/server/auth"
import {
  coordinatorExec,
  insertTerminalSessionLog,
} from "@/lib/server/coordinator"
import { checkTerminalCommandRateLimit } from "@/lib/server/rate-limit"

import type { getTerminalSession } from "./get-terminal-session"

const MAX_COMMAND_LENGTH = 10_000

export async function submitTerminalSessionCommand({
  sessionId,
  command,
}: {
  sessionId: number
  command: string
}): Promise<
  | {
      status: "success"
      log: Extract<
        Awaited<ReturnType<typeof getTerminalSession>>,
        { logs: unknown }
      >["logs"][0]
    }
  | ({
      status: "error"
    } & (
      | Awaited<ReturnType<typeof coordinatorExec>>
      | {
          type: "not-authenticated"
        }
      | {
          type: "rate_limited"
          message: string
          retryAfterSeconds: number
        }
    ))
> {
  const user = (await auth())?.user
  if (!user) return { status: "error", type: "not-authenticated" }
  if (typeof command !== "string" || command.length > MAX_COMMAND_LENGTH) {
    throw new Error("Command too long")
  }

  const terminalSession = await db
    .select()
    .from(terminalSessions)
    .where(
      and(
        eq(terminalSessions.id, sessionId),
        eq(terminalSessions.userId, user.id),
        isNull(terminalSessions.deletedAt),
      ),
    )
    .limit(1)
  if (!terminalSession[0]) {
    throw new Error("Session not found")
  }

  const rateLimit = await checkTerminalCommandRateLimit(user.id)
  if (!rateLimit.allowed) {
    return {
      status: "error",
      type: "rate_limited",
      message: rateLimit.message,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    }
  }

  const startedAt = new Date()
  const execResponse = await coordinatorExec({
    sessionId: terminalSession[0].id,
    command,
  })
  const finishedAt = new Date()

  if (execResponse.status === "error") {
    return execResponse
  }

  const { stdout, stderr } = execResponse

  const logId = await insertTerminalSessionLog({
    sessionId,
    stdin: command,
    stdout,
    stderr,
    startedAt,
    finishedAt,
  })

  return {
    status: "success",
    log: { id: logId, stdin: command, stdout, stderr, startedAt, finishedAt },
  }
}
