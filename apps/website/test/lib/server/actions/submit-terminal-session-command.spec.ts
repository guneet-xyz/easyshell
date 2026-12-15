import { beforeEach, describe, expect, it, vi } from "vitest"

const authMock = vi.fn().mockResolvedValue({ user: { id: "u-1" } })
const coordinatorExecMock = vi.fn()
const insertTerminalSessionLogMock = vi.fn()
const checkTerminalCommandRateLimitMock = vi.fn()
const selectLimitSpy = vi.fn()

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/coordinator", () => ({
  coordinatorExec: coordinatorExecMock,
  insertTerminalSessionLog: insertTerminalSessionLogMock,
}))

vi.mock("@/lib/server/rate-limit", () => ({
  checkTerminalCommandRateLimit: checkTerminalCommandRateLimitMock,
}))

vi.mock("@easyshell/db/schema", () => ({
  terminalSessions: {
    id: "id",
    userId: "user_id",
    deletedAt: "deleted_at",
  },
}))

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: selectLimitSpy,
        })),
      })),
    })),
  },
}))

const { submitTerminalSessionCommand } =
  await import("@/lib/server/actions/submit-terminal-session-command")

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: "u-1" } })
  selectLimitSpy.mockResolvedValue([{ id: 42, userId: "u-1", deletedAt: null }])
  checkTerminalCommandRateLimitMock.mockResolvedValue({
    allowed: true,
    remaining: 59,
    limit: 60,
    windowMs: 60_000,
  })
  coordinatorExecMock.mockResolvedValue({
    status: "success",
    stdout: "hello\n",
    stderr: "",
  })
  insertTerminalSessionLogMock.mockResolvedValue(101)
})

describe("submitTerminalSessionCommand", () => {
  it("executes the command and logs output when allowed", async () => {
    const res = await submitTerminalSessionCommand({
      sessionId: 42,
      command: "echo hello",
    })

    expect(res.status).toBe("success")
    if (res.status === "success") {
      expect(res.log.id).toBe(101)
      expect(res.log.stdin).toBe("echo hello")
      expect(res.log.stdout).toBe("hello\n")
    }
    expect(checkTerminalCommandRateLimitMock).toHaveBeenCalledWith("u-1")
    expect(coordinatorExecMock).toHaveBeenCalledWith({
      sessionId: 42,
      command: "echo hello",
    })
  })

  it("returns not-authenticated without checking rate limits when signed out", async () => {
    authMock.mockResolvedValueOnce(null)

    const res = await submitTerminalSessionCommand({
      sessionId: 42,
      command: "ls",
    })

    expect(res).toEqual({ status: "error", type: "not-authenticated" })
    expect(checkTerminalCommandRateLimitMock).not.toHaveBeenCalled()
    expect(coordinatorExecMock).not.toHaveBeenCalled()
  })

  it("returns rate_limited without invoking coordinatorExec when rate limited", async () => {
    checkTerminalCommandRateLimitMock.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      limit: 60,
      windowMs: 60_000,
      retryAfterSeconds: 20,
      message:
        "You are sending commands too quickly. Please wait 20 seconds and try again.",
    })

    const res = await submitTerminalSessionCommand({
      sessionId: 42,
      command: "ls",
    })

    expect(res).toEqual({
      status: "error",
      type: "rate_limited",
      retryAfterSeconds: 20,
      message:
        "You are sending commands too quickly. Please wait 20 seconds and try again.",
    })
    expect(coordinatorExecMock).not.toHaveBeenCalled()
    expect(insertTerminalSessionLogMock).not.toHaveBeenCalled()
  })

  it("throws when the terminal session is not found", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    await expect(
      submitTerminalSessionCommand({ sessionId: 999, command: "ls" }),
    ).rejects.toThrow("Session not found")
    expect(coordinatorExecMock).not.toHaveBeenCalled()
  })
})
