import { TRPCClientError } from "@trpc/client"
import { type SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { executionJobs, submissionTestcaseQueue } from "@easyshell/db/schema"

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

// ── runner-picker / runner-client / secret service mocks ────────────────────
type AnyFn = (...args: unknown[]) => unknown

type PickedRunner = {
  id: string
  publicUrl: string
  secretCiphertext: string
  secretNonce: string
} | null
const pickRunnerSpy =
  vi.fn<
    (
      mode: string,
      runtime?: string,
      requestedMemoryMb?: number,
      sidecarMemoryMb?: number,
    ) => Promise<PickedRunner>
  >()
vi.mock("../../src/services/runner-picker", () => ({
  pickRunner: (
    mode: string,
    runtime?: string,
    requestedMemoryMb?: number,
    sidecarMemoryMb?: number,
  ) =>
    sidecarMemoryMb !== undefined
      ? pickRunnerSpy(mode, runtime, requestedMemoryMb, sidecarMemoryMb)
      : pickRunnerSpy(mode, runtime, requestedMemoryMb),
}))

const acceptMutateSpy = vi.fn<AnyFn>()
const createRunnerClientFromCredsSpy = vi.fn(
  (
    _url: string,
    _secret: string,
    _runnerId: string,
    _options?: { timeoutMs?: number },
  ) => ({
    jobs: { accept: { mutate: acceptMutateSpy } },
  }),
)
vi.mock("../../src/services/runner-client", () => ({
  createRunnerClientFromCreds: (
    url: string,
    secret: string,
    runnerId: string,
    options?: { timeoutMs?: number },
  ) => createRunnerClientFromCredsSpy(url, secret, runnerId, options),
}))

const decryptSecretSpy = vi.fn<(ct: string, nonce: string) => string>()
vi.mock("../../src/services/secret", () => ({
  decryptSecret: (ct: string, nonce: string) => decryptSecretSpy(ct, nonce),
}))

const findProblemEntryByImageSpy = vi.fn<
  (image: string) => Promise<{
    info: { slug: string }
    verify_script?: string
    sidecars?: Record<
      string,
      {
        image: string
        alias: string
        memory_mb: number
        cpus: number
        pids_limit: number
        read_only: boolean
        verify_via_admin_sock: boolean
      }
    >
  } | null>
>()
vi.mock("../../src/services/problems", () => ({
  findProblemEntryByImage: (image: string) => findProblemEntryByImageSpy(image),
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

// ── Drizzle db mock ─────────────────────────────────────────────────────────
// Two chains:
//   - select: db.select().from().where().limit(1)  → resolves to job rows
//   - update: db.update(table).set(vals).where(cond) → resolves to []
// updateCalls captures (table, set, where) tuples so each test can assert
// which table was updated with what.

const selectLimitSpy = vi.fn<AnyFn>()
// Rows matched by guarded updates; empty when the job has ended already.
const updateReturningSpy = vi.fn<AnyFn>()
const updateCalls: Array<{
  table: unknown
  set?: Record<string, unknown>
  where?: unknown
}> = []

vi.mock("../../src/db", () => {
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    limit: (n: number) => selectLimitSpy(n),
  }
  const db = {
    select: () => selectChain,
    update: (table: unknown) => {
      const call: (typeof updateCalls)[number] = { table }
      updateCalls.push(call)
      return {
        set: (vals: Record<string, unknown>) => {
          call.set = vals
          return {
            where: (cond: unknown) => {
              call.where = cond
              return Object.assign(Promise.resolve([]), {
                returning: () => updateReturningSpy(),
              })
            },
          }
        },
      }
    },
  }
  return {
    db: {
      ...db,
      transaction: (run: (tx: typeof db) => Promise<unknown>) => run(db),
    },
  }
})

// ── Import the SUT after all mocks are in place ─────────────────────────────
const {
  clearAllRunnerMemoryState,
  getRunnerEffectiveFreeMemMb,
  updateRunnerHostMemory,
} = await import("../../src/services/runner-memory-state")
const { dispatch } = await import("../../src/services/dispatcher")
const { RUNNER_CONTROL_TIMEOUT_MS } = await vi.importActual<
  typeof import("../../src/services/runner-client")
>("../../src/services/runner-client")

// ── Helpers ─────────────────────────────────────────────────────────────────
const baseJob = {
  id: "job-1",
  mode: "submission" as const,
  containerName: "easyshell-1",
  image: "easyshell-problems/list-files-1",
  submissionId: 10,
  testcaseId: 2,
  result: { input: "ls -la" },
}

const baseRunner = {
  id: "runner-a",
  publicUrl: "http://10.0.0.1:4200",
  secretCiphertext: "cipher",
  secretNonce: "plaintext",
}

function updatesForTable(table: unknown): Array<(typeof updateCalls)[number]> {
  return updateCalls.filter((c) => c.table === table)
}

beforeEach(() => {
  selectLimitSpy.mockReset()
  updateReturningSpy
    .mockReset()
    .mockResolvedValue([{ id: "job-1", submissionId: 10, testcaseId: 2 }])
  updateCalls.length = 0
  pickRunnerSpy.mockReset()
  acceptMutateSpy.mockReset()
  createRunnerClientFromCredsSpy.mockClear()
  decryptSecretSpy.mockReset().mockImplementation((ct) => `decrypted:${ct}`)
  findProblemEntryByImageSpy.mockReset().mockResolvedValue(null)
  clearAllRunnerMemoryState()
})

// ── Tests ───────────────────────────────────────────────────────────────────

describe("dispatch — happy path (runner accepts)", () => {
  it("updates execution_job with runnerId+accepted and never reverts the queue row", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await dispatch("job-1")

    const jobUpdates = updatesForTable(executionJobs)
    expect(jobUpdates).toHaveLength(2)
    expect(jobUpdates[0]?.set).toEqual({ runnerId: "runner-a" })
    expect(jobUpdates[1]?.set).toMatchObject({ status: "accepted" })
    expect(jobUpdates[1]?.set?.acceptedAt).toBeInstanceOf(Date)
    // Queue row must NOT be touched on the happy path.
    expect(updatesForTable(submissionTestcaseQueue)).toHaveLength(0)
  })

  it("decrypts the runner secret and builds the client with the decrypted value", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce({
      ...baseRunner,
      secretCiphertext: "blob",
      secretNonce: "plaintext",
    })
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await dispatch("job-1")

    expect(decryptSecretSpy).toHaveBeenCalledWith("blob", "plaintext")
    expect(createRunnerClientFromCredsSpy).toHaveBeenCalledWith(
      "http://10.0.0.1:4200",
      "decrypted:blob",
      "runner-a",
      { timeoutMs: undefined },
    )
  })

  it("forwards the submission script as `input` to runner.jobs.accept", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await dispatch("job-1")

    expect(acceptMutateSpy).toHaveBeenCalledTimes(1)
    const arg = acceptMutateSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(arg).toMatchObject({
      job_id: "job-1",
      container_name: "easyshell-1",
      mode: "submission",
      image: "easyshell-problems/list-files-1",
      input: "ls -la",
      runtime: "alpine-shell",
      resource_limits: {
        memory: "64m",
        memory_mb: 64,
        cpus: "0.1",
        network_mode: "none",
        timeout_ms: 30_000,
      },
    })
  })

  it("routes using job runtime and forwards per-problem resource_limits", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        ...baseJob,
        result: {
          input: "systemctl status nginx",
          runtime: "linux-systemd",
          resource_limits: {
            memory_mb: 512,
            cpus: 0.5,
            network_mode: "bridge",
            timeout_ms: 60_000,
            extra_disks: [{ size_mb: 256 }, { size_mb: 256 }],
            rootfs_size_mb: 4096,
          },
        },
      },
    ])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await dispatch("job-1")

    expect(pickRunnerSpy).toHaveBeenCalledWith(
      "submission",
      "linux-systemd",
      512,
    )
    expect(acceptMutateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        runtime: "linux-systemd",
        resource_limits: {
          memory: "512m",
          memory_mb: 512,
          cpus: "0.5",
          network_mode: "bridge",
          timeout_ms: 60_000,
          extra_disks: [{ size_mb: 256 }, { size_mb: 256 }],
          rootfs_size_mb: 4096,
        },
      }),
    )
  })

  it("forwards bundled verify_script to runner.jobs.accept when the problem defines one", async () => {
    const verifyScript =
      '#!/bin/sh\necho \'{"passed":true,"score":1,"max_score":1,"checks":[]}\'\n'
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    findProblemEntryByImageSpy.mockResolvedValueOnce({
      info: { slug: "list-files" },
      verify_script: verifyScript,
    })
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await dispatch("job-1")

    expect(findProblemEntryByImageSpy).toHaveBeenCalledWith(
      "easyshell-problems/list-files-1",
    )
    expect(acceptMutateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job-1",
        verify_script: verifyScript,
      }),
    )
  })

  it("omits verify_script when the problem does not define one", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    findProblemEntryByImageSpy.mockResolvedValueOnce({
      info: { slug: "list-files" },
    })
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await dispatch("job-1")

    const arg = acceptMutateSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(arg).not.toHaveProperty("verify_script")
    expect(arg).not.toHaveProperty("sidecar")
  })

  it("forwards per-testcase sidecar metadata to runner.jobs.accept when declared", async () => {
    const sidecarSpec = {
      image: "easyshell-problems/get-it-curl-2-sidecar",
      alias: "api",
      memory_mb: 32,
      cpus: 0.1,
      pids_limit: 64,
      read_only: true,
      verify_via_admin_sock: true,
    }
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    findProblemEntryByImageSpy.mockResolvedValueOnce({
      info: { slug: "get-it-curl" },
      sidecars: { "2": sidecarSpec },
    })
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await dispatch("job-1")

    expect(acceptMutateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        job_id: "job-1",
        sidecar: sidecarSpec,
      }),
    )
  })

  it("treats `duplicate` as an idempotent ACK (updates job, no revert)", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "duplicate" })

    await dispatch("job-1")

    const jobUpdates = updatesForTable(executionJobs)
    expect(jobUpdates).toHaveLength(2)
    expect(jobUpdates[0]?.set).toEqual({ runnerId: "runner-a" })
    expect(jobUpdates[1]?.set).toMatchObject({ status: "accepted" })
    expect(updatesForTable(submissionTestcaseQueue)).toHaveLength(0)
  })
})

describe("dispatch — results and answers that arrive out of order", () => {
  beforeEach(() => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
  })

  it("records the runner before asking it, so a fast result isn't refused", async () => {
    acceptMutateSpy.mockImplementationOnce(() => {
      expect(updateCalls.map((call) => call.set)).toEqual([
        { runnerId: "runner-a" },
      ])
      return Promise.resolve({ status: "accepted" })
    })

    await expect(dispatch("job-1")).resolves.toBe(true)

    expect(acceptMutateSpy).toHaveBeenCalledTimes(1)
  })

  it("doesn't ask a runner to run a job that has ended already", async () => {
    updateReturningSpy.mockResolvedValue([])

    await expect(dispatch("job-1")).resolves.toBe(false)

    expect(acceptMutateSpy).not.toHaveBeenCalled()
    expect(updatesForTable(submissionTestcaseQueue)).toHaveLength(0)
  })

  it("asks the runner again when its answer is lost, instead of queueing the testcase again", async () => {
    acceptMutateSpy
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce({ status: "duplicate" })

    await expect(dispatch("job-1")).resolves.toBe(true)

    expect(updatesForTable(submissionTestcaseQueue)).toHaveLength(0)
    const timeouts = createRunnerClientFromCredsSpy.mock.calls.map(
      ([, , , options]) => options?.timeoutMs ?? RUNNER_CONTROL_TIMEOUT_MS,
    )
    expect(timeouts).toHaveLength(2)
    // The watchdog must not check on the job in the meantime.
    expect(timeouts[0]! + timeouts[1]!).toBeLessThan(10_000)
  })

  it("doesn't ask again when the runner itself said no", async () => {
    acceptMutateSpy.mockRejectedValue(
      Object.assign(new TRPCClientError("unsupported runtime"), {
        data: { code: "BAD_REQUEST" },
      }),
    )

    await expect(dispatch("job-1")).resolves.toBe(false)

    expect(acceptMutateSpy).toHaveBeenCalledTimes(1)
  })

  it("leaves the queue row alone when the job ended before the dispatch failed", async () => {
    acceptMutateSpy.mockRejectedValue(new Error("timed out"))
    updateReturningSpy
      .mockResolvedValueOnce([{ id: "job-1" }])
      .mockResolvedValue([])

    await expect(dispatch("job-1")).resolves.toBe(false)

    expect(updatesForTable(submissionTestcaseQueue)).toHaveLength(0)
  })
})

describe("dispatch — at_capacity", () => {
  it("reverts the queue row to pending AND marks the job failed", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "at_capacity" })

    await dispatch("job-1")

    const queueUpdates = updatesForTable(submissionTestcaseQueue)
    expect(queueUpdates).toHaveLength(1)
    expect(queueUpdates[0]?.set).toMatchObject({
      status: "pending",
      claimedAt: null,
      claimedBy: null,
      lastError: "runner at capacity",
    })
    // Only while this job still holds the row.
    expect(
      new PgDialect().sqlToQuery(queueUpdates[0]?.where as SQL).params,
    ).toEqual([10, 2, "running", "job-1"])

    const jobUpdates = updatesForTable(executionJobs)
    expect(jobUpdates).toHaveLength(2)
    expect(jobUpdates[1]?.set).toMatchObject({
      status: "failed",
      errorMessage: "runner at capacity",
    })
  })
})

describe("dispatch — no runner available", () => {
  it("reverts the queue row and marks the job failed", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(null)

    await dispatch("job-1")

    const queueUpdates = updatesForTable(submissionTestcaseQueue)
    expect(queueUpdates).toHaveLength(1)
    expect(queueUpdates[0]?.set).toMatchObject({
      status: "pending",
      lastError: 'no runner available for runtime "alpine-shell"',
    })

    const jobUpdates = updatesForTable(executionJobs)
    expect(jobUpdates).toHaveLength(1)
    expect(jobUpdates[0]?.set).toMatchObject({
      status: "failed",
      errorMessage: 'no runner available for runtime "alpine-shell"',
    })

    // No runner ⇒ no decrypt, no client build, no accept call.
    expect(decryptSecretSpy).not.toHaveBeenCalled()
    expect(createRunnerClientFromCredsSpy).not.toHaveBeenCalled()
    expect(acceptMutateSpy).not.toHaveBeenCalled()
  })
})

describe("dispatch — runner client throws", () => {
  it("reverts the queue row with the thrown error message and marks the job failed", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockRejectedValue(new Error("ECONNREFUSED"))

    // dispatch is documented to NEVER throw.
    await expect(dispatch("job-1")).resolves.toBe(false)

    const queueUpdates = updatesForTable(submissionTestcaseQueue)
    expect(queueUpdates).toHaveLength(1)
    expect(queueUpdates[0]?.set).toMatchObject({
      status: "pending",
      lastError: "ECONNREFUSED",
    })

    const jobUpdates = updatesForTable(executionJobs)
    expect(jobUpdates).toHaveLength(2)
    expect(jobUpdates[1]?.set).toMatchObject({
      status: "failed",
      errorMessage: "ECONNREFUSED",
    })
  })

  it("stringifies non-Error throwables when reverting", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockRejectedValue("boom-string")

    await dispatch("job-1")

    const queueSet = updatesForTable(submissionTestcaseQueue)[0]?.set
    expect(queueSet?.lastError).toBe("boom-string")
  })

  it("strips PostgreSQL NUL bytes from runner RPC error messages before persisting lastError and errorMessage", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockRejectedValue(new Error("runner\u0000rpc\u0000failure"))

    await expect(dispatch("job-1")).resolves.toBe(false)

    const queueSet = updatesForTable(submissionTestcaseQueue)[0]?.set
    expect(queueSet?.lastError).toBe("runnerrpcfailure")
    expect(queueSet?.lastError as string).not.toContain("\u0000")

    const jobSet = updatesForTable(executionJobs)[1]?.set
    expect(jobSet?.errorMessage).toBe("runnerrpcfailure")
    expect(jobSet?.errorMessage as string).not.toContain("\u0000")
  })
})

describe("dispatch — decryption failure", () => {
  it("reverts queue with decrypt error AND marks job failed (no runner client built)", async () => {
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce({
      ...baseRunner,
      secretNonce: "ab".repeat(12),
    })
    decryptSecretSpy.mockImplementationOnce(() => {
      throw new Error("bad tag")
    })

    await dispatch("job-1")

    const queueSet = updatesForTable(submissionTestcaseQueue)[0]?.set
    expect(queueSet?.lastError).toBe("decrypt runner secret: bad tag")
    const jobSet = updatesForTable(executionJobs)[0]?.set
    expect(jobSet?.errorMessage).toBe("decrypt runner secret: bad tag")
    expect(createRunnerClientFromCredsSpy).not.toHaveBeenCalled()
    expect(acceptMutateSpy).not.toHaveBeenCalled()
  })
})

describe("dispatch — memory reservation lifecycle", () => {
  it("reserves runner memory on pick (including sidecar) and keeps reservation on accept", async () => {
    updateRunnerHostMemory("runner-a", {
      mem_total_mb: 8_192,
      mem_available_mb: 2_560,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 2_048,
    })
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    findProblemEntryByImageSpy.mockResolvedValueOnce({
      info: { slug: "get-it-curl" },
      sidecars: {
        "2": {
          image: "easyshell-problems/get-it-curl-2-sidecar",
          alias: "api",
          memory_mb: 32,
          cpus: 0.1,
          pids_limit: 64,
          read_only: true,
          verify_via_admin_sock: true,
        },
      },
    })
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await expect(dispatch("job-1")).resolves.toBe(true)

    // 64 MiB default + 32 MiB sidecar = 96 MiB passed to picker and reserved
    expect(pickRunnerSpy).toHaveBeenCalledWith(
      "submission",
      "alpine-shell",
      64,
      32,
    )
    expect(getRunnerEffectiveFreeMemMb("runner-a")).toBe(2_048 - 96)
  })

  it("releases coordinator memory reservation immediately when runner returns duplicate", async () => {
    updateRunnerHostMemory("runner-a", {
      mem_total_mb: 8_192,
      mem_available_mb: 2_560,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 2_048,
    })
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "duplicate" })

    await expect(dispatch("job-1")).resolves.toBe(true)
    expect(getRunnerEffectiveFreeMemMb("runner-a")).toBe(2_048)
  })

  it("keeps the memory reserved when the runner has the job but its first answer was lost", async () => {
    updateRunnerHostMemory("runner-a", {
      mem_total_mb: 8_192,
      mem_available_mb: 2_560,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 2_048,
    })
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce({ status: "duplicate" })

    await expect(dispatch("job-1")).resolves.toBe(true)
    expect(getRunnerEffectiveFreeMemMb("runner-a")).toBeLessThan(2_048)
  })

  it("reserves snapshot-aware 256 MiB for warm k8s-cluster runners and 320 MiB for linux-systemd", async () => {
    updateRunnerHostMemory("runner-a", {
      mem_total_mb: 30_720,
      mem_available_mb: 16_384,
      min_free_mem_mb: 6_144,
      effective_free_mem_mb: 10_240,
      snapshot_runtimes: ["k8s-cluster"],
    })
    selectLimitSpy.mockResolvedValueOnce([
      {
        ...baseJob,
        id: "job-k8s",
        result: {
          input: "kubectl get pods",
          runtime: "k8s-cluster",
          resource_limits: { memory_mb: 768 },
        },
      },
    ])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await expect(dispatch("job-k8s")).resolves.toBe(true)
    expect(getRunnerEffectiveFreeMemMb("runner-a")).toBe(10_240 - 256)

    selectLimitSpy.mockResolvedValueOnce([
      {
        ...baseJob,
        id: "job-systemd",
        result: {
          input: "systemctl status",
          runtime: "linux-systemd",
          resource_limits: { memory_mb: 256 },
        },
      },
    ])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "accepted" })

    await expect(dispatch("job-systemd")).resolves.toBe(true)
    expect(getRunnerEffectiveFreeMemMb("runner-a")).toBe(10_240 - 256 - 320)
  })

  it("releases coordinator memory reservation immediately when runner replies at_capacity or throws", async () => {
    updateRunnerHostMemory("runner-a", {
      mem_total_mb: 8_192,
      mem_available_mb: 2_560,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 2_048,
    })
    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockResolvedValueOnce({ status: "at_capacity" })

    await expect(dispatch("job-1")).resolves.toBe(false)
    expect(getRunnerEffectiveFreeMemMb("runner-a")).toBe(2_048)

    selectLimitSpy.mockResolvedValueOnce([baseJob])
    pickRunnerSpy.mockResolvedValueOnce(baseRunner)
    acceptMutateSpy.mockRejectedValue(new Error("ECONNREFUSED"))

    await expect(dispatch("job-1")).resolves.toBe(false)
    expect(getRunnerEffectiveFreeMemMb("runner-a")).toBe(2_048)
  })

  it("rolls back queue attempts (does NOT burn MAX_ATTEMPTS) when no runner has sufficient RAM", async () => {
    selectLimitSpy.mockResolvedValueOnce([
      {
        ...baseJob,
        result: {
          input: "kubectl get pods",
          runtime: "k8s-cluster",
          resource_limits: { memory_mb: 768 },
        },
      },
    ])
    pickRunnerSpy.mockResolvedValueOnce(null)

    await expect(dispatch("job-1")).resolves.toBe(false)

    const queueUpdates = updatesForTable(submissionTestcaseQueue)
    expect(queueUpdates).toHaveLength(1)
    expect(queueUpdates[0]?.set).toMatchObject({
      status: "pending",
      claimedAt: null,
      claimedBy: null,
      lastError: 'no runner available for runtime "k8s-cluster"',
    })
    // Confirm attempts rollback SQL expression (GREATEST(attempts - 1, 0)) is present
    expect(queueUpdates[0]?.set?.attempts).toBeDefined()
  })
})

describe("dispatch — job row not found", () => {
  it("silently returns without writing anything", async () => {
    selectLimitSpy.mockResolvedValueOnce([])
    await dispatch("missing-job")
    expect(updateCalls).toHaveLength(0)
    expect(pickRunnerSpy).not.toHaveBeenCalled()
  })
})
