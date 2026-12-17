"use server"

import { headers } from "next/headers"

import { env } from "@/env"
import { auth } from "@/lib/server/auth"
import { getTerminalSession as _getTerminalSession } from "@/lib/server/coordinator"
import { isPublicTestcase } from "@/lib/server/problems"
import {
  AUTH_IP_ADDRESS_HEADERS,
  checkAndRecordAnonymousSessionIpRateLimit,
  checkSessionCreationRateLimit,
  parseTrustedProxies,
  releaseAnonymousSessionIpRateLimitAudit,
  resolveClientIp,
} from "@/lib/server/rate-limit"
import { classifyTerminalSessionError } from "@/lib/terminal-capacity"

export async function getTerminalSession({
  problemId,
  testcaseId,
}: {
  problemId: number
  testcaseId: number
}) {
  const user = (await auth())?.user
  if (!user) return null
  if (!(await isPublicTestcase(problemId, testcaseId))) return null

  const isAnonymous = Boolean(user.isAnonymous)
  const rateLimit = await checkSessionCreationRateLimit(user.id, {
    isAnonymous,
  })
  if (!rateLimit.allowed) {
    return {
      error: "rate_limited" as const,
      message: rateLimit.message,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    }
  }

  let ipRateLimitAuditId: string | undefined
  if (isAnonymous) {
    const clientIp = resolveClientIp(await headers(), {
      ipAddressHeaders: AUTH_IP_ADDRESS_HEADERS,
      trustedProxies: parseTrustedProxies(env.TRUSTED_PROXIES),
    })
    const ipRateLimit =
      await checkAndRecordAnonymousSessionIpRateLimit(clientIp)
    if (!ipRateLimit.allowed) {
      return {
        error: "rate_limited" as const,
        message: ipRateLimit.message,
        retryAfterSeconds: ipRateLimit.retryAfterSeconds,
      }
    }
    ipRateLimitAuditId = ipRateLimit.auditId
  }

  try {
    const session = await _getTerminalSession({
      userId: user.id,
      problemId,
      testcaseId,
      isAnonymous,
    })
    return session
  } catch (err) {
    const classifiedError = classifyTerminalSessionError(err)
    if (classifiedError) {
      if (ipRateLimitAuditId) {
        try {
          await releaseAnonymousSessionIpRateLimitAudit(ipRateLimitAuditId)
        } catch {
          // Best-effort rollback: never mask the classified error response.
        }
      }
      return classifiedError
    }
    throw err
  }
}
