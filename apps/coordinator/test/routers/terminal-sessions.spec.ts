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

// ── Runner client mock — shared shape returned by both factory variants ────
const runnerClientCreateMutate = vi
  .fn()
  .mockResolvedValue({ status: "accepted" })
const runnerClientExecMutate = vi
  .fn()
  .mockResolvedValue({ status: "success", stdout: "hello\n", stderr: "" })
const runnerClientIsRunningQuery = vi
  .fn()
  .mockResolvedValue({ is_running: true })
const runnerClientKillMutate = vi.fn().mockResolvedValue({ ok: true })
const runnerClientVerifyMutate = vi.fn()
const runnerClientJobsAcceptMutate = vi
  .fn()
  .mockResolvedValue({ status: "accepted" })
const runnerClientJobsCancelMutate = vi
  .fn()
  .mockResolvedValue({ cancelled: true })

const mockRunnerClient = {
  jobs: {
    accept: { mutate: runnerClientJobsAcceptMutate },
    cancel: { mutate: runnerClientJobsCancelMutate },
  },
  terminalSessions: {
    create: { mutate: runnerClientCreateMutate },
    exec: { mutate: runnerClientExecMutate },
    isRunning: { query: runnerClientIsRunningQuery },
    kill: { mutate: runnerClientKillMutate },
    verify: { mutate: runnerClientVerifyMutate },
  },
}

// Note (#541): terminalSessions.create uses pickRunnerWithReason to preserve
// TOO_MANY_REQUESTS when all compatible runners are at capacity vs
// INTERNAL_SERVER_ERROR when no compatible runner exists.
const pickRunnerWithReasonSpy = vi.fn().mockResolvedValue({
  status: "picked",
  runner: {
    id: "r-1",
    publicUrl: "http://localhost:4200",
    secretCiphertext: "abc",
    secretNonce: "plaintext",
  },
})
const createRunnerClientFromDbSpy = vi.fn().mockResolvedValue(mockRunnerClient)
const createRunnerClientFromCredsSpy = vi.fn().mockReturnValue(mockRunnerClient)
const decryptSecretSpy = vi.fn().mockReturnValue("plaintext-secret")
const generateContainerNameSpy = vi.fn().mockReturnValue("easyshell-test-uuid")
const insertExecutionJobSpy = vi.fn().mockResolvedValue(undefined)
const findProblemEntryByIdSpy = vi.fn().mockResolvedValue(null)
const findProblemEntryByImageSpy = vi.fn().mockResolvedValue(null)

vi.mock("../../src/services/runner-picker", () => ({
  pickRunnerWithReason: pickRunnerWithReasonSpy,
}))
// Note (#345): terminalSessions.{create,exec,evaluate} pass explicit longer
// per-client timeouts via createRunnerClientFromDb so image pulls (120s) and
// live-verify / exec (30s+) are never aborted by the 5s jobs.accept default.
vi.mock("../../src/services/runner-client", () => ({
  RUNNER_CREATE_TIMEOUT_MS: 130_000,
  RUNNER_EXEC_TIMEOUT_MS: 35_000,
  runnerExecTimeoutMs: (execTimeoutMs?: number) =>
    Math.max(35_000, (execTimeoutMs ?? 30_000) + 5_000),
  createRunnerClientFromCreds: createRunnerClientFromCredsSpy,
  createRunnerClientFromDb: createRunnerClientFromDbSpy,
}))
vi.mock("../../src/services/secret", () => ({
  decryptSecret: decryptSecretSpy,
}))
vi.mock("../../src/services/job-name", () => ({
  generateContainerName: generateContainerNameSpy,
}))
vi.mock("../../src/services/jobs", () => ({
  insertExecutionJob: insertExecutionJobSpy,
}))
// Note (#584): terminalSessions.create resolves full cached problem entries
// (info + sidecars) via findProblemEntryById / findProblemEntryByImage so
// optional per-testcase sidecar specs are forwarded to runner.terminalSessions.create.
vi.mock("../../src/services/problems", () => ({
  findProblemEntryById: findProblemEntryByIdSpy,
  findProblemEntryByImage: findProblemEntryByImageSpy,
  extractTestcaseIdFromImage: (image: string) => {
    const match = /-(\d+)$/.exec(image.split(":")[0] ?? image)
    return match?.[1] ? Number.parseInt(match[1], 10) : null
  },
  getSidecarForTestcase: (
    entry: { sidecars?: Record<string, unknown> } | null | undefined,
    testcaseId: number | null | undefined,
  ) =>
    entry?.sidecars && testcaseId != null
      ? entry.sidecars[String(testcaseId)]
      : undefined,
}))

// ── Drizzle chain mock ──────────────────────────────────────────────────────
type AnyFn = (...args: unknown[]) => unknown

const selectColumnsSpy = vi.fn<AnyFn>()
const selectFromSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const selectWhereThenSpy = vi.fn<AnyFn>().mockResolvedValue([])
const selectLimitSpy = vi.fn<AnyFn>().mockResolvedValue([])

const insertTableSpy = vi.fn<AnyFn>()
const insertValuesSpy = vi.fn<AnyFn>()
const insertValuesThenSpy = vi.fn<AnyFn>().mockResolvedValue([])
const insertReturningSpy = vi.fn<AnyFn>().mockResolvedValue([{ id: 777 }])
const onConflictDoUpdateSpy = vi.fn<AnyFn>().mockResolvedValue([])

const updateTableSpy = vi.fn<AnyFn>()
const updateSetSpy = vi.fn<AnyFn>()
const updateWhereSpy = vi.fn<AnyFn>()
const updateWhereThenSpy = vi.fn<AnyFn>().mockResolvedValue([])

const transactionSpy = vi.fn<AnyFn>()

vi.mock("../../src/db", () => {
  type Then = (
    onResolve: (v: unknown) => unknown,
    onReject?: (e: unknown) => unknown,
  ) => Promise<unknown>

  const makeSelectChain = () => {
    const chain: {
      from: (table: unknown) => typeof chain
      where: (cond: unknown) => typeof chain
      limit: (n: number) => unknown
      then: Then
    } = {
      from: (table: unknown) => {
        selectFromSpy(table)
        return chain
      },
      where: (cond: unknown) => {
        selectWhereSpy(cond)
        return chain
      },
      limit: (n: number) => selectLimitSpy(n),
      then: (onResolve, onReject) =>
        (selectWhereThenSpy() as Promise<unknown>).then(onResolve, onReject),
    }
    return chain
  }

  const makeInsertChain = () => ({
    values: (vals: unknown) => {
      insertValuesSpy(vals)
      const thenable: {
        then: Then
        returning: (cols?: unknown) => Promise<unknown>
        onConflictDoUpdate: (cfg: unknown) => Promise<unknown>
      } = {
        then: (onResolve, onReject) =>
          (insertValuesThenSpy() as Promise<unknown>).then(onResolve, onReject),
        returning: (cols?: unknown) =>
          insertReturningSpy(cols) as Promise<unknown>,
        onConflictDoUpdate: (cfg: unknown) =>
          onConflictDoUpdateSpy(cfg) as Promise<unknown>,
      }
      return thenable
    },
  })

  const makeUpdateChain = () => ({
    set: (vals: unknown) => {
      updateSetSpy(vals)
      return {
        where: (cond: unknown) => {
          updateWhereSpy(cond)
          const thenable: { then: Then } = {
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
        return makeSelectChain()
      },
      insert: (table: unknown) => {
        insertTableSpy(table)
        return makeInsertChain()
      },
      update: (table: unknown) => {
        updateTableSpy(table)
        return makeUpdateChain()
      },
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        transactionSpy(fn)
        const tx = { __mock: "tx" }
        return fn(tx)
      },
    },
  }
})

// ── Import the SUT after mocks are registered ──────────────────────────────
const { terminalSessionsRouter } =
  await import("../../src/routers/terminal-sessions")
const { verifyClientPtyTicket } = await import("../../src/services/pty-ticket")
const { userDailyActivity } = await import("@easyshell/db/schema")

const pgDialect = new PgDialect()

function renderWhere(cond: unknown): { sql: string; params: unknown[] } {
  return pgDialect.sqlToQuery(cond as SQL)
}

beforeEach(() => {
  selectColumnsSpy.mockReset()
  selectFromSpy.mockReset()
  selectWhereSpy.mockReset()
  selectWhereThenSpy.mockReset().mockResolvedValue([])
  selectLimitSpy.mockReset().mockResolvedValue([])
  insertTableSpy.mockReset()
  insertValuesSpy.mockReset()
  insertValuesThenSpy.mockReset().mockResolvedValue([])
  insertReturningSpy.mockReset().mockResolvedValue([{ id: 777 }])
  onConflictDoUpdateSpy.mockReset().mockResolvedValue([])
  updateTableSpy.mockReset()
  updateSetSpy.mockReset()
  updateWhereSpy.mockReset()
  updateWhereThenSpy.mockReset().mockResolvedValue([])
  transactionSpy.mockReset()

  pickRunnerWithReasonSpy.mockReset().mockResolvedValue({
    status: "picked",
    runner: {
      id: "r-1",
      publicUrl: "http://localhost:4200",
      secretCiphertext: "abc",
      secretNonce: "plaintext",
    },
  })
  createRunnerClientFromDbSpy.mockReset().mockResolvedValue(mockRunnerClient)
  insertExecutionJobSpy.mockReset().mockResolvedValue(undefined)
  findProblemEntryByIdSpy.mockReset().mockResolvedValue(null)
  findProblemEntryByImageSpy.mockReset().mockResolvedValue(null)

  runnerClientCreateMutate.mockReset().mockResolvedValue({ status: "accepted" })
  runnerClientExecMutate
    .mockReset()
    .mockResolvedValue({ status: "success", stdout: "hello\n", stderr: "" })
  runnerClientIsRunningQuery.mockReset().mockResolvedValue({ is_running: true })
  runnerClientKillMutate.mockReset().mockResolvedValue({ ok: true })
  runnerClientVerifyMutate.mockReset()
})

const websiteCtx = { actor: "website" as const }

describe("terminalSessions.create", () => {
  it("dispatches the session to a picked runner and records the route", async () => {
    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.create({
      terminal_session_id: 100,
      image: "easyshell-problems/list-files-1",
    })

    expect(result).toEqual({
      container_name: "easyshell-test-uuid",
      runner_id: "r-1",
    })

    // The runner client was asked to spin up the session container with a
    // create-sized HTTP timeout (covers 120s image pull + docker run).
    expect(createRunnerClientFromDbSpy).toHaveBeenCalledWith("r-1", {
      timeoutMs: 130_000,
    })
    expect(runnerClientCreateMutate).toHaveBeenCalledTimes(1)
    // insertExecutionJob ran inside a transaction with mode=session.
    expect(transactionSpy).toHaveBeenCalledTimes(1)
    expect(insertExecutionJobSpy).toHaveBeenCalledTimes(1)
    const [, params] = insertExecutionJobSpy.mock.calls[0] ?? []
    // The runner tracks the session under the coordinator's job id.
    expect(pickRunnerWithReasonSpy).toHaveBeenCalledWith(
      "session",
      "alpine-shell",
      64,
    )
    expect(runnerClientCreateMutate).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
      image: "easyshell-problems/list-files-1",
      job_id: (params as { id: string }).id,
      runtime: "alpine-shell",
      resource_limits: {
        memory: "64m",
        memory_mb: 64,
        cpus: "0.1",
        network_mode: "none",
        timeout_ms: 5_000,
      },
    })
    expect(params).toMatchObject({
      runnerId: "r-1",
      mode: "session",
      image: "easyshell-problems/list-files-1",
      terminalSessionId: 100,
      containerName: "easyshell-test-uuid",
    })

    // Route row inserted, executionJob flipped to running.
    expect(insertTableSpy).toHaveBeenCalledTimes(1)
    const routeRow = insertValuesSpy.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >
    expect(routeRow.terminalSessionId).toBe(100)
    expect(routeRow.runnerId).toBe("r-1")
    expect(routeRow.containerName).toBe("easyshell-test-uuid")

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("running")
    expect(setArg.acceptedAt).toBeInstanceOf(Date)
  })

  it("throws SERVICE_UNAVAILABLE with structured NO_MATCHING_RUNTIME details when no runner matches", async () => {
    pickRunnerWithReasonSpy.mockResolvedValueOnce({
      status: "no_matching_runtime",
      totalActiveRunners: 1,
    })

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await expect(
      caller.create({
        terminal_session_id: 100,
        image: "easyshell-problems/ckad-pod-1",
        runtime: "k8s-cluster",
      }),
    ).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      message:
        'NO_MATCHING_RUNTIME:k8s-cluster: No active runner available for runtime "k8s-cluster"',
    })

    expect(pickRunnerWithReasonSpy).toHaveBeenCalledWith(
      "session",
      "k8s-cluster",
      64,
    )
    // No DB writes when the picker fails.
    expect(transactionSpy).not.toHaveBeenCalled()
    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("throws TOO_MANY_REQUESTS when all compatible runners are at session capacity", async () => {
    pickRunnerWithReasonSpy.mockResolvedValueOnce({
      status: "no_capacity",
      compatibleRunners: 1,
    })

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await expect(
      caller.create({
        terminal_session_id: 100,
        image: "easyshell-problems/list-files-1",
        runtime: "alpine-shell",
      }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message:
        'all session-capable runners are at capacity for runtime "alpine-shell"',
    })

    expect(transactionSpy).not.toHaveBeenCalled()
    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })

  it("forwards custom runtime and resource_limits to runner.terminalSessions.create", async () => {
    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await caller.create({
      terminal_session_id: 101,
      image: "easyshell-problems/lfcs-nginx-1",
      runtime: "linux-systemd",
      resource_limits: {
        memory_mb: 512,
        cpus: 1,
        network_mode: "bridge",
        timeout_ms: 15_000,
        extra_disks: [{ size_mb: 256 }],
        rootfs_size_mb: 3072,
      },
    })

    expect(pickRunnerWithReasonSpy).toHaveBeenCalledWith(
      "session",
      "linux-systemd",
      512,
    )
    expect(runnerClientCreateMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        runtime: "linux-systemd",
        resource_limits: {
          memory: "512m",
          memory_mb: 512,
          cpus: "1",
          network_mode: "bridge",
          timeout_ms: 15_000,
          extra_disks: [{ size_mb: 256 }],
          rootfs_size_mb: 3072,
        },
      }),
    )
  })

  it("preserves TOO_MANY_REQUESTS when runner.create rejects due to session capacity", async () => {
    const capacityErr = Object.assign(new Error("runner at session capacity"), {
      data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 },
    })
    runnerClientCreateMutate.mockRejectedValueOnce(capacityErr)

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await expect(
      caller.create({
        terminal_session_id: 100,
        image: "easyshell-problems/list-files-1",
      }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      message: "runner at session capacity: runner at session capacity",
    })

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("failed")
    expect(setArg.errorMessage).toBe("runner at session capacity")
  })

  it("reserves runner memory on session pick, keeps it on success, and releases it immediately when runner rejects due to insufficient free memory", async () => {
    const {
      clearAllRunnerMemoryState,
      getRunnerEffectiveFreeMemMb,
      updateRunnerHostMemory,
    } = await import("../../src/services/runner-memory-state")

    clearAllRunnerMemoryState()
    updateRunnerHostMemory("r-1", {
      mem_total_mb: 8_192,
      mem_available_mb: 2_560,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 2_048,
    })

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await caller.create({
      terminal_session_id: 102,
      image: "easyshell-problems/lfcs-nginx-1",
      runtime: "linux-container",
      resource_limits: { memory_mb: 256 },
    })
    expect(getRunnerEffectiveFreeMemMb("r-1")).toBe(2_048 - 256)

    // Subsequent session create fails with runner insufficient free memory -> TOO_MANY_REQUESTS & reservation released
    runnerClientCreateMutate.mockRejectedValueOnce(
      new Error("runner insufficient free memory"),
    )
    await expect(
      caller.create({
        terminal_session_id: 103,
        image: "easyshell-problems/lfcs-nginx-1",
        runtime: "linux-container",
        resource_limits: { memory_mb: 256 },
      }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    })
    // Only the first session's 256 MiB remains reserved
    expect(getRunnerEffectiveFreeMemMb("r-1")).toBe(2_048 - 256)

    // Once a fresh heartbeat arrives past the 1s grace window after runner ACK,
    // the ACKed session reservation is superseded with zero double-deduction.
    const tFresh = Date.now() + 5_000
    updateRunnerHostMemory(
      "r-1",
      {
        mem_total_mb: 8_192,
        mem_available_mb: 2_304,
        min_free_mem_mb: 512,
        effective_free_mem_mb: 1_792,
      },
      tFresh,
    )
    expect(getRunnerEffectiveFreeMemMb("r-1", tFresh)).toBe(1_792)
    clearAllRunnerMemoryState()
  })

  it("marks the job failed and rethrows INTERNAL_SERVER_ERROR when runner.create rejects with a generic error", async () => {
    runnerClientCreateMutate.mockRejectedValueOnce(
      new Error("container exists"),
    )

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await expect(
      caller.create({
        terminal_session_id: 100,
        image: "easyshell-problems/list-files-1",
      }),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "runner create failed: container exists",
    })

    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("failed")
    expect(setArg.errorMessage).toBe("container exists")
  })

  it("forwards per-testcase sidecar spec from problem cache to runner.terminalSessions.create", async () => {
    const sidecarSpec = {
      image: "easyshell-problems/get-it-curl-2-sidecar",
      alias: "api",
      memory_mb: 32,
      cpus: 0.1,
      pids_limit: 64,
      read_only: true,
      verify_via_admin_sock: true,
    }
    findProblemEntryByImageSpy.mockResolvedValueOnce({
      info: {
        id: 10,
        slug: "get-it-curl",
        runtime: "alpine-shell",
      },
      sidecars: { "2": sidecarSpec },
    })

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await caller.create({
      terminal_session_id: 102,
      image: "easyshell-problems/get-it-curl-2",
    })

    expect(runnerClientCreateMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        image: "easyshell-problems/get-it-curl-2",
        sidecar: sidecarSpec,
      }),
    )
  })
})

describe("terminalSessions.exec", () => {
  it("returns the runner's success result on the happy path", async () => {
    // 1st select: terminalSessionRunners route; 2nd select: runners.status.
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active" }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.exec({
      terminal_session_id: 100,
      command: "ls",
    })

    expect(result).toEqual({
      status: "success",
      stdout: "hello\n",
      stderr: "",
    })
    expect(runnerClientExecMutate).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
      command: "ls",
    })
  })

  it("returns session_not_running when there is no route row", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.exec({
      terminal_session_id: 100,
      command: "ls",
    })

    expect(result).toEqual({
      status: "error",
      type: "session_not_running",
      message: "session not found",
    })
    expect(runnerClientExecMutate).not.toHaveBeenCalled()
  })

  it("returns runner_unreachable when the runner is stale", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "stale" }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.exec({
      terminal_session_id: 100,
      command: "ls",
    })

    expect(result.status).toBe("error")
    if (result.status === "error") {
      expect(result.type).toBe("runner_unreachable")
    }
    expect(runnerClientExecMutate).not.toHaveBeenCalled()
  })
})

describe("terminalSessions.isAlive", () => {
  it("returns the runner's is_running flag on the happy path", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.isAlive({ terminal_session_id: 100 })

    expect(result).toEqual({ is_running: true })
    expect(runnerClientIsRunningQuery).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
    })
  })

  it("reports an error, not 'dead', when the runner cannot be reached", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])
    runnerClientIsRunningQuery.mockRejectedValueOnce(new Error("ECONNREFUSED"))

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await expect(caller.isAlive({ terminal_session_id: 100 })).rejects.toThrow()
  })

  it("returns is_running=false for a stale runner without asking it", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "stale", revokedAt: null }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    expect(await caller.isAlive({ terminal_session_id: 100 })).toEqual({
      is_running: false,
    })
    expect(runnerClientIsRunningQuery).not.toHaveBeenCalled()
  })

  it("returns is_running=false when there is no route row", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.isAlive({ terminal_session_id: 100 })

    expect(result).toEqual({ is_running: false })
    expect(runnerClientIsRunningQuery).not.toHaveBeenCalled()
  })
})

describe("terminalSessions.kill", () => {
  it("kills the runner-side container and cancels the execution_job", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        terminalSessionId: 100,
        runnerId: "r-1",
        containerName: "easyshell-test-uuid",
        executionJobId: "job-1",
      },
    ])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.kill({ terminal_session_id: 100 })

    expect(result).toEqual({ ok: true })
    expect(runnerClientKillMutate).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
    })
    expect(updateTableSpy).toHaveBeenCalledTimes(1)
    const setArg = updateSetSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArg.status).toBe("cancelled")
    expect(setArg.finishedAt).toBeInstanceOf(Date)
  })

  it("returns ok=true without DB writes when the route is missing", async () => {
    selectLimitSpy.mockResolvedValueOnce([])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const result = await caller.kill({ terminal_session_id: 100 })

    expect(result).toEqual({ ok: true })
    expect(runnerClientKillMutate).not.toHaveBeenCalled()
    expect(updateTableSpy).not.toHaveBeenCalled()
  })
})

describe("terminalSessions auth", () => {
  it("rejects a non-website caller (UNAUTHORIZED)", async () => {
    const caller = terminalSessionsRouter.createCaller({
      actor: "runner",
      runnerId: "r-1",
    })
    await expect(
      caller.create({ terminal_session_id: 100, image: "img" }),
    ).rejects.toThrow(/Website token required|UNAUTHORIZED/)
  })

  it("rejects an unauthenticated caller (UNAUTHORIZED)", async () => {
    const caller = terminalSessionsRouter.createCaller({ actor: "unauth" })
    await expect(
      caller.exec({ terminal_session_id: 100, command: "ls" }),
    ).rejects.toThrow()
  })
})

describe("terminalSessions.issuePtyTicket", () => {
  it("issues a verifiable short-lived ticket for the session owner", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 100,
          userId: "u-1",
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.issuePtyTicket({
      terminal_session_id: 100,
      user_id: "u-1",
    })

    expect(res.ticket).toBeTruthy()
    expect(Date.parse(res.expires_at)).toBeGreaterThan(Date.now())
    const verified = verifyClientPtyTicket(res.ticket)
    expect(verified).toMatchObject({
      valid: true,
      payload: {
        sessionId: 100,
        userId: "u-1",
        runnerId: "r-1",
        containerName: "easyshell-test-uuid",
      },
    })
  })

  it("rejects with FORBIDDEN when another user requests a ticket", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: 100,
        userId: "owner-user",
        deletedAt: null,
        expiresAt: new Date(Date.now() + 600_000),
      },
    ])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await expect(
      caller.issuePtyTicket({
        terminal_session_id: 100,
        user_id: "other-user",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
  })

  it("rejects with NOT_FOUND when the session is deleted or expired", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: 100,
        userId: "u-1",
        deletedAt: new Date(),
        expiresAt: new Date(Date.now() + 600_000),
      },
    ])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    await expect(
      caller.issuePtyTicket({ terminal_session_id: 100, user_id: "u-1" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })
  })
})

// Note (#530): on a passing live-verify evaluation, evaluate also records
// daily activity in `user_daily_activity` using a single-UTC-date query.
describe("terminalSessions.evaluate", () => {
  it("runs runner verify, records submission + queue + testcase + daily activity rows, and returns checks", async () => {
    const verifyResult = {
      passed: true,
      score: 100,
      max_score: 100,
      checks: [
        { name: "nginx running", passed: true, weight: 50 },
        { name: "index.html updated", passed: true, weight: 50 },
      ],
    }

    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 100,
          userId: "u-1",
          problemId: 1,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: verifyResult,
      stdout: JSON.stringify(verifyResult),
      stderr: "",
      exit_code: 0,
      started_at: "2026-12-10T10:00:00.000Z",
      finished_at: "2026-12-10T10:00:01.000Z",
    })
    insertReturningSpy.mockResolvedValueOnce([
      { id: 501, submittedAt: new Date("2026-12-10T10:00:02.000Z") },
    ])
    selectWhereThenSpy.mockResolvedValueOnce([{ solvesCount: 2 }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 100,
      user_id: "u-1",
    })

    expect(res).toEqual({
      status: "success",
      submission_id: 501,
      testcase_id: 1,
      result: verifyResult,
    })

    expect(createRunnerClientFromDbSpy).toHaveBeenCalledWith("r-1", {
      timeoutMs: 35_000,
    })
    expect(runnerClientVerifyMutate).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
      verify_command: "/verify.sh",
    })

    // 4 inserts: submissions, submissionTestcaseQueue, submissionTestcases, userDailyActivity
    expect(insertTableSpy).toHaveBeenCalledTimes(4)
    expect(insertValuesSpy.mock.calls[0]?.[0]).toMatchObject({
      userId: "u-1",
      problemId: 1,
    })
    expect(insertValuesSpy.mock.calls[1]?.[0]).toMatchObject({
      submissionId: 501,
      testcaseId: 1,
      status: "finished",
    })
    expect(insertValuesSpy.mock.calls[2]?.[0]).toMatchObject({
      submissionId: 501,
      testcaseId: 1,
      passed: true,
      verificationResult: verifyResult,
    })
    expect(insertTableSpy.mock.calls[3]?.[0]).toBe(userDailyActivity)
    expect(insertValuesSpy.mock.calls[3]?.[0]).toMatchObject({
      userId: "u-1",
      activityDate: "2026-12-10",
      solvesCount: 2,
    })
    expect(onConflictDoUpdateSpy).toHaveBeenCalledTimes(1)

    // Verify the daily solve count query is strictly bounded to 2026-12-10 UTC
    const dayCountWhere = renderWhere(
      selectWhereSpy.mock.calls[selectWhereSpy.mock.calls.length - 1]?.[0],
    )
    expect(dayCountWhere.sql).toContain('"submitted_at" >=')
    expect(dayCountWhere.sql).toContain('"submitted_at" <')
    expect(dayCountWhere.params).toContain("2026-12-10T00:00:00.000Z")
    expect(dayCountWhere.params).toContain("2026-12-11T00:00:00.000Z")
  })

  it("does not upsert user_daily_activity when live verification fails (passed: false)", async () => {
    const verifyResult = {
      passed: false,
      score: 50,
      max_score: 100,
      checks: [
        { name: "nginx running", passed: true, weight: 50 },
        { name: "index.html updated", passed: false, weight: 50 },
      ],
    }

    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 100,
          userId: "u-1",
          problemId: 1,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: verifyResult,
      stdout: JSON.stringify(verifyResult),
      stderr: "",
      exit_code: 1,
      started_at: "2026-12-10T10:00:00.000Z",
      finished_at: "2026-12-10T10:00:01.000Z",
    })
    insertReturningSpy.mockResolvedValueOnce([
      { id: 502, submittedAt: new Date("2026-12-10T10:00:02.000Z") },
    ])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 100,
      user_id: "u-1",
    })

    expect(res).toEqual({
      status: "success",
      submission_id: 502,
      testcase_id: 1,
      result: verifyResult,
    })
    // Only 3 inserts: submissions, queue, submission_testcase (no daily activity upsert)
    expect(insertTableSpy).toHaveBeenCalledTimes(3)
    expect(onConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("still returns success when the best-effort daily activity upsert throws", async () => {
    const verifyResult = {
      passed: true,
      score: 100,
      max_score: 100,
      checks: [{ name: "service ok", passed: true }],
    }

    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 100,
          userId: "u-1",
          problemId: 1,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: verifyResult,
      stdout: JSON.stringify(verifyResult),
      stderr: "",
      exit_code: 0,
      started_at: "2026-12-10T10:00:00.000Z",
      finished_at: "2026-12-10T10:00:01.000Z",
    })
    insertReturningSpy.mockResolvedValueOnce([
      { id: 503, submittedAt: new Date("2026-12-10T10:00:02.000Z") },
    ])
    selectWhereThenSpy.mockResolvedValueOnce([{ solvesCount: 1 }])
    onConflictDoUpdateSpy.mockRejectedValueOnce(new Error("db timeout"))

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 100,
      user_id: "u-1",
    })

    expect(res).toEqual({
      status: "success",
      submission_id: 503,
      testcase_id: 1,
      result: verifyResult,
    })
    expect(onConflictDoUpdateSpy).toHaveBeenCalledTimes(1)
  })

  it("returns forbidden when a different user tries to evaluate the session", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        id: 100,
        userId: "owner-1",
        problemId: 1,
        testcaseId: 1,
        deletedAt: null,
        expiresAt: new Date(Date.now() + 600_000),
      },
    ])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 100,
      user_id: "intruder-2",
    })

    expect(res).toEqual({
      status: "error",
      type: "forbidden",
      message: "Terminal session does not belong to user",
    })
    expect(runnerClientVerifyMutate).not.toHaveBeenCalled()
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("propagates runner verification timeout without inserting a submission", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 100,
          userId: "u-1",
          problemId: 1,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 100,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-1",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "error",
      type: "took_too_long",
      message: "verification timed out",
    })

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 100,
      user_id: "u-1",
    })

    expect(res).toEqual({
      status: "error",
      type: "took_too_long",
      message: "verification timed out",
    })
    expect(insertTableSpy).not.toHaveBeenCalled()
  })

  it("passes verifyScript to runner when problem has a bundled verify.sh", async () => {
    const verifyScript = "#!/bin/sh\necho '{\"passed\":true}'\n"
    const verifyResult = {
      passed: true,
      score: 1,
      max_score: 1,
      checks: [{ name: "stdin check", passed: true }],
    }

    findProblemEntryByIdSpy.mockResolvedValueOnce({
      info: {
        id: 42,
        slug: "lfcs-users",
        title: "LFCS Users",
        description: "",
        tags: [],
        testcases: [],
        resource_limits: { timeout_ms: 20_000 },
      },
      verify_script: verifyScript,
    })

    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 200,
          userId: "u-1",
          problemId: 42,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 200,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-2",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: verifyResult,
      stdout: JSON.stringify(verifyResult),
      stderr: "",
      exit_code: 0,
      started_at: "2026-12-10T10:00:00.000Z",
      finished_at: "2026-12-10T10:00:01.000Z",
    })
    insertReturningSpy.mockResolvedValueOnce([{ id: 601 }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 200,
      user_id: "u-1",
    })

    expect(res).toEqual({
      status: "success",
      submission_id: 601,
      testcase_id: 1,
      result: verifyResult,
    })
    expect(runnerClientVerifyMutate).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
      verifyScript,
      timeout_ms: 20_000,
    })
  })

  it("falls back to problem verify_command when verify_script is absent", async () => {
    const verifyResult = {
      passed: true,
      score: 1,
      max_score: 1,
      checks: [{ name: "command check", passed: true }],
    }

    findProblemEntryByIdSpy.mockResolvedValueOnce({
      info: {
        id: 43,
        slug: "legacy-live",
        title: "Legacy Live",
        description: "",
        tags: [],
        testcases: [],
        verify_command: "/usr/local/bin/custom-verify.sh",
      },
    })

    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 201,
          userId: "u-1",
          problemId: 43,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 201,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-3",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: verifyResult,
      stdout: JSON.stringify(verifyResult),
      stderr: "",
      exit_code: 0,
      started_at: "2026-12-10T10:00:00.000Z",
      finished_at: "2026-12-10T10:00:01.000Z",
    })
    insertReturningSpy.mockResolvedValueOnce([{ id: 602 }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 201,
      user_id: "u-1",
    })

    expect(res.status).toBe("success")
    expect(runnerClientVerifyMutate).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
      verify_command: "/usr/local/bin/custom-verify.sh",
    })
  })

  it("passes verify_via_admin_sock: true without forcing /verify.sh when sidecar verifies via admin.sock", async () => {
    const verifyResult = {
      passed: true,
      score: 1,
      max_score: 1,
      checks: [{ name: "sidecar /_verify", passed: true }],
    }

    findProblemEntryByIdSpy.mockResolvedValueOnce({
      info: {
        id: 44,
        slug: "get-it-curl",
        title: "Get it Curl",
        description: "",
        tags: [],
        testcases: [],
      },
      sidecars: {
        "1": {
          image: "easyshell-problems/get-it-curl-1-sidecar",
          alias: "api",
          memory_mb: 32,
          cpus: 0.1,
          pids_limit: 64,
          read_only: true,
          verify_via_admin_sock: true,
        },
      },
    })

    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 202,
          userId: "u-1",
          problemId: 44,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 202,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-4",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: verifyResult,
      stdout: JSON.stringify(verifyResult),
      stderr: "",
      exit_code: 0,
      started_at: "2026-12-10T10:00:00.000Z",
      finished_at: "2026-12-10T10:00:01.000Z",
    })
    insertReturningSpy.mockResolvedValueOnce([{ id: 603 }])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 202,
      user_id: "u-1",
    })

    expect(res.status).toBe("success")
    expect(runnerClientVerifyMutate).toHaveBeenCalledWith({
      container_name: "easyshell-test-uuid",
      verify_via_admin_sock: true,
    })
  })

  it("fails closed without DB writes when runner returns status=success with missing or invalid verify result", async () => {
    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 203,
          userId: "u-1",
          problemId: 44,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 203,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-5",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: undefined,
      stdout: "",
      stderr: "",
      exit_code: 0,
      started_at: "2026-12-10T10:00:00.000Z",
      finished_at: "2026-12-10T10:00:01.000Z",
    })

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 203,
      user_id: "u-1",
    })

    expect(res).toEqual({
      status: "error",
      type: "critical_server_error",
      message: "Runner returned missing or invalid verification result",
    })
    expect(insertTableSpy).not.toHaveBeenCalled()
    expect(onConflictDoUpdateSpy).not.toHaveBeenCalled()
  })

  it("strips NUL bytes from stdout, stderr, and verificationResult before inserting submission_testcase", async () => {
    const rawVerifyResult = {
      passed: false,
      score: 0,
      max_score: 100,
      checks: [
        {
          name: "binary\u0000check",
          passed: false,
          message: "unexpected\u0000byte in output",
          weight: 100,
        },
      ],
    }

    selectLimitSpy
      .mockResolvedValueOnce([
        {
          id: 204,
          userId: "u-1",
          problemId: 1,
          testcaseId: 1,
          deletedAt: null,
          expiresAt: new Date(Date.now() + 600_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          terminalSessionId: 204,
          runnerId: "r-1",
          containerName: "easyshell-test-uuid",
          executionJobId: "job-6",
        },
      ])
      .mockResolvedValueOnce([{ status: "active", revokedAt: null }])

    runnerClientVerifyMutate.mockResolvedValueOnce({
      status: "success",
      result: rawVerifyResult,
      stdout: "out\u0000put\n",
      stderr: "err\u0000or\n",
      exit_code: 1,
      started_at: "2026-12-20T10:00:00.000Z",
      finished_at: "2026-12-20T10:00:01.000Z",
    })
    insertReturningSpy.mockResolvedValueOnce([
      { id: 604, submittedAt: new Date("2026-12-20T10:00:02.000Z") },
    ])

    const caller = terminalSessionsRouter.createCaller(websiteCtx)
    const res = await caller.evaluate({
      terminal_session_id: 204,
      user_id: "u-1",
    })

    const expectedSanitizedResult = {
      passed: false,
      score: 0,
      max_score: 100,
      checks: [
        {
          name: "binarycheck",
          passed: false,
          message: "unexpectedbyte in output",
          weight: 100,
        },
      ],
    }
    expect(res).toEqual({
      status: "success",
      submission_id: 604,
      testcase_id: 1,
      result: expectedSanitizedResult,
    })

    const testcaseRow = insertValuesSpy.mock.calls[2]?.[0] as Record<
      string,
      unknown
    >
    expect(testcaseRow.stdout).toBe("output\n")
    expect(testcaseRow.stderr).toBe("error\n")
    expect(testcaseRow.verificationResult).toEqual(expectedSanitizedResult)
    expect(JSON.stringify(testcaseRow)).not.toContain("\\u0000")
  })
})
