"use server"

import type { LiveVerifyResult } from "@easyshell/problems/schema"

import { auth } from "@/lib/server/auth"
import { coordinatorEvaluateSession } from "@/lib/server/coordinator"
import { recordUserDailySolve } from "@/lib/server/daily-activity"
import { getUtcDateString } from "@/lib/server/daily-challenge"

export type EvaluateLiveSessionResponse =
  | {
      status: "success"
      submissionId: number
      testcaseId: number
      result: LiveVerifyResult
    }
  | {
      status: "error"
      type:
        | "not_authenticated"
        | "invalid_session"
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

  const resp = await coordinatorEvaluateSession({
    sessionId,
    userId: user.id,
  })

  if (resp.status === "error") {
    return {
      status: "error",
      type: resp.type,
      message: resp.message,
    }
  }

  if (resp.result.passed) {
    try {
      await recordUserDailySolve(user.id, getUtcDateString())
    } catch {
      // Non-fatal: daily activity is also reconciled from passed submissions.
    }
  }

  return {
    status: "success",
    submissionId: resp.submission_id,
    testcaseId: resp.testcase_id,
    result: resp.result,
  }
}
