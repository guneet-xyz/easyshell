"use server"

import crypto from "node:crypto"
import { and, eq, gt, lte } from "drizzle-orm"

import { verification } from "@easyshell/db/schema"
import type { LiveVerifyResult } from "@easyshell/problems/schema"

import { db } from "@/db"
import { auth } from "@/lib/server/auth"
import { coordinatorEvaluateSession } from "@/lib/server/coordinator"
import { recordUserDailySolve } from "@/lib/server/daily-activity"
import { getUtcDateString } from "@/lib/server/daily-challenge"
import { isFirstTrySubmission } from "@/lib/server/queries"
import { checkSubmissionRateLimit } from "@/lib/server/rate-limit"
import { withUserLock } from "@/lib/server/user-limits"

const LIVE_EVALUATION_LEASE_PREFIX = "live-eval-lock:"
const LIVE_EVALUATION_LEASE_TTL_MS = 60_000

export type EvaluateLiveSessionResponse =
  | {
      status: "success"
      submissionId: number
      testcaseId: number
      result: LiveVerifyResult
      firstTry?: boolean
    }
  | {
      status: "error"
      type: "rate_limited"
      message: string
      retryAfterSeconds: number
    }
  | {
      status: "error"
      type:
        | "not_authenticated"
        | "invalid_session"
        | "evaluation_in_progress"
        | "not_found"
        | "forbidden"
        | "session_not_running"
        | "runner_unreachable"
        | "took_too_long"
        | "session_error"
        | "critical_server_error"
      message: string
    }

export async function evaluateLiveSession({
  sessionId,
}: {
  sessionId: number
}): Promise<EvaluateLiveSessionResponse> {
  const user = (await auth())?.user
  if (!user) {
    return {
      status: "error",
      type: "not_authenticated",
      message: "Sign in or launch a terminal session first.",
    }
  }

  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    return {
      status: "error",
      type: "invalid_session",
      message: "Invalid terminal session.",
    }
  }

  const isAnonymous = Boolean(user.isAnonymous)
  const leaseIdentifier = `${LIVE_EVALUATION_LEASE_PREFIX}${user.id}`
  const now = new Date()

  // Acquire a DB-backed lease inside a short (~2ms) transaction so concurrent
  // evaluations are serialized across replicas without pinning a PostgreSQL
  // pool connection across the 15-30s coordinator/runner `docker exec` call.
  const lease = await withUserLock(
    user.id,
    "live-evaluation",
    async (
      tx,
    ): Promise<
      | { status: "acquired"; leaseId: string }
      | { status: "in_progress" }
      | {
          status: "rate_limited"
          message: string
          retryAfterSeconds: number
        }
    > => {
      await tx
        .delete(verification)
        .where(
          and(
            eq(verification.identifier, leaseIdentifier),
            lte(verification.expiresAt, now),
          ),
        )

      const activeLeases = await tx
        .select({ id: verification.id })
        .from(verification)
        .where(
          and(
            eq(verification.identifier, leaseIdentifier),
            gt(verification.expiresAt, now),
          ),
        )
        .limit(1)

      if (activeLeases.length > 0) {
        return { status: "in_progress" }
      }

      const rateLimit = await checkSubmissionRateLimit(user.id, {
        executor: tx,
        isAnonymous,
      })
      if (!rateLimit.allowed) {
        return {
          status: "rate_limited",
          message: rateLimit.message,
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        }
      }

      const leaseId = crypto.randomUUID()
      await tx.insert(verification).values({
        id: leaseId,
        identifier: leaseIdentifier,
        value: leaseId,
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + LIVE_EVALUATION_LEASE_TTL_MS),
      })

      return { status: "acquired", leaseId }
    },
  )

  if (lease.status === "in_progress") {
    return {
      status: "error",
      type: "evaluation_in_progress",
      message:
        "An evaluation is already in progress. Please wait for it to finish.",
    }
  }

  if (lease.status === "rate_limited") {
    return {
      status: "error",
      type: "rate_limited",
      message: lease.message,
      retryAfterSeconds: lease.retryAfterSeconds,
    }
  }

  let resp: Awaited<ReturnType<typeof coordinatorEvaluateSession>>
  try {
    resp = await coordinatorEvaluateSession({
      sessionId,
      userId: user.id,
    })
  } finally {
    try {
      await db
        .delete(verification)
        .where(
          and(
            eq(verification.id, lease.leaseId),
            eq(verification.identifier, leaseIdentifier),
          ),
        )
    } catch {
      // Non-fatal: lease auto-expires after LIVE_EVALUATION_LEASE_TTL_MS and
      // cleanup failures must never mask the evaluation outcome.
    }
  }

  if (resp.status === "error") {
    return {
      status: "error",
      type: resp.type,
      message: resp.message,
    }
  }

  let firstTry = false
  if (resp.result.passed) {
    try {
      await recordUserDailySolve(user.id, getUtcDateString())
    } catch {
      // Non-fatal: daily activity is also reconciled from passed submissions.
    }
    try {
      firstTry = await isFirstTrySubmission(user.id, resp.submission_id)
    } catch {
      // Non-fatal: server refresh will reconcile first-try status.
    }
  }

  return {
    status: "success",
    submissionId: resp.submission_id,
    testcaseId: resp.testcase_id,
    result: resp.result,
    ...(firstTry ? { firstTry: true } : {}),
  }
}
