// ==========================================
// Unit tests for the jobs.* tRPC router.
//
// Behavior update (#585): `runSubmissionJob` now runs a detached `-mode hold`
// container (autoRemove: false) with `/input.sh:ro` (no writable `/output.json`),
// waits for boot/daemon readiness, executes `sh /input.sh` in `/home` via
// `dockerExec`, snapshots `/home` via `/entrypoint -mode snapshot`, optionally
// pipes `verify_script` over stdin via `dockerExec`, and removes the container
// unconditionally via `dockerRm` in `finally`.
//
// Behavior update (#598): image pulls in `runSubmissionJob` now use
// `ensureImageAvailable` (best-effort pull with local-cache fallback) for both
// learner and sidecar images, passing `pull: false` to `dockerRun` so images
// are never double-pulled.
//
// Behavior update (#601): `runSubmissionJob` now executes `alpine-shell`
// learner scripts as unprivileged `65534:65534` after chowning `/home`,
// captures `/home` snapshots strictly from the host via `snapshotContainerHome`
// (`docker cp`, never executing `/entrypoint -mode snapshot`), and guards
// `verify_script` with pre/post `dockerDiff` integrity checks, clean
// `VERIFY_EXEC_ENV`, and the `:ro` static BusyBox shell when available.
// ==========================================

import fs from "node:fs"
import Database from "better-sqlite3"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { ProblemRuntime } from "@easyshell/problems/schema"

import { migrate } from "../../src/db/migrations"
import { AT_CAPACITY_EXIT_CODE } from "../../src/schemas"

const {
  TEST_WORKING_DIR,
  dockerState,
  dbHolder,
  capacityState,
  sidecarVerifyMock,
  snapshotHomeMock,
} = vi.hoisted(() => {
  const dir = `/tmp/easyshell-test-jobs-${process.pid}`
  return {
    TEST_WORKING_DIR: dir,
    dockerState: {
      run: vi.fn(),
      exec: vi.fn(),
      diff: vi.fn(),
      kill: vi.fn(),
      rm: vi.fn(),
      inspect: vi.fn(),
      isOomKilled: vi.fn(),
      ensureImageAvailable: vi.fn(),
      networkCreateInternal: vi.fn(),
      networkRm: vi.fn(),
      ping: vi.fn().mockResolvedValue({ ok: true }),
    },
    dbHolder: { db: null as Database.Database | null },
    capacityState: {
      draining: false,
      submission_used: 0,
      runtimeUsed: {} as Record<string, number>,
      runtimeCaps: {} as Record<string, number>,
    },
    sidecarVerifyMock: vi.fn(),
    snapshotHomeMock: vi.fn(),
  }
})

vi.mock("../../src/env", () => ({
  env: {
    RUNNER_TOKEN:
      "test-token-64hex00000000000000000000000000000000000000000000000000000",
    RUNNER_PORT: 4200,
    RUNNER_NAME: "test-runner",
    RUNNER_PUBLIC_URL: "http://localhost:4200",
    RUNNER_ID: "test-runner-id",
    COORDINATOR_URL: "http://localhost:4100",
    WORKING_DIR: TEST_WORKING_DIR,
    RUNNER_DB_PATH: ":memory:",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 64,
    RUNNER_MAX_MEMORY_MB: 256,
    RUNNER_MAX_CPUS: 0.5,
    RUNNER_MAX_SUBMISSION_TIMEOUT_MS: 120_000,
    RUNNER_MAX_EXEC_TIMEOUT_MS: 30_000,
    RUNNER_ALLOW_BRIDGE_NETWORK: false,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    RUNNER_LABELS: {},
    RUNNER_RUNTIME_LABELS: [],
    DOCKER_REGISTRY: undefined,
  },
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("../../src/docker/cli", () => ({
  dockerRun: (...args: unknown[]) => dockerState.run(...args),
  dockerExec: (...args: unknown[]) => dockerState.exec(...args),
  dockerDiff: (...args: unknown[]) => dockerState.diff(...args),
  ensureImageAvailable: (...args: unknown[]) =>
    dockerState.ensureImageAvailable(...args),
  dockerKill: (...args: unknown[]) => dockerState.kill(...args),
  dockerRm: (...args: unknown[]) => dockerState.rm(...args),
  dockerInspect: (...args: unknown[]) => dockerState.inspect(...args),
  dockerIsOomKilled: (...args: unknown[]) => dockerState.isOomKilled(...args),
  dockerNetworkCreateInternal: (...args: unknown[]) =>
    dockerState.networkCreateInternal(...args),
  dockerNetworkRm: (...args: unknown[]) => dockerState.networkRm(...args),
  dockerPing: () => dockerState.ping() as unknown,
  expandImageName: (image: string) => image,
  isSafeContainerName: (name: string) =>
    /^[a-z0-9][a-z0-9_.-]{0,127}$/.test(name),
  isSafeImage: (image: string) =>
    /^[a-z0-9][a-z0-9._/:@-]{0,254}$/.test(image) && !image.includes(".."),
  isSafeNetworkAlias: (alias: string) =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(alias) &&
    alias !== "localhost",
  MANAGED_NETWORK_PREFIX: "easyshell-net-",
  MANAGED_LABEL: "easyshell.managed",
  OWNER_LABEL: "easyshell.owner",
  SESSION_EXPIRES_LABEL: "easyshell.session-expires",
}))

vi.mock("../../src/services/home-snapshot", () => ({
  snapshotContainerHome: (...args: unknown[]) => snapshotHomeMock(...args),
}))

vi.mock("../../src/services/sidecar-verify", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../src/services/sidecar-verify")>()
  return {
    ...actual,
    verifyViaAdminSocket: (...args: unknown[]) => sidecarVerifyMock(...args),
    openAdminSocket: () => fs.openSync("/dev/null", "r"),
  }
})

vi.mock("../../src/db/sqlite", () => ({
  getDb: () => {
    if (!dbHolder.db) throw new Error("test db not initialized")
    return dbHolder.db
  },
}))

// Covered with the real push code in jobs-result-push.spec.ts.
vi.mock("../../src/workers/push-retry", () => ({
  pushGradedResult: vi.fn().mockResolvedValue(undefined),
  resumeGivenUp: vi.fn(),
}))

vi.mock("../../src/services/capacity", () => ({
  isDraining: () => capacityState.draining,
  getCapacity: () => ({
    session_used: 0,
    session_max: 64,
    submission_used: capacityState.submission_used,
    submission_max: 4,
  }),
  getRuntimeSubmissionCap: (runtime?: string | null) =>
    capacityState.runtimeCaps[runtime ?? "alpine-shell"],
  getRuntimeSubmissionUsed: (runtime?: string | null) =>
    capacityState.runtimeUsed[runtime ?? "alpine-shell"] ?? 0,
  tryReserveSubmission: vi.fn((runtime?: string | null) => {
    const rt = runtime ?? "alpine-shell"
    if (capacityState.submission_used >= 4) return false
    const rtCap = capacityState.runtimeCaps[rt]
    const rtUsed = capacityState.runtimeUsed[rt] ?? 0
    if (rtCap !== undefined && rtUsed >= rtCap) return false
    capacityState.submission_used++
    capacityState.runtimeUsed[rt] = rtUsed + 1
    return true
  }),
  incrementSubmission: vi.fn((runtime?: string | null) => {
    const rt = runtime ?? "alpine-shell"
    capacityState.submission_used++
    capacityState.runtimeUsed[rt] = (capacityState.runtimeUsed[rt] ?? 0) + 1
  }),
  decrementSubmission: vi.fn((runtime?: string | null) => {
    const rt = runtime ?? "alpine-shell"
    const rtUsed = capacityState.runtimeUsed[rt] ?? 0
    if (rtUsed > 0) {
      capacityState.runtimeUsed[rt] = rtUsed - 1
    }
    capacityState.submission_used = Math.max(
      0,
      capacityState.submission_used - 1,
    )
  }),
  incrementSession: vi.fn(),
  decrementSession: vi.fn(),
}))

function makeMemDb(): Database.Database {
  const db = new Database(":memory:")
  db.pragma("foreign_keys = ON")
  migrate(db)
  return db
}

function buildInput(overrides: {
  job_id: string
  container_name?: string
  mode?: "submission" | "session"
  image?: string
  input?: string
  verify_script?: string
  runtime?: ProblemRuntime
  resource_limits?: {
    memory?: string
    memory_mb?: number
    cpus?: string | number
    network_mode?: "none" | "bridge"
    timeout_ms?: number
  }
  sidecar?: {
    image: string
    alias: string
    memory_mb?: number
    cpus?: number
    pids_limit?: number
    read_only?: boolean
    ready_port?: number
    verify_via_admin_sock?: boolean
  }
}) {
  return {
    job_id: overrides.job_id,
    container_name: overrides.container_name ?? `cnt-${overrides.job_id}`,
    mode: overrides.mode ?? ("submission" as const),
    image: overrides.image ?? "easyshell-foo",
    input: overrides.input ?? "echo hi",
    ...(overrides.verify_script !== undefined
      ? { verify_script: overrides.verify_script }
      : {}),
    runtime: overrides.runtime,
    resource_limits: overrides.resource_limits ?? {
      memory: "64m",
      cpus: "0.1",
    },
    ...(overrides.sidecar !== undefined ? { sidecar: overrides.sidecar } : {}),
  }
}

type ExecArg = {
  containerName: string
  command: string[]
  workdir?: string
  user?: string
  env?: string[]
  stdin?: string
  timeoutMs?: number
  maxOutputBytes?: number
}

function mockHappyExec(opts?: {
  stdout?: string
  stderr?: string
  exitCode?: number
  fs?: Record<string, string>
  verifyStdout?: string
  verifyStderr?: string
  verifyExitCode?: number
}) {
  snapshotHomeMock.mockResolvedValue({ status: "ok", fs: opts?.fs ?? {} })
  dockerState.exec.mockImplementation(async (arg: ExecArg) => {
    if (arg.command[0] === "sh" && arg.command[1] === "-c") {
      return { stdout: "", stderr: "", exitCode: 0 }
    }
    if (arg.command[0] === "sh" && arg.command[1] === "/input.sh") {
      return {
        stdout: opts?.stdout ?? "hi\n",
        stderr: opts?.stderr ?? "",
        exitCode: opts?.exitCode ?? 0,
      }
    }
    if (
      (arg.command[0] === "/bin/sh" && arg.command[1] === "-s") ||
      (arg.command[0] === "/.easyshell-ro/busybox" &&
        arg.command[1] === "sh" &&
        arg.command[2] === "-s")
    ) {
      return {
        stdout: opts?.verifyStdout ?? "",
        stderr: opts?.verifyStderr ?? "",
        exitCode: opts?.verifyExitCode ?? 0,
      }
    }
    throw new Error(`unexpected dockerExec command: ${arg.command.join(" ")}`)
  })
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

const {
  jobsRouter,
  SUBMISSION_READINESS_PROBE_SCRIPT,
  UNPRIVILEGED_HOME_PREP_SCRIPT,
  UNPRIVILEGED_LEARNER_USER,
} = await import("../../src/routers/jobs")
const { VERIFY_EXEC_ENV } = await import("../../src/services/verify-hardening")

afterAll(() => {
  if (fs.existsSync(TEST_WORKING_DIR)) {
    fs.rmSync(TEST_WORKING_DIR, { recursive: true, force: true })
  }
})

describe("routers/jobs", () => {
  beforeEach(() => {
    dockerState.run.mockReset()
    dockerState.exec.mockReset()
    dockerState.diff.mockReset().mockResolvedValue({ ok: true, entries: [] })
    dockerState.kill.mockReset()
    dockerState.rm.mockReset().mockResolvedValue(undefined)
    dockerState.inspect
      .mockReset()
      .mockResolvedValue({ exists: true, running: true })
    dockerState.isOomKilled.mockReset().mockResolvedValue(false)
    dockerState.ensureImageAvailable
      .mockReset()
      .mockResolvedValue({ source: "pulled" })
    dockerState.networkCreateInternal
      .mockReset()
      .mockResolvedValue({ ok: true })
    dockerState.networkRm.mockReset().mockResolvedValue({ ok: true })
    sidecarVerifyMock.mockReset()
    snapshotHomeMock.mockReset().mockResolvedValue({ status: "ok", fs: {} })
    capacityState.submission_used = 0
    capacityState.runtimeUsed = {}
    capacityState.runtimeCaps = {}
    dbHolder.db = makeMemDb()
    fs.mkdirSync(TEST_WORKING_DIR, { recursive: true })
  })

  describe("auth", () => {
    it("rejects callers without the coordinator actor", async () => {
      const caller = jobsRouter.createCaller({ actor: "unauth" })
      await expect(caller.accept(buildInput({ job_id: "j" }))).rejects.toThrow(
        /UNAUTHORIZED|Coordinator credentials required/,
      )
      await expect(caller.get({ job_id: "j" })).rejects.toThrow(
        /UNAUTHORIZED|Coordinator credentials required/,
      )
      await expect(caller.cancel({ job_id: "j" })).rejects.toThrow(
        /UNAUTHORIZED|Coordinator credentials required/,
      )
    })
  })

  describe("accept", () => {
    it("returns at_capacity when the submission counter is already full", async () => {
      capacityState.submission_used = 4
      dockerState.run.mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 })
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.accept(buildInput({ job_id: "capped" }))
      expect(result).toEqual({ status: "at_capacity" })
      const row = dbHolder
        .db!.prepare("SELECT job_id FROM accepted_job WHERE job_id=?")
        .get("capped")
      expect(row).toBeUndefined()
      expect(dockerState.run).not.toHaveBeenCalled()
    })

    it("enforces per-runtime submission cap without blocking other runtimes", async () => {
      capacityState.runtimeCaps = { "linux-container": 1 }
      let releaseFirst!: () => void
      const firstBlocked = new Promise<void>((resolve) => {
        releaseFirst = resolve
      })
      dockerState.run.mockImplementation(
        async (args: { containerName?: string }) => {
          if (args.containerName === "cnt-lc-1") {
            await firstBlocked
          }
          return { stdout: "", stderr: "", exitCode: 0 }
        },
      )
      mockHappyExec()
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      // 1st linux-container submission succeeds and occupies the single slot.
      const first = await caller.accept(
        buildInput({ job_id: "lc-1", runtime: "linux-container" }),
      )
      expect(first).toEqual({ status: "accepted" })
      expect(capacityState.runtimeUsed["linux-container"]).toBe(1)

      // 2nd linux-container submission is rejected at per-runtime cap.
      const second = await caller.accept(
        buildInput({ job_id: "lc-2", runtime: "linux-container" }),
      )
      expect(second).toEqual({ status: "at_capacity" })

      // Meanwhile, alpine-shell submission is still accepted!
      const alpine = await caller.accept(
        buildInput({ job_id: "alp-1", runtime: "alpine-shell" }),
      )
      expect(alpine).toEqual({ status: "accepted" })

      releaseFirst()
      await vi.waitFor(() => {
        expect(capacityState.submission_used).toBe(0)
        expect(capacityState.runtimeUsed["linux-container"]).toBe(0)
        expect(capacityState.runtimeUsed["alpine-shell"]).toBe(0)
      })
    })

    it("inserts accepted_job + container rows and returns 'accepted'", async () => {
      dockerState.run.mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 })
      mockHappyExec()
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      const result = await caller.accept(buildInput({ job_id: "j-accept" }))
      expect(result).toEqual({ status: "accepted" })

      const job = dbHolder
        .db!.prepare(
          "SELECT job_id, mode, image FROM accepted_job WHERE job_id=?",
        )
        .get("j-accept") as
        { job_id: string; mode: string; image: string } | undefined
      expect(job).toEqual({
        job_id: "j-accept",
        mode: "submission",
        image: "easyshell-foo",
      })

      const container = dbHolder
        .db!.prepare("SELECT job_id FROM container WHERE container_name=?")
        .get("cnt-j-accept") as { job_id: string } | undefined
      expect(container?.job_id).toBe("j-accept")

      await flushMicrotasks()
      expect(dockerState.run).toHaveBeenCalledTimes(1)
    })

    it("returns 'duplicate' when the same job_id is accepted twice", async () => {
      dockerState.run.mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 })
      mockHappyExec()
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      await caller.accept(
        buildInput({ job_id: "j-dup", container_name: "cnt-1" }),
      )
      const second = await caller.accept(
        buildInput({ job_id: "j-dup", container_name: "cnt-2" }),
      )
      expect(second).toEqual({ status: "duplicate" })

      const count = dbHolder
        .db!.prepare("SELECT COUNT(*) AS c FROM accepted_job WHERE job_id=?")
        .get("j-dup") as { c: number }
      expect(count.c).toBe(1)
    })

    it("increments submissionUsed exactly once per accepted submission", async () => {
      dockerState.run.mockReturnValue(new Promise(() => undefined))
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      expect(capacityState.submission_used).toBe(0)
      await caller.accept(buildInput({ job_id: "j-cap-1" }))
      expect(capacityState.submission_used).toBe(1)
      await caller.accept(buildInput({ job_id: "j-cap-2" }))
      expect(capacityState.submission_used).toBe(2)
    })

    // Behavior update (#612): unregistered runtimes (e.g. `linux-systemd` on a
    // Docker-only runner) now fail fast via `RuntimeRegistry` with BAD_REQUEST;
    // clamping is verified with the supported `linux-container` runtime.
    it("clamps oversized resource_limits against runner ceilings before invoking dockerRun and dockerExec", async () => {
      dockerState.run.mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 })
      mockHappyExec()
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      await caller.accept(
        buildInput({
          job_id: "j-clamped",
          runtime: "linux-container",
          resource_limits: {
            memory_mb: 2048,
            cpus: 4,
            timeout_ms: 500_000,
          },
        }),
      )
      await flushMicrotasks()

      expect(dockerState.run).toHaveBeenCalledWith(
        expect.objectContaining({
          memoryMb: 256,
          cpus: 0.5,
          networkMode: "none",
          labels: { "easyshell.runtime": "linux-container" },
        }),
      )
      expect(dockerState.exec).toHaveBeenCalledWith(
        expect.objectContaining({
          command: ["sh", "/input.sh"],
          workdir: "/home",
          timeoutMs: 120_000,
        }),
      )
    })

    it("fails fast with BAD_REQUEST when requesting an unregistered runtime without reserving capacity", async () => {
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      await expect(
        caller.accept(
          buildInput({
            job_id: "j-unsupported-rt",
            runtime: "linux-systemd",
          }),
        ),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Unsupported runtime "linux-systemd"'),
      })

      expect(capacityState.submission_used).toBe(0)
      expect(dockerState.run).not.toHaveBeenCalled()
      const row = dbHolder
        .db!.prepare("SELECT job_id FROM accepted_job WHERE job_id=?")
        .get("j-unsupported-rt")
      expect(row).toBeUndefined()
    })

    it("accepts runtime='linux-container' and forwards the runtime label to dockerRun", async () => {
      dockerState.run.mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 })
      mockHappyExec()
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      const res = await caller.accept(
        buildInput({
          job_id: "j-linux-container",
          runtime: "linux-container",
          resource_limits: {
            memory_mb: 256,
            cpus: 0.5,
            network_mode: "none",
          },
        }),
      )
      expect(res).toEqual({ status: "accepted" })
      await flushMicrotasks()

      expect(dockerState.run).toHaveBeenCalledWith(
        expect.objectContaining({
          memoryMb: 256,
          cpus: 0.5,
          networkMode: "none",
          labels: { "easyshell.runtime": "linux-container" },
        }),
      )
    })

    it("rejects network_mode='bridge' with BAD_REQUEST when RUNNER_ALLOW_BRIDGE_NETWORK is false", async () => {
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      await expect(
        caller.accept(
          buildInput({
            job_id: "j-bridge-blocked",
            resource_limits: {
              memory_mb: 128,
              cpus: 0.2,
              network_mode: "bridge",
            },
          }),
        ),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      })

      expect(dockerState.run).not.toHaveBeenCalled()
      const row = dbHolder
        .db!.prepare("SELECT job_id FROM accepted_job WHERE job_id=?")
        .get("j-bridge-blocked")
      expect(row).toBeUndefined()
    })

    it("rejects verify_script exceeding 64 KiB UTF-8 or empty string", async () => {
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      await expect(
        caller.accept(
          buildInput({
            job_id: "j-verify-too-big-ascii",
            verify_script: "a".repeat(65_537),
          }),
        ),
      ).rejects.toThrow()

      await expect(
        caller.accept(
          buildInput({
            job_id: "j-verify-too-big-utf8",
            verify_script: "€".repeat(22_000), // 66,000 UTF-8 bytes
          }),
        ),
      ).rejects.toThrow(/65536/)

      await expect(
        caller.accept(
          buildInput({
            job_id: "j-verify-empty",
            verify_script: "",
          }),
        ),
      ).rejects.toThrow()

      expect(dockerState.run).not.toHaveBeenCalled()
    })

    it("returns at_capacity and releases slot when live host memory is below floor", async () => {
      const { clearWarmupReservations, setHostMemoryReader } =
        await import("../../src/services/host-memory")
      setHostMemoryReader(() => ({
        memTotalMb: 4_096,
        memAvailableMb: 540, // only 28 MiB above 512 MiB floor -> < 64 MiB required
      }))
      try {
        const caller = jobsRouter.createCaller({ actor: "coordinator" })
        const res = await caller.accept(
          buildInput({ job_id: "j-low-ram", container_name: "cnt-low-ram" }),
        )
        expect(res).toEqual({ status: "at_capacity" })
        expect(capacityState.submission_used).toBe(0)
        expect(dockerState.run).not.toHaveBeenCalled()
      } finally {
        clearWarmupReservations()
        setHostMemoryReader(null)
      }
    })
  })

  describe("background detached submission pipeline", () => {
    async function settle(jobId: string) {
      for (let i = 0; i < 100; i++) {
        const row = dbHolder
          .db!.prepare("SELECT * FROM accepted_job WHERE job_id=?")
          .get(jobId) as Record<string, unknown>
        if (row.finished_at) return row
        await new Promise((r) => setTimeout(r, 5))
      }
      throw new Error("job did not finish")
    }

    it("marks a start refused for capacity after acceptance as retryable and frees its slot and memory (#692)", async () => {
      const { createJobsRouter } = await import("../../src/routers/jobs")
      const { RuntimeRegistry } = await import("../../src/runtime")
      const { getPendingWarmupMemoryMb } =
        await import("../../src/services/host-memory")
      const startInstance = vi.fn().mockResolvedValue({
        stdout: "",
        stderr: "runner insufficient free memory",
        exitCode: 1,
        atCapacity: true,
        hasTrustedShell: false,
      })
      const registry = new RuntimeRegistry([
        {
          name: "firecracker",
          supportedRuntimes: ["k8s-cluster"],
          prepareImage: vi.fn().mockResolvedValue(undefined),
          startInstance,
          destroyInstance: vi.fn().mockResolvedValue({ networkRemoved: true }),
        } as never,
      ])
      const caller = createJobsRouter(registry).createCaller({
        actor: "coordinator",
      })

      expect(
        await caller.accept({
          ...buildInput({ job_id: "j-late", container_name: "cnt-late" }),
          runtime: "k8s-cluster",
        }),
      ).toEqual({ status: "accepted" })
      const row = await settle("j-late")

      expect(startInstance).toHaveBeenCalledWith(
        expect.objectContaining({ memoryReservationKey: "j-late" }),
      )
      expect(row.status).toBe("failed")
      expect(row.exit_code).toBe(AT_CAPACITY_EXIT_CODE)
      expect(row.error_message).toBe(
        "runner at capacity: runner insufficient free memory",
      )
      await vi.waitFor(() => expect(capacityState.submission_used).toBe(0))
      expect(getPendingWarmupMemoryMb()).toBe(0)
    })

    it("starts detached -mode hold with /input.sh:ro (zero /output.json), runs alpine-shell unprivileged, snapshots /home from host via docker cp, and always removes container", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({
        stdout: "hello world\n",
        stderr: "minor warning\n",
        exitCode: 0,
        fs: { "result.txt": "42\n" },
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-detached" }))
      const row = await settle("j-detached")

      expect(dockerState.ensureImageAvailable).toHaveBeenCalledTimes(1)
      expect(dockerState.ensureImageAvailable).toHaveBeenCalledWith(
        "easyshell-foo",
        { coldPullTimeoutMs: 120_000 },
      )
      expect(dockerState.run).toHaveBeenCalledWith(
        expect.objectContaining({
          containerName: "cnt-j-detached",
          mode: "submission",
          entrypointMode: "hold",
          detach: true,
          autoRemove: false,
          pull: false,
        }),
      )

      // Verify read-only /input.sh mount and ZERO writable /output.json mount.
      const runCall = dockerState.run.mock.calls[0]?.[0] as {
        extraVolumes: string[]
      }
      expect(runCall.extraVolumes[0]).toMatch(/input\.sh:\/input\.sh:ro$/)
      expect(runCall.extraVolumes.some((v) => v.includes("output.json"))).toBe(
        false,
      )

      // Verify exact sequence of dockerExec calls: readiness → /home chown prep → unprivileged user script (NO /entrypoint -mode snapshot!).
      expect(dockerState.exec).toHaveBeenCalledTimes(3)
      expect(dockerState.exec.mock.calls[0]?.[0]).toMatchObject({
        containerName: "cnt-j-detached",
        command: ["sh", "-c", SUBMISSION_READINESS_PROBE_SCRIPT],
      })
      expect(dockerState.exec.mock.calls[1]?.[0]).toMatchObject({
        containerName: "cnt-j-detached",
        command: ["sh", "-c", UNPRIVILEGED_HOME_PREP_SCRIPT],
      })
      expect(dockerState.exec.mock.calls[2]?.[0]).toMatchObject({
        containerName: "cnt-j-detached",
        command: ["sh", "/input.sh"],
        workdir: "/home",
        user: UNPRIVILEGED_LEARNER_USER,
        env: ["HOME=/home"],
        timeoutMs: 30_000,
      })

      // Host-side docker cp snapshot was called instead of container /entrypoint.
      expect(snapshotHomeMock).toHaveBeenCalledWith("cnt-j-detached", {
        timeoutMs: 15_000,
        maxBytes: 1024 * 1024,
      })

      // Container unconditionally removed in finally and capacity released.
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-detached")
      expect(capacityState.submission_used).toBe(0)

      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: 0,
        stdout: "hello world\n",
        stderr: "minor warning\n",
        fs: JSON.stringify({ "result.txt": "42\n" }),
        verify_result: null,
      })
    })

    it("keeps root execution for linux-container labs while still using host-side snapshot and hardened verify_script", async () => {
      const verifyScript =
        '#!/bin/sh\necho \'{"passed":true,"score":100,"max_score":100,"checks":[]}\'\n'
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({
        stdout: "nginx reloaded\n",
        verifyStdout:
          '{"passed":true,"score":100,"max_score":100,"checks":[]}\n',
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-linux-root",
          runtime: "linux-container",
          verify_script: verifyScript,
        }),
      )
      const row = await settle("j-linux-root")

      // Readiness → root learner script (no chown prep, no -u 65534:65534) → hardened verify.
      expect(dockerState.exec).toHaveBeenCalledTimes(3)
      const learnerExec = dockerState.exec.mock.calls[1]?.[0] as ExecArg
      expect(learnerExec.command).toEqual(["sh", "/input.sh"])
      expect(learnerExec.user).toBeUndefined()
      expect(snapshotHomeMock).toHaveBeenCalledWith("cnt-j-linux-root", {
        timeoutMs: 15_000,
        maxBytes: 1024 * 1024,
      })
      expect(dockerState.diff).toHaveBeenCalledTimes(2)
      expect(row.status).toBe("succeeded")
      expect(JSON.parse(row.verify_result as string)).toMatchObject({
        passed: true,
        score: 100,
      })
    })

    it("rejects verify_script without piping it when pre-verify dockerDiff detects /bin/sh or /entrypoint tampering", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({ stdout: "pwn attempt\n" })
      dockerState.diff.mockResolvedValueOnce({
        ok: true,
        entries: [
          { kind: "C", path: "/usr/bin/sh" },
          { kind: "C", path: "/entrypoint" },
        ],
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-tamper-pre",
          runtime: "linux-container",
          verify_script: "#!/bin/sh\n# SECRET GRADING SCRIPT\n",
        }),
      )
      const row = await settle("j-tamper-pre")

      // Only readiness + learner script ran; verify_script was NEVER piped into container.
      expect(dockerState.exec).toHaveBeenCalledTimes(2)
      expect(row.status).toBe("succeeded")
      expect(JSON.parse(row.verify_result as string)).toMatchObject({
        passed: false,
        score: 0,
        checks: [{ name: "Container Integrity", passed: false }],
      })
    })

    it("discards forged verify_script output when post-verify dockerDiff detects TOCTOU tampering", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({
        stdout: "bg race\n",
        verifyStdout:
          '{"passed":true,"score":100,"max_score":100,"checks":[{"name":"forged","passed":true}]}\n',
      })
      dockerState.diff
        .mockResolvedValueOnce({ ok: true, entries: [] }) // clean before
        .mockResolvedValueOnce({
          ok: true,
          entries: [{ kind: "C", path: "/usr/bin/curl" }],
        }) // tampered during verify!

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-tamper-post",
          runtime: "linux-container",
          verify_script: "#!/bin/sh\ncurl http://127.0.0.1:8080\n",
        }),
      )
      const row = await settle("j-tamper-post")

      expect(row.status).toBe("succeeded")
      expect(JSON.parse(row.verify_result as string)).toMatchObject({
        passed: false,
        score: 0,
        checks: [{ name: "Container Integrity", passed: false }],
      })
    })

    it("short-circuits sidecar admin.sock verification when container tampering or integrity error is detected", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({ stdout: "tamper attempt\n" })
      dockerState.diff.mockResolvedValueOnce({
        ok: true,
        entries: [{ kind: "C", path: "/etc/pam.d/su" }],
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-tamper-sidecar",
          runtime: "linux-container",
          verify_script: "#!/bin/sh\necho ok\n",
          sidecar: {
            image: "easyshell-problems/sre-nginx-502-bad-upstream-1-sidecar",
            alias: "backend",
            memory_mb: 32,
            cpus: 0.1,
            pids_limit: 64,
            read_only: true,
            verify_via_admin_sock: true,
          },
        }),
      )
      const row = await settle("j-tamper-sidecar")

      expect(row.status).toBe("succeeded")
      expect(sidecarVerifyMock).not.toHaveBeenCalled()
      expect(JSON.parse(row.verify_result as string)).toEqual({
        passed: false,
        score: 0,
        max_score: 1,
        checks: [
          {
            name: "Container Integrity",
            passed: false,
            message:
              "Verification rejected: system binaries or libraries were modified inside the container.",
          },
        ],
      })
    })

    it("pipes optional verify_script over stdin with clean VERIFY_EXEC_ENV and stores parsed LiveVerifyResult", async () => {
      const verifyScript =
        '#!/bin/sh\necho \'{"passed":true,"score":2,"max_score":2,"checks":[{"name":"ok","passed":true}]}\'\n'
      const verifyPayload = {
        passed: true,
        score: 2,
        max_score: 2,
        checks: [{ name: "ok", passed: true }],
      }
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({
        stdout: "ok\n",
        fs: { "a.txt": "1" },
        verifyStdout: `${JSON.stringify(verifyPayload)}\n`,
        verifyExitCode: 0,
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({ job_id: "j-verify-pass", verify_script: verifyScript }),
      )
      const row = await settle("j-verify-pass")

      expect(dockerState.exec).toHaveBeenCalledTimes(4)
      expect(dockerState.exec.mock.calls[3]?.[0]).toMatchObject({
        containerName: "cnt-j-verify-pass",
        env: [...VERIFY_EXEC_ENV],
        stdin: verifyScript,
      })
      expect(row.status).toBe("succeeded")
      expect(JSON.parse(row.verify_result as string)).toEqual(verifyPayload)
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-verify-pass")
    })

    it("stores failing verify_result when stdin verify_script fails", async () => {
      const verifyScript = "#!/bin/sh\necho 'missing file' >&2; exit 1\n"
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({
        stdout: "ok\n",
        verifyStdout: "",
        verifyStderr: "missing file\n",
        verifyExitCode: 1,
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({ job_id: "j-verify-fail", verify_script: verifyScript }),
      )
      const row = await settle("j-verify-fail")

      expect(row.status).toBe("succeeded")
      expect(JSON.parse(row.verify_result as string)).toEqual({
        passed: false,
        score: 0,
        max_score: 1,
        checks: [
          { name: "Verification", passed: false, message: "missing file" },
        ],
      })
    })

    it("records a failed verification check when stdin verify_script times out", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      dockerState.exec
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // readiness
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // /home chown prep
        .mockResolvedValueOnce({ stdout: "ok\n", stderr: "", exitCode: 0 }) // script
        .mockResolvedValueOnce({
          stdout: "",
          stderr: "timed out",
          exitCode: 124,
          timedOut: true,
        })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({ job_id: "j-verify-to", verify_script: "sleep 99\n" }),
      )
      const row = await settle("j-verify-to")

      expect(row.status).toBe("succeeded")
      expect(JSON.parse(row.verify_result as string)).toMatchObject({
        passed: false,
        score: 0,
        checks: [{ passed: false, message: "Verification timed out." }],
      })
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-verify-to")
    })

    it("polls side-effect-free readiness probe until /daemon listens on port 4000", async () => {
      expect(SUBMISSION_READINESS_PROBE_SCRIPT).toContain(
        "nc -z 127.0.0.1 4000",
      )
      expect(SUBMISSION_READINESS_PROBE_SCRIPT).toContain(":0FA0")
      expect(SUBMISSION_READINESS_PROBE_SCRIPT).not.toContain("curl")

      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      let probes = 0
      dockerState.exec.mockImplementation(async (arg: ExecArg) => {
        if (
          arg.command[0] === "sh" &&
          arg.command[1] === "-c" &&
          arg.command[2] === SUBMISSION_READINESS_PROBE_SCRIPT
        ) {
          probes++
          return { stdout: "", stderr: "", exitCode: probes < 2 ? 1 : 0 }
        }
        if (arg.command[0] === "sh" && arg.command[1] === "-c") {
          return { stdout: "", stderr: "", exitCode: 0 }
        }
        if (arg.command[0] === "sh" && arg.command[1] === "/input.sh") {
          return { stdout: "fortune\n", stderr: "", exitCode: 0 }
        }
        return { stdout: "{}", stderr: "", exitCode: 0 }
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-daemon" }))
      const row = await settle("j-daemon")

      expect(probes).toBe(2)
      expect(dockerState.inspect).toHaveBeenCalledWith("cnt-j-daemon")
      expect(row).toMatchObject({ status: "succeeded", stdout: "fortune\n" })
    })

    it("fails fast if the detached container exits before readiness completes", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      dockerState.exec.mockResolvedValueOnce({
        stdout: "",
        stderr: "container not running",
        exitCode: 1,
      })
      dockerState.inspect.mockResolvedValueOnce({
        exists: true,
        running: false,
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-dead-boot" }))
      const row = await settle("j-dead-boot")

      expect(row.status).toBe("failed")
      expect(row.error_message).toContain("exited before becoming ready")
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-dead-boot")
    })

    it("preserves non-zero learner script exit codes as succeeded user results", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({
        stdout: "partial\n",
        stderr: "command not found\n",
        exitCode: 127,
        fs: { "partial.txt": "x" },
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-nonzero" }))
      const row = await settle("j-nonzero")

      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: 127,
        stdout: "partial\n",
        stderr: "command not found\n",
        fs: JSON.stringify({ "partial.txt": "x" }),
      })
    })

    it("reports a timed-out learner script as a result with exit code -1 and skips snapshot/verify", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      dockerState.exec
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // readiness
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // /home chown prep
        .mockResolvedValueOnce({
          stdout: "",
          stderr: "timed out",
          exitCode: 124,
          timedOut: true,
        })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({ job_id: "j-slow", verify_script: "echo ok\n" }),
      )
      const row = await settle("j-slow")
      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: -1,
        stderr: "Timed out after 30 seconds.",
        verify_result: null,
      })
      // Snapshot & verify must NOT have been called after timeout.
      expect(dockerState.exec).toHaveBeenCalledTimes(3)
      expect(snapshotHomeMock).not.toHaveBeenCalled()
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-slow")
    })

    it("reports oversized learner output as a result, not a retry", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      dockerState.exec
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // readiness
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // /home chown prep
        .mockResolvedValueOnce({
          stdout: "",
          stderr: "output too large",
          exitCode: 1,
          outputTooLarge: true,
        })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-loud" }))
      const row = await settle("j-loud")
      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: -1,
        stderr: "Output too large.",
      })
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-loud")
    })

    it("reports an oversized host-side /home snapshot as a result, not a retry", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({ stdout: "ok\n", exitCode: 0 })
      snapshotHomeMock.mockResolvedValueOnce({ status: "too_large" })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-bigsnap" }))
      const row = await settle("j-bigsnap")
      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: -1,
        stderr: "Output too large.",
      })
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-bigsnap")
    })

    it("fails (for retry) when the image cannot be pulled and is not cached locally", async () => {
      dockerState.ensureImageAvailable.mockRejectedValueOnce(
        new Error("not found"),
      )
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-nopull" }))
      const row = await settle("j-nopull")
      expect(row.status).toBe("failed")
      expect(row.error_message).toContain("image pull failed: not found")
      expect(dockerState.run).not.toHaveBeenCalled()
      expect(dockerState.rm).not.toHaveBeenCalled()
      expect(capacityState.submission_used).toBe(0)
    })

    it("succeeds cleanly when learner image pull falls back to local cache", async () => {
      dockerState.ensureImageAvailable.mockResolvedValueOnce({
        source: "cache",
      })
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({ stdout: "cached-ok\n", exitCode: 0, fs: {} })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-cache-hit" }))
      const row = await settle("j-cache-hit")

      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: 0,
        stdout: "cached-ok\n",
      })
      expect(dockerState.ensureImageAvailable).toHaveBeenCalledTimes(1)
      expect(dockerState.run).toHaveBeenCalledWith(
        expect.objectContaining({
          containerName: "cnt-j-cache-hit",
          pull: false,
        }),
      )
    })

    it("reports learner exec exit 137 (OOM) as a user result, not an infra retry", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      dockerState.exec
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // readiness
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // /home chown prep
        .mockResolvedValueOnce({
          stdout: "",
          stderr: "",
          exitCode: 137,
        })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({ job_id: "j-oom-137", verify_script: "echo ok\n" }),
      )
      const row = await settle("j-oom-137")
      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: 137,
        stdout: "",
        stderr: "Process killed: out of memory (exit 137)",
        fs: "{}",
        verify_result: null,
      })
      // Must NOT run snapshot or verify after OOM.
      expect(dockerState.exec).toHaveBeenCalledTimes(3)
      expect(snapshotHomeMock).not.toHaveBeenCalled()
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-oom-137")
    })

    it("detects container-level State.OOMKilled via dockerIsOomKilled even on non-137 exec exit", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      dockerState.exec
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // readiness
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // /home chown prep
        .mockResolvedValueOnce({
          stdout: "",
          stderr: "killed",
          exitCode: 1,
        })
      dockerState.isOomKilled.mockResolvedValueOnce(true)

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-oom-inspect" }))
      const row = await settle("j-oom-inspect")
      expect(dockerState.isOomKilled).toHaveBeenCalledWith("cnt-j-oom-inspect")
      expect(row).toMatchObject({
        status: "succeeded",
        exit_code: 137,
        stderr: "Process killed: out of memory (exit 137)",
      })
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-oom-inspect")
    })

    it("keeps status='cancelled' when jobs.cancel kills a running job with exit 137", async () => {
      let resolveExec!: (v: {
        stdout: string
        stderr: string
        exitCode: number
      }) => void
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      dockerState.exec
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // readiness
        .mockResolvedValueOnce({ stdout: "", stderr: "", exitCode: 0 }) // /home chown prep
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveExec = resolve
            }),
        )
      dockerState.kill.mockImplementation(async () => {
        resolveExec({ stdout: "", stderr: "", exitCode: 137 })
        return { ok: true }
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-cancel-137" }))
      await flushMicrotasks()

      const cancelRes = await caller.cancel({ job_id: "j-cancel-137" })
      expect(cancelRes).toEqual({ ok: true, was_running: true })
      await flushMicrotasks()

      const row = dbHolder
        .db!.prepare(
          "SELECT status, exit_code FROM accepted_job WHERE job_id=?",
        )
        .get("j-cancel-137") as { status: string; exit_code: number | null }
      expect(row.status).toBe("cancelled")
      expect(row.exit_code).toBeNull()
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-cancel-137")
    })

    it("marks non-OOM docker run startup failures (e.g. exit 125) as failed for infra retry", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "",
        stderr: "daemon error",
        exitCode: 125,
      })
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-infra-125" }))
      const row = await settle("j-infra-125")
      expect(row.status).toBe("failed")
      expect(row.error_message).toContain("docker run failed (exit 125)")
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-infra-125")
    })

    it("marks host-side snapshot errors and timeouts as failed for infra retry", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({ stdout: "hi\n", exitCode: 0 })
      snapshotHomeMock.mockResolvedValueOnce({
        status: "error",
        message: "invalid tar header checksum",
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(buildInput({ job_id: "j-bad-snap" }))
      const row = await settle("j-bad-snap")
      expect(row.status).toBe("failed")
      expect(row.error_message).toContain(
        "fs snapshot failed: invalid tar header checksum",
      )
      expect(dockerState.rm).toHaveBeenCalledWith("cnt-j-bad-snap")

      snapshotHomeMock.mockResolvedValueOnce({ status: "timeout" })
      await caller.accept(buildInput({ job_id: "j-snap-timeout" }))
      const row2 = await settle("j-snap-timeout")
      expect(row2.status).toBe("failed")
      expect(row2.error_message).toBe(
        "after the script started: fs snapshot timed out",
      )
    })

    it("says whether a run failed before or after the learner's script started", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      const failAt = (script: string) =>
        dockerState.exec.mockImplementation(
          async ({ command }: { command: string[] }) => {
            if (command.join(" ").includes(script)) throw new Error("gone")
            return { stdout: "", stderr: "", exitCode: 0, timedOut: false }
          },
        )
      const caller = jobsRouter.createCaller({ actor: "coordinator" })

      failAt("chown")
      await caller.accept(buildInput({ job_id: "j-before" }))
      expect((await settle("j-before")).error_message).toBe("gone")

      failAt("/input.sh")
      await caller.accept(buildInput({ job_id: "j-after" }))
      expect((await settle("j-after")).error_message).toBe(
        "after the script started: gone",
      )
    })

    it("never blames the learner's script when the runner or its server stops during the run", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const errorAfter = async (jobId: string, endScript: () => unknown) => {
        dockerState.exec.mockImplementation(
          async ({ command }: { command: string[] }) =>
            command.includes("/input.sh")
              ? endScript()
              : { stdout: "", stderr: "", exitCode: 0, timedOut: false },
        )
        await caller.accept(buildInput({ job_id: jobId }))
        const row = await settle(jobId)
        expect(row.status).toBe("failed")
        return row.error_message
      }

      try {
        // Docker, or the whole server, went away.
        dockerState.ping.mockResolvedValue({ ok: false, error: "no daemon" })
        expect(
          await errorAfter("j-no-docker", () => {
            throw new Error("gone")
          }),
        ).toBe("not the script's fault: gone")
        snapshotHomeMock.mockResolvedValueOnce({
          status: "error",
          message: "no daemon",
        })
        expect(
          await errorAfter("j-no-docker-snapshot", () => ({
            stdout: "",
            stderr: "",
            exitCode: 1,
            timedOut: false,
          })),
        ).toBe("not the script's fault: fs snapshot failed: no daemon")

        // The runner is being stopped, and the script with it.
        dockerState.ping.mockResolvedValue({ ok: true })
        for (const exitCode of [1, 137, 143]) {
          expect(
            await errorAfter(`j-stopping-${exitCode}`, () => {
              capacityState.draining = true
              return { stdout: "", stderr: "", exitCode, timedOut: false }
            }),
          ).toBe(
            "not the script's fault: the runner was stopped during the run",
          )
          capacityState.draining = false
        }
      } finally {
        dockerState.ping.mockResolvedValue({ ok: true })
        capacityState.draining = false
      }
    })

    it("runs sidecar on --internal network, verifies via admin.sock, and removes containers BEFORE network in finally", async () => {
      const cleanupOrder: string[] = []
      dockerState.rm.mockImplementation(async (name: string) => {
        cleanupOrder.push(`rm:${name}`)
      })
      dockerState.networkRm.mockImplementation(async (net: string) => {
        cleanupOrder.push(`netrm:${net}`)
        return { ok: true }
      })
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({ stdout: "secret-post\n", exitCode: 0, fs: {} })
      const adminVerifyResult = {
        passed: true,
        score: 1,
        max_score: 1,
        checks: [{ name: "GET /most-recent-post seen", passed: true }],
      }
      sidecarVerifyMock.mockResolvedValueOnce({
        status: "success",
        result: adminVerifyResult,
        rawBody: JSON.stringify(adminVerifyResult),
        httpStatus: 200,
      })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-sidecar",
          sidecar: {
            image: "easyshell-problems/get-it-curl-1-sidecar",
            alias: "api",
            memory_mb: 32,
            cpus: 0.1,
            pids_limit: 64,
            read_only: true,
            verify_via_admin_sock: true,
          },
        }),
      )
      const row = await settle("j-sidecar")

      expect(row.status).toBe("succeeded")
      expect(row.sidecar_name).toBe("cnt-j-sidecar-sidecar")
      expect(row.network_name).toMatch(/^easyshell-net-[0-9a-f]{16}$/)
      expect(JSON.parse(row.verify_result as string)).toEqual(adminVerifyResult)

      const netName = row.network_name as string
      expect(dockerState.ensureImageAvailable).toHaveBeenCalledTimes(2)
      expect(dockerState.ensureImageAvailable).toHaveBeenCalledWith(
        "easyshell-foo",
        { coldPullTimeoutMs: 120_000 },
      )
      expect(dockerState.ensureImageAvailable).toHaveBeenCalledWith(
        "easyshell-problems/get-it-curl-1-sidecar",
        { coldPullTimeoutMs: 120_000 },
      )
      expect(dockerState.networkCreateInternal).toHaveBeenCalledWith(
        netName,
        "cnt-j-sidecar",
      )

      // 1st dockerRun: sidecar container with --network-alias, --read-only, admin mount
      expect(dockerState.run).toHaveBeenCalledTimes(2)
      const sidecarRunArg = dockerState.run.mock.calls[0]?.[0] as Record<
        string,
        unknown
      >
      expect(sidecarRunArg).toMatchObject({
        containerName: "cnt-j-sidecar-sidecar",
        image: "easyshell-problems/get-it-curl-1-sidecar",
        mode: "sidecar",
        passEntrypointMode: false,
        managedNetwork: netName,
        networkAlias: "api",
        memoryMb: 32,
        cpus: 0.1,
        pidsLimit: 64,
        readOnly: true,
      })
      expect(
        (sidecarRunArg.extraVolumes as string[]).some((v) =>
          v.endsWith(":/run/easyshell-admin"),
        ),
      ).toBe(true)

      // 2nd dockerRun: learner container on same --internal network, NEVER mounting sidecar dir!
      const learnerRunArg = dockerState.run.mock.calls[1]?.[0] as Record<
        string,
        unknown
      >
      expect(learnerRunArg).toMatchObject({
        containerName: "cnt-j-sidecar",
        mode: "submission",
        managedNetwork: netName,
      })
      expect(
        (learnerRunArg.extraVolumes as string[]).some((v) =>
          v.includes("sidecars"),
        ),
      ).toBe(false)

      // Strict cleanup ordering: learner -> sidecar -> network
      expect(cleanupOrder).toEqual([
        "rm:cnt-j-sidecar",
        "rm:cnt-j-sidecar-sidecar",
        `netrm:${netName}`,
      ])
    })

    it("rolls back sidecar and --internal network when learner container start fails", async () => {
      const cleanupOrder: string[] = []
      dockerState.rm.mockImplementation(async (name: string) => {
        cleanupOrder.push(`rm:${name}`)
      })
      dockerState.networkRm.mockImplementation(async (net: string) => {
        cleanupOrder.push(`netrm:${net}`)
        return { ok: true }
      })
      dockerState.run
        .mockResolvedValueOnce({ stdout: "sc-cid", stderr: "", exitCode: 0 }) // sidecar succeeds
        .mockResolvedValueOnce({
          stdout: "",
          stderr: "learner failed",
          exitCode: 125,
        }) // learner fails

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-sidecar-rollback",
          sidecar: {
            image: "easyshell-problems/get-it-curl-1-sidecar",
            alias: "api",
          },
        }),
      )
      const row = await settle("j-sidecar-rollback")

      expect(row.status).toBe("failed")
      expect(row.error_message).toContain("docker run failed (exit 125)")
      const netName = row.network_name as string
      expect(cleanupOrder).toEqual([
        "rm:cnt-j-sidecar-rollback",
        "rm:cnt-j-sidecar-rollback-sidecar",
        `netrm:${netName}`,
      ])
    })

    it("succeeds cleanly when sidecar image pull falls back to local cache", async () => {
      dockerState.ensureImageAvailable
        .mockResolvedValueOnce({ source: "pulled" })
        .mockResolvedValueOnce({ source: "cache" })
      dockerState.run.mockResolvedValue({
        stdout: "cid",
        stderr: "",
        exitCode: 0,
      })
      mockHappyExec({ stdout: "ok-with-cached-sidecar\n", exitCode: 0, fs: {} })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-sidecar-cache",
          sidecar: {
            image: "easyshell-problems/get-it-curl-1-sidecar",
            alias: "api",
          },
        }),
      )
      const row = await settle("j-sidecar-cache")

      expect(row).toMatchObject({
        status: "succeeded",
        stdout: "ok-with-cached-sidecar\n",
      })
      expect(dockerState.ensureImageAvailable).toHaveBeenCalledTimes(2)
      expect(dockerState.run).toHaveBeenCalledTimes(2)
      expect(dockerState.run.mock.calls[0]?.[0]).toMatchObject({ pull: false })
      expect(dockerState.run.mock.calls[1]?.[0]).toMatchObject({ pull: false })
    })

    it("fails cleanly without creating network or containers when uncached sidecar image pull fails", async () => {
      dockerState.ensureImageAvailable
        .mockResolvedValueOnce({ source: "pulled" })
        .mockRejectedValueOnce(new Error("502 Bad Gateway"))

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      await caller.accept(
        buildInput({
          job_id: "j-sidecar-nopull",
          sidecar: {
            image: "easyshell-problems/get-it-curl-1-sidecar",
            alias: "api",
          },
        }),
      )
      const row = await settle("j-sidecar-nopull")

      expect(row.status).toBe("failed")
      expect(row.error_message).toContain(
        "sidecar image pull failed: 502 Bad Gateway",
      )
      expect(dockerState.networkCreateInternal).not.toHaveBeenCalled()
      expect(dockerState.run).not.toHaveBeenCalled()
      expect(capacityState.submission_used).toBe(0)
    })
  })

  describe("get", () => {
    it("returns 'unknown' for an absent job_id", async () => {
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "missing" })
      expect(result).toEqual({ status: "unknown" })
    })

    it("returns 'accepted' status for an accepted row", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run("j-a", "cnt-a", "img", "submission", "accepted", Date.now())
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "j-a" })
      expect(result).toEqual({ status: "accepted" })
    })

    it("collapses starting/running statuses to 'running'", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run("j-s", "cnt-s", "img", "submission", "starting", Date.now())
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "j-s" })
      expect(result).toEqual({ status: "running" })
    })

    it("returns the full payload for a succeeded row (with and without verify_result)", async () => {
      const startedAt = 1_700_000_000_000
      const finishedAt = 1_700_000_001_000
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job
             (job_id, container_name, image, mode, status, accepted_at,
              started_at, finished_at, exit_code, stdout, stderr, fs)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          "j-ok",
          "cnt-ok",
          "img",
          "submission",
          "succeeded",
          Date.now(),
          startedAt,
          finishedAt,
          0,
          "stdout-bytes",
          "stderr-bytes",
          JSON.stringify({ "/tmp/foo": "bar" }),
        )
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "j-ok" })
      expect(result).toEqual({
        status: "succeeded",
        stdout: "stdout-bytes",
        stderr: "stderr-bytes",
        exit_code: 0,
        fs: { "/tmp/foo": "bar" },
        started_at: new Date(startedAt).toISOString(),
        finished_at: new Date(finishedAt).toISOString(),
      })

      const verifyResult = {
        passed: true,
        score: 1,
        max_score: 1,
        checks: [{ name: "check", passed: true }],
      }
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job
             (job_id, container_name, image, mode, status, accepted_at,
              started_at, finished_at, exit_code, stdout, stderr, fs, verify_result)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          "j-ok-verify",
          "cnt-ok-verify",
          "img",
          "submission",
          "succeeded",
          Date.now(),
          startedAt,
          finishedAt,
          0,
          "out",
          "",
          "{}",
          JSON.stringify(verifyResult),
        )
      const verifiedRes = await caller.get({ job_id: "j-ok-verify" })
      expect(verifiedRes).toEqual({
        status: "succeeded",
        stdout: "out",
        stderr: "",
        exit_code: 0,
        fs: {},
        verify_result: verifyResult,
        started_at: new Date(startedAt).toISOString(),
        finished_at: new Date(finishedAt).toISOString(),
      })
    })

    it("includes oom_killed: true for an OOM-killed succeeded row", async () => {
      const startedAt = 1_700_000_000_000
      const finishedAt = 1_700_000_001_000
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job
             (job_id, container_name, image, mode, status, accepted_at,
              started_at, finished_at, exit_code, stdout, stderr, fs)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          "j-oom-get",
          "cnt-oom-get",
          "img",
          "submission",
          "succeeded",
          Date.now(),
          startedAt,
          finishedAt,
          137,
          "",
          "Process killed: out of memory (exit 137)",
          "{}",
        )
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "j-oom-get" })
      expect(result).toEqual({
        status: "succeeded",
        stdout: "",
        stderr: "Process killed: out of memory (exit 137)",
        exit_code: 137,
        oom_killed: true,
        fs: {},
        started_at: new Date(startedAt).toISOString(),
        finished_at: new Date(finishedAt).toISOString(),
      })
    })

    it("returns 'failed' with the error_message for a failed row", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, error_message) VALUES (?,?,?,?,?,?,?)`,
        )
        .run(
          "j-fail",
          "cnt-f",
          "img",
          "submission",
          "failed",
          Date.now(),
          "exit 137",
        )
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "j-fail" })
      expect(result).toEqual({ status: "failed", error: "exit 137" })
    })

    it("maps 'lost' to 'failed' with a fallback message", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run("j-lost", "cnt-l", "img", "submission", "lost", Date.now())
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "j-lost" })
      expect(result).toEqual({ status: "failed", error: "container lost" })
    })

    it("returns 'cancelled' for a cancelled row", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run("j-cnl", "cnt-c", "img", "submission", "cancelled", Date.now())
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.get({ job_id: "j-cnl" })
      expect(result).toEqual({ status: "cancelled" })
    })
  })

  describe("cancel", () => {
    it("returns ok=true was_running=false when job_id is unknown", async () => {
      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.cancel({ job_id: "ghost" })
      expect(result).toEqual({ ok: true, was_running: false })
      expect(dockerState.kill).not.toHaveBeenCalled()
    })

    it("calls dockerKill, marks the row cancelled, and reports was_running=true for a running job", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run("j-run", "cnt-run", "img", "submission", "running", Date.now())
      dockerState.kill.mockResolvedValue({ ok: true })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.cancel({ job_id: "j-run" })

      expect(result).toEqual({ ok: true, was_running: true })
      expect(dockerState.kill).toHaveBeenCalledWith("cnt-run")
      const row = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("j-run") as { status: string }
      expect(row.status).toBe("cancelled")
    })

    it("reports was_running=false when cancelling a row that already finished", async () => {
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run("j-done", "cnt-done", "img", "submission", "succeeded", Date.now())
      dockerState.kill.mockResolvedValue({ ok: true })

      const caller = jobsRouter.createCaller({ actor: "coordinator" })
      const result = await caller.cancel({ job_id: "j-done" })
      expect(result).toEqual({ ok: true, was_running: false })
      const row = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE job_id=?")
        .get("j-done") as { status: string }
      expect(row.status).toBe("cancelled")
    })
  })
})
