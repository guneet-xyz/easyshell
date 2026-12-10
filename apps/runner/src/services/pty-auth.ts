import crypto from "node:crypto"

import { isSafeContainerName } from "../docker/cli"

export const DEFAULT_RUNNER_PTY_TOKEN_TTL_MS = 60_000

export type RunnerPtyTokenPayload = {
  container_name: string
  exp: number
}

export type VerifyRunnerPtyTokenResult =
  | { valid: true; containerName: string; exp: number }
  | { valid: false; reason: string }

function computeSignature(secret: string, payloadB64: string): Buffer {
  return crypto
    .createHmac("sha256", secret)
    .update("easyshell-runner-pty-v1:")
    .update(payloadB64)
    .digest()
}

export function signRunnerPtyToken(
  secret: string,
  containerName: string,
  ttlMs: number = DEFAULT_RUNNER_PTY_TOKEN_TTL_MS,
  nowMs: number = Date.now(),
): { token: string; exp: number } {
  const exp = nowMs + ttlMs
  const payload: RunnerPtyTokenPayload = {
    container_name: containerName,
    exp,
  }
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  )
  const sigB64 = computeSignature(secret, payloadB64).toString("base64url")
  return { token: `${payloadB64}.${sigB64}`, exp }
}

export function verifyRunnerPtyToken(
  secret: string,
  token: string,
  expectedContainerName: string,
  nowMs: number = Date.now(),
): VerifyRunnerPtyTokenResult {
  if (!secret || !token) {
    return { valid: false, reason: "missing token" }
  }
  if (!isSafeContainerName(expectedContainerName)) {
    return { valid: false, reason: "invalid container name" }
  }

  const dotIdx = token.indexOf(".")
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf(".")) {
    return { valid: false, reason: "malformed token" }
  }

  const payloadB64 = token.slice(0, dotIdx)
  const sigB64 = token.slice(dotIdx + 1)
  if (!payloadB64 || !sigB64) {
    return { valid: false, reason: "malformed token" }
  }

  const expectedSig = computeSignature(secret, payloadB64)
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

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as { container_name?: unknown }).container_name !==
      "string" ||
    typeof (parsed as { exp?: unknown }).exp !== "number"
  ) {
    return { valid: false, reason: "invalid payload fields" }
  }

  const { container_name: containerName, exp } = parsed as RunnerPtyTokenPayload

  if (containerName !== expectedContainerName) {
    return { valid: false, reason: "container mismatch" }
  }
  if (!Number.isFinite(exp) || exp <= nowMs) {
    return { valid: false, reason: "token expired" }
  }

  return { valid: true, containerName, exp }
}
