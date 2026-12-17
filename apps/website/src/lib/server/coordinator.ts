// ================================================================
// Internal Functions to interact with the coordinator
// ================================================================
import crypto from "node:crypto"
import { and, asc, count, eq, gt, isNull } from "drizzle-orm"

import { createCoordinatorClient } from "@easyshell/coordinator/client"
import { terminalSessionLogs, terminalSessions } from "@easyshell/db/schema"
import { problemImageName } from "@easyshell/problems/image"
import type {
  ProblemResourceLimits,
  ProblemRuntime,
} from "@easyshell/problems/schema"

import { db } from "@/db"
import { env } from "@/env"
import { getProblemSlugFromId } from "@/lib/server/problems"
import {
  getMaxActiveSessions,
  getTerminalSessionTtlMs,
  TERMINAL_SESSION_TTL_MS,
  withUserLock,
} from "@/lib/server/user-limits"
import {
  isNoMatchingRuntimeError,
  isTerminalCapacityError,
} from "@/lib/terminal-capacity"

const _cClient = createCoordinatorClient({
  url: env.COORDINATOR_URL,
  token: env.WEBSITE_TOKEN,
  correlationId: crypto.randomUUID(),
})

// ─── Coordinator proxy helpers ───────────────────────────────────────────────

export type CoordinatorExecResult =
  | {
      status: "success"
      stdout: string
      stderr: string
    }
  | {
      status: "error"
      type:
        | "took_too_long"
        | "session_not_running"
        | "session_error"
        | "critical_server_error"
        | "runner_unreachable"
      message: string
    }

export async function coordinatorCreate(args: {
  terminal_session_id: number
  image: string
  problem_id?: number
  runtime?: ProblemRuntime
  resource_limits?: ProblemResourceLimits
}): Promise<void> {
  await _cClient.terminalSessions.create.mutate(args)
}

export async function coordinatorExec({
  sessionId,
  command,
}: {
  sessionId: number
  command: string
}): Promise<CoordinatorExecResult> {
  return _cClient.terminalSessions.exec.mutate({
    terminal_session_id: sessionId,
    command,
  })
}

export async function coordinatorIsRunning(
  sessionId: number,
): Promise<boolean> {
  const result = await _cClient.terminalSessions.isAlive.query({
    terminal_session_id: sessionId,
  })
  return result.is_running
}

export async function coordinatorKill(sessionId: number): Promise<void> {
  await _cClient.terminalSessions.kill.mutate({
    terminal_session_id: sessionId,
  })
}

export async function coordinatorIssuePtyTicket({
  sessionId,
  userId,
}: {
  sessionId: number
  userId: string
}): Promise<{ ticket: string; expires_at: string }> {
  return _cClient.terminalSessions.issuePtyTicket.mutate({
    terminal_session_id: sessionId,
    user_id: userId,
  })
}

export async function coordinatorEvaluateSession({
  sessionId,
  userId,
}: {
  sessionId: number
  userId: string
}) {
  return _cClient.terminalSessions.evaluate.mutate({
    terminal_session_id: sessionId,
    user_id: userId,
  })
}

// ─── Terminal session management ─────────────────────────────────────────────

export async function runTerminalSession({
  problemId,
  testcaseId,
  sessionId,
}: {
  problemId: string
  testcaseId: string
  sessionId: number
}) {
  const numericProblemId = parseInt(problemId, 10)
  const problemSlug = await getProblemSlugFromId(numericProblemId)
  if (!problemSlug) throw new Error("Problem not found")

  await coordinatorCreate({
    terminal_session_id: sessionId,
    image: problemImageName(problemSlug, testcaseId),
    problem_id: numericProblemId,
  })
}

export async function getTerminalSession({
  userId,
  problemId,
  testcaseId,
  isAnonymous = false,
}: {
  userId: string
  problemId: number
  testcaseId: number
  isAnonymous?: boolean
}) {
  let session = await getActiveTerminalSession({
    userId,
    problemId,
    testcaseId,
  })
  if (!session) {
    const maxActiveSessions = getMaxActiveSessions(isAnonymous)
    const ttlMs = getTerminalSessionTtlMs(isAnonymous)
    // Count and insert under a per-user lock so parallel requests cannot
    // exceed the cap or start two sessions for the same testcase.
    const created = await withUserLock(userId, "sessions", async (tx) => {
      if (
        await hasLiveTerminalSessionRow({ userId, problemId, testcaseId }, tx)
      )
        return "exists" as const
      if ((await countActiveTerminalSessions(userId, tx)) >= maxActiveSessions)
        return null
      return insertTerminalSession({ userId, problemId, testcaseId, ttlMs }, tx)
    })
    if (created === null) return null
    if (created !== "exists") {
      await startTerminalSession({ problemId, testcaseId, sessionId: created })
    }
    session = await getActiveTerminalSession({ userId, problemId, testcaseId })
  }

  if (!session) throw new Error("Failed to create terminal session")

  const logs = await getTerminalSessionLogs(session.id)

  return {
    id: session.id,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    deletedAt: session.deletedAt,
    logs: logs,
  }
}

/**
 * How long a session may take to start (the runner allows 120s, including
 * pulling the image). A younger session that is not running yet is starting,
 * not dead.
 */
const SESSION_START_GRACE_MS = 150_000

async function hasLiveTerminalSessionRow(
  {
    userId,
    problemId,
    testcaseId,
  }: { userId: string; problemId: number; testcaseId: number },
  tx: Pick<typeof db, "select"> = db,
) {
  const rows = await tx
    .select({ id: terminalSessions.id })
    .from(terminalSessions)
    .where(
      and(
        eq(terminalSessions.userId, userId),
        eq(terminalSessions.problemId, problemId),
        eq(terminalSessions.testcaseId, testcaseId),
        isNull(terminalSessions.deletedAt),
        gt(terminalSessions.expiresAt, new Date()),
      ),
    )
    .limit(1)
  return rows.length > 0
}

async function countActiveTerminalSessions(
  userId: string,
  tx: Pick<typeof db, "select"> = db,
) {
  return (
    await tx
      .select({ active: count() })
      .from(terminalSessions)
      .where(
        and(
          eq(terminalSessions.userId, userId),
          isNull(terminalSessions.deletedAt),
          gt(terminalSessions.expiresAt, new Date()),
        ),
      )
  )[0]!.active
}

/** Starts the container for an inserted session; releases the row on failure. */
export async function startTerminalSession({
  problemId,
  testcaseId,
  sessionId,
}: {
  problemId: number
  testcaseId: number
  sessionId: number
}) {
  try {
    await runTerminalSession({
      problemId: problemId.toString(),
      testcaseId: testcaseId.toString(),
      sessionId,
    })
    // A kill that arrived while the container was starting found nothing to
    // kill on the coordinator yet; finish it now so no container is orphaned.
    const row = (
      await db
        .select({ deletedAt: terminalSessions.deletedAt })
        .from(terminalSessions)
        .where(eq(terminalSessions.id, sessionId))
        .limit(1)
    )[0]
    if (row?.deletedAt) await coordinatorKill(sessionId)
  } catch (err) {
    if (isTerminalCapacityError(err) || isNoMatchingRuntimeError(err)) {
      // Remove the never-started session row so retries while runners are at
      // capacity or a runtime runner is offline do not consume the user's
      // rolling creation rate limit.
      await db
        .delete(terminalSessions)
        .where(eq(terminalSessions.id, sessionId))
    } else {
      // Otherwise the dead row would count toward the cap until it expires.
      await db
        .update(terminalSessions)
        .set({ deletedAt: new Date() })
        .where(eq(terminalSessions.id, sessionId))
    }
    throw err
  }
}

export async function getActiveTerminalSession({
  userId,
  problemId,
  testcaseId,
}: {
  userId: string
  problemId: number
  testcaseId: number
}) {
  const session = await db
    .select()
    .from(terminalSessions)
    .where(
      and(
        eq(terminalSessions.userId, userId),
        eq(terminalSessions.problemId, problemId),
        eq(terminalSessions.testcaseId, testcaseId),
        isNull(terminalSessions.deletedAt),
        // Expired rows are gone (the watchdog releases them).
        gt(terminalSessions.expiresAt, new Date()),
      ),
    )
    .limit(1)

  if (!session[0]) return null

  const isRunning = await coordinatorIsRunning(session[0].id)

  if (isRunning) return session[0]
  // Another request may still be starting it.
  if (Date.now() - session[0].createdAt.getTime() < SESSION_START_GRACE_MS)
    return session[0]

  await db
    .update(terminalSessions)
    .set({ deletedAt: new Date() })
    .where(eq(terminalSessions.id, session[0].id))
  // Make sure nothing is left running for the released row.
  await coordinatorKill(session[0].id).catch(() => undefined)

  return null
}

export async function getTerminalSessionLogs(sessionId: number) {
  return db
    .select({
      id: terminalSessionLogs.id,
      stdin: terminalSessionLogs.stdin,
      stdout: terminalSessionLogs.stdout,
      stderr: terminalSessionLogs.stderr,
      startedAt: terminalSessionLogs.startedAt,
      finishedAt: terminalSessionLogs.finishedAt,
    })
    .from(terminalSessionLogs)
    .where(eq(terminalSessionLogs.sessionId, sessionId))
    .orderBy(asc(terminalSessionLogs.id))
}

export async function insertTerminalSession(
  {
    problemId,
    userId,
    testcaseId,
    ttlMs = TERMINAL_SESSION_TTL_MS,
  }: {
    userId: string
    problemId: number
    testcaseId: number
    ttlMs?: number
  },
  tx: Pick<typeof db, "insert"> = db,
) {
  const inserted = await tx
    .insert(terminalSessions)
    .values({
      userId: userId,
      problemId: problemId,
      testcaseId: testcaseId,
      expiresAt: new Date(Date.now() + ttlMs),
    })
    .returning({ id: terminalSessions.id })
  if (!inserted[0]) {
    throw new Error("Failed to insert terminal session")
  }
  return inserted[0].id
}

const MAX_STORED_OUTPUT = 64 * 1024

export async function insertTerminalSessionLog({
  sessionId,
  stdin,
  stdout,
  stderr,
  startedAt,
  finishedAt,
}: {
  sessionId: number
  stdin: string
  stdout: string
  stderr: string
  startedAt: Date
  finishedAt: Date
}) {
  const log = await db
    .insert(terminalSessionLogs)
    .values({
      sessionId: sessionId,
      stdin: stdin,
      stdout: stdout.slice(0, MAX_STORED_OUTPUT),
      stderr: stderr.slice(0, MAX_STORED_OUTPUT),
      startedAt: startedAt,
      finishedAt: finishedAt,
    })
    .returning({ id: terminalSessionLogs.id })
  if (!log[0]) {
    throw new Error("Failed to insert terminal session log")
  }
  return log[0].id
}
