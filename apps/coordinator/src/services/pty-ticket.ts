import crypto from "node:crypto"

import { env } from "../env"

export const DEFAULT_CLIENT_PTY_TICKET_TTL_MS = 60_000
export const DEFAULT_RUNNER_PTY_TOKEN_TTL_MS = 60_000

export type ClientPtyTicketPayload = {
  sessionId: number
  userId: string
  runnerId: string
  containerName: string
  exp: number
}

export type VerifyClientPtyTicketResult =
  | { valid: true; payload: ClientPtyTicketPayload }
  | { valid: false; reason: string }

function getClientTicketSigningKey(): Buffer {
  const material = env.COORDINATOR_SECRET_KEY ?? env.WEBSITE_TOKEN
  return crypto
    .createHmac("sha256", material)
    .update("easyshell-client-pty-ticket-key-v1")
    .digest()
}

function computeClientTicketSignature(payloadB64: string): Buffer {
  return crypto
    .createHmac("sha256", getClientTicketSigningKey())
    .update("easyshell-client-pty-v1:")
    .update(payloadB64)
    .digest()
}

export function signClientPtyTicket(
  input: Omit<ClientPtyTicketPayload, "exp">,
  ttlMs: number = DEFAULT_CLIENT_PTY_TICKET_TTL_MS,
  nowMs: number = Date.now(),
): { ticket: string; expiresAt: number } {
  const exp = nowMs + ttlMs
  const payload: ClientPtyTicketPayload = {
    ...input,
    exp,
  }
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  )
  const sigB64 = computeClientTicketSignature(payloadB64).toString("base64url")
  return { ticket: `${payloadB64}.${sigB64}`, expiresAt: exp }
}

export function verifyClientPtyTicket(
  ticket: string,
  nowMs: number = Date.now(),
): VerifyClientPtyTicketResult {
  if (!ticket) {
    return { valid: false, reason: "missing ticket" }
  }

  const dotIdx = ticket.indexOf(".")
  if (dotIdx <= 0 || dotIdx !== ticket.lastIndexOf(".")) {
    return { valid: false, reason: "malformed ticket" }
  }

  const payloadB64 = ticket.slice(0, dotIdx)
  const sigB64 = ticket.slice(dotIdx + 1)
  if (!payloadB64 || !sigB64) {
    return { valid: false, reason: "malformed ticket" }
  }

  const expectedSig = computeClientTicketSignature(payloadB64)
  let providedSig: Buffer
  try {
    providedSig = Buffer.from(sigB64, "base64url")
  } catch {
    return { valid: false, reason: "invalid signature encoding" }
  }

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return { valid: false, reason: "invalid signature" }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"))
  } catch {
    return { valid: false, reason: "invalid payload" }
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { valid: false, reason: "invalid payload" }
  }

  const candidate = parsed as Record<string, unknown>
  if (
    typeof candidate.sessionId !== "number" ||
    !Number.isInteger(candidate.sessionId) ||
    candidate.sessionId <= 0 ||
    typeof candidate.userId !== "string" ||
    candidate.userId.length === 0 ||
    typeof candidate.runnerId !== "string" ||
    candidate.runnerId.length === 0 ||
    typeof candidate.containerName !== "string" ||
    candidate.containerName.length === 0 ||
    typeof candidate.exp !== "number" ||
    !Number.isFinite(candidate.exp)
  ) {
    return { valid: false, reason: "invalid payload fields" }
  }

  if (candidate.exp <= nowMs) {
    return { valid: false, reason: "ticket expired" }
  }

  return {
    valid: true,
    payload: {
      sessionId: candidate.sessionId,
      userId: candidate.userId,
      runnerId: candidate.runnerId,
      containerName: candidate.containerName,
      exp: candidate.exp,
    },
  }
}

/**
 * Signs a short-lived HMAC-SHA256 attach token verified by the runner's
 * `/ws/terminal/:containerName` upgrade handler.
 */
export function signRunnerPtyToken(
  runnerSecret: string,
  containerName: string,
  ttlMs: number = DEFAULT_RUNNER_PTY_TOKEN_TTL_MS,
  nowMs: number = Date.now(),
): { token: string; exp: number } {
  const exp = nowMs + ttlMs
  const payloadB64 = Buffer.from(
    JSON.stringify({ container_name: containerName, exp }),
    "utf8",
  ).toString("base64url")
  const sigB64 = crypto
    .createHmac("sha256", runnerSecret)
    .update("easyshell-runner-pty-v1:")
    .update(payloadB64)
    .digest("base64url")
  return { token: `${payloadB64}.${sigB64}`, exp }
}

/**
 * Converts a runner's HTTP(S) publicUrl into its WebSocket attach URL.
 */
export function buildRunnerPtyWsUrl(
  publicUrl: string,
  containerName: string,
  token: string,
): string {
  const parsed = new URL(publicUrl)
  parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:"
  const basePath = parsed.pathname.replace(/\/+$/, "")
  parsed.pathname = `${basePath}/ws/terminal/${encodeURIComponent(containerName)}`
  parsed.search = `token=${encodeURIComponent(token)}`
  return parsed.toString()
}
