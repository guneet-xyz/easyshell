import { TRPCError } from "@trpc/server"
import { type SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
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

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

// ── Drizzle chain mock ──────────────────────────────────────────────────────
type AnyFn = (...args: unknown[]) => unknown

const selectColumnsSpy = vi.fn<AnyFn>()
const selectFromSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const selectLimitSpy = vi.fn<AnyFn>()

const updateTableSpy = vi.fn<AnyFn>()
const updateSetSpy = vi.fn<AnyFn>()
const updateWhereSpy = vi.fn<AnyFn>().mockResolvedValue([])
const updateReturningSpy = vi.fn<AnyFn>().mockResolvedValue([{ id: "job-1" }])
const transactionSpy = vi.fn<AnyFn>()

vi.mock("../../src/db", () => {
  const makeSelectChain = () => {
    const chain = {
      from: (table: unknown) => {
        selectFromSpy(table)
        return chain
      },
      where: (cond: unknown) => {
        selectWhereSpy(cond)
        return chain
      },
      limit: (n: number) => selectLimitSpy(n),
    }
    return chain
  }
  const updateChain = {
    set: (vals: unknown) => {
      updateSetSpy(vals)
      return {
        where: (cond: unknown) => {
          const p = Promise.resolve(
            updateWhereSpy(cond),
          ) as Promise<unknown> & {
            returning?: typeof updateReturningSpy
          }
          p.returning = updateReturningSpy
          return p
        },
      }
    },
  }
  const txObj = {
    select: (cols?: unknown) => {
      selectColumnsSpy(cols)
      return makeSelectChain()
    },
    insert: vi.fn(),
    update: (table: unknown) => {
      updateTableSpy(table)
      return updateChain
    },
  }
  return {
    db: {
      ...txObj,
      transaction: async (fn: (tx: typeof txObj) => Promise<unknown>) => {
        transactionSpy(fn)
        return fn(txObj)
      },
    },
  }
})

// ── Import the SUT after mocks are registered ──────────────────────────────
const { jobsRouter } = await import("../../src/routers/jobs")
const { executionJobs, terminalSessions } = await import("@easyshell/db/schema")

beforeEach(() => {
  selectColumnsSpy.mockReset()
  selectFromSpy.mockReset()
  selectWhereSpy.mockReset()
  selectLimitSpy.mockReset().mockResolvedValue([])
  updateTableSpy.mockReset()
  updateSetSpy.mockReset()
  updateWhereSpy.mockReset().mockResolvedValue([])
  updateReturningSpy.mockReset().mockResolvedValue([{ id: "job-1" }])
  transactionSpy.mockReset()
})

const pgDialect = new PgDialect()

function renderWhere(cond: unknown): { sql: string; params: unknown[] } {
  return pgDialect.sqlToQuery(cond as SQL)
}

function expectInFlightRunnerGuard(cond: unknown, runnerId: string): void {
  const rendered = renderWhere(cond)
  expect(rendered.sql).toContain('"runner_id"')
  expect(rendered.sql).toContain('"status" in')
  expect(rendered.params).toContain(runnerId)
  expect(rendered.params).toEqual(
    expect.arrayContaining(["dispatched", "accepted", "running"]),
  )
}

const runnerCtx = { actor: "runner" as const, runnerId: "r-1" }

const successOutcome = {
  status: "succeeded" as const,
  stdout: "",
  stderr: "",
  exit_code: 0,
  fs: {},
  started_at: new Date(0).toISOString(),
  finished_at: new Date(1000).toISOString(),
}

describe("jobs.reportResult — succeeded path", () => {
  it("transitions session job → succeeded inside a transaction and marks terminal_session deleted", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-1",
        runnerId: "r-1",
        mode: "session",
        terminalSessionId: 42,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    expect(updateTableSpy.mock.calls[0]?.[0]).toBe(executionJobs)
    expect(updateTableSpy.mock.calls[1]?.[0]).toBe(terminalSessions)

    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("succeeded")
    expect(jobSet.result).toEqual(successOutcome)
    expect(jobSet.finishedAt).toBeInstanceOf(Date)
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")

    const sessionSet = updateSetSpy.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >
    expect(sessionSet.deletedAt).toBeInstanceOf(Date)
  })
})

describe("jobs.reportResult — failed path", () => {
  it("transitions session job → failed and soft-deletes the terminal_session", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-1",
        runnerId: "r-1",
        mode: "session",
        terminalSessionId: 77,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: { status: "failed", error: "container died" },
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    expect(updateTableSpy.mock.calls[0]?.[0]).toBe(executionJobs)
    expect(updateTableSpy.mock.calls[1]?.[0]).toBe(terminalSessions)

    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("failed")
    expect(jobSet.errorMessage).toBe("container died")
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")

    const sessionSet = updateSetSpy.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >
    expect(sessionSet.deletedAt).toBeInstanceOf(Date)
  })
})

describe("jobs.reportResult — cancelled path", () => {
  it("marks session job cancelled and soft-deletes the terminal_session", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-1",
        runnerId: "r-1",
        mode: "session",
        terminalSessionId: 88,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: { status: "cancelled" },
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    expect(updateTableSpy.mock.calls[0]?.[0]).toBe(executionJobs)
    expect(updateTableSpy.mock.calls[1]?.[0]).toBe(terminalSessions)

    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("cancelled")
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })
})

describe("jobs.reportResult — TOCTOU 0-rows-affected guard", () => {
  it("skips terminal_session update when a concurrent transition already completed the job", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: 42,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ runnerId: "r-1", status: "cancelled" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: { status: "failed", error: "late push" },
    })

    expect(result).toEqual({ acked: true })
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
  })

  it("throws FORBIDDEN when job ownership changed mid-flight", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "session",
          terminalSessionId: 42,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ runnerId: "r-other", status: "running" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-1",
        outcome: { status: "cancelled" },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
  })
})

describe("jobs.reportResult — idempotency", () => {
  it("returns acked:true without writing when the job is already terminal", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-1",
        runnerId: "r-1",
        mode: "session",
        terminalSessionId: 42,
        status: "cancelled",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: { status: "cancelled" },
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("returns acked:true without throwing when the job does not exist", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "missing-job",
      outcome: { status: "cancelled" },
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).not.toHaveBeenCalled()
  })
})

describe("jobs.reportResult — auth & runner ownership", () => {
  it("throws UNAUTHORIZED for non-runner actors", async () => {
    const caller = jobsRouter.createCaller({ actor: "website" })
    await expect(
      caller.reportResult({
        job_id: "job-1",
        outcome: { status: "cancelled" },
      }),
    ).rejects.toThrow(TRPCError)
  })

  it("throws FORBIDDEN when a different runner reports a job it does not own", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-1",
        runnerId: "r-owner",
        mode: "session",
        terminalSessionId: 42,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-1",
        outcome: { status: "cancelled" },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(transactionSpy).not.toHaveBeenCalled()
  })
})

describe("jobs.reportProgress", () => {
  it("updates execution_job status and lastPushAt for an owned job", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ runnerId: "r-1" }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportProgress({
      job_id: "job-1",
      state: "running",
    })

    expect(result).toEqual({ acked: true })
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("running")
    expect(setArg.lastPushAt).toBeInstanceOf(Date)
  })

  it("returns acked:true without writing when job does not exist", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportProgress({
      job_id: "missing",
      state: "accepted",
    })

    expect(result).toEqual({ acked: true })
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("throws FORBIDDEN when called by a runner that does not own the job", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ runnerId: "r-other" }])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportProgress({
        job_id: "job-1",
        state: "starting",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(updateTableSpy).not.toHaveBeenCalled()
  })
})
