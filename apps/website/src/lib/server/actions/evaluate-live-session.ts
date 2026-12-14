"use server"

import type { LiveVerifyResult } from "@easyshell/problems/schema"

import { auth } from "@/lib/server/auth"
import { coordinatorEvaluateSession } from "@/lib/server/coordinator"
import { recordUserDailySolve } from "@/lib/server/daily-activity"
import { getUtcDateString } from "@/lib/server/daily-challenge"
import { checkSubmissionRateLimit } from "@/lib/server/rate-limit"
import { tryWithUserLock } from "@/lib/server/user-limits"

export type EvaluateLiveSessionResponse =
  | {
      status: "success"
      submissionId: number
      testcaseId: number
      result: LiveVerifyResult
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

  // Serialize live evaluations per user via a non-blocking advisory lock so
  // rapid clicks or scripted floods cannot spawn parallel `docker exec` runs
  // or race `checkSubmissionRateLimit`.
  const locked = await tryWithUserLock(
    user.id,
    "live-evaluation",
    async (tx): Promise<EvaluateLiveSessionResponse> => {
      const rateLimit = await checkSubmissionRateLimit(user.id, {
        executor: tx,
        isAnonymous,
      })
      if (!rateLimit.allowed) {
        return {
          status: "error",
          type: "rate_limited",
          message: rateLimit.message,
          retryAfterSeconds: rateLimit.retryAfterSeconds,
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

      return {
        status: "success",
        submissionId: resp.submission_id,
        testcaseId: resp.testcase_id,
        result: resp.result,
      }
    },
  )

  if (!locked.acquired) {
    return {
      status: "error",
      type: "evaluation_in_progress",
      message:
        "An evaluation is already in progress. Please wait for it to finish.",
    }
  }

  const response = locked.value

  if (response.status === "success" && response.result.passed) {
    try {
      await recordUserDailySolve(user.id, getUtcDateString())
    } catch {
      // Non-fatal: daily activity is also reconciled from passed submissions.
    }
  }

  return response
}
