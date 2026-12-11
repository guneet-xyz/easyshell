import { beforeEach, describe, expect, it, vi } from "vitest"

const authMock = vi.fn()
const issuePtyTicketMock = vi.fn()
const selectLimitSpy = vi.fn()
const envMock = {
  COORDINATOR_URL: "http://coordinator:4100",
  COORDINATOR_PUBLIC_URL: undefined as string | undefined,
}

vi.mock("@/env", () => ({
  env: envMock,
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/coordinator", () => ({
  coordinatorIssuePtyTicket: issuePtyTicketMock,
}))

vi.mock("@easyshell/db/schema", () => ({
  terminalSessions: {
    id: "id",
    userId: "user_id",
    deletedAt: "deleted_at",
    expiresAt: "expires_at",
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

const { getTerminalPtyTicket } =
  await import("@/lib/server/actions/get-terminal-pty-ticket")
const { buildCoordinatorPtyWsUrl } = await import("@/lib/server/pty-url")

beforeEach(() => {
  vi.clearAllMocks()
  envMock.COORDINATOR_URL = "http://coordinator:4100"
  envMock.COORDINATOR_PUBLIC_URL = undefined
  authMock.mockResolvedValue({ user: { id: "u-1" } })
  selectLimitSpy.mockResolvedValue([{ id: 42 }])
  issuePtyTicketMock.mockResolvedValue({
    ticket: "signed.ticket",
    expires_at: "2026-12-10T10:01:00.000Z",
  })
})

describe("getTerminalPtyTicket", () => {
  it("issues a ticket and returns a same-origin relative /ws/terminal URL by default", async () => {
    const res = await getTerminalPtyTicket({ sessionId: 42 })

    expect(res).toEqual({
      wsUrl: "/ws/terminal?ticket=signed.ticket",
      expiresAt: "2026-12-10T10:01:00.000Z",
    })
    expect(issuePtyTicketMock).toHaveBeenCalledWith({
      sessionId: 42,
      userId: "u-1",
    })
  })

  it("prefers COORDINATOR_PUBLIC_URL and upgrades https->wss when configured", async () => {
    envMock.COORDINATOR_PUBLIC_URL = "https://pty.easyshell.dev/gateway/"

    const res = await getTerminalPtyTicket({ sessionId: 42 })

    expect(res).toEqual({
      wsUrl: "wss://pty.easyshell.dev/gateway/ws/terminal?ticket=signed.ticket",
      expiresAt: "2026-12-10T10:01:00.000Z",
    })
  })

  it("returns null when unauthenticated, sessionId is invalid, or session is not owned", async () => {
    authMock.mockResolvedValueOnce(null)
    expect(await getTerminalPtyTicket({ sessionId: 42 })).toBeNull()

    expect(await getTerminalPtyTicket({ sessionId: 0 })).toBeNull()

    selectLimitSpy.mockResolvedValueOnce([])
    expect(await getTerminalPtyTicket({ sessionId: 42 })).toBeNull()
    expect(issuePtyTicketMock).not.toHaveBeenCalled()
  })
})

describe("buildCoordinatorPtyWsUrl", () => {
  it("returns a relative same-origin URL when baseUrl is unset", () => {
    expect(buildCoordinatorPtyWsUrl(undefined, "a+b/c=d")).toBe(
      "/ws/terminal?ticket=a%2Bb%2Fc%3Dd",
    )
  })

  it("encodes ticket safely when an explicit baseUrl is provided", () => {
    expect(buildCoordinatorPtyWsUrl("http://localhost:4100", "a+b/c=d")).toBe(
      "ws://localhost:4100/ws/terminal?ticket=a%2Bb%2Fc%3Dd",
    )
  })
})
