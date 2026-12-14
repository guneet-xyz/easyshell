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
    MAX_ATTEMPTS: 3,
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

vi.mock("../../src/services/problems", () => ({
  getProblemSlugFromId: vi.fn().mockResolvedValue("list-files"),
  getProblemInfo: vi.fn().mockResolvedValue({
    testcases: [
      {
        id: 1,
        expected_stdout: "hello\n",
        // `expected_*` fields are optional() in problems schema — undefined
        // means "do not check this" in passed-check.ts.
        expected_stderr: undefined,
        expected_exit_code: undefined,
        expected_fs: undefined,
      },
    ],
  }),
}))

// ── Drizzle chain mock ──────────────────────────────────────────────────────
type AnyFn = (...args: unknown[]) => unknown

// SELECT chain (`db.select(cols?).from(tbl).where(cond).limit(n)` → Promise<rows[]>)
const selectColumnsSpy = vi.fn<AnyFn>()
const selectFromSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const selectLimitSpy = vi.fn<AnyFn>()

// INSERT chain (`db.insert(tbl).values(vals).onConflictDoNothing()`)
const insertTableSpy = vi.fn<AnyFn>()
const insertValuesSpy = vi.fn<AnyFn>()
const onConflictDoNothingSpy = vi.fn<AnyFn>().mockResolvedValue([])

// UPDATE chain (`db.update(tbl).set(vals).where(cond)[.returning(cols)]`)
const updateTableSpy = vi.fn<AnyFn>()
const updateSetSpy = vi.fn<AnyFn>()
const updateWhereSpy = vi.fn<AnyFn>().mockResolvedValue([])
const updateReturningSpy = vi.fn<AnyFn>().mockResolvedValue([{ id: "job-1" }])
const transactionSpy = vi.fn<AnyFn>()

vi.mock("../../src/db", () => {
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
  const insertChain = {
    values: (vals: unknown) => {
      insertValuesSpy(vals)
      const p: Promise<unknown[]> & {
        onConflictDoNothing?: typeof onConflictDoNothingSpy
      } = Promise.resolve([])
      p.onConflictDoNothing = onConflictDoNothingSpy
      return p
    },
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
      return selectChain
    },
    insert: (table: unknown) => {
      insertTableSpy(table)
      return insertChain
    },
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

beforeEach(() => {
  selectColumnsSpy.mockReset()
  selectFromSpy.mockReset()
  selectWhereSpy.mockReset()
  selectLimitSpy.mockReset().mockResolvedValue([])
  insertTableSpy.mockReset()
  insertValuesSpy.mockReset()
  onConflictDoNothingSpy.mockReset().mockResolvedValue([])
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
  stdout: "hello\n",
  stderr: "",
  exit_code: 0,
  fs: {},
  started_at: new Date(0).toISOString(),
  finished_at: new Date(1000).toISOString(),
}

// Note (#526): reportResult and reportProgress enforce runner ownership
// (job.runnerId === ctx.runnerId), and reportResult now executes the
// conditional execution_job UPDATE FIRST inside db.transaction before any
// downstream submission_testcase / queue / terminal_session writes.
describe("jobs.reportResult — succeeded path", () => {
  it("transitions job → succeeded first inside a transaction, then inserts submission_testcase + flips queue → finished", async () => {
    // 1st select: job lookup; 2nd select: submission lookup (before transaction)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ problemId: 5 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)

    // INSERT submission_testcases (via .values().onConflictDoNothing())
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    expect(insertValuesSpy).toHaveBeenCalledTimes(1)
    expect(onConflictDoNothingSpy).toHaveBeenCalledTimes(1)
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.submissionId).toBe(1)
    expect(insertedRow.testcaseId).toBe(1)
    expect(insertedRow.stdout).toBe("hello\n")
    expect(insertedRow.exitCode).toBe(0)
    expect(insertedRow.passed).toBe(true) // expected_stdout matches

    // TWO updates inside the transaction: executionJobs FIRST, then queue
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("succeeded")
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("finished")

    // TOCTOU guard: executionJobs UPDATE filters by job id, runner_id, AND IN_FLIGHT_STATUSES.
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })
})

describe("jobs.reportResult — timed-out run", () => {
  it("never passes a negative exit code, even when the output matches", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-2",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ problemId: 5 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-2",
      outcome: { ...successOutcome, exit_code: -1 },
    })

    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.exitCode).toBe(-1)
    expect(insertedRow.passed).toBe(false)
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("finished")
  })
})

describe("jobs.reportResult — failed path", () => {
  it("transitions job → failed first inside a transaction, then requeues queue row when attempts < MAX_ATTEMPTS", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ attempts: 1 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-1",
      outcome: { status: "failed", error: "boom" },
    })

    expect(transactionSpy).toHaveBeenCalledTimes(1)
    // No synthetic-fail insert when re-queueing
    expect(insertTableSpy).not.toHaveBeenCalled()

    // Two updates inside transaction: executionJobs → failed FIRST, then queue → pending
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("failed")
    expect(jobSet.errorMessage).toBe("boom")

    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("pending")
    expect(queueSet.claimedAt).toBeNull()
    expect(queueSet.claimedBy).toBeNull()
    expect(queueSet.lastError).toBe("boom")

    // TOCTOU guard: executionJobs UPDATE filters by runner_id AND IN_FLIGHT_STATUSES.
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })

  it("writes synthetic fail + sets queue → failed at MAX_ATTEMPTS", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-1",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ attempts: 3 }]) // env.MAX_ATTEMPTS = 3

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-1",
      outcome: { status: "failed", error: "kaboom" },
    })

    // Synthetic fail row inserted
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    expect(insertValuesSpy).toHaveBeenCalledTimes(1)
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.exitCode).toBe(-1)
    expect(insertedRow.stderr as string).toContain("max attempts exceeded")

    // executionJobs → failed FIRST, then queue → failed (not pending)
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("failed")
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("failed")
  })
})

describe("jobs.reportResult — cancelled path", () => {
  it("marks executionJobs as cancelled inside a transaction", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-1",
        runnerId: "r-1",
        mode: "submission",
        submissionId: 1,
        testcaseId: 1,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-1",
      outcome: { status: "cancelled" },
    })

    expect(transactionSpy).toHaveBeenCalledTimes(1)
    // Only the execution job is updated; queue is untouched
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("cancelled")
    expect(insertTableSpy).not.toHaveBeenCalled()

    // TOCTOU guard: executionJobs UPDATE filters by runner_id AND IN_FLIGHT_STATUSES.
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })

  it("soft-deletes the terminal_session row when a session job is cancelled (e.g. idle reaped)", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-sess-1",
        runnerId: "r-1",
        mode: "session",
        submissionId: null,
        testcaseId: null,
        terminalSessionId: 42,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-sess-1",
      outcome: { status: "cancelled" },
    })

    expect(res).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("cancelled")
    const sessionSet = updateSetSpy.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >
    expect(sessionSet.deletedAt).toBeInstanceOf(Date)
  })
})

describe("jobs.reportResult — TOCTOU 0-rows-affected guard", () => {
  it("succeeded: performs zero downstream writes when conditional UPDATE affects 0 rows (concurrent terminal transition)", async () => {
    // 1st select: initial job lookup; 2nd select: submission lookup; 3rd select: mid-flight recheck
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-race-ok",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ problemId: 5 }])
      .mockResolvedValueOnce([{ runnerId: "r-1", status: "lost" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-race-ok",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    // Only the guarded executionJobs UPDATE ran; no submission_testcase insert and no queue update.
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })

  it("succeeded: throws FORBIDDEN with zero downstream writes if ownership changed mid-flight", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-race-owner",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ problemId: 5 }])
      .mockResolvedValueOnce([{ runnerId: "r-2", status: "running" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-race-owner",
        outcome: successOutcome,
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("failed: performs zero downstream writes (no synthetic fail, no queue update, no session delete) when conditional UPDATE affects 0 rows", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-race-fail",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ runnerId: "r-1", status: "lost" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-race-fail",
      outcome: { status: "failed", error: "late failure" },
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })

  it("failed (session): throws FORBIDDEN without soft-deleting terminal_sessions if ownership changed mid-flight", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-race-fail-sess",
          runnerId: "r-1",
          mode: "session",
          submissionId: null,
          testcaseId: null,
          terminalSessionId: 77,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ runnerId: "r-2", status: "running" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-race-fail-sess",
        outcome: { status: "failed", error: "container died" },
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("cancelled: does not soft-delete terminal_sessions when conditional UPDATE affects 0 rows", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-race-cancel",
          runnerId: "r-1",
          mode: "session",
          submissionId: null,
          testcaseId: null,
          terminalSessionId: 42,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ runnerId: "r-1", status: "cancelled" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-race-cancel",
      outcome: { status: "cancelled" },
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })

  it("cancelled: throws FORBIDDEN without soft-deleting terminal_sessions if ownership changed mid-flight", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-race-cancel-owner",
          runnerId: "r-1",
          mode: "session",
          submissionId: null,
          testcaseId: null,
          terminalSessionId: 42,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ runnerId: "r-2", status: "running" }])
    updateReturningSpy.mockResolvedValueOnce([])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-race-cancel-owner",
        outcome: { status: "cancelled" },
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })
})

describe("jobs.reportResult — idempotency", () => {
  it("is a no-op when the job is already in a terminal state", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-1",
        runnerId: "r-1",
        mode: "submission",
        submissionId: 1,
        testcaseId: 1,
        status: "succeeded", // already terminal
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    // The initial select for the job is the only DB call.
    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("acks gracefully when the job row is missing", async () => {
    selectLimitSpy.mockResolvedValueOnce([]) // job not found

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-missing",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })
})

describe("jobs.reportResult — auth & runner ownership", () => {
  it("rejects when actor is not runner (UNAUTHORIZED)", async () => {
    const caller = jobsRouter.createCaller({ actor: "unauth" })
    await expect(
      caller.reportResult({ job_id: "job-1", outcome: successOutcome }),
    ).rejects.toThrow(/Runner credentials required|UNAUTHORIZED/)
  })

  it("rejects when runnerId is missing (UNAUTHORIZED)", async () => {
    const caller = jobsRouter.createCaller({ actor: "runner" })
    await expect(
      caller.reportResult({ job_id: "job-1", outcome: successOutcome }),
    ).rejects.toThrow(/Runner credentials required|UNAUTHORIZED/)
  })

  it("rejects cross-runner spoofing on succeeded submission job with FORBIDDEN and no mutations", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-other",
        runnerId: "r-2",
        mode: "submission",
        submissionId: 1,
        testcaseId: 1,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({ job_id: "job-other", outcome: successOutcome }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("rejects cross-runner spoofing on session job cancellation with FORBIDDEN without soft-deleting terminal_sessions", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-sess-other",
        runnerId: "r-2",
        mode: "session",
        submissionId: null,
        testcaseId: null,
        terminalSessionId: 99,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-sess-other",
        outcome: { status: "cancelled" },
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("rejects reporting result for an unassigned job with FORBIDDEN and no mutations", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-unassigned",
        runnerId: "unassigned",
        mode: "submission",
        submissionId: 1,
        testcaseId: 1,
        status: "dispatched",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-unassigned",
        outcome: { status: "failed", error: "spoofed" },
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("rejects cross-runner calls even when the target job is already terminal", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-terminal-other",
        runnerId: "r-2",
        mode: "submission",
        submissionId: 1,
        testcaseId: 1,
        status: "succeeded",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportResult({
        job_id: "job-terminal-other",
        outcome: successOutcome,
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })
})

describe("jobs.reportProgress", () => {
  it("maps state=accepted → status=accepted in the UPDATE for the owning runner", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ runnerId: "r-1" }])
    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportProgress({
      job_id: "job-1",
      state: "accepted",
    })

    expect(result).toEqual({ acked: true })
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("accepted")
    expect(setArg.lastPushAt).toBeInstanceOf(Date)

    // TOCTOU guard: UPDATE filters by runner_id in addition to job id + in-flight status.
    const whereArg = renderWhere(updateWhereSpy.mock.calls[0]?.[0])
    expect(whereArg.sql).toContain('"runner_id"')
    expect(whereArg.params).toContain("r-1")
  })

  it("maps state=running → status=running in the UPDATE", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ runnerId: "r-1" }])
    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportProgress({ job_id: "job-1", state: "running" })

    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("running")
  })

  it("maps state=starting → status=running in the UPDATE", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ runnerId: "r-1" }])
    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportProgress({ job_id: "job-1", state: "starting" })

    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("running")
  })

  it("acks gracefully when the job row is missing without issuing an UPDATE", async () => {
    selectLimitSpy.mockResolvedValueOnce([])
    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportProgress({
      job_id: "job-missing",
      state: "running",
    })

    expect(result).toEqual({ acked: true })
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("rejects cross-runner spoofing with FORBIDDEN without issuing an UPDATE", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ runnerId: "r-2" }])
    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportProgress({ job_id: "job-other", state: "running" }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("rejects progress updates on an unassigned job with FORBIDDEN without issuing an UPDATE", async () => {
    selectLimitSpy.mockResolvedValueOnce([{ runnerId: "unassigned" }])
    const caller = jobsRouter.createCaller(runnerCtx)
    await expect(
      caller.reportProgress({ job_id: "job-unassigned", state: "accepted" }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    } satisfies Partial<TRPCError>)

    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("rejects unauthenticated callers (UNAUTHORIZED)", async () => {
    const caller = jobsRouter.createCaller({ actor: "unauth" })
    await expect(
      caller.reportProgress({ job_id: "job-1", state: "accepted" }),
    ).rejects.toThrow()
  })
})
