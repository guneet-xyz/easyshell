import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import postgres from "postgres"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import WebSocket from "ws"

import { createCoordinatorClient } from "@easyshell/coordinator/client"

import { forceRemoveDockerContainers } from "./helpers"

const BACKEND_STATE_PATH = path.join(
  os.tmpdir(),
  "easyshell-e2e-backend-state.json",
)

type SharedState = {
  coordinatorUrl: string
  runnerPublicUrl: string
  coordinatorToken: string
  databaseUrl: string
  runnerId: string
  userId: string
  problemImage: string
  workingDir: string
  trustedShellPath: string
  coordinatorLogPath: string
  runnerLogPath: string
}

let state: SharedState
let client: ReturnType<typeof createCoordinatorClient>
let sql: postgres.Sql
const createdContainers = new Set<string>()

async function pollSubmissionFinished(
  submissionId: number,
  timeoutMs = 45_000,
): Promise<Awaited<ReturnType<typeof client.submissions.getStatus.query>>> {
  const deadline = Date.now() + timeoutMs
  let lastStatus:
    Awaited<ReturnType<typeof client.submissions.getStatus.query>> | undefined

  while (Date.now() < deadline) {
    const status = await client.submissions.getStatus.query({
      submission_id: submissionId,
    })
    lastStatus = status

    const tc = status.testcases[0]
    if (tc && tc.status === "finished") {
      return status
    }
    if (tc && (tc.status === "failed" || tc.status === "cancelled")) {
      throw new Error(
        `Submission ${submissionId} reached terminal non-finished status=${tc.status}: last_error=${String(tc.last_error)}`,
      )
    }
    await new Promise((r) => setTimeout(r, 300))
  }

  throw new Error(
    `Timed out waiting for submission ${submissionId} to finish. Last status: ${JSON.stringify(lastStatus)}`,
  )
}

function isDockerContainerPresent(containerName: string): boolean {
  const out = execFileSync(
    "docker",
    ["ps", "-a", "--filter", `name=^/${containerName}$`, "--format", "{{.ID}}"],
    { encoding: "utf8" },
  ).trim()
  return out.length > 0
}

beforeAll(() => {
  const raw = fs.readFileSync(BACKEND_STATE_PATH, "utf8")
  state = JSON.parse(raw) as SharedState
  client = createCoordinatorClient({
    url: state.coordinatorUrl,
    token: state.coordinatorToken,
  })
  sql = postgres(state.databaseUrl, { max: 4 })
})

beforeEach(({ onTestFailed }) => {
  const logs = [
    { service: "coordinator", logPath: state.coordinatorLogPath },
    { service: "runner", logPath: state.runnerLogPath },
  ].map((log) => ({ ...log, startOffset: fs.statSync(log.logPath).size }))

  onTestFailed(() => {
    for (const { service, logPath, startOffset } of logs) {
      const text = fs.readFileSync(logPath).subarray(startOffset).toString()
      process.stderr.write(
        `e2e: ${service} logs from the failed test:\n${text}\n`,
      )
    }
  })
})

afterAll(async () => {
  forceRemoveDockerContainers(createdContainers)
  await sql?.end({ timeout: 5 })
})

describe("easyshell full-stack e2e — coordinator + runner + postgres + docker + pty ws", () => {
  it("health.ping responds 200 on both coordinator and runner, and runner is active with live heartbeat", async () => {
    const [coordRes, runnerRes] = await Promise.all([
      fetch(
        `${state.coordinatorUrl}/health.ping?input=${encodeURIComponent("{}")}`,
      ),
      fetch(
        `${state.runnerPublicUrl}/health.ping?input=${encodeURIComponent("{}")}`,
      ),
    ])

    expect(coordRes.status).toBe(200)
    expect(runnerRes.status).toBe(200)

    const coordBody = (await coordRes.json()) as {
      result: { data: { ok: boolean; version: string } }
    }
    const runnerBody = (await runnerRes.json()) as {
      result: { data: { ok: boolean; version: string } }
    }

    expect(coordBody.result.data).toMatchObject({
      ok: true,
      version: expect.any(String),
    })
    expect(runnerBody.result.data).toMatchObject({
      ok: true,
      version: expect.any(String),
    })

    const runnerRows = await sql<
      {
        id: string
        status: string
        submission_concurrency_max: number
        session_concurrency_max: number
        reported_at: Date
      }[]
    >`
      SELECT
        r.id,
        r.status,
        hb.submission_concurrency_max,
        hb.session_concurrency_max,
        hb.reported_at
      FROM easyshell_runner r
      INNER JOIN easyshell_runner_heartbeat hb ON hb.runner_id = r.id
      WHERE r.id = ${state.runnerId}
      LIMIT 1
    `

    expect(runnerRows).toHaveLength(1)
    expect(runnerRows[0]).toMatchObject({
      id: state.runnerId,
      status: "active",
      submission_concurrency_max: 4,
      session_concurrency_max: 64,
    })
    expect(runnerRows[0]?.reported_at).toBeInstanceOf(Date)
  })

  it("grades a real passing submission (say-hello) end-to-end inside Docker with home snapshot", async () => {
    const enqueueResult = await client.submissions.enqueue.mutate({
      user_id: state.userId,
      problem_id: 1,
      input: 'echo "Hello, World!"',
    })

    expect(enqueueResult.submission_id).toBeGreaterThan(0)
    expect(enqueueResult.testcase_count).toBe(1)

    const status = await pollSubmissionFinished(enqueueResult.submission_id)
    expect(status.submission_id).toBe(enqueueResult.submission_id)
    expect(status.testcases).toHaveLength(1)
    expect(status.testcases[0]).toMatchObject({
      testcase_id: 1,
      status: "finished",
      passed: true,
      last_error: null,
    })

    const tcRows = await sql<
      {
        stdout: string
        stderr: string
        exit_code: number
        success: boolean
        fs: Record<string, string> | null
      }[]
    >`
      SELECT stdout, stderr, exit_code, success, fs
      FROM easyshell_submission_testcase
      WHERE submission_id = ${enqueueResult.submission_id}
        AND testcase_id = 1
      LIMIT 1
    `
    expect(tcRows).toHaveLength(1)
    expect(tcRows[0]).toMatchObject({
      stdout: "Hello, World!\n",
      stderr: "",
      exit_code: 0,
      success: true,
    })
    expect(tcRows[0]?.fs).not.toBeNull()
    expect(typeof tcRows[0]?.fs).toBe("object")

    const jobRows = await sql<
      { runner_id: string; status: string; container_name: string }[]
    >`
      SELECT runner_id, status, container_name
      FROM easyshell_execution_job
      WHERE submission_id = ${enqueueResult.submission_id}
        AND testcase_id = 1
      LIMIT 1
    `
    expect(jobRows).toHaveLength(1)
    expect(jobRows[0]).toMatchObject({
      runner_id: state.runnerId,
      status: "succeeded",
    })
    // Verify the one-shot submission container was cleaned up by the runner.
    const containerName = jobRows[0]?.container_name
    expect(containerName).toBeTruthy()
    if (containerName) {
      expect(isDockerContainerPresent(containerName)).toBe(false)
    }
  })

  it("grades a real failing submission (say-hello) cleanly to passed=false", async () => {
    const enqueueResult = await client.submissions.enqueue.mutate({
      user_id: state.userId,
      problem_id: 1,
      input: 'echo "nope"',
    })

    expect(enqueueResult.submission_id).toBeGreaterThan(0)
    expect(enqueueResult.testcase_count).toBe(1)

    const status = await pollSubmissionFinished(enqueueResult.submission_id)
    expect(status.testcases).toHaveLength(1)
    expect(status.testcases[0]).toMatchObject({
      testcase_id: 1,
      status: "finished",
      passed: false,
      last_error: null,
    })

    const tcRows = await sql<
      { stdout: string; exit_code: number; success: boolean }[]
    >`
      SELECT stdout, exit_code, success
      FROM easyshell_submission_testcase
      WHERE submission_id = ${enqueueResult.submission_id}
        AND testcase_id = 1
      LIMIT 1
    `
    expect(tcRows).toHaveLength(1)
    expect(tcRows[0]).toMatchObject({
      stdout: "nope\n",
      exit_code: 0,
      success: false,
    })
  })

  it("streams interactive PTY I/O + resize over WS -> Coordinator pty-gateway -> Runner pty-ws -> real container PTY, then destroys cleanly", async () => {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000)
    const insertedSessions = await sql<{ id: number }[]>`
      INSERT INTO easyshell_terminal_session (user_id, problem_id, testcase_id, expires_at)
      VALUES (${state.userId}, ${1}, ${1}, ${expiresAt})
      RETURNING id
    `
    const terminalSessionId = insertedSessions[0]?.id
    expect(terminalSessionId).toBeGreaterThan(0)
    if (!terminalSessionId) {
      throw new Error("Failed to insert terminal session row")
    }

    const created = await client.terminalSessions.create.mutate({
      terminal_session_id: terminalSessionId,
      image: state.problemImage,
      problem_id: 1,
    })
    createdContainers.add(created.container_name)
    expect(created.runner_id).toBe(state.runnerId)
    expect(created.container_name).toMatch(/^[a-z0-9][a-z0-9_.-]+$/)

    try {
      const aliveBefore = await client.terminalSessions.isAlive.query({
        terminal_session_id: terminalSessionId,
      })
      expect(aliveBefore).toEqual({ is_running: true })

      const ticketResult = await client.terminalSessions.issuePtyTicket.mutate({
        terminal_session_id: terminalSessionId,
        user_id: state.userId,
      })
      expect(ticketResult.ticket.length).toBeGreaterThan(20)
      expect(Number.isNaN(Date.parse(ticketResult.expires_at))).toBe(false)

      const wsBaseUrl = state.coordinatorUrl.replace(/^http/, "ws")
      const wsUrl = `${wsBaseUrl}/ws/terminal?ticket=${encodeURIComponent(ticketResult.ticket)}`

      const marker = "EASY_E2E_PTY_OK"
      const output = await new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(wsUrl)
        let accumulated = ""
        let settled = false

        const finish = (err?: Error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          try {
            if (
              ws.readyState === WebSocket.OPEN ||
              ws.readyState === WebSocket.CONNECTING
            ) {
              ws.close(1000, "e2e complete")
            }
          } catch {
            // Ignore close errors during teardown.
          }
          if (err) reject(err)
          else resolve(accumulated)
        }

        const timer = setTimeout(() => {
          finish(
            new Error(
              `Timed out waiting for PTY output "${marker}" & resized dimensions. Received so far: ${JSON.stringify(accumulated)}`,
            ),
          )
        }, 20_000)

        ws.on("open", () => {
          ws.send(JSON.stringify({ type: "resize", cols: 100, rows: 30 }))
          // Use printf with split arguments so the marker only appears when
          // the container shell executes the command (never from PTY input echo).
          ws.send(
            JSON.stringify({
              type: "input",
              data: "printf '%s_%s\\n' EASY_E2E PTY_OK\r",
            }),
          )
        })

        ws.on("message", (raw) => {
          const text = raw.toString("utf8")
          try {
            const frame = JSON.parse(text) as {
              type?: unknown
              data?: unknown
              message?: unknown
            }
            if (frame.type === "output" && typeof frame.data === "string") {
              accumulated += frame.data
              if (accumulated.includes(marker)) {
                finish()
              }
            } else if (frame.type === "error") {
              finish(
                new Error(
                  `PTY gateway returned error frame: ${String(frame.message)}`,
                ),
              )
            }
          } catch {
            accumulated += text
            if (accumulated.includes(marker)) {
              finish()
            }
          }
        })

        ws.on("error", (err) => {
          finish(err)
        })

        ws.on("close", (code, reason) => {
          if (!settled) {
            finish(
              new Error(
                `PTY WebSocket closed unexpectedly before marker (code=${code}, reason=${reason.toString("utf8")}, output=${JSON.stringify(accumulated)})`,
              ),
            )
          }
        })
      })

      expect(output).toContain(marker)
    } finally {
      const killResult = await client.terminalSessions.kill.mutate({
        terminal_session_id: terminalSessionId,
      })
      expect(killResult).toEqual({ ok: true })
    }

    const aliveAfter = await client.terminalSessions.isAlive.query({
      terminal_session_id: terminalSessionId,
    })
    expect(aliveAfter).toEqual({ is_running: false })
    expect(isDockerContainerPresent(created.container_name)).toBe(false)
    createdContainers.delete(created.container_name)
  })

  it("rejects invalid PTY ticket with HTTP 401 and handles unknown submission/session queries cleanly", async () => {
    const [retryRes, isAliveRes] = await Promise.all([
      client.submissions.retryTestcase.mutate({
        acting_user_id: state.userId,
        submission_id: 99_999,
        testcase_id: 1,
      }),
      client.terminalSessions.isAlive.query({
        terminal_session_id: 99_999,
      }),
    ])

    expect(retryRes).toEqual({ status: "not_found" })
    expect(isAliveRes).toEqual({ is_running: false })

    const wsBaseUrl = state.coordinatorUrl.replace(/^http/, "ws")
    const statusCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws/terminal?ticket=invalid-ticket`)
      const timer = setTimeout(() => {
        ws.terminate()
        reject(new Error("Timed out waiting for 401 rejection"))
      }, 5_000)
      ws.on("unexpected-response", (_req, res) => {
        clearTimeout(timer)
        resolve(res.statusCode ?? 0)
        ws.terminate()
      })
      ws.on("open", () => {
        clearTimeout(timer)
        ws.close()
        reject(new Error("Expected 401 rejection, but WebSocket opened"))
      })
      ws.on("error", () => {
        // unexpected-response fires before error; ignore duplicate error event.
      })
    })

    expect(statusCode).toBe(401)
  })
})
