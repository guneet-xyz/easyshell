import { type SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { drizzle } from "drizzle-orm/postgres-js"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as schema from "@easyshell/db/schema"
import type { ProblemRuntime } from "@easyshell/problems/schema"

// ── Mocks MUST be registered before importing the SUT ───────────────────────
vi.mock("../../src/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    WEBSITE_TOKEN: "test-website-token",
    COORDINATOR_PORT: 4100,
    MAX_ATTEMPTS: 3,
    MAX_IN_FLIGHT_DISPATCHES: 16,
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

vi.mock("@easyshell/utils", () => ({
  sleep: vi.fn().mockResolvedValue(undefined),
}))

const getProblemSlugFromIdSpy = vi.fn<(id: number) => Promise<string>>()
const getProblemInfoSpy = vi.fn<
  (slug: string) => Promise<{
    runtime: ProblemRuntime
    resource_limits?: {
      memory_mb?: number
      cpus?: number
      network_mode?: "none" | "bridge"
      timeout_ms?: number
    }
  }>
>()
vi.mock("../../src/services/problems", () => ({
  getProblemSlugFromId: (id: number) => getProblemSlugFromIdSpy(id),
  getProblemInfo: (slug: string) => getProblemInfoSpy(slug),
}))

const insertExecutionJobSpy =
  vi.fn<(tx: unknown, params: Record<string, unknown>) => Promise<void>>()
vi.mock("../../src/services/jobs", () => ({
  UNASSIGNED_RUNNER_ID: "unassigned",
  insertExecutionJob: (tx: unknown, params: Record<string, unknown>) =>
    insertExecutionJobSpy(tx, params),
}))

const dispatchSpy = vi.fn<(jobId: string) => Promise<boolean>>()
vi.mock("../../src/services/dispatcher", () => ({
  dispatch: (jobId: string) => dispatchSpy(jobId),
}))

vi.mock("../../src/services/job-name", () => ({
  generateContainerName: vi.fn(() => "easyshell-test-container"),
}))

// ── Drizzle chain mock ──────────────────────────────────────────────────────
type AnyFn = (...args: unknown[]) => unknown

// CTE-style chain (`db.with(...).update(...).set(...).where(...).returning(...)`)
const cteReturningSpy = vi.fn<AnyFn>()
const cteUpdateSpy = vi.fn<AnyFn>()
const cteSetSpy = vi.fn<AnyFn>()
const cteWhereSpy = vi.fn<AnyFn>()
const withSpy = vi.fn<AnyFn>()

// Select chain (`db.select(...).from(...).where(...).limit(...).for(...)`)
const selectLimitSpy = vi.fn<AnyFn>()
const selectForSpy = vi.fn<AnyFn>()
const selectFromSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const selectColumnsSpy = vi.fn<AnyFn>()

// Plain update chain (releaseQueueRow: `db.update(...).set(...).where(...)`)
const updateTableSpy = vi.fn<AnyFn>()
const updateSetSpy = vi.fn<AnyFn>()
const updateWhereSpy = vi.fn<AnyFn>()

// Transaction
const transactionSpy = vi.fn<AnyFn>()

// `$with("item").as(...)` returns a stub that satisfies later property
// reads (`item.submissionId`, `item.testcaseId`) and SQL template
// interpolation. Drizzle never renders these in unit tests because we
// stop at the chain boundary.
const itemStub = {
  submissionId: { __mock: "submissionId" },
  testcaseId: { __mock: "testcaseId" },
}

const dollarWithSpy = vi.fn((_name: string) => ({
  as: vi.fn((_query: unknown) => itemStub),
}))

vi.mock("../../src/db", () => {
  const cteChain = {
    update: (table: unknown) => {
      cteUpdateSpy(table)
      return cteChain
    },
    set: (vals: unknown) => {
      cteSetSpy(vals)
      return cteChain
    },
    where: (cond: unknown) => {
      cteWhereSpy(cond)
      return cteChain
    },
    returning: (cols: unknown) => cteReturningSpy(cols),
  }

  const selectChain = {
    from: (table: unknown) => {
      selectFromSpy(table)
      return selectChain
    },
    where: (cond: unknown) => {
      selectWhereSpy(cond)
      return selectChain
    },
    orderBy: () => selectChain,
    limit: (n: number) => {
      const result = selectLimitSpy(n) as Promise<unknown>
      return Object.assign(result, {
        for: (...args: unknown[]) => {
          selectForSpy(...args)
          return result
        },
      })
    },
  }

  const updateChain = {
    set: (vals: unknown) => {
      updateSetSpy(vals)
      return {
        where: (cond: unknown) => {
          const updated = updateWhereSpy(cond) as Promise<unknown>
          return Object.assign(updated, { returning: () => updated })
        },
      }
    },
  }

  return {
    db: {
      $with: (name: string) => dollarWithSpy(name),
      with: (item: unknown) => {
        withSpy(item)
        return cteChain
      },
      select: (cols: unknown) => {
        selectColumnsSpy(cols)
        return selectChain
      },
      update: (table: unknown) => {
        updateTableSpy(table)
        return updateChain
      },
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        transactionSpy(fn)
        const tx = { __mock: "tx" }
        return fn(tx)
      },
    },
  }
})

// ── Import the SUT after all mocks are in place ─────────────────────────────
const {
  buildClaimNextQueueItemQuery,
  claimNextQueueItem,
  processClaimedItem,
  retryDelayMs,
  startQueuePoller,
} = await import("../../src/workers/queue-poller")
const { releaseQueueRow } = await import("../../src/services/queue-rows")
const { db } = await import("../../src/db")

beforeEach(() => {
  cteReturningSpy.mockReset().mockResolvedValue([])
  cteUpdateSpy.mockReset()
  cteSetSpy.mockReset()
  cteWhereSpy.mockReset()
  withSpy.mockReset()
  selectLimitSpy.mockReset().mockResolvedValue([])
  selectForSpy.mockReset()
  selectFromSpy.mockReset()
  selectWhereSpy.mockReset()
  selectColumnsSpy.mockReset()
  updateTableSpy.mockReset()
  updateSetSpy.mockReset()
  updateWhereSpy.mockReset().mockResolvedValue([])
  transactionSpy.mockReset()
  dollarWithSpy.mockClear()
  getProblemSlugFromIdSpy.mockReset().mockResolvedValue("test-slug")
  getProblemInfoSpy.mockReset().mockResolvedValue({
    runtime: "alpine-shell",
    resource_limits: undefined,
  })
  insertExecutionJobSpy.mockReset().mockResolvedValue(undefined)
  dispatchSpy.mockReset().mockResolvedValue(true)
})

describe("module exports", () => {
  it("exports startQueuePoller as a function", () => {
    expect(typeof startQueuePoller).toBe("function")
  })

  it("exports claimNextQueueItem and processClaimedItem", () => {
    expect(typeof claimNextQueueItem).toBe("function")
    expect(typeof processClaimedItem).toBe("function")
  })
})

describe("buildClaimNextQueueItemQuery SQL", () => {
  it("uses FOR UPDATE SKIP LOCKED in the CTE SELECT and guards outer UPDATE with status = pending", () => {
    const mockDb = drizzle.mock({ schema })
    const now = new Date("2026-12-20T00:00:00.000Z")
    const { sql: querySql, params } = buildClaimNextQueueItemQuery(mockDb, {
      jobId: "job-sql-test",
      now,
    }).toSQL()

    const normalized = querySql.toLowerCase()
    const updateIdx = normalized.indexOf(
      'update "easyshell_submission_testcase_queue"',
    )
    expect(updateIdx).toBeGreaterThan(0)

    const ctePart = normalized.slice(0, updateIdx)
    const updatePart = normalized.slice(updateIdx)

    // Inner CTE SELECT locks a single pending row without blocking peer coordinators.
    expect(ctePart).toContain("for update skip locked")
    expect(ctePart).toContain("limit $")

    // Outer UPDATE WHERE clause re-verifies status = 'pending' alongside (submission_id, testcase_id).
    const whereIdx = updatePart.indexOf(" where ")
    expect(whereIdx).toBeGreaterThan(0)
    const outerWhere = updatePart.slice(whereIdx)
    expect(outerWhere).toContain(
      '"easyshell_submission_testcase_queue"."status" = $',
    )
    expect(outerWhere).toContain(
      '"easyshell_submission_testcase_queue"."submission_id" = (select "item"."submission_id" from "item")',
    )
    expect(outerWhere).toContain(
      '"easyshell_submission_testcase_queue"."testcase_id" = (select "item"."testcase_id" from "item")',
    )

    // Both CTE and outer WHERE bind "pending" cleanly as parameters.
    const pendingParamCount = params.filter((p) => p === "pending").length
    expect(pendingParamCount).toBe(2)
  })
})

describe("claimNextQueueItem", () => {
  it("returns null when the CTE update finds no `pending` rows", async () => {
    cteReturningSpy.mockResolvedValueOnce([])
    const result = await claimNextQueueItem()
    expect(result).toBeNull()
    expect(cteReturningSpy).toHaveBeenCalledTimes(1)
    expect(selectForSpy).toHaveBeenCalledWith("update", { skipLocked: true })
    // Second select (for submission lookup) must NOT have been called.
    // selectLimitSpy is still called once for the inner CTE select that
    // gets wrapped in `$with(...).as(...)` (its return is discarded), so
    // assert exactly one call.
    expect(selectLimitSpy).toHaveBeenCalledTimes(1)
  })

  it("returns a fully-formed claim when a pending row exists", async () => {
    cteReturningSpy.mockResolvedValueOnce([
      { submissionId: 42, testcaseId: 7, attempts: 1 },
    ])
    // 1st selectLimitSpy call: inner CTE select (discarded by `.as(...)`).
    // 2nd selectLimitSpy call: submission lookup.
    selectLimitSpy
      .mockResolvedValueOnce([]) // inner CTE select — value ignored
      .mockResolvedValueOnce([{ input: "ls -la", problemId: 5 }])

    getProblemSlugFromIdSpy.mockResolvedValueOnce("list-files")
    getProblemInfoSpy.mockResolvedValueOnce({
      runtime: "linux-systemd",
      resource_limits: { memory_mb: 512, cpus: 0.5 },
    })

    const result = await claimNextQueueItem()
    expect(result).not.toBeNull()
    expect(result?.submissionId).toBe(42)
    expect(result?.testcaseId).toBe(7)
    expect(result?.input).toBe("ls -la")
    expect(result?.image).toBe("easyshell-problems/list-files-7")
    expect(result?.runtime).toBe("linux-systemd")
    expect(result?.resourceLimits).toEqual({ memory_mb: 512, cpus: 0.5 })
    expect(result?.containerName).toBe("easyshell-test-container")
    expect(result?.jobId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
  })

  it("sets attempts++, claimedAt, claimedBy, updatedAt in the UPDATE", async () => {
    cteReturningSpy.mockResolvedValueOnce([
      { submissionId: 1, testcaseId: 1, attempts: 1 },
    ])
    selectLimitSpy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ input: "x", problemId: 1 }])

    const before = Date.now()
    const result = await claimNextQueueItem()
    const after = Date.now()

    expect(result).not.toBeNull()
    expect(cteSetSpy).toHaveBeenCalledTimes(1)
    const setArg = cteSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("running")
    expect(setArg.claimedAt).toBeInstanceOf(Date)
    expect((setArg.claimedAt as Date).getTime()).toBeGreaterThanOrEqual(before)
    expect((setArg.claimedAt as Date).getTime()).toBeLessThanOrEqual(after)
    expect(setArg.updatedAt).toBeInstanceOf(Date)
    expect(setArg.claimedBy).toBe(result?.jobId)
    // `attempts` is set to an SQL expression (sql`... + 1`) — just assert
    // it is defined and not a plain number.
    expect(setArg.attempts).toBeDefined()
    expect(typeof setArg.attempts).not.toBe("number")
  })

  it("throws when the claimed submission row is missing", async () => {
    cteReturningSpy.mockResolvedValueOnce([
      { submissionId: 99, testcaseId: 1, attempts: 1 },
    ])
    selectLimitSpy
      .mockResolvedValueOnce([]) // inner CTE
      .mockResolvedValueOnce([]) // submission lookup → empty

    await expect(claimNextQueueItem()).rejects.toThrow(
      /Submission 99 not found/,
    )
    // The claimed row is failed, not left `running` without a job.
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("failed")
    expect(setArg.lastError).toMatch(/Submission 99 not found/)
  })

  it("fails the claimed row when its problem cannot be resolved", async () => {
    cteReturningSpy.mockResolvedValueOnce([
      { submissionId: 5, testcaseId: 1, attempts: 1 },
    ])
    selectLimitSpy
      .mockResolvedValueOnce([]) // inner CTE
      .mockResolvedValueOnce([{ input: "echo hi", problemId: 999 }])
    getProblemSlugFromIdSpy.mockRejectedValueOnce(
      new Error("Problem not found"),
    )

    await expect(claimNextQueueItem()).rejects.toThrow(/Problem not found/)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("failed")
  })

  it("puts the row back on a transient error instead of failing it", async () => {
    cteReturningSpy.mockResolvedValueOnce([
      { submissionId: 6, testcaseId: 1, attempts: 1 },
    ])
    selectLimitSpy
      .mockResolvedValueOnce([]) // inner CTE
      .mockRejectedValueOnce(new Error("connection terminated"))

    await expect(claimNextQueueItem()).rejects.toThrow(/connection terminated/)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("pending")
  })
})

describe("releaseQueueRow", () => {
  it("resets the row to pending and clears the claim columns", async () => {
    const claim = { jobId: "job-7", submissionId: 7, testcaseId: 3 }
    await releaseQueueRow(db, claim, "container died")

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    expect(updateSetSpy).toHaveBeenCalledTimes(1)
    expect(updateWhereSpy).toHaveBeenCalledTimes(1)

    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("pending")
    expect(setArg.lastError).toBe("container died")
    // Only while the job still holds the row.
    expect(
      new PgDialect().sqlToQuery(updateWhereSpy.mock.calls[0]?.[0] as SQL)
        .params,
    ).toEqual([7, 3, "running", "job-7"])
    expect(setArg.claimedAt).toBeNull()
    expect(setArg.claimedBy).toBeNull()
    expect(setArg.updatedAt).toBeInstanceOf(Date)
    // attempts is rolled back via SQL expression GREATEST(... - 1, 0).
    expect(setArg.attempts).toBeDefined()
    expect(typeof setArg.attempts).not.toBe("number")
  })
})

describe("processClaimedItem", () => {
  const fakeClaim = {
    jobId: "job-123",
    containerName: "easyshell-container-abc",
    submissionId: 1,
    testcaseId: 2,
    input: "echo hi",
    image: "easyshell-problems/greeting-2",
  }

  it("inserts an execution_job row inside a transaction on success", async () => {
    await processClaimedItem(fakeClaim)

    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(insertExecutionJobSpy).toHaveBeenCalledTimes(1)

    const [, params] = insertExecutionJobSpy.mock.calls[0] ?? []
    expect(params).toMatchObject({
      id: "job-123",
      containerName: "easyshell-container-abc",
      // Sentinel runner row (migration 0005) until a runner accepts the job.
      runnerId: "unassigned",
      mode: "submission",
      image: "easyshell-problems/greeting-2",
      submissionId: 1,
      testcaseId: 2,
      attempt: 1,
    })
  })

  it("reverts the queue row when the transaction throws", async () => {
    insertExecutionJobSpy.mockRejectedValueOnce(new Error("FK violation"))

    // processClaimedItem must NOT propagate — it handles failures internally
    // by reverting the queue row.
    await expect(processClaimedItem(fakeClaim)).resolves.toBe(false)
    expect(dispatchSpy).not.toHaveBeenCalled()

    // The revert path goes through `db.update(...).set(...).where(...)`.
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("pending")
    expect(setArg.lastError).toBe("FK violation")
  })

  it("stringifies non-Error throwables when reverting", async () => {
    insertExecutionJobSpy.mockRejectedValueOnce("boom-string")

    await processClaimedItem(fakeClaim)

    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.lastError).toBe("boom-string")
  })
})

describe("processClaimedItem result", () => {
  const claim = {
    jobId: "job-9",
    containerName: "easyshell-container-9",
    submissionId: 3,
    testcaseId: 1,
    input: "echo hi",
    image: "easyshell-problems/greeting-1",
  }

  it("reports whether a runner accepted the job", async () => {
    await expect(processClaimedItem(claim)).resolves.toBe(true)
    expect(dispatchSpy).toHaveBeenCalledWith("job-9")
    dispatchSpy.mockResolvedValueOnce(false)
    await expect(processClaimedItem(claim)).resolves.toBe(false)
  })
})

describe("retryDelayMs", () => {
  it("backs off exponentially from 1s, capped at 5s", () => {
    expect(retryDelayMs(0)).toBe(0)
    expect(retryDelayMs(1)).toBe(1000)
    expect(retryDelayMs(2)).toBe(2000)
    expect(retryDelayMs(3)).toBe(4000)
    expect(retryDelayMs(4)).toBe(5000)
    expect(retryDelayMs(50)).toBe(5000)
  })
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flushTicks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("startQueuePoller — bounded concurrency & graceful drain", () => {
  it("pauses claiming once in-flight dispatches reach maxInFlight and resumes when a slot frees", async () => {
    const d1 = deferred<boolean>()
    const d2 = deferred<boolean>()
    const d3 = deferred<boolean>()

    // 3 pending items, then empty queue.
    cteReturningSpy
      .mockResolvedValueOnce([{ submissionId: 1, testcaseId: 1, attempts: 1 }])
      .mockResolvedValueOnce([{ submissionId: 2, testcaseId: 1, attempts: 1 }])
      .mockResolvedValueOnce([{ submissionId: 3, testcaseId: 1, attempts: 1 }])
      .mockResolvedValue([])

    // Each claimNextQueueItem invokes selectLimitSpy twice: inner CTE + submission lookup.
    selectLimitSpy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ input: "echo 1", problemId: 1 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ input: "echo 2", problemId: 1 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ input: "echo 3", problemId: 1 }])
      .mockResolvedValue([])

    dispatchSpy
      .mockImplementationOnce(() => d1.promise)
      .mockImplementationOnce(() => d2.promise)
      .mockImplementationOnce(() => d3.promise)

    const controller = new AbortController()
    const pollerPromise = startQueuePoller({
      maxInFlight: 2,
      signal: controller.signal,
    })

    await flushTicks()

    // Strictly bounded at maxInFlight = 2: 3rd item has NOT been claimed yet.
    expect(dispatchSpy).toHaveBeenCalledTimes(2)
    expect(cteReturningSpy).toHaveBeenCalledTimes(2)

    // Complete first dispatch → frees a slot → 3rd item is immediately claimed & dispatched.
    d1.resolve(true)
    await flushTicks()

    expect(dispatchSpy).toHaveBeenCalledTimes(3)
    expect(cteReturningSpy).toHaveBeenCalledTimes(3)

    // Signal shutdown while items 2 & 3 are still in flight.
    controller.abort()
    await flushTicks()

    let pollerResolved = false
    void pollerPromise.then(() => {
      pollerResolved = true
    })
    await flushTicks()
    // Must wait for in-flight dispatches to drain before resolving.
    expect(pollerResolved).toBe(false)

    d2.resolve(true)
    d3.resolve(true)
    await pollerPromise
    expect(pollerResolved).toBe(true)
  })

  it("drains gracefully when aborted while blocked at the concurrency cap", async () => {
    const d1 = deferred<boolean>()
    cteReturningSpy
      .mockResolvedValueOnce([{ submissionId: 10, testcaseId: 1, attempts: 1 }])
      .mockResolvedValueOnce([{ submissionId: 11, testcaseId: 1, attempts: 1 }])

    selectLimitSpy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ input: "echo 10", problemId: 1 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ input: "echo 11", problemId: 1 }])

    dispatchSpy.mockImplementationOnce(() => d1.promise)

    const controller = new AbortController()
    const pollerPromise = startQueuePoller({
      maxInFlight: 1,
      signal: controller.signal,
    })

    await flushTicks()
    expect(dispatchSpy).toHaveBeenCalledTimes(1)

    // Abort while blocked waiting for the single slot.
    controller.abort()
    d1.resolve(true)
    await pollerPromise

    // Second pending item must NOT have been claimed after abort.
    expect(dispatchSpy).toHaveBeenCalledTimes(1)
    expect(cteReturningSpy).toHaveBeenCalledTimes(1)
  })

  it("recovers from claim errors and frees slots on dispatch failures", async () => {
    const controller = new AbortController()
    let claims = 0
    cteReturningSpy.mockImplementation(async () => {
      claims++
      if (claims === 1) throw new Error("transient pg error")
      if (claims === 2)
        return [{ submissionId: 20, testcaseId: 1, attempts: 1 }]
      controller.abort()
      return []
    })
    selectLimitSpy
      .mockResolvedValueOnce([]) // CTE for claim 1 (thrown)
      .mockResolvedValueOnce([]) // CTE for claim 2
      .mockResolvedValueOnce([{ input: "echo 20", problemId: 1 }])
      .mockResolvedValue([])

    dispatchSpy.mockResolvedValueOnce(false)

    await startQueuePoller({
      maxInFlight: 1,
      signal: controller.signal,
    })

    expect(dispatchSpy).toHaveBeenCalledTimes(1)
  })
})
