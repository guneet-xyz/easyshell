import { describe, expect, it, vi } from "vitest"

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("../../src/env", () => ({
  env: {
    RUNNER_TOKEN: "runner-secret-token",
    RUNNER_DB_PATH: ":memory:",
  },
}))

const { signRunnerPtyToken, verifyRunnerPtyToken } =
  await import("../../src/services/pty-auth")
const { normalizeClientWsFrame } = await import("../../src/services/pty-ws")

describe("services/pty-auth", () => {
  const secret = "runner-secret-hex-0123456789abcdef"
  const container = "easyshell-sess-42"

  it("accepts a valid signed token for the matching container", () => {
    const now = 1_700_000_000_000
    const { token, exp } = signRunnerPtyToken(secret, container, 60_000, now)
    expect(exp).toBe(now + 60_000)

    const verified = verifyRunnerPtyToken(secret, token, container, now + 5_000)
    expect(verified).toEqual({
      valid: true,
      containerName: container,
      exp: now + 60_000,
    })
  })

  it("rejects an expired token", () => {
    const now = 1_700_000_000_000
    const { token } = signRunnerPtyToken(secret, container, 10_000, now)

    const verified = verifyRunnerPtyToken(
      secret,
      token,
      container,
      now + 10_000,
    )
    expect(verified).toEqual({ valid: false, reason: "token expired" })
  })

  it("rejects a token presented for a different container", () => {
    const now = 1_700_000_000_000
    const { token } = signRunnerPtyToken(secret, container, 60_000, now)

    const verified = verifyRunnerPtyToken(
      secret,
      token,
      "easyshell-other",
      now + 1_000,
    )
    expect(verified).toEqual({ valid: false, reason: "container mismatch" })
  })

  it("rejects a token signed with a different secret", () => {
    const now = 1_700_000_000_000
    const { token } = signRunnerPtyToken("wrong-secret", container, 60_000, now)

    const verified = verifyRunnerPtyToken(secret, token, container, now + 1_000)
    expect(verified).toEqual({ valid: false, reason: "invalid signature" })
  })

  it("rejects tampered payloads and malformed tokens", () => {
    const now = 1_700_000_000_000
    const { token } = signRunnerPtyToken(secret, container, 60_000, now)
    const [, sig] = token.split(".")
    const forgedPayload = Buffer.from(
      JSON.stringify({ container_name: container, exp: now + 999_999 }),
      "utf8",
    ).toString("base64url")

    expect(
      verifyRunnerPtyToken(secret, `${forgedPayload}.${sig}`, container, now),
    ).toEqual({ valid: false, reason: "invalid signature" })
    expect(verifyRunnerPtyToken(secret, "", container, now)).toEqual({
      valid: false,
      reason: "missing token",
    })
    expect(verifyRunnerPtyToken(secret, "no-dot", container, now)).toEqual({
      valid: false,
      reason: "malformed token",
    })
    expect(verifyRunnerPtyToken(secret, token, "../escape", now)).toEqual({
      valid: false,
      reason: "invalid container name",
    })
  })
})

describe("services/pty-ws normalizeClientWsFrame", () => {
  it("normalizes JSON input and resize frames", () => {
    expect(
      normalizeClientWsFrame(
        Buffer.from(JSON.stringify({ type: "input", data: "ls -la\r" })),
        false,
      ),
    ).toBe('{"type":"input","data":"ls -la\\r"}\n')

    expect(
      normalizeClientWsFrame(
        Buffer.from(JSON.stringify({ type: "resize", cols: 120.7, rows: 40 })),
        false,
      ),
    ).toBe('{"type":"resize","cols":120,"rows":40}\n')
  })

  it("wraps binary frames as input frames and ignores invalid text frames", () => {
    expect(normalizeClientWsFrame(Buffer.from("\x03"), true)).toBe(
      '{"type":"input","data":"\\u0003"}\n',
    )
    expect(normalizeClientWsFrame(Buffer.from("not-json"), false)).toBeNull()
    expect(
      normalizeClientWsFrame(
        Buffer.from(JSON.stringify({ type: "unknown" })),
        false,
      ),
    ).toBeNull()
  })
})
