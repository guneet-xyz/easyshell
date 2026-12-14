import fs from "node:fs"
import postgres from "postgres"
import { beforeAll, describe, expect, it } from "vitest"

import { createCoordinatorClient } from "@easyshell/coordinator/client"

const STATE_PATH = "/tmp/easyshell-e2e-state.json"

type SharedState = {
  coordinatorUrl: string
  coordinatorToken: string
  databaseUrl: string
  runnerId: string
}

let state: SharedState
let client: ReturnType<typeof createCoordinatorClient>

beforeAll(() => {
  const raw = fs.readFileSync(STATE_PATH, "utf8")
  state = JSON.parse(raw) as SharedState
  client = createCoordinatorClient({
    url: state.coordinatorUrl,
    token: state.coordinatorToken,
  })
})

describe("easyshell e2e — coordinator + runner", () => {
  it("scenario 1: coordinator health endpoint responds 200", async () => {
    const res = await fetch(
      `${state.coordinatorUrl}/health.ping?input=${encodeURIComponent("{}")}`,
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { result: { data: { ok: true } } }
    expect(body.result.data).toMatchObject({ ok: true })
  })

  it("scenario 2: runner is registered and active in the database and admin.runners.list", async () => {
    const sql = postgres(state.databaseUrl, { max: 1 })
    try {
      const rows = await sql<
        { id: string; status: string }[]
      >`SELECT id, status FROM easyshell_runner LIMIT 1`
      expect(rows.length).toBeGreaterThanOrEqual(1)
      expect(rows[0]?.status).toBe("active")
      expect(rows[0]?.id).toBe(state.runnerId)
    } finally {
      await sql.end({ timeout: 5 })
    }

    const listed = await client.admin.runners.list.query()
    expect(listed.runners.some((r) => r.id === state.runnerId)).toBe(true)
  })

  it("scenario 3: terminalSessions.evaluate returns not_found for unknown session", async () => {
    const res = await client.terminalSessions.evaluate.mutate({
      terminal_session_id: 99_999,
      user_id: "u-1",
    })
    expect(res).toMatchObject({ status: "error", type: "not_found" })
  })

  it("scenario 4: terminalSessions.getRoute returns null for unknown session", async () => {
    const res = await client.terminalSessions.getRoute.query({
      terminal_session_id: 99_999,
    })
    expect(res).toBeNull()
  })

  it("scenario 5: terminalSessions.isAlive returns is_running:false for unknown session", async () => {
    const res = await client.terminalSessions.isAlive.query({
      terminal_session_id: 99_999,
    })
    expect(res).toMatchObject({ is_running: false })
  })
})
