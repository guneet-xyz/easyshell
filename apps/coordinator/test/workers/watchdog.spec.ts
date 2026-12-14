import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ───────────────────────
vi.mock("../../src/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    WEBSITE_TOKEN: "test-website-token",
    COORDINATOR_PORT: 4100,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    COORDINATOR_SECRET_KEY: undefined,
  },
}))

const logInfoSpy = vi.fn()
const logWarnSpy = vi.fn()
const logErrorSpy = vi.fn()

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: logInfoSpy,
    debug: vi.fn(),
    warn: logWarnSpy,
    error: logErrorSpy,
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

// Runner client mock — only `jobs.get.query` is exercised by the watchdog.
const runnerClientJobsGetQuery = vi
  .fn()
  .mockResolvedValue({ status: "unknown" })
const mockRunnerClient = {
  jobs: { get: { query: runnerClientJobsGetQuery } },
}
const createRunnerClientFromDbSpy = vi.fn().mockResolvedValue(mockRunnerClient)

vi.mock("../../src/services/runner-client", () => ({
  createRunnerClientFromDb: createRunnerClientFromDbSpy,
}))

// ── Drizzle chain mock ──────────────────────────────────────────────────────
type AnyFn = (...args: unknown[]) => unknown

const selectColumnsSpy = vi.fn<AnyFn>()
const selectFromSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const selectLimitSpy = vi.fn<AnyFn>().mockResolvedValue([])

const updateTableSpy = vi.fn<AnyFn>()
const updateSetSpy = vi.fn<AnyFn>()
const updateWhereSpy = vi.fn<AnyFn>()
const updateReturningSpy = vi.fn<AnyFn>().mockResolvedValue([])
const updateWhereThenSpy = vi.fn<AnyFn>().mockResolvedValue([])

vi.mock("../../src/db", () => {
  type Then = (
    onResolve: (v: unknown) => unknown,
    onReject?: (e: unknown) => unknown,
  ) => Promise<unknown>

  const selectChain = {
    from: (table: unknown) => {
      selectFromSpy(table)
      return selectChain
    },
    where: (cond: unknown) => {
      selectWhereSpy(cond)
      return selectChain
    },
    limit: (n: number) => selectLimitSpy(n),
  }

  const makeUpdateChain = () => ({
    set: (vals: unknown) => {
      updateSetSpy(vals)
      return {
        where: (cond: unknown) => {
          updateWhereSpy(cond)
          const thenable: { returning: AnyFn; then: Then } = {
            returning: (cols: unknown) => updateReturningSpy(cols),
            then: (onResolve, onReject) =>
              (updateWhereThenSpy() as Promise<unknown>).then(
                onResolve,
                onReject,
              ),
          }
          return thenable
        },
      }
    },
  })

  return {
    db: {
      select: (cols?: unknown) => {
        selectColumnsSpy(cols)
        return selectChain
      },
      update: (table: unknown) => {
        updateTableSpy(table)
        return makeUpdateChain()
      },
    },
  }
})

const purgeAbandonedAnonymousUsersSpy = vi
  .fn()
  .mockResolvedValue({ purgedIds: [] })

vi.mock("@easyshell/db/anonymous-cleanup", () => ({
  ANONYMOUS_USER_RETENTION_MS: 48 * 60 * 60 * 1000,
  ANONYMOUS_CLEANUP_BATCH_SIZE: 50,
  purgeAbandonedAnonymousUsers: purgeAbandonedAnonymousUsersSpy,
}))

// ── Import the SUT after all mocks are in place ─────────────────────────────
const {
  markStaleRunners,
  watchdogJobs,
  expireTerminalSessions,
  cleanupAbandonedAnonymousUsers,
} = await import("../../src/workers/watchdog")
const { executionJobs, terminalSessions } = await import("@easyshell/db/schema")

beforeEach(() => {
  selectColumnsSpy.mockReset()
  selectFromSpy.mockReset()
  selectWhereSpy.mockReset()
  selectLimitSpy.mockReset().mockResolvedValue([])
  updateTableSpy.mockReset()
  updateSetSpy.mockReset()
  updateWhereSpy.mockReset()
  updateReturningSpy.mockReset().mockResolvedValue([])
  updateWhereThenSpy.mockReset().mockResolvedValue([])
  runnerClientJobsGetQuery.mockReset().mockResolvedValue({ status: "unknown" })
  createRunnerClientFromDbSpy.mockReset().mockResolvedValue(mockRunnerClient)
  logInfoSpy.mockReset()
  logWarnSpy.mockReset()
  logErrorSpy.mockReset()
  purgeAbandonedAnonymousUsersSpy.mockReset().mockResolvedValue({
    purgedIds: [],
  })
})

describe("watchdog.markStaleRunners", () => {
  it("flips active runners with old heartbeats to stale", async () => {
    updateReturningSpy.mockResolvedValueOnce([{ id: "r-1" }, { id: "r-2" }])

    await markStaleRunners()

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("stale")
    expect(updateReturningSpy).toHaveBeenCalledTimes(1)
    expect(logWarnSpy).toHaveBeenCalledTimes(1)
  })

  it("does not log when no runners are stale", async () => {
    updateReturningSpy.mockResolvedValueOnce([])

    await markStaleRunners()

    expect(updateReturningSpy).toHaveBeenCalledTimes(1)
    expect(logWarnSpy).not.toHaveBeenCalled()
  })
})

describe("watchdog.watchdogJobs", () => {
  it("marks the session job lost and soft-deletes its terminal_session when the assigned runner is stale", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: 55,
        },
      ])
      .mockResolvedValueOnce([{ status: "stale", revokedAt: null }])
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: 55,
        },
      ])

    await watchdogJobs()

    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    expect(updateTableSpy.mock.calls[0]?.[0]).toBe(executionJobs)
    expect(updateTableSpy.mock.calls[1]?.[0]).toBe(terminalSessions)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("lost")
    expect(typeof setArg.errorMessage).toBe("string")
    expect(setArg.finishedAt).toBeInstanceOf(Date)
    const sessionSet = updateSetSpy.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >
    expect(sessionSet.deletedAt).toBeInstanceOf(Date)
    expect(createRunnerClientFromDbSpy).not.toHaveBeenCalled()
  })

  it("marks the job lost when the assigned runner is revoked", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: null,
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: new Date() }])
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: null,
        },
      ])

    await watchdogJobs()

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("lost")
    expect(setArg.errorMessage).toContain("revoked")
    expect(createRunnerClientFromDbSpy).not.toHaveBeenCalled()
  })

  it("marks the job lost when the runner reports status=unknown", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: null,
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: null,
        },
      ])
    runnerClientJobsGetQuery.mockResolvedValueOnce({ status: "unknown" })

    await watchdogJobs()

    expect(createRunnerClientFromDbSpy).toHaveBeenCalledWith("r-1")
    expect(runnerClientJobsGetQuery).toHaveBeenCalledWith({ job_id: "job-1" })
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    const lostSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(lostSet.status).toBe("lost")
  })

  it("logs when the runner already has terminal state for a polled job", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: 55,
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])
    runnerClientJobsGetQuery.mockResolvedValueOnce({ status: "cancelled" })

    await watchdogJobs()

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(logInfoSpy).toHaveBeenCalledWith(
      { job_id: "job-1", runner_status: "cancelled" },
      "watchdog.runner-has-terminal-state",
    )
  })

  it("does nothing when no stale jobs are found", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    await watchdogJobs()

    expect(updateTableSpy).not.toHaveBeenCalled()
    expect(createRunnerClientFromDbSpy).not.toHaveBeenCalled()
  })
})

describe("watchdog.expireTerminalSessions", () => {
  it("soft-deletes each expired session by stamping deletedAt", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ id: 1 }, { id: 2 }])

    await expireTerminalSessions()

    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    for (const call of updateSetSpy.mock.calls) {
      const setArg = call[0] as Record<string, unknown>
      expect(setArg.deletedAt).toBeInstanceOf(Date)
    }
  })

  it("does not issue any UPDATE when nothing has expired", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    await expireTerminalSessions()

    expect(updateTableSpy).not.toHaveBeenCalled()
  })
})

describe("watchdog.cleanupAbandonedAnonymousUsers", () => {
  it("delegates to purgeAbandonedAnonymousUsers and logs when users are purged", async () => {
    purgeAbandonedAnonymousUsersSpy.mockResolvedValueOnce({
      purgedIds: ["anon-1", "anon-2"],
    })
    const now = new Date("2026-12-10T12:00:00.000Z")

    const count = await cleanupAbandonedAnonymousUsers({ now })

    expect(count).toBe(2)
    expect(purgeAbandonedAnonymousUsersSpy).toHaveBeenCalledWith(
      expect.anything(),
      {
        now,
        retentionMs: 48 * 60 * 60 * 1000,
        batchSize: 50,
      },
    )
    expect(logInfoSpy).toHaveBeenCalledWith(
      { count: 2, user_ids: ["anon-1", "anon-2"] },
      "watchdog.anonymous-users-purged",
    )
  })

  it("returns 0 and does not log when no abandoned anonymous users are purged", async () => {
    purgeAbandonedAnonymousUsersSpy.mockResolvedValueOnce({ purgedIds: [] })

    const count = await cleanupAbandonedAnonymousUsers()

    expect(count).toBe(0)
    expect(logInfoSpy).not.toHaveBeenCalled()
  })
})
