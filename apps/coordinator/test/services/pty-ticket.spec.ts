import { describe, expect, it, vi } from "vitest"

vi.mock("../../src/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    WEBSITE_TOKEN: "test-website-token",
    COORDINATOR_PORT: 4100,
    MAX_ATTEMPTS: 3,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    COORDINATOR_SECRET_KEY:
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  },
}))

const {
  buildRunnerPtyWsUrl,
  signClientPtyTicket,
  signRunnerPtyToken,
  verifyClientPtyTicket,
} = await import("../../src/services/pty-ticket")

describe("services/pty-ticket", () => {
  const sampleInput = {
    sessionId: 42,
    userId: "user-123",
    runnerId: "runner-1",
    containerName: "easyshell-abc123",
  }

  it("signs and verifies a valid client PTY ticket", () => {
    const now = 1_700_000_000_000
    const { ticket, expiresAt } = signClientPtyTicket(sampleInput, 60_000, now)
    expect(expiresAt).toBe(now + 60_000)

    const result = verifyClientPtyTicket(ticket, now + 5_000)
    expect(result).toEqual({
      valid: true,
      payload: {
        ...sampleInput,
        exp: now + 60_000,
      },
    })
  })

  it("rejects an expired client PTY ticket", () => {
    const now = 1_700_000_000_000
    const { ticket } = signClientPtyTicket(sampleInput, 30_000, now)

    expect(verifyClientPtyTicket(ticket, now + 30_000)).toEqual({
      valid: false,
      reason: "ticket expired",
    })
  })

  it("rejects tampered or malformed tickets", () => {
    const now = 1_700_000_000_000
    const { ticket } = signClientPtyTicket(sampleInput, 60_000, now)
    const [, sig] = ticket.split(".")
    const forgedPayload = Buffer.from(
      JSON.stringify({ ...sampleInput, userId: "attacker", exp: now + 60_000 }),
      "utf8",
    ).toString("base64url")

    expect(verifyClientPtyTicket(`${forgedPayload}.${sig}`, now)).toEqual({
      valid: false,
      reason: "invalid signature",
    })
    expect(verifyClientPtyTicket("", now)).toEqual({
      valid: false,
      reason: "missing ticket",
    })
    expect(verifyClientPtyTicket("invalid", now)).toEqual({
      valid: false,
      reason: "malformed ticket",
    })
  })

  it("builds runner WebSocket URLs preserving http->ws and https->wss", () => {
    const { token } = signRunnerPtyToken("secret", "easyshell-c1", 60_000, 1000)
    expect(token.split(".")).toHaveLength(2)

    expect(
      buildRunnerPtyWsUrl("http://runner:4200", "easyshell-c1", "tok+1"),
    ).toBe("ws://runner:4200/ws/terminal/easyshell-c1?token=tok%2B1")

    expect(
      buildRunnerPtyWsUrl(
        "https://runner.example.com/base/",
        "easyshell-c2",
        "abc",
      ),
    ).toBe("wss://runner.example.com/base/ws/terminal/easyshell-c2?token=abc")
  })
})
