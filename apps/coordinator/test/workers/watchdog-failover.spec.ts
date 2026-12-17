import { type SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  executionJobs,
  runnerCapabilities,
  runnerHeartbeats,
  runners,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  terminalSessions,
} from "@easyshell/db/schema"

// ── Mocks MUST be registered before importing the SUTs ──────────────────────
vi.mock("../../src/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    WEBSITE_TOKEN: "test-website-token",
    COORDINATOR_PORT: 4100,
    MAX_ATTEMPTS: 3,
    WATCHDOG_PING_INTERVAL_MS: 3_000,
    WATCHDOG_PING_TIMEOUT_MS: 2_000,
    WATCHDOG_MAX_MISSED_PINGS: 3,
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

const acceptMutateByRunner = new Map<string, ReturnType<typeof vi.fn>>()
const createRunnerClientFromCredsSpy = vi.fn(
  (_url: string, _secret: string, runnerId: string) => {
    const acceptMutate =
      acceptMutateByRunner.get(runnerId) ??
      vi.fn().mockResolvedValue({ status: "accepted" })
    return {
      jobs: {
        accept: { mutate: acceptMutate },
        get: { query: vi.fn().mockResolvedValue({ status: "unknown" }) },
        cancel: {
          mutate: vi.fn().mockResolvedValue({ ok: true, was_running: false }),
        },
      },
    }
  },
)
const createRunnerClientFromDbSpy = vi.fn()

vi.mock("../../src/services/runner-client", () => ({
  createRunnerClientFromCreds: createRunnerClientFromCredsSpy,
  createRunnerClientFromDb: createRunnerClientFromDbSpy,
  pingRunnerHealth: vi.fn().mockResolvedValue(true),
}))

const problemEntryFixture = {
  info: {
    id: 5,
    slug: "list-files",
    grading_mode: "script" as const,
    testcases: [
      {
        id: 1,
        expected_stdout: "hello\n",
        expected_stderr: undefined,
        expected_exit_code: 0,
        expected_fs: undefined,
      },
    ],
  },
}

vi.mock("../../src/services/problems", () => ({
  findProblemEntryById: vi.fn().mockResolvedValue(problemEntryFixture),
  findProblemEntryByImage: vi.fn().mockResolvedValue(problemEntryFixture),
  extractTestcaseIdFromImage: () => 1,
  getSidecarForTestcase: () => undefined,
  getProblemSlugFromId: vi.fn().mockResolvedValue("list-files"),
  getProblemInfo: vi.fn().mockResolvedValue(problemEntryFixture.info),
}))

vi.mock("@easyshell/db/anonymous-cleanup", () => ({
  ANONYMOUS_USER_RETENTION_MS: 48 * 60 * 60 * 1000,
  ANONYMOUS_CLEANUP_BATCH_SIZE: 50,
  purgeAbandonedAnonymousUsers: vi.fn().mockResolvedValue({ purgedIds: [] }),
}))

// ── Stateful in-memory fake Postgres DB for deterministic failover flows ────

type RunnerRow = {
  id: string
  publicUrl: string
  secretCiphertext: string
  secretNonce: string
  status: "active" | "draining" | "stale" | "deregistered"
  labels: Record<string, string>
  lastSeenAt: Date
  revokedAt: Date | null
}

type HeartbeatRow = {
  runnerId: string
  reportedAt: Date
  sessionConcurrencyUsed: number
  sessionConcurrencyMax: number
  submissionConcurrencyUsed: number
  submissionConcurrencyMax: number
}

type CapabilityRow = {
  runnerId: string
  mode: "session" | "submission"
  concurrency: number
}

type ExecutionJobRow = {
  id: string
  containerName: string
  runnerId: string
  mode: "session" | "submission"
  image: string
  submissionId: number | null
  testcaseId: number | null
  terminalSessionId: number | null
  status:
    | "dispatched"
    | "accepted"
    | "running"
    | "succeeded"
    | "failed"
    | "cancelled"
    | "lost"
  attempt: number
  dispatchedAt: Date
  acceptedAt: Date | null
  lastPushAt: Date | null
  lastPollAt: Date | null
  result: unknown
  errorMessage: string | null
  finishedAt: Date | null
}

type QueueRow = {
  submissionId: number
  testcaseId: number
  status: "pending" | "running" | "finished" | "failed" | "cancelled"
  attempts: number
  lastError: string | null
  claimedAt: Date | null
  claimedBy: string | null
  updatedAt: Date
}

type SubmissionTestcaseRow = {
  submissionId: number
  testcaseId: number
  stdout: string
  stderr: string
  exitCode: number
  startedAt: Date
  finishedAt: Date
  fs?: Record<string, string>
  passed: boolean
  verificationResult?: unknown
}

type TerminalSessionRow = {
  id: number
  userId: string
  problemId: number
  testcaseId: number
  createdAt: Date
  expiresAt: Date
  deletedAt: Date | null
}

type SubmissionRow = {
  id: number
  userId: string
  problemId: number
  input: string
  submittedAt: Date
}

const pgDialect = new PgDialect()

function renderSql(cond: unknown): { sql: string; params: unknown[] } {
  if (!cond) return { sql: "", params: [] }
  return pgDialect.sqlToQuery(cond as SQL)
}

const state = {
  runners: new Map<string, RunnerRow>(),
  heartbeats: new Map<string, HeartbeatRow>(),
  capabilities: [] as CapabilityRow[],
  executionJobs: new Map<string, ExecutionJobRow>(),
  queue: new Map<string, QueueRow>(),
  submissionTestcases: new Map<string, SubmissionTestcaseRow>(),
  terminalSessions: new Map<number, TerminalSessionRow>(),
  submissions: new Map<number, SubmissionRow>(),
}

function qKey(submissionId: number, testcaseId: number): string {
  return `${submissionId}:${testcaseId}`
}

function seedFleet() {
  state.runners.clear()
  state.heartbeats.clear()
  state.capabilities = []
  state.executionJobs.clear()
  state.queue.clear()
  state.submissionTestcases.clear()
  state.terminalSessions.clear()
  state.submissions.clear()

  const now = new Date()
  state.runners.set("kojiro", {
    id: "kojiro",
    publicUrl: "http://kojiro:4200",
    secretCiphertext: Buffer.from("kojiro-secret").toString("base64"),
    secretNonce: "plaintext",
    status: "active",
    labels: {
      runtime: "alpine-shell,linux-container,linux-systemd",
      priority: "100",
    },
    lastSeenAt: now,
    revokedAt: null,
  })
  state.runners.set("musashi", {
    id: "musashi",
    publicUrl: "http://musashi:4200",
    secretCiphertext: Buffer.from("musashi-secret").toString("base64"),
    secretNonce: "plaintext",
    status: "active",
    labels: {
      runtime: "alpine-shell,linux-container",
      priority: "0",
    },
    lastSeenAt: now,
    revokedAt: null,
  })

  for (const runnerId of ["kojiro", "musashi"]) {
    state.capabilities.push(
      { runnerId, mode: "session", concurrency: 32 },
      { runnerId, mode: "submission", concurrency: 4 },
    )
    state.heartbeats.set(runnerId, {
      runnerId,
      reportedAt: now,
      sessionConcurrencyUsed: 0,
      sessionConcurrencyMax: runnerId === "kojiro" ? 16 : 32,
      submissionConcurrencyUsed: 0,
      submissionConcurrencyMax: 4,
    })
  }
}

function executeSelect(
  table: unknown,
  cols: Record<string, unknown> | undefined,
  joins: Array<{ table: unknown; cond: unknown }>,
  whereCond: unknown,
  limitN?: number,
): unknown[] {
  const { sql: whereSql, params } = renderSql(whereCond)

  // runner-picker query: runners INNER JOIN runnerCapabilities LEFT JOIN runnerHeartbeats
  if (table === runners && joins.some((j) => j.table === runnerCapabilities)) {
    const capJoin = joins.find((j) => j.table === runnerCapabilities)
    const capSql = renderSql(capJoin?.cond)
    const mode = capSql.params.find(
      (p) => p === "session" || p === "submission",
    ) as "session" | "submission"
    const rows = Array.from(state.runners.values())
      .filter((r) => r.status === "active" && r.revokedAt === null)
      .filter((r) =>
        state.capabilities.some((c) => c.runnerId === r.id && c.mode === mode),
      )
      .map((r) => {
        const hb = state.heartbeats.get(r.id)
        const spareCapacity = hb
          ? mode === "submission"
            ? hb.submissionConcurrencyMax - hb.submissionConcurrencyUsed
            : hb.sessionConcurrencyMax - hb.sessionConcurrencyUsed
          : 0
        return {
          id: r.id,
          publicUrl: r.publicUrl,
          secretCiphertext: r.secretCiphertext,
          secretNonce: r.secretNonce,
          labels: r.labels,
          spareCapacity,
        }
      })
      .sort((a, b) => b.spareCapacity - a.spareCapacity)
    return limitN !== undefined ? rows.slice(0, limitN) : rows
  }

  if (table === runners) {
    let rows = Array.from(state.runners.values())
    if (whereSql.includes('"id" =')) {
      const id = params.find((p) => typeof p === "string")
      rows = rows.filter((r) => r.id === id)
    } else if (whereSql.includes('"status" =')) {
      const status = params[0]
      rows = rows.filter((r) => r.status === status && r.revokedAt === null)
    }
    return limitN !== undefined ? rows.slice(0, limitN) : rows
  }

  if (table === executionJobs) {
    let rows = Array.from(state.executionJobs.values())
    if (whereSql.includes('"id" =')) {
      const id = params[0]
      rows = rows.filter((j) => j.id === id)
    } else {
      const statuses = params.filter((p) =>
        ["dispatched", "accepted", "running"].includes(String(p)),
      )
      if (statuses.length > 0) {
        rows = rows.filter((j) => statuses.includes(j.status))
      }
      if (whereSql.includes('"runner_id" in')) {
        const runnerIds = params.filter((p) => state.runners.has(String(p)))
        rows = rows.filter((j) => runnerIds.includes(j.runnerId))
      }
    }
    return limitN !== undefined ? rows.slice(0, limitN) : rows
  }

  if (table === submissionTestcaseQueue) {
    // Handle daily-activity LEFT JOIN query gracefully
    if (joins.some((j) => j.table === submissionTestcases)) {
      const submissionId = params[0] as number
      return Array.from(state.queue.values())
        .filter((q) => q.submissionId === submissionId)
        .map((q) => ({
          status: q.status,
          passed:
            state.submissionTestcases.get(qKey(q.submissionId, q.testcaseId))
              ?.passed ?? null,
        }))
    }
    const submissionId = params[0] as number
    const testcaseId = params[1] as number | undefined
    const rows = Array.from(state.queue.values()).filter(
      (q) =>
        q.submissionId === submissionId &&
        (testcaseId === undefined || q.testcaseId === testcaseId),
    )
    return limitN !== undefined ? rows.slice(0, limitN) : rows
  }

  if (table === submissions) {
    if (cols && "solvesCount" in cols) {
      return [{ solvesCount: 1 }]
    }
    const id = params[0] as number
    const row = state.submissions.get(id)
    return row ? [row] : []
  }

  return []
}

function executeUpdate(
  table: unknown,
  vals: Record<string, unknown>,
  whereCond: unknown,
): unknown[] {
  const { sql: whereSql, params } = renderSql(whereCond)

  if (table === runners) {
    const id = params[0] as string
    const row = state.runners.get(id)
    if (!row) return []
    if (whereSql.includes('"status" =')) {
      const expectedStatus = params[1] as string
      if (row.status !== expectedStatus) return []
    }
    if (typeof vals.status === "string") {
      row.status = vals.status as RunnerRow["status"]
    }
    if (vals.lastSeenAt instanceof Date) {
      row.lastSeenAt = vals.lastSeenAt
    }
    return [{ id: row.id }]
  }

  if (table === executionJobs) {
    const id = params[0] as string
    const job = state.executionJobs.get(id)
    if (!job) return []
    if (whereSql.includes('"runner_id" =')) {
      const expectedRunnerId = params[1] as string
      if (job.runnerId !== expectedRunnerId) return []
    }
    if (whereSql.includes('"status" in')) {
      if (!["dispatched", "accepted", "running"].includes(job.status)) {
        return []
      }
    }
    Object.assign(job, vals)
    return [{ id: job.id }]
  }

  if (table === submissionTestcaseQueue) {
    const submissionId = params[0] as number
    const testcaseId = params[1] as number | undefined
    const matched: QueueRow[] = []
    for (const row of state.queue.values()) {
      if (row.submissionId !== submissionId) continue
      if (testcaseId !== undefined && row.testcaseId !== testcaseId) continue
      const next: Partial<QueueRow> = { ...vals } as Partial<QueueRow>
      if (typeof vals.attempts === "object" && vals.attempts !== null) {
        // GREATEST(attempts - 1, 0) rollback from dispatcher
        next.attempts = Math.max(row.attempts - 1, 0)
      }
      Object.assign(row, next)
      matched.push(row)
    }
    return matched.map((r) => ({ testcaseId: r.testcaseId }))
  }

  if (table === terminalSessions) {
    const id = params[0] as number
    const row = state.terminalSessions.get(id)
    if (!row) return []
    if (whereSql.includes('"deleted_at" is null') && row.deletedAt !== null) {
      return []
    }
    if (vals.deletedAt instanceof Date) {
      row.deletedAt = vals.deletedAt
    }
    return [{ id: row.id }]
  }

  return []
}

function executeDelete(table: unknown, whereCond: unknown): void {
  const { sql: whereSql, params } = renderSql(whereCond)
  if (table === submissionTestcases) {
    const submissionId = params[0] as number
    const testcaseId = params[1] as number
    const key = qKey(submissionId, testcaseId)
    const existing = state.submissionTestcases.get(key)
    if (!existing) return
    if (
      whereSql.includes('"exit_code" =') &&
      (existing.exitCode !== -1 ||
        existing.passed !== false ||
        !existing.stderr.startsWith("coordinator: max attempts exceeded"))
    ) {
      return
    }
    state.submissionTestcases.delete(key)
  }
}

vi.mock("../../src/db", () => {
  const makeSelectChain = (cols?: Record<string, unknown>) => {
    let targetTable: unknown
    const joins: Array<{ table: unknown; cond: unknown }> = []
    let whereCond: unknown

    const chain = {
      from: (table: unknown) => {
        targetTable = table
        return chain
      },
      innerJoin: (table: unknown, cond: unknown) => {
        joins.push({ table, cond })
        return chain
      },
      leftJoin: (table: unknown, cond: unknown) => {
        joins.push({ table, cond })
        return chain
      },
      where: (cond: unknown) => {
        whereCond = cond
        return chain
      },
      orderBy: () =>
        Promise.resolve(executeSelect(targetTable, cols, joins, whereCond)),
      limit: (n: number) =>
        Promise.resolve(executeSelect(targetTable, cols, joins, whereCond, n)),
      then: (
        onResolve: (v: unknown) => unknown,
        onReject?: (e: unknown) => unknown,
      ) =>
        Promise.resolve(
          executeSelect(targetTable, cols, joins, whereCond),
        ).then(onResolve, onReject),
    }
    return chain
  }

  const makeInsertChain = (table: unknown) => ({
    values: (vals: Record<string, unknown>) => {
      const insertRow = (
        conflictMode: "none" | "nothing" | "update",
        conflictCfg?: { set?: Record<string, unknown>; setWhere?: SQL },
      ) => {
        if (table === runnerHeartbeats) {
          const hb = vals as unknown as HeartbeatRow
          state.heartbeats.set(hb.runnerId, { ...hb })
          return []
        }
        if (table === submissionTestcases) {
          const row = vals as unknown as SubmissionTestcaseRow
          const key = qKey(row.submissionId, row.testcaseId)
          const existing = state.submissionTestcases.get(key)
          if (!existing) {
            state.submissionTestcases.set(key, { ...row })
          } else if (conflictMode === "update" && conflictCfg?.set) {
            // Evaluate guarded setWhere for synthetic coordinator fail rows
            const rendered = renderSql(conflictCfg.setWhere)
            const isSyntheticGuard =
              rendered.sql.includes('"exit_code"') &&
              rendered.sql.includes('"stderr" like')
            const existingIsSynthetic =
              existing.exitCode === -1 &&
              existing.passed === false &&
              existing.stderr.startsWith("coordinator: max attempts exceeded")
            if (!isSyntheticGuard || existingIsSynthetic) {
              Object.assign(existing, conflictCfg.set)
            }
          }
          return []
        }
        return []
      }

      let resolved = false
      const ensureInserted = () => {
        if (!resolved) {
          resolved = true
          insertRow("none")
        }
      }

      const thenable = {
        onConflictDoNothing: () => {
          resolved = true
          return Promise.resolve(insertRow("nothing"))
        },
        onConflictDoUpdate: (cfg: {
          set?: Record<string, unknown>
          setWhere?: SQL
        }) => {
          resolved = true
          return Promise.resolve(insertRow("update", cfg))
        },
        then: (
          onResolve: (v: unknown) => unknown,
          onReject?: (e: unknown) => unknown,
        ) => {
          ensureInserted()
          return Promise.resolve([]).then(onResolve, onReject)
        },
      }
      return thenable
    },
  })

  const makeUpdateChain = (table: unknown) => ({
    set: (vals: Record<string, unknown>) => ({
      where: (cond: unknown) => {
        let result: unknown[] | null = null
        const run = () => {
          if (result === null) {
            result = executeUpdate(table, vals, cond)
          }
          return result
        }
        return {
          returning: () => Promise.resolve(run()),
          then: (
            onResolve: (v: unknown) => unknown,
            onReject?: (e: unknown) => unknown,
          ) => Promise.resolve(run()).then(onResolve, onReject),
        }
      },
    }),
  })

  const txObj = {
    select: (cols?: Record<string, unknown>) => makeSelectChain(cols),
    insert: (table: unknown) => makeInsertChain(table),
    update: (table: unknown) => makeUpdateChain(table),
    delete: (table: unknown) => ({
      where: (cond: unknown) => {
        executeDelete(table, cond)
        return Promise.resolve([])
      },
    }),
  }

  return {
    db: {
      ...txObj,
      transaction: async (fn: (tx: typeof txObj) => Promise<unknown>) =>
        fn(txObj),
    },
  }
})

// ── Import SUTs after mocks are registered ──────────────────────────────────
const { clearAllRunnerPingState, getRunnerMissedPings, pingActiveRunners } =
  await import("../../src/workers/watchdog")
const { pickRunnerWithReason } =
  await import("../../src/services/runner-picker")
const { dispatch } = await import("../../src/services/dispatcher")
const { runnersRouter } = await import("../../src/routers/runners")
const { jobsRouter } = await import("../../src/routers/jobs")
const { submissionsRouter } = await import("../../src/routers/submissions")

beforeEach(() => {
  seedFleet()
  clearAllRunnerPingState()
  acceptMutateByRunner.clear()
  createRunnerClientFromCredsSpy.mockClear()
  createRunnerClientFromDbSpy.mockReset()
  logInfoSpy.mockReset()
  logWarnSpy.mockReset()
  logErrorSpy.mockReset()
})

describe("3-strike active health ping stale detection & priority failover", () => {
  it("tolerates 1-3 failed pings, resets on success, and marks stale on the 4th consecutive failure (>3) with immediate failover & heartbeat recovery", async () => {
    const pingResults = new Map<string, boolean>([
      ["http://kojiro:4200", false],
      ["http://musashi:4200", true],
    ])
    const pingFn = vi.fn(async (url: string) => pingResults.get(url) ?? false)

    // Fail #1 and #2 -> kojiro stays active
    expect(await pingActiveRunners({ pingFn, maxMissedPings: 3 })).toEqual([])
    expect(getRunnerMissedPings("kojiro")).toBe(1)
    expect(state.runners.get("kojiro")?.status).toBe("active")

    expect(await pingActiveRunners({ pingFn, maxMissedPings: 3 })).toEqual([])
    expect(getRunnerMissedPings("kojiro")).toBe(2)
    expect(state.runners.get("kojiro")?.status).toBe("active")

    // Succeed on ping #3 after 2 failures -> counter resets cleanly to 0!
    pingResults.set("http://kojiro:4200", true)
    expect(await pingActiveRunners({ pingFn, maxMissedPings: 3 })).toEqual([])
    expect(getRunnerMissedPings("kojiro")).toBe(0)
    expect(state.runners.get("kojiro")?.status).toBe("active")

    // Now fail 3 consecutive pings -> STILL active (3-strike tolerance)
    pingResults.set("http://kojiro:4200", false)
    for (let strike = 1; strike <= 3; strike++) {
      expect(await pingActiveRunners({ pingFn, maxMissedPings: 3 })).toEqual([])
      expect(getRunnerMissedPings("kojiro")).toBe(strike)
      expect(state.runners.get("kojiro")?.status).toBe("active")
    }

    // 4th consecutive failure (>3 missed pings) -> IMMEDIATELY transitions to stale!
    const markedStale = await pingActiveRunners({ pingFn, maxMissedPings: 3 })
    expect(markedStale).toEqual(["kojiro"])
    expect(state.runners.get("kojiro")?.status).toBe("stale")
    expect(state.runners.get("musashi")?.status).toBe("active")
    expect(logWarnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        runner_id: "kojiro",
        consecutive_missed_pings: 4,
        max_missed_pings: 3,
      }),
      "watchdog.runner-stale-pings",
    )

    // Subsequent alpine-shell & linux-container picks immediately fail over to musashi!
    expect(await pickRunnerWithReason("session", "alpine-shell")).toMatchObject(
      { status: "picked", runner: { id: "musashi" } },
    )
    expect(
      await pickRunnerWithReason("submission", "linux-container"),
    ).toMatchObject({ status: "picked", runner: { id: "musashi" } })
    // linux-systemd reports no_matching_runtime while kojiro is stale
    expect(
      await pickRunnerWithReason("session", "linux-systemd"),
    ).toMatchObject({ status: "no_matching_runtime", totalActiveRunners: 1 })

    // When kojiro recovers and sends a fresh heartbeat -> resets missed pings, flips back to active, and regains top priority!
    const runnerCaller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "kojiro",
    })
    await runnerCaller.heartbeat({
      capacity: {
        session_used: 0,
        session_max: 16,
        submission_used: 0,
        submission_max: 4,
      },
      labels: {
        runtime: "alpine-shell,linux-container,linux-systemd",
        priority: "100",
      },
    })

    expect(getRunnerMissedPings("kojiro")).toBe(0)
    expect(state.runners.get("kojiro")?.status).toBe("active")
    expect(await pickRunnerWithReason("session", "alpine-shell")).toMatchObject(
      { status: "picked", runner: { id: "kojiro" } },
    )
    expect(
      await pickRunnerWithReason("session", "linux-systemd"),
    ).toMatchObject({ status: "picked", runner: { id: "kojiro" } })
  })

  it("resets consecutive missed pings to 0 when a clean heartbeat arrives mid-streak", async () => {
    const pingFn = vi.fn(async (url: string) => url !== "http://kojiro:4200")
    await pingActiveRunners({ pingFn, maxMissedPings: 3 })
    await pingActiveRunners({ pingFn, maxMissedPings: 3 })
    expect(getRunnerMissedPings("kojiro")).toBe(2)

    const runnerCaller = runnersRouter.createCaller({
      actor: "runner",
      runnerId: "kojiro",
    })
    await runnerCaller.heartbeat({
      capacity: {
        session_used: 0,
        session_max: 16,
        submission_used: 0,
        submission_max: 4,
      },
    })
    expect(getRunnerMissedPings("kojiro")).toBe(0)
  })
})

describe("mid-submission crash auto-failover & manual MAX_ATTEMPTS retry recovery", () => {
  it("fails over an in-flight submission from crashed kojiro to musashi without hitting MAX_ATTEMPTS and passes", async () => {
    const now = new Date()
    state.submissions.set(101, {
      id: 101,
      userId: "learner-1",
      problemId: 5,
      input: "echo hello",
      submittedAt: now,
    })
    state.queue.set(qKey(101, 1), {
      submissionId: 101,
      testcaseId: 1,
      status: "running",
      attempts: 1,
      lastError: null,
      claimedAt: now,
      claimedBy: "job-kojiro-1",
      updatedAt: now,
    })
    state.executionJobs.set("job-kojiro-1", {
      id: "job-kojiro-1",
      containerName: "easyshell-kojiro-1",
      runnerId: "kojiro",
      mode: "submission",
      image: "easyshell-problems/list-files-1",
      submissionId: 101,
      testcaseId: 1,
      terminalSessionId: null,
      status: "running",
      attempt: 1,
      dispatchedAt: now,
      acceptedAt: now,
      lastPushAt: now, // pushed 0s ago — immediate sweep MUST NOT wait 10s!
      lastPollAt: null,
      result: { input: "echo hello", runtime: "linux-container" },
      errorMessage: null,
      finishedAt: null,
    })

    // kojiro goes dark (>3 failed pings)
    const pingFn = vi.fn(async (url: string) => url === "http://musashi:4200")
    for (let i = 0; i < 4; i++) {
      await pingActiveRunners({ pingFn, maxMissedPings: 3 })
    }

    // Immediate sweep marked job lost & requeued queue row to pending (attempts=1 < 3)
    expect(state.runners.get("kojiro")?.status).toBe("stale")
    expect(state.executionJobs.get("job-kojiro-1")?.status).toBe("lost")
    expect(state.queue.get(qKey(101, 1))?.status).toBe("pending")
    expect(state.queue.get(qKey(101, 1))?.attempts).toBe(1)
    expect(state.submissionTestcases.size).toBe(0)

    // Queue poller claims & dispatches attempt #2 -> routes directly to musashi!
    const musashiAcceptSpy = vi
      .fn()
      .mockResolvedValue({ status: "accepted" as const })
    acceptMutateByRunner.set("musashi", musashiAcceptSpy)

    state.queue.get(qKey(101, 1))!.status = "running"
    state.queue.get(qKey(101, 1))!.attempts = 2
    state.queue.get(qKey(101, 1))!.claimedBy = "job-musashi-2"
    state.executionJobs.set("job-musashi-2", {
      id: "job-musashi-2",
      containerName: "easyshell-musashi-2",
      runnerId: "unassigned",
      mode: "submission",
      image: "easyshell-problems/list-files-1",
      submissionId: 101,
      testcaseId: 1,
      terminalSessionId: null,
      status: "dispatched",
      attempt: 2,
      dispatchedAt: new Date(),
      acceptedAt: null,
      lastPushAt: null,
      lastPollAt: null,
      result: { input: "echo hello", runtime: "linux-container" },
      errorMessage: null,
      finishedAt: null,
    })

    const accepted = await dispatch("job-musashi-2")
    expect(accepted).toBe(true)
    expect(musashiAcceptSpy).toHaveBeenCalledTimes(1)
    expect(state.executionJobs.get("job-musashi-2")?.runnerId).toBe("musashi")

    // musashi finishes and pushes succeeded result -> testcase passes!
    const jobsCaller = jobsRouter.createCaller({
      actor: "runner",
      runnerId: "musashi",
    })
    await jobsCaller.reportResult({
      job_id: "job-musashi-2",
      outcome: {
        status: "succeeded",
        stdout: "hello\n",
        stderr: "",
        exit_code: 0,
        fs: {},
        started_at: new Date(1_000).toISOString(),
        finished_at: new Date(2_000).toISOString(),
      },
    })

    expect(state.queue.get(qKey(101, 1))?.status).toBe("finished")
    expect(state.submissionTestcases.get(qKey(101, 1))).toMatchObject({
      passed: true,
      exitCode: 0,
      stdout: "hello\n",
    })
  })

  it("overwrites a synthetic MAX_ATTEMPTS failure row cleanly when a manual retry succeeds", async () => {
    const now = new Date()
    state.submissions.set(202, {
      id: 202,
      userId: "learner-2",
      problemId: 5,
      input: "echo hello",
      submittedAt: now,
    })
    state.queue.set(qKey(202, 1), {
      submissionId: 202,
      testcaseId: 1,
      status: "failed",
      attempts: 3,
      lastError: "runner kojiro is stale",
      claimedAt: now,
      claimedBy: "job-exhausted",
      updatedAt: now,
    })
    state.submissionTestcases.set(qKey(202, 1), {
      submissionId: 202,
      testcaseId: 1,
      stdout: "",
      stderr: "coordinator: max attempts exceeded (3): runner kojiro is stale",
      exitCode: -1,
      startedAt: now,
      finishedAt: now,
      passed: false,
    })

    // 1) Guarded onConflictDoUpdate works even if the synthetic row still exists!
    state.executionJobs.set("job-direct-overwrite", {
      id: "job-direct-overwrite",
      containerName: "easyshell-overwrite-1",
      runnerId: "musashi",
      mode: "submission",
      image: "easyshell-problems/list-files-1",
      submissionId: 202,
      testcaseId: 1,
      terminalSessionId: null,
      status: "running",
      attempt: 1,
      dispatchedAt: now,
      acceptedAt: now,
      lastPushAt: now,
      lastPollAt: null,
      result: { input: "echo hello" },
      errorMessage: null,
      finishedAt: null,
    })
    const jobsCaller = jobsRouter.createCaller({
      actor: "runner",
      runnerId: "musashi",
    })
    await jobsCaller.reportResult({
      job_id: "job-direct-overwrite",
      outcome: {
        status: "succeeded",
        stdout: "hello\n",
        stderr: "",
        exit_code: 0,
        fs: {},
        started_at: new Date(1_000).toISOString(),
        finished_at: new Date(2_000).toISOString(),
      },
    })
    expect(state.submissionTestcases.get(qKey(202, 1))).toMatchObject({
      passed: true,
      exitCode: 0,
      stdout: "hello\n",
      stderr: "",
    })

    // 2) Full manual retry via submissions.retryTestcase also clears synthetic row immediately
    state.queue.set(qKey(202, 1), {
      submissionId: 202,
      testcaseId: 1,
      status: "failed",
      attempts: 3,
      lastError: "runner kojiro is stale",
      claimedAt: now,
      claimedBy: "job-exhausted-2",
      updatedAt: now,
    })
    state.submissionTestcases.set(qKey(202, 1), {
      submissionId: 202,
      testcaseId: 1,
      stdout: "",
      stderr: "coordinator: max attempts exceeded (3): runner kojiro is stale",
      exitCode: -1,
      startedAt: now,
      finishedAt: now,
      passed: false,
    })

    const subCaller = submissionsRouter.createCaller({ actor: "website" })
    const retryRes = await subCaller.retryTestcase({
      acting_user_id: "learner-2",
      submission_id: 202,
      testcase_id: 1,
    })
    expect(retryRes).toEqual({ status: "queued" })
    expect(state.queue.get(qKey(202, 1))?.status).toBe("pending")
    expect(state.queue.get(qKey(202, 1))?.attempts).toBe(0)
    expect(state.submissionTestcases.has(qKey(202, 1))).toBe(false)
  })
})

describe("mid-session crash dropped terminal_sessions cleanup", () => {
  it("immediately soft-deletes terminal_sessions when watchdog marks a session job lost on a stale runner so learner can relaunch on musashi", async () => {
    const now = new Date()
    state.terminalSessions.set(42, {
      id: 42,
      userId: "learner-3",
      problemId: 5,
      testcaseId: 1,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      deletedAt: null,
    })
    state.executionJobs.set("job-session-42", {
      id: "job-session-42",
      containerName: "easyshell-session-42",
      runnerId: "kojiro",
      mode: "session",
      image: "easyshell-problems/list-files-1",
      submissionId: null,
      testcaseId: null,
      terminalSessionId: 42,
      status: "running",
      attempt: 1,
      dispatchedAt: now,
      acceptedAt: now,
      lastPushAt: now,
      lastPollAt: null,
      result: null,
      errorMessage: null,
      finishedAt: null,
    })

    const pingFn = vi.fn(async (url: string) => url === "http://musashi:4200")
    for (let i = 0; i < 4; i++) {
      await pingActiveRunners({ pingFn, maxMissedPings: 3 })
    }

    expect(state.runners.get("kojiro")?.status).toBe("stale")
    expect(state.executionJobs.get("job-session-42")?.status).toBe("lost")
    // Linked terminal_sessions row is immediately soft-deleted!
    expect(state.terminalSessions.get(42)?.deletedAt).toBeInstanceOf(Date)
    expect(logInfoSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job-session-42",
        terminal_session_id: 42,
      }),
      "watchdog.dropped-terminal-session-cleaned",
    )

    // Learner immediately gets routed to musashi for a fresh session
    expect(
      await pickRunnerWithReason("session", "linux-container"),
    ).toMatchObject({ status: "picked", runner: { id: "musashi" } })
  })
})
