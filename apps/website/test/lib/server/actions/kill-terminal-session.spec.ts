import { beforeEach, describe, expect, it, vi } from "vitest"

const authMock = vi.fn().mockResolvedValue({ user: { id: "u-1" } })
const killMutate = vi.fn().mockResolvedValue({})

vi.mock("@easyshell/coordinator/client", () => ({
  createCoordinatorClient: vi.fn().mockReturnValue({
    terminalSessions: { kill: { mutate: killMutate } },
  }),
}))

vi.mock("@/env", () => ({
  env: {
    COORDINATOR_URL: "http://localhost:4100",
    WEBSITE_TOKEN: "tok",
  },
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@easyshell/db/schema", () => ({
  terminalSessions: {},
}))

const updateReturningSpy = vi.fn().mockResolvedValue([{ id: 42 }])

vi.mock("@/db", () => ({
  db: {
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: updateReturningSpy,
        }),
      }),
    }),
  },
}))

const { killTerminalSession } =
  await import("@/lib/server/actions/kill-terminal-session")

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue({ user: { id: "u-1" } })
  updateReturningSpy.mockResolvedValue([{ id: 42 }])
  killMutate.mockResolvedValue({})
})

describe("killTerminalSession", () => {
  it("kills the owned session via coordinator and reports deleted=true", async () => {
    const result = await killTerminalSession({ sessionId: 42 })

    expect(result).toEqual({ deleted: true })
    expect(killMutate).toHaveBeenCalledTimes(1)
    expect(killMutate).toHaveBeenCalledWith({ terminal_session_id: 42 })
  })

  it("returns null when unauthenticated", async () => {
    authMock.mockResolvedValueOnce(null)

    const result = await killTerminalSession({ sessionId: 42 })

    expect(result).toBeNull()
    expect(updateReturningSpy).not.toHaveBeenCalled()
    expect(killMutate).not.toHaveBeenCalled()
  })

  it("returns null for invalid session IDs", async () => {
    expect(await killTerminalSession({ sessionId: 0 })).toBeNull()
    expect(await killTerminalSession({ sessionId: -5 })).toBeNull()
    expect(await killTerminalSession({ sessionId: 1.5 })).toBeNull()
    expect(updateReturningSpy).not.toHaveBeenCalled()
    expect(killMutate).not.toHaveBeenCalled()
  })

  it("does not call coordinator when no session row was updated", async () => {
    updateReturningSpy.mockResolvedValueOnce([])

    const result = await killTerminalSession({ sessionId: 99 })

    expect(result).toEqual({ deleted: false })
    expect(killMutate).not.toHaveBeenCalled()
  })
})
