import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks must come before the SUT import ──────────────────────────────────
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

// Drizzle mock — chainable. Calls captured via spies for assertions.
type AnyFn = (...args: unknown[]) => unknown
const insertSpy = vi.fn<AnyFn>()
const updateSpy = vi.fn<AnyFn>()
const txInsertSpy = vi.fn<AnyFn>()
const insertValuesSpy = vi.fn<AnyFn>()
const txInsertValuesSpy = vi.fn<AnyFn>()
const onConflictSpy = vi.fn<AnyFn>().mockResolvedValue([])
const transactionSpy = vi.fn<AnyFn>()
const updateSetSpy = vi.fn<AnyFn>()
const updateWhereSpy = vi.fn<AnyFn>().mockResolvedValue([])

function makeInsertChain(spy: typeof insertValuesSpy) {
  // `.values(...)` must be both awaitable AND chain to `.onConflictDoUpdate(...)`
  const values = (vals: unknown) => {
    spy(vals)
    const p: Promise<unknown[]> & {
      onConflictDoUpdate?: typeof onConflictSpy
    } = Promise.resolve([])
    p.onConflictDoUpdate = onConflictSpy
    return p
  }
  return { values }
}

vi.mock("../../src/db", () => {
  const txObj = {
    insert: (table: unknown) => {
      txInsertSpy(table)
      return makeInsertChain(txInsertValuesSpy)
    },
  }
  return {
    db: {
      insert: (table: unknown) => {
        insertSpy(table)
        return makeInsertChain(insertValuesSpy)
      },
      update: (table: unknown) => {
        updateSpy(table)
        return {
          set: (vals: unknown) => {
            updateSetSpy(vals)
            return {
              where: (cond: unknown) => {
                updateWhereSpy(cond)
                return Promise.resolve([])
              },
            }
          },
        }
      },
      transaction: (fn: (tx: typeof txObj) => Promise<unknown>) => {
        transactionSpy(fn)
        return fn(txObj)
      },
    },
  }
})

// ── Import the SUT after mocks are registered ──────────────────────────────
const {
  clearAllRunnerMemoryState,
  getAllRunnerMemoryStats,
  getRunnerEffectiveFreeMemMb,
} = await import("../../src/services/runner-memory-state")
const { runnersRouter } = await import("../../src/routers/runners")

beforeEach(() => {
  insertSpy.mockClear()
  updateSpy.mockClear()
  txInsertSpy.mockClear()
  insertValuesSpy.mockClear()
  txInsertValuesSpy.mockClear()
  onConflictSpy.mockClear()
  transactionSpy.mockClear()
  updateSetSpy.mockClear()
  updateWhereSpy.mockClear()
  clearAllRunnerMemoryState()
})

describe("runners.heartbeat", () => {
  it("upserts a heartbeat row and bumps lastSeenAt", async () => {
    const caller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "runner-abc",
    })

    const result = await caller.heartbeat({
      capacity: {
        session_used: 1,
        session_max: 64,
        submission_used: 0,
        submission_max: 4,
      },
    })

    expect(result).toEqual({ status: "ack" })
    expect(updateSpy).toHaveBeenCalled() // runners.lastSeenAt bump
    expect(insertSpy).toHaveBeenCalled() // runnerHeartbeats upsert
    expect(onConflictSpy).toHaveBeenCalled()
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.lastSeenAt).toBeInstanceOf(Date)
  })

  it("brings a stale runner back to active without touching draining runners on regular heartbeat", async () => {
    const caller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "runner-abc",
    })
    await caller.heartbeat({
      capacity: {
        session_used: 0,
        session_max: 24,
        submission_used: 0,
        submission_max: 4,
      },
    })
    // Second update: status stale -> active (filtered to stale rows only).
    expect(updateSetSpy.mock.calls[1]?.[0]).toEqual({ status: "active" })
    expect(updateWhereSpy).toHaveBeenCalledTimes(2)

    const dialect = new PgDialect()
    const whereSql = dialect.sqlToQuery(
      updateWhereSpy.mock.calls[1]?.[0] as Parameters<
        PgDialect["sqlToQuery"]
      >[0],
    )
    expect(whereSql.params).toContain("stale")
    expect(whereSql.params).not.toContain("draining")
    expect(whereSql.sql).toContain('"revoked_at" is null')
  })

  it("transitions draining -> active on boot heartbeat when status='active' is provided", async () => {
    const caller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "runner-restarted",
    })
    const result = await caller.heartbeat({
      capacity: {
        session_used: 0,
        session_max: 24,
        submission_used: 0,
        submission_max: 4,
      },
      status: "active",
    })
    expect(result).toEqual({ status: "ack" })
    expect(updateSetSpy.mock.calls[1]?.[0]).toEqual({ status: "active" })

    const dialect = new PgDialect()
    const whereSql = dialect.sqlToQuery(
      updateWhereSpy.mock.calls[1]?.[0] as Parameters<
        PgDialect["sqlToQuery"]
      >[0],
    )
    expect(whereSql.params).toContain("stale")
    expect(whereSql.params).toContain("draining")
    expect(whereSql.params).not.toContain("deregistered")
    expect(whereSql.sql).toContain('"revoked_at" is null')
  })

  it("merges advertised labels into runners.labels when provided on heartbeat", async () => {
    const caller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "runner-linux",
    })
    await caller.heartbeat({
      capacity: {
        session_used: 0,
        session_max: 16,
        submission_used: 0,
        submission_max: 4,
      },
      labels: { runtime: "linux-systemd" },
    })

    const firstSet = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(firstSet.lastSeenAt).toBeInstanceOf(Date)
    expect(firstSet.labels).toBeDefined()
  })

  it("stores optional host_memory telemetry in runner-memory-state and clears it on deregister", async () => {
    const caller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "runner-kojiro",
    })
    await caller.heartbeat({
      capacity: {
        session_used: 2,
        session_max: 64,
        submission_used: 0,
        submission_max: 8,
      },
      host_memory: {
        mem_total_mb: 30_720,
        mem_available_mb: 25_088,
        min_free_mem_mb: 6_144,
        pending_warmup_mem_mb: 256,
        effective_free_mem_mb: 18_688,
      },
    })

    expect(getRunnerEffectiveFreeMemMb("runner-kojiro")).toBe(18_688)
    expect(getAllRunnerMemoryStats().get("runner-kojiro")).toMatchObject({
      mem_total_mb: 30_720,
      mem_available_mb: 25_088,
      min_free_mem_mb: 6_144,
      effective_free_mem_mb: 18_688,
    })

    await caller.deregister({})
    expect(getRunnerEffectiveFreeMemMb("runner-kojiro")).toBeNull()
  })

  it("rejects when no runnerId in context", async () => {
    const caller = runnersRouter.createCaller({ actor: "runner" })
    await expect(
      caller.heartbeat({
        capacity: {
          session_used: 0,
          session_max: 64,
          submission_used: 0,
          submission_max: 4,
        },
      }),
    ).rejects.toThrow(/Runner credentials required|UNAUTHORIZED/)
  })

  it("rejects when actor is unauth", async () => {
    const caller = runnersRouter.createCaller({
      actor: "unauth",
      runnerId: "runner-abc",
    })
    await expect(
      caller.heartbeat({
        capacity: {
          session_used: 0,
          session_max: 64,
          submission_used: 0,
          submission_max: 4,
        },
      }),
    ).rejects.toThrow()
  })
})

describe("runners.drain", () => {
  it("marks a non-revoked, non-deregistered runner as draining", async () => {
    const caller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "runner-drain-1",
    })

    const result = await caller.drain({})
    expect(result).toEqual({ ok: true })

    expect(updateSpy).toHaveBeenCalledTimes(1)
    expect(updateSetSpy.mock.calls[0]?.[0]).toEqual({ status: "draining" })

    const dialect = new PgDialect()
    const whereSql = dialect.sqlToQuery(
      updateWhereSpy.mock.calls[0]?.[0] as Parameters<
        PgDialect["sqlToQuery"]
      >[0],
    )
    expect(whereSql.params).toContain("runner-drain-1")
    expect(whereSql.params).toContain("deregistered")
    expect(whereSql.sql).toContain('"revoked_at" is null')
    expect(whereSql.sql).toContain('"status" <>')
  })

  it("rejects without runner credentials", async () => {
    const caller = runnersRouter.createCaller({ actor: "runner" })
    await expect(caller.drain({})).rejects.toThrow(
      /Runner credentials required|UNAUTHORIZED/,
    )

    const unauthCaller = runnersRouter.createCaller({
      actor: "unauth",
      runnerId: "runner-drain-1",
    })
    await expect(unauthCaller.drain({})).rejects.toThrow(
      /Runner credentials required|UNAUTHORIZED/,
    )
  })
})

describe("runners.deregister", () => {
  it("marks the runner as deregistered and stamps deregisteredAt", async () => {
    const caller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "runner-xyz",
    })

    const result = await caller.deregister({})
    expect(result).toEqual({ ok: true })

    expect(updateSpy).toHaveBeenCalled()
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("deregistered")
    expect(setArg.deregisteredAt).toBeInstanceOf(Date)
  })

  it("rejects without runnerId", async () => {
    const caller = runnersRouter.createCaller({ actor: "runner" })
    await expect(caller.deregister({})).rejects.toThrow()
  })
})
