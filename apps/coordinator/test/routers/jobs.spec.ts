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

const logWarnSpy = vi.fn()

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: logWarnSpy,
    error: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

// Note (#602): jobs.reportResult now loads the full cached problem entry via
// findProblemEntryById + getSidecarForTestcase so it can check verify_script,
// sidecar.verify_via_admin_sock, and grading_mode and fail closed when a
// required verify_result is missing.
const defaultProblemEntry = {
  info: {
    id: 5,
    slug: "list-files",
    grading_mode: "script" as const,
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
  },
}

const findProblemEntryByIdSpy = vi
  .fn<(...args: unknown[]) => Promise<unknown>>()
  .mockResolvedValue(defaultProblemEntry)

vi.mock("../../src/services/problems", () => ({
  findProblemEntryById: (...args: unknown[]) =>
    findProblemEntryByIdSpy(...args),
  getSidecarForTestcase: (
    entry:
      | { sidecars?: Record<string, { verify_via_admin_sock?: boolean }> }
      | null
      | undefined,
    testcaseId: number | null | undefined,
  ) => {
    if (!entry?.sidecars || testcaseId == null) return undefined
    return entry.sidecars[String(testcaseId)]
  },
}))

// ── Drizzle chain mock ──────────────────────────────────────────────────────
type AnyFn = (...args: unknown[]) => unknown

// SELECT chain (`db.select(cols?).from(tbl)[.leftJoin(tbl, on)].where(cond)[.limit(n)]` → Promise<rows[]>)
const selectColumnsSpy = vi.fn<AnyFn>()
const selectFromSpy = vi.fn<AnyFn>()
const selectLeftJoinSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const selectWhereThenSpy = vi.fn<AnyFn>().mockResolvedValue([])
const selectLimitSpy = vi.fn<AnyFn>()

// INSERT chain (`db.insert(tbl).values(vals)[.onConflictDoNothing() | .onConflictDoUpdate(cfg)]`)
const insertTableSpy = vi.fn<AnyFn>()
const insertValuesSpy = vi.fn<AnyFn>()
const onConflictDoNothingSpy = vi.fn<AnyFn>().mockResolvedValue([])
const onConflictDoUpdateSpy = vi.fn<AnyFn>().mockResolvedValue([])
const testcaseOnConflictDoUpdateSpy = vi.fn<AnyFn>().mockResolvedValue([])
const dailyActivityOnConflictDoUpdateSpy = vi.fn<AnyFn>().mockResolvedValue([])

// UPDATE chain (`db.update(tbl).set(vals).where(cond)[.returning(cols)]`)
const updateTableSpy = vi.fn<AnyFn>()
const updateSetSpy = vi.fn<AnyFn>()
const updateWhereSpy = vi.fn<AnyFn>().mockResolvedValue([])
const updateReturningSpy = vi.fn<AnyFn>().mockResolvedValue([{ id: "job-1" }])
const transactionSpy = vi.fn<AnyFn>()

vi.mock("../../src/db", () => {
  type Then = (
    onResolve: (v: unknown) => unknown,
    onReject?: (e: unknown) => unknown,
  ) => Promise<unknown>

  const makeSelectChain = () => {
    const chain: {
      from: (table: unknown) => typeof chain
      leftJoin: (table: unknown, on: unknown) => typeof chain
      where: (cond: unknown) => typeof chain
      limit: (n: number) => unknown
      then: Then
    } = {
      from: (table: unknown) => {
        selectFromSpy(table)
        return chain
      },
      leftJoin: (table: unknown, on: unknown) => {
        selectLeftJoinSpy(table, on)
        return chain
      },
      where: (cond: unknown) => {
        selectWhereSpy(cond)
        return chain
      },
      limit: (n: number) => {
        const rows = selectLimitSpy(n) as Promise<unknown>
        return Object.assign(rows, { for: () => rows })
      },
      then: (onResolve, onReject) =>
        (selectWhereThenSpy() as Promise<unknown>).then(onResolve, onReject),
    }
    return chain
  }
  const makeInsertChain = (table: unknown) => ({
    values: (vals: unknown) => {
      insertValuesSpy(vals)
      const p: Promise<unknown[]> & {
        onConflictDoNothing?: typeof onConflictDoNothingSpy
        onConflictDoUpdate?: typeof onConflictDoUpdateSpy
      } = Promise.resolve([])
      p.onConflictDoNothing = onConflictDoNothingSpy
      p.onConflictDoUpdate = ((cfg: unknown) => {
        onConflictDoUpdateSpy(cfg)
        const tableName =
          table && typeof table === "object"
            ? (table as Record<symbol, unknown>)[Symbol.for("drizzle:BaseName")]
            : undefined
        if (tableName === "submission_testcase") {
          const written = testcaseOnConflictDoUpdateSpy(cfg) as Promise<unknown>
          return Object.assign(written, {
            returning: () => written.then(() => [{ submissionId: 1 }]),
          })
        }
        return dailyActivityOnConflictDoUpdateSpy(cfg)
      }) as typeof onConflictDoUpdateSpy
      return p
    },
  })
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
    insert: (table: unknown) => {
      insertTableSpy(table)
      return makeInsertChain(table)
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
const { userDailyActivity } = await import("@easyshell/db/schema")

beforeEach(() => {
  logWarnSpy.mockReset()
  findProblemEntryByIdSpy.mockReset().mockResolvedValue(defaultProblemEntry)
  selectColumnsSpy.mockReset()
  selectFromSpy.mockReset()
  selectLeftJoinSpy.mockReset()
  selectWhereSpy.mockReset()
  selectWhereThenSpy.mockReset().mockResolvedValue([])
  selectLimitSpy.mockReset().mockResolvedValue([])
  insertTableSpy.mockReset()
  insertValuesSpy.mockReset()
  onConflictDoNothingSpy.mockReset().mockResolvedValue([])
  onConflictDoUpdateSpy.mockReset().mockResolvedValue([])
  testcaseOnConflictDoUpdateSpy.mockReset().mockResolvedValue([])
  dailyActivityOnConflictDoUpdateSpy.mockReset().mockResolvedValue([])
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
// Note (#530): on a passing submission testcase, after the atomic transaction
// commits, reportResult checks if all queued testcases for that submission
// are finished+passed and upserts `user_daily_activity` scoped to the
// submission's single UTC date window.
describe("jobs.reportResult — succeeded path", () => {
  it("transitions job → succeeded first inside a transaction, then inserts submission_testcase + flips queue → finished + upserts daily activity when all testcases passed", async () => {
    const submittedAt = new Date("2026-12-14T15:30:00.000Z")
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
      .mockResolvedValueOnce([{ problemId: 5, userId: "user-1", submittedAt }])
    // Post-commit selects: 1st = queue LEFT JOIN submission_testcase, 2nd = date-bounded count
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 2 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-1",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)

    // 2 inserts: submission_testcases (inside tx) + user_daily_activity (post-commit)
    expect(insertTableSpy).toHaveBeenCalledTimes(2)
    expect(insertValuesSpy).toHaveBeenCalledTimes(2)
    expect(testcaseOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.submissionId).toBe(1)
    expect(insertedRow.testcaseId).toBe(1)
    expect(insertedRow.stdout).toBe("hello\n")
    expect(insertedRow.exitCode).toBe(0)
    expect(insertedRow.passed).toBe(true) // expected_stdout matches

    // Daily activity upsert targets user_daily_activity for the submission's UTC date
    expect(insertTableSpy.mock.calls[1]?.[0]).toBe(userDailyActivity)
    expect(insertValuesSpy.mock.calls[1]?.[0]).toMatchObject({
      userId: "user-1",
      activityDate: "2026-12-14",
      solvesCount: 2,
    })
    expect(dailyActivityOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)

    // Verify date-bounded SQL window on the daily solve count query
    const dayCountWhere = renderWhere(
      selectWhereSpy.mock.calls[selectWhereSpy.mock.calls.length - 1]?.[0],
    )
    expect(dayCountWhere.sql).toContain('"submitted_at" >=')
    expect(dayCountWhere.sql).toContain('"submitted_at" <')
    expect(dayCountWhere.params).toContain("2026-12-14T00:00:00.000Z")
    expect(dayCountWhere.params).toContain("2026-12-15T00:00:00.000Z")

    // TWO updates inside the transaction: executionJobs FIRST, then queue
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("succeeded")
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("finished")

    // TOCTOU guard: executionJobs UPDATE filters by job id, runner_id, AND IN_FLIGHT_STATUSES.
    expectInFlightRunnerGuard(updateWhereSpy.mock.calls[0]?.[0], "r-1")
  })

  it("does not upsert user_daily_activity when other testcases are still pending/running (partial submission)", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-partial",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 10,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T10:00:00.000Z"),
        },
      ])
    // Testcase 1 finished+passed, testcase 2 still running
    selectWhereThenSpy.mockResolvedValueOnce([
      { status: "finished", passed: true },
      { status: "running", passed: null },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-partial",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    // Only submission_testcases was inserted; user_daily_activity was NOT touched.
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("does not upsert user_daily_activity when another testcase failed", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-other-fail",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 11,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T10:00:00.000Z"),
        },
      ])
    selectWhereThenSpy.mockResolvedValueOnce([
      { status: "finished", passed: true },
      { status: "finished", passed: false },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-other-fail",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("does not query or upsert user_daily_activity when the reported testcase itself failed", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-wrong-out",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 12,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T10:00:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-wrong-out",
      outcome: { ...successOutcome, stdout: "wrong\n" },
    })

    expect(result).toEqual({ acked: true })
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    expect(selectLeftJoinSpy).not.toHaveBeenCalled()
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("still acks cleanly if the post-commit daily activity upsert throws", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-da-err",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 13,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T10:00:00.000Z"),
        },
      ])
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 1 }])
    dailyActivityOnConflictDoUpdateSpy.mockRejectedValueOnce(
      new Error("transient db error"),
    )

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-da-err",
      outcome: successOutcome,
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(dailyActivityOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
  })

  it("stores verificationResult and combines computePassed && verify_result.passed when verify_result is present", async () => {
    const verifyPass = {
      passed: true,
      score: 2,
      max_score: 2,
      checks: [{ name: "state check", passed: true }],
    }
    const submittedAt = new Date("2026-12-14T15:30:00.000Z")
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-verify-pass",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 20,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ problemId: 5, userId: "user-1", submittedAt }])
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 1 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-verify-pass",
      outcome: { ...successOutcome, verify_result: verifyPass },
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(true)
    expect(insertedRow.verificationResult).toEqual(verifyPass)
  })

  it("fails the testcase when computePassed is true but verify_result.passed is false", async () => {
    const verifyFail = {
      passed: false,
      score: 0,
      max_score: 1,
      checks: [{ name: "check", passed: false, message: "bad permissions" }],
    }
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-verify-fail",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 21,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-verify-fail",
      outcome: { ...successOutcome, verify_result: verifyFail },
    })

    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.verificationResult).toEqual(verifyFail)
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("fails the testcase when verify_result.passed is true but computePassed is false", async () => {
    const verifyPass = {
      passed: true,
      score: 1,
      max_score: 1,
      checks: [{ name: "check", passed: true }],
    }
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-static-fail",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 22,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-static-fail",
      outcome: {
        ...successOutcome,
        stdout: "wrong\n",
        verify_result: verifyPass,
      },
    })

    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.verificationResult).toEqual(verifyPass)
  })
})

describe("jobs.reportResult — PostgreSQL NUL-byte sanitization", () => {
  it("strips NUL bytes from gzip fs snapshot, stdout, stderr, and verify_result while preserving present.tar.gz key and grading unwrap-the-present as passed: false", async () => {
    const unwrapProblemEntry = {
      info: {
        id: 59,
        slug: "unwrap-the-present",
        grading_mode: "script" as const,
        testcases: [
          {
            id: 1,
            expected_stdout: undefined,
            expected_stderr: undefined,
            expected_exit_code: undefined,
            expected_fs: {
              "card.txt": "Happy Birthday!\n",
              "box/socks.txt": "warm\n",
            },
          },
        ],
      },
    }
    findProblemEntryByIdSpy.mockResolvedValueOnce(unwrapProblemEntry)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-gzip-nul",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 590,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 59,
          userId: "user-1",
          submittedAt: new Date("2026-12-20T12:00:00.000Z"),
        },
      ])

    const gzipBytes = Buffer.from([
      0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0xff, 0x4b, 0xcb,
      0xcf, 0x07, 0x00, 0x21, 0x65, 0x73, 0x8c, 0x03, 0x00, 0x00, 0x00,
    ]).toString("utf8")
    expect(gzipBytes).toContain("\u0000")

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-gzip-nul",
      outcome: {
        ...successOutcome,
        stdout: "extracted\u0000ok\n",
        stderr: "warn\u0000ing\n",
        fs: {
          "card.txt": "Happy Birthday!\n",
          "box/socks.txt": "warm\n",
          // Learner forgot `rm present.tar.gz` — archive binary remains in /home
          "present.tar.gz": gzipBytes,
        },
        verify_result: {
          passed: false,
          score: 0,
          max_score: 1,
          checks: [
            {
              name: "archive removed",
              passed: false,
              message: "found present.tar.gz\u0000 still in /home",
            },
          ],
        },
      },
    })

    expect(res).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)

    // Verify execution_job.result JSONB has zero NUL bytes and preserves present.tar.gz key
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("succeeded")
    const serializedJobResult = JSON.stringify(jobSet.result)
    expect(serializedJobResult).not.toContain("\\u0000")
    expect(serializedJobResult).not.toContain("\u0000")
    expect(
      Object.keys((jobSet.result as { fs: Record<string, string> }).fs),
    ).toContain("present.tar.gz")

    // Verify submission_testcase insert values & onConflictDoUpdate set
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.stdout).toBe("extractedok\n")
    expect(insertedRow.stderr).toBe("warning\n")
    expect(Object.keys(insertedRow.fs as Record<string, string>)).toContain(
      "present.tar.gz",
    )
    expect(JSON.stringify(insertedRow.fs)).not.toContain("\\u0000")
    expect(JSON.stringify(insertedRow.verificationResult)).not.toContain(
      "\\u0000",
    )
    expect(
      (
        insertedRow.verificationResult as {
          checks: Array<{ message?: string }>
        }
      ).checks[0]?.message,
    ).toBe("found present.tar.gz still in /home")

    const conflictCfg = testcaseOnConflictDoUpdateSpy.mock.calls[0]?.[0] as {
      set: Record<string, unknown>
    }
    expect(conflictCfg.set.stdout).toBe("extractedok\n")
    expect(conflictCfg.set.stderr).toBe("warning\n")
    expect(JSON.stringify(conflictCfg.set.fs)).not.toContain("\\u0000")
    expect(JSON.stringify(conflictCfg.set.verificationResult)).not.toContain(
      "\\u0000",
    )

    // Queue flipped cleanly to finished, no daily solve recorded
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("finished")
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("grades stdout against raw runner output before NUL stripping so NUL-polluted stdout does not falsely pass", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-nul-stdout",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 591,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-20T12:00:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-nul-stdout",
      outcome: {
        ...successOutcome,
        // Default testcase expects "hello\n" — NUL byte must fail computePassed!
        stdout: "hel\u0000lo\n",
      },
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.stdout).toBe("hello\n")
  })

  it("grades expected_fs against raw runner output before NUL stripping so NUL-polluted files do not falsely pass", async () => {
    findProblemEntryByIdSpy.mockResolvedValueOnce({
      info: {
        id: 59,
        slug: "unwrap-the-present",
        grading_mode: "script" as const,
        testcases: [
          {
            id: 1,
            expected_stdout: undefined,
            expected_stderr: undefined,
            expected_exit_code: undefined,
            expected_fs: {
              "card.txt": "HappyBirthday!\n",
            },
          },
        ],
      },
    })
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-nul-fs-bypass",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 593,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 59,
          userId: "user-1",
          submittedAt: new Date("2026-12-20T12:00:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-nul-fs-bypass",
      outcome: {
        ...successOutcome,
        // After NUL stripping this equals expected_fs["card.txt"], so grading
        // MUST evaluate raw fs first and reject it as passed: false.
        fs: {
          "card.txt": "Happy\u0000Birthday!\n",
        },
      },
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.fs).toEqual({ "card.txt": "HappyBirthday!\n" })
    expect(JSON.stringify(insertedRow.fs)).not.toContain("\\u0000")

    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(JSON.stringify(jobSet.result)).not.toContain("\\u0000")
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("strips NUL bytes from failed outcome error before writing execution_job, queue, and synthetic fail rows", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-fail-nul",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 592,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ attempts: 3 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-fail-nul",
      outcome: { status: "failed", error: "docker\u0000stderr\u0000boom" },
    })

    expect(res).toEqual({ acked: true })
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.errorMessage).toBe("dockerstderrboom")
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.lastError).toBe("dockerstderrboom")
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.stderr).toBe(
      "coordinator: max attempts exceeded (3): dockerstderrboom",
    )
    expect(insertedRow.stderr as string).not.toContain("\u0000")
  })
})

// Note (#602): jobs.reportResult must fail closed whenever a problem/testcase
// requires verification (verify_script, sidecar.verify_via_admin_sock, or
// grading_mode === "live_verify") and outcome.verify_result is missing.
describe("jobs.reportResult — fail-closed required verify_result (#602)", () => {
  const adminSockProblemEntry = {
    info: {
      id: 42,
      slug: "delete-the-evidence",
      grading_mode: "script" as const,
      testcases: [
        {
          id: 1,
          // Migrated sidecar problems often omit all static expectations,
          // so computePassed() alone would return true for arbitrary output.
          expected_stdout: undefined,
          expected_stderr: undefined,
          expected_exit_code: undefined,
          expected_fs: undefined,
        },
        {
          id: 2,
          expected_stdout: "hello\n",
          expected_stderr: undefined,
          expected_exit_code: undefined,
          expected_fs: undefined,
        },
      ],
    },
    sidecars: {
      "1": {
        image: "easyshell-problems/delete-the-evidence-1-sidecar",
        alias: "api",
        memory_mb: 32,
        cpus: 0.1,
        pids_limit: 64,
        read_only: true,
        verify_via_admin_sock: true,
      },
    },
  }

  const verifyScriptProblemEntry = {
    info: {
      id: 43,
      slug: "custom-verify-problem",
      grading_mode: "script" as const,
      testcases: [
        {
          id: 1,
          expected_stdout: "hello\n",
          expected_stderr: undefined,
          expected_exit_code: undefined,
          expected_fs: undefined,
        },
      ],
    },
    verify_script: "#!/bin/sh\necho '{\"passed\":true}'\n",
  }

  it("fails closed (never passes, never records daily solve) when verify_via_admin_sock is true and verify_result is missing", async () => {
    findProblemEntryByIdSpy.mockResolvedValueOnce(adminSockProblemEntry)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-admin-sock-missing",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 100,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 42,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-admin-sock-missing",
      outcome: {
        ...successOutcome,
        stdout: "arbitrary output",
      },
    })

    expect(res).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    // Only submission_testcases was inserted; user_daily_activity was NOT touched.
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.verificationResult).toBeUndefined()
    expect(selectLeftJoinSpy).not.toHaveBeenCalled()
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
    expect(logWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job-admin-sock-missing",
        problem_id: 42,
        problem_slug: "delete-the-evidence",
        requires_admin_sock: true,
        requires_verify_script: false,
      }),
      "reportResult.missing-required-verify-result",
    )
  })

  it("fails closed (never passes, never records daily solve) when verify_script is defined and verify_result is missing", async () => {
    findProblemEntryByIdSpy.mockResolvedValueOnce(verifyScriptProblemEntry)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-verify-script-missing",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 101,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 43,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-verify-script-missing",
      // Matches expected_stdout ("hello\n"), so computePassed alone would be true.
      outcome: successOutcome,
    })

    expect(res).toEqual({ acked: true })
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(selectLeftJoinSpy).not.toHaveBeenCalled()
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
    expect(logWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job-verify-script-missing",
        problem_id: 43,
        problem_slug: "custom-verify-problem",
        requires_verify_script: true,
        requires_admin_sock: false,
      }),
      "reportResult.missing-required-verify-result",
    )
  })

  it("fails closed when grading_mode is live_verify and verify_result is missing", async () => {
    findProblemEntryByIdSpy.mockResolvedValueOnce({
      info: {
        id: 44,
        slug: "live-lab",
        grading_mode: "live_verify" as const,
        testcases: [{ id: 1 }],
      },
    })
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-live-verify-missing",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 102,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 44,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-live-verify-missing",
      outcome: successOutcome,
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
    expect(logWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ job_id: "job-live-verify-missing" }),
      "reportResult.missing-required-verify-result",
    )
  })

  it("fails closed when the problem entry is missing from the bundled catalog", async () => {
    findProblemEntryByIdSpy.mockResolvedValueOnce(null)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-missing-problem",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 103,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 999,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-missing-problem",
      outcome: successOutcome,
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
    expect(logWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job-missing-problem",
        problem_id: 999,
      }),
      "reportResult.problem-not-found",
    )
  })

  it("passes when verify_via_admin_sock is true and valid verify_result.passed is true (and records daily solve)", async () => {
    const verifyPass = {
      passed: true,
      score: 1,
      max_score: 1,
      checks: [{ name: "sidecar /_verify", passed: true }],
    }
    findProblemEntryByIdSpy.mockResolvedValueOnce(adminSockProblemEntry)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-admin-sock-pass",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 104,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 42,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 1 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-admin-sock-pass",
      outcome: { ...successOutcome, verify_result: verifyPass },
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(true)
    expect(insertedRow.verificationResult).toEqual(verifyPass)
    expect(dailyActivityOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
    expect(logWarnSpy).not.toHaveBeenCalled()
  })

  it("fails when verify_via_admin_sock is true and verify_result.passed is false", async () => {
    const verifyFail = {
      passed: false,
      score: 0,
      max_score: 1,
      checks: [
        { name: "sidecar /_verify", passed: false, message: "not deleted" },
      ],
    }
    findProblemEntryByIdSpy.mockResolvedValueOnce(adminSockProblemEntry)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-admin-sock-fail",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 105,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 42,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-admin-sock-fail",
      outcome: { ...successOutcome, verify_result: verifyFail },
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(false)
    expect(insertedRow.verificationResult).toEqual(verifyFail)
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("passes when verify_script is defined, computePassed is true, and verify_result.passed is true", async () => {
    const verifyPass = {
      passed: true,
      score: 2,
      max_score: 2,
      checks: [{ name: "script check", passed: true }],
    }
    findProblemEntryByIdSpy.mockResolvedValueOnce(verifyScriptProblemEntry)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-verify-script-pass",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 106,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 43,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 1 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-verify-script-pass",
      outcome: { ...successOutcome, verify_result: verifyPass },
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(true)
    expect(insertedRow.verificationResult).toEqual(verifyPass)
    expect(dailyActivityOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
  })

  it("continues grading normally via computePassed when sidecar has verify_via_admin_sock: false and verify_result is omitted", async () => {
    findProblemEntryByIdSpy.mockResolvedValueOnce({
      info: {
        id: 45,
        slug: "get-it-curl",
        grading_mode: "script" as const,
        testcases: [
          {
            id: 1,
            expected_stdout: "hello\n",
            expected_stderr: undefined,
            expected_exit_code: undefined,
            expected_fs: undefined,
          },
        ],
      },
      sidecars: {
        "1": {
          image: "easyshell-problems/get-it-curl-1-sidecar",
          alias: "api",
          memory_mb: 32,
          cpus: 0.1,
          pids_limit: 64,
          read_only: true,
          verify_via_admin_sock: false,
        },
      },
    })
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-sidecar-no-admin-verify",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 107,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 45,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 1 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-sidecar-no-admin-verify",
      outcome: successOutcome,
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(true)
    expect(dailyActivityOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
    expect(logWarnSpy).not.toHaveBeenCalled()
  })

  it("grades testcase without sidecar normally via computePassed even when another testcase on the same problem uses verify_via_admin_sock", async () => {
    findProblemEntryByIdSpy.mockResolvedValueOnce(adminSockProblemEntry)
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-tc2-no-sidecar",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 108,
          testcaseId: 2,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 42,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 1 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    const res = await caller.reportResult({
      job_id: "job-tc2-no-sidecar",
      outcome: successOutcome,
    })

    expect(res).toEqual({ acked: true })
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.passed).toBe(true)
    expect(dailyActivityOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
    expect(logWarnSpy).not.toHaveBeenCalled()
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

describe("jobs.reportResult — OOM-killed run", () => {
  it("marks exit_code 137 / oom_killed as a non-passing testcase and finishes the queue row without requeuing", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-oom",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 1,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-14T15:30:00.000Z"),
        },
      ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-oom",
      outcome: {
        ...successOutcome,
        // Even if stdout matched expected_stdout and expected_exit_code is undefined,
        // an OOM-killed run must never pass.
        stdout: "hello\n",
        stderr: "Process killed: out of memory (exit 137)",
        exit_code: 137,
        oom_killed: true,
      },
    })

    expect(result).toEqual({ acked: true })
    expect(transactionSpy).toHaveBeenCalledTimes(1)

    // Records a failed submission_testcase row (no daily activity upsert).
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.exitCode).toBe(137)
    expect(insertedRow.stderr).toBe("Process killed: out of memory (exit 137)")
    expect(insertedRow.passed).toBe(false)
    expect(dailyActivityOnConflictDoUpdateSpy).not.toHaveBeenCalled()

    // Execution job succeeded and queue row is finished (NOT requeued to pending).
    expect(updateTableSpy).toHaveBeenCalledTimes(2)
    const jobSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(jobSet.status).toBe("succeeded")
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("finished")
  })

  it("never passes exit_code 137 even when oom_killed flag is omitted", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-oom-legacy",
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
      job_id: "job-oom-legacy",
      outcome: {
        ...successOutcome,
        stdout: "hello\n",
        stderr: "Process killed: out of memory (exit 137)",
        exit_code: 137,
      },
    })

    const insertedRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(insertedRow.exitCode).toBe(137)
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
    // Only the job that still holds the queue row may put it back.
    expect(renderWhere(updateWhereSpy.mock.calls[1]?.[0]).params).toEqual([
      1,
      1,
      "running",
      "job-1",
    ])
  })

  it("requeues an at-capacity failure without using an attempt, even at MAX_ATTEMPTS (#692)", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-capacity",
        runnerId: "r-1",
        mode: "submission",
        submissionId: 7,
        testcaseId: 2,
        status: "running",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-capacity",
      outcome: {
        status: "failed",
        error: "runner at capacity: runner insufficient free memory",
        reason: "at_capacity",
      },
    })

    expect(insertTableSpy).not.toHaveBeenCalled()
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet).toMatchObject({
      status: "pending",
      claimedAt: null,
      claimedBy: null,
    })
    expect(renderWhere(queueSet.attempts).sql).toMatch(
      /GREATEST\(.*"attempts" - 1, 0\)/,
    )
  })

  it("gives an attempt back only once when the same at-capacity failure is reported twice (#692)", async () => {
    const job = {
      id: "job-capacity",
      runnerId: "r-1",
      mode: "submission",
      submissionId: 7,
      testcaseId: 2,
      status: "running",
    }
    const report = {
      job_id: "job-capacity",
      outcome: {
        status: "failed" as const,
        error: "runner at capacity: runner insufficient free memory",
        reason: "at_capacity" as const,
      },
    }
    const caller = jobsRouter.createCaller(runnerCtx)

    selectLimitSpy.mockResolvedValueOnce([job])
    await caller.reportResult(report)
    expect(updateTableSpy).toHaveBeenCalledTimes(2)

    // Both reports read the job before either committed: the guarded update
    // matches no row for the second one.
    selectLimitSpy
      .mockResolvedValueOnce([job])
      .mockResolvedValueOnce([{ runnerId: "r-1", status: "failed" }])
    updateReturningSpy.mockResolvedValueOnce([])
    await expect(caller.reportResult(report)).resolves.toEqual({ acked: true })

    // A later replay already sees the terminal status.
    selectLimitSpy.mockResolvedValueOnce([{ ...job, status: "failed" }])
    await expect(caller.reportResult(report)).resolves.toEqual({ acked: true })

    const attemptRefunds = updateSetSpy.mock.calls.filter(
      ([set]) => "attempts" in (set as Record<string, unknown>),
    )
    expect(attemptRefunds).toHaveLength(1)
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("applies MAX_ATTEMPTS to a failure whose message only claims to be at capacity (#692)", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-forged",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 7,
          testcaseId: 2,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([{ attempts: 3 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-forged",
      outcome: {
        status: "failed",
        error: "runner at capacity: runner insufficient free memory",
      },
    })

    expect(insertValuesSpy.mock.calls[0]?.[0]).toMatchObject({ passed: false })
    const queueSet = updateSetSpy.mock.calls[1]?.[0] as Record<string, unknown>
    expect(queueSet.status).toBe("failed")
    expect(queueSet).not.toHaveProperty("attempts")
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

  it("soft-deletes linked terminal_session on idempotent failed recovery push for an already-lost session job", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: "job-lost-sess",
        runnerId: "r-1",
        mode: "session",
        submissionId: null,
        testcaseId: null,
        terminalSessionId: 88,
        status: "lost",
      },
    ])

    const caller = jobsRouter.createCaller(runnerCtx)
    const result = await caller.reportResult({
      job_id: "job-lost-sess",
      outcome: {
        status: "failed",
        error: "container disappeared during runner downtime",
      },
    })

    expect(result).toEqual({ acked: true })
    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const sessionSet = updateSetSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(sessionSet.deletedAt).toBeInstanceOf(Date)
    const whereRendered = renderWhere(updateWhereSpy.mock.calls[0]?.[0])
    expect(whereRendered.sql).toContain('"deleted_at" is null')
    expect(whereRendered.params).toContain(88)
  })

  it("guards submission_testcase onConflictDoUpdate strictly to synthetic MAX_ATTEMPTS rows", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: "job-retry-pass",
          runnerId: "r-1",
          mode: "submission",
          submissionId: 55,
          testcaseId: 1,
          status: "running",
        },
      ])
      .mockResolvedValueOnce([
        {
          problemId: 5,
          userId: "user-1",
          submittedAt: new Date("2026-12-17T10:00:00.000Z"),
        },
      ])
    selectWhereThenSpy
      .mockResolvedValueOnce([{ status: "finished", passed: true }])
      .mockResolvedValueOnce([{ solvesCount: 1 }])

    const caller = jobsRouter.createCaller(runnerCtx)
    await caller.reportResult({
      job_id: "job-retry-pass",
      outcome: successOutcome,
    })

    expect(testcaseOnConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
    const conflictCfg = testcaseOnConflictDoUpdateSpy.mock.calls[0]?.[0] as {
      set: Record<string, unknown>
      setWhere: SQL
    }
    expect(conflictCfg.set.passed).toBe(true)
    expect(conflictCfg.set.exitCode).toBe(0)
    const rendered = renderWhere(conflictCfg.setWhere)
    expect(rendered.sql).toContain('"exit_code"')
    expect(rendered.sql).toContain('"success"')
    expect(rendered.sql).toContain('"stderr" like')
    expect(rendered.params).toEqual(
      expect.arrayContaining([
        -1,
        false,
        "coordinator: max attempts exceeded%",
      ]),
    )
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
