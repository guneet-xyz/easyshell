// ==========================================
// Unit tests for the terminalSessions.* tRPC router.
//
// All four procedures (create / exec / isRunning / kill) are coordinator-
// only. We mock:
//   • `../../src/docker/cli` so dockerRun / dockerKill / dockerInspect
//     never spawn real docker processes
//   • `../../src/db/sqlite` so getDb returns a real in-memory SQLite
//     instance with the production schema applied
//   • `node:http` so `exec` can talk to a fake unix-socket server
//     without actually opening a socket; the mock returns a tiny
//     EventEmitter pair that lets each test script the HTTP response
//     (200 with body, 423 Locked, 5xx error, or a request-level error)
// Behavior update (#598): `terminalSessions.create` now ensures learner and
// optional sidecar images via `ensureImageAvailable` (best-effort pull with
// local-cache fallback) and passes `pull: false` to `dockerRun` to prevent
// double-pulling.
//
// Behavior update (#601): `terminalSessions.create` mounts the host-owned `:ro`
// static BusyBox directory at `/.easyshell-ro` when available, and
// `terminalSessions.verify` guards both stdin `verifyScript` and `verify_command`
// with pre/post `dockerDiff` integrity checks, clean `VERIFY_EXEC_ENV`, and the
// `:ro` static BusyBox shell when mounted.
// ==========================================

import { EventEmitter } from "node:events"
import fs from "node:fs"
import net from "node:net"
import Database from "better-sqlite3"
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { migrate } from "../../src/db/migrations"

const {
  TEST_WORKING_DIR,
  dockerState,
  dbHolder,
  httpRequestMock,
  capState,
  sidecarVerifyMock,
} = vi.hoisted(() => ({
  TEST_WORKING_DIR: `/tmp/easyshell-test-terminals-${process.pid}`,
  dockerState: {
    run: vi.fn(),
    exec: vi.fn(),
    diff: vi.fn(),
    hasReadOnlyMount: vi.fn(),
    kill: vi.fn(),
    rm: vi.fn(),
    inspect: vi.fn(),
    ensureImageAvailable: vi.fn(),
    networkCreateInternal: vi.fn(),
    networkRm: vi.fn(),
  },
  dbHolder: { db: null as Database.Database | null },
  httpRequestMock: vi.fn(),
  capState: {
    sessionUsed: 0,
    sessionMax: 64,
    runtimeUsed: {} as Record<string, number>,
    runtimeCaps: {} as Record<string, number>,
  },
  sidecarVerifyMock: vi.fn(),
}))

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
    SESSION_IDLE_TIMEOUT_MS: 15 * 60 * 1000,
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
  dockerHasReadOnlyMount: (...args: unknown[]) =>
    dockerState.hasReadOnlyMount(...args),
  dockerKill: (...args: unknown[]) => dockerState.kill(...args),
  dockerRm: (...args: unknown[]) => dockerState.rm(...args),
  dockerInspect: (...args: unknown[]) => dockerState.inspect(...args),
  ensureImageAvailable: (...args: unknown[]) =>
    dockerState.ensureImageAvailable(...args),
  dockerNetworkCreateInternal: (...args: unknown[]) =>
    dockerState.networkCreateInternal(...args),
  dockerNetworkRm: (...args: unknown[]) => dockerState.networkRm(...args),
  expandImageName: (image: string) => image,
  isSafeContainerName: (name: string) =>
    /^[a-z0-9][a-z0-9_.-]{0,127}$/.test(name),
  isSafeImage: (image: string) =>
    /^[a-z0-9][a-z0-9._/:@-]{0,254}$/.test(image) && !image.includes(".."),
  isSafeNetworkAlias: (alias: string) =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(alias) &&
    alias !== "localhost",
  isSafeVerifyCommand: (cmd: string) =>
    /^\/[a-zA-Z0-9._/@-]{1,255}$/.test(cmd) && !cmd.includes(".."),
  MANAGED_NETWORK_PREFIX: "easyshell-net-",
  MANAGED_LABEL: "easyshell.managed",
  OWNER_LABEL: "easyshell.owner",
  SESSION_EXPIRES_LABEL: "easyshell.session-expires",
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

vi.mock("../../src/services/capacity", () => ({
  getCapacity: () => ({
    session_used: capState.sessionUsed,
    session_max: capState.sessionMax,
    submission_used: 0,
    submission_max: 4,
  }),
  getRuntimeSessionCap: (runtime?: string | null) =>
    capState.runtimeCaps[runtime ?? "alpine-shell"],
  getRuntimeSessionUsed: (runtime?: string | null) =>
    capState.runtimeUsed[runtime ?? "alpine-shell"] ?? 0,
  incrementSubmission: vi.fn(),
  decrementSubmission: vi.fn(),
  incrementSession: vi.fn((runtime?: string | null) => {
    const rt = runtime ?? "alpine-shell"
    capState.sessionUsed++
    capState.runtimeUsed[rt] = (capState.runtimeUsed[rt] ?? 0) + 1
  }),
  tryReserveSession: vi.fn((runtime?: string | null) => {
    const rt = runtime ?? "alpine-shell"
    if (capState.sessionUsed >= capState.sessionMax) return false
    const rtCap = capState.runtimeCaps[rt]
    const rtUsed = capState.runtimeUsed[rt] ?? 0
    if (rtCap !== undefined && rtUsed >= rtCap) return false
    capState.sessionUsed++
    capState.runtimeUsed[rt] = rtUsed + 1
    return true
  }),
  decrementSession: vi.fn((runtime?: string | null) => {
    const rt = runtime ?? "alpine-shell"
    const rtUsed = capState.runtimeUsed[rt] ?? 0
    if (rtUsed > 0) {
      capState.runtimeUsed[rt] = rtUsed - 1
    }
    capState.sessionUsed = Math.max(0, capState.sessionUsed - 1)
  }),
}))

vi.mock("node:http", () => ({
  default: { request: httpRequestMock },
  request: httpRequestMock,
}))

function makeMemDb(): Database.Database {
  const db = new Database(":memory:")
  db.pragma("foreign_keys = ON")
  migrate(db)
  return db
}

// ─── HTTP mock helpers ───────────────────────────────────────────────────────
//
// `http.request(opts, cb)` returns a writable request object. The
// callback fires with a readable response object that emits "data"
// then "end". We model both with EventEmitter — the SUT only uses
// .on / .write / .end / .setTimeout / .destroy.

type FakeReq = EventEmitter & {
  setTimeout: ReturnType<typeof vi.fn>
  write: ReturnType<typeof vi.fn>
  end: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

type FakeRes = EventEmitter & { statusCode?: number }

function makeFakeReq(): FakeReq {
  const req = new EventEmitter() as FakeReq
  req.setTimeout = vi.fn()
  req.write = vi.fn()
  req.end = vi.fn()
  req.destroy = vi.fn()
  return req
}

/**
 * Drives `http.request` to call its response callback with a fake
 * response that emits the given body and then `end`. statusCode is
 * 200 unless overridden.
 */
function mockSocketResponse(opts: {
  statusCode?: number
  body?: string
}): FakeReq {
  const req = makeFakeReq()
  httpRequestMock.mockImplementation((_reqOpts, cb: (res: FakeRes) => void) => {
    queueMicrotask(() => {
      const res = new EventEmitter() as FakeRes
      res.statusCode = opts.statusCode ?? 200
      cb(res)
      if (opts.body) res.emit("data", Buffer.from(opts.body, "utf8"))
      res.emit("end")
    })
    return req
  })
  return req
}

/**
 * Drives `http.request` to emit a request-level error (the socket file
 * is missing, ENOENT, etc.). settle() resolves with type='session_not_running'.
 */
function mockSocketRequestError(err: Error): FakeReq {
  const req = makeFakeReq()
  httpRequestMock.mockImplementation(() => {
    queueMicrotask(() => req.emit("error", err))
    return req
  })
  return req
}

const { terminalSessionsRouter } =
  await import("../../src/routers/terminal-sessions")
const { TRUSTED_SHELL_BIN_PATH, VERIFY_EXEC_ENV } =
  await import("../../src/services/verify-hardening")

afterAll(() => {
  if (fs.existsSync(TEST_WORKING_DIR)) {
    fs.rmSync(TEST_WORKING_DIR, { recursive: true, force: true })
  }
})

describe("routers/terminal-sessions", () => {
  beforeEach(() => {
    dockerState.run.mockReset()
    dockerState.exec.mockReset()
    dockerState.diff.mockReset().mockResolvedValue({ ok: true, entries: [] })
    dockerState.hasReadOnlyMount.mockReset().mockResolvedValue(true)
    dockerState.kill.mockReset()
    dockerState.rm.mockReset().mockResolvedValue(undefined)
    dockerState.inspect.mockReset()
    dockerState.ensureImageAvailable
      .mockReset()
      .mockResolvedValue({ source: "pulled" })
    dockerState.networkCreateInternal
      .mockReset()
      .mockResolvedValue({ ok: true })
    dockerState.networkRm.mockReset().mockResolvedValue({ ok: true })
    sidecarVerifyMock.mockReset()
    httpRequestMock.mockReset()
    capState.sessionUsed = 0
    capState.sessionMax = 64
    capState.runtimeUsed = {}
    capState.runtimeCaps = {}
    dbHolder.db = makeMemDb()
    fs.mkdirSync(TEST_WORKING_DIR, { recursive: true })
  })

  describe("auth", () => {
    it("rejects non-coordinator callers on every procedure", async () => {
      const caller = terminalSessionsRouter.createCaller({ actor: "unauth" })
      await expect(
        caller.create({ container_name: "x", image: "i" }),
      ).rejects.toThrow(/UNAUTHORIZED|Coordinator credentials required/)
      await expect(
        caller.exec({ container_name: "x", command: "ls" }),
      ).rejects.toThrow(/UNAUTHORIZED|Coordinator credentials required/)
      await expect(caller.isRunning({ container_name: "x" })).rejects.toThrow(
        /UNAUTHORIZED|Coordinator credentials required/,
      )
      await expect(caller.kill({ container_name: "x" })).rejects.toThrow(
        /UNAUTHORIZED|Coordinator credentials required/,
      )
      await expect(caller.verify({ container_name: "x" })).rejects.toThrow(
        /UNAUTHORIZED|Coordinator credentials required/,
      )
    })
  })

  describe("create", () => {
    it("runs docker with -d, inserts the three rows, returns {ok:true}", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "container-id\n",
        stderr: "",
        exitCode: 0,
      })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      const result = await caller.create({
        container_name: "easyshell-sess-1",
        image: "easyshell-foo",
      })
      expect(result).toEqual({ ok: true })

      expect(dockerState.run).toHaveBeenCalledTimes(1)
      const runArgs = dockerState.run.mock.calls[0]?.[0] as {
        containerName: string
        image: string
        mode: string
        detach: boolean
        extraVolumes: string[]
      }
      expect(runArgs.mode).toBe("session")
      expect(runArgs.detach).toBe(true)
      expect(runArgs.containerName).toBe("easyshell-sess-1")
      expect(runArgs.image).toBe("easyshell-foo")
      expect(runArgs.extraVolumes?.[0]).toContain("easyshell-sess-1")

      const job = dbHolder
        .db!.prepare(
          "SELECT job_id, mode, status FROM accepted_job WHERE container_name=?",
        )
        .get("easyshell-sess-1") as {
        job_id: string
        mode: string
        status: string
      }
      expect(job.job_id).toBe("session-easyshell-sess-1")
      expect(job.mode).toBe("session")
      expect(job.status).toBe("running")

      const container = dbHolder
        .db!.prepare(
          "SELECT docker_state FROM container WHERE container_name=?",
        )
        .get("easyshell-sess-1") as { docker_state: string }
      expect(container.docker_state).toBe("running")

      const terminal = dbHolder
        .db!.prepare(
          "SELECT socket_path FROM terminal_session WHERE container_name=?",
        )
        .get("easyshell-sess-1") as { socket_path: string }
      expect(terminal.socket_path).toContain("main.sock")
    })

    it("tracks the session under the coordinator's job id when given", async () => {
      dockerState.run.mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      await caller.create({
        container_name: "easyshell-sess-2",
        image: "easyshell-foo",
        job_id: "0b7e4f7e-2c1d-4c55-9a7a-3f0f1c9d2b11",
      })
      const job = dbHolder
        .db!.prepare("SELECT job_id FROM accepted_job WHERE container_name=?")
        .get("easyshell-sess-2") as { job_id: string }
      expect(job.job_id).toBe("0b7e4f7e-2c1d-4c55-9a7a-3f0f1c9d2b11")
    })

    it("kills the container and releases the reserved slot when the session ended while starting", async () => {
      const capacity = await import("../../src/services/capacity")
      vi.mocked(capacity.tryReserveSession).mockClear()
      vi.mocked(capacity.decrementSession).mockClear()
      dockerState.kill.mockResolvedValue({ ok: true })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      // A kill arrives while the image is still being pulled.
      dockerState.run.mockImplementation(async () => {
        await caller.kill({ container_name: "easyshell-sess-race" })
        return { stdout: "id\n", stderr: "", exitCode: 0 }
      })

      await expect(
        caller.create({
          container_name: "easyshell-sess-race",
          image: "easyshell-foo",
        }),
      ).rejects.toThrow(/ended while starting/)

      expect(dockerState.kill).toHaveBeenCalledTimes(2)
      expect(capacity.tryReserveSession).toHaveBeenCalledTimes(1)
      expect(capacity.decrementSession).toHaveBeenCalledTimes(1)
      expect(capState.sessionUsed).toBe(0)
      const job = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE container_name=?")
        .get("easyshell-sess-race") as { status: string }
      expect(job.status).toBe("cancelled")
    })

    it("marks status='failed', releases reserved capacity, and throws when docker run fails", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "",
        stderr: "pull access denied",
        exitCode: 125,
      })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      await expect(
        caller.create({
          container_name: "easyshell-sess-fail",
          image: "missing-image",
        }),
      ).rejects.toThrow(/docker run failed/)

      expect(capState.sessionUsed).toBe(0)
      const row = dbHolder
        .db!.prepare(
          "SELECT status, error_message FROM accepted_job WHERE container_name=?",
        )
        .get("easyshell-sess-fail") as {
        status: string
        error_message: string | null
      }
      expect(row.status).toBe("failed")
      expect(row.error_message).toContain("pull access denied")
    })

    it("releases reserved capacity and marks status='failed' when dockerRun rejects", async () => {
      dockerState.run.mockRejectedValue(new Error("docker socket closed"))
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      await expect(
        caller.create({
          container_name: "easyshell-sess-throw",
          image: "easyshell-foo",
        }),
      ).rejects.toThrow(/docker socket closed/)

      expect(capState.sessionUsed).toBe(0)
      const row = dbHolder
        .db!.prepare(
          "SELECT status, error_message FROM accepted_job WHERE container_name=?",
        )
        .get("easyshell-sess-throw") as {
        status: string
        error_message: string | null
      }
      expect(row.status).toBe("failed")
      expect(row.error_message).toContain("docker socket closed")
    })

    it("rejects with TOO_MANY_REQUESTS before invoking dockerRun when at SESSION_MAX_CONCURRENCY", async () => {
      capState.sessionMax = 2
      capState.sessionUsed = 2
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      await expect(
        caller.create({
          container_name: "easyshell-sess-cap",
          image: "easyshell-foo",
        }),
      ).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
        message: "runner at session capacity",
      })

      expect(dockerState.run).not.toHaveBeenCalled()
      expect(capState.sessionUsed).toBe(2)
      const row = dbHolder
        .db!.prepare("SELECT 1 FROM accepted_job WHERE container_name=?")
        .get("easyshell-sess-cap")
      expect(row).toBeUndefined()
    })

    it("atomically blocks concurrent creates beyond SESSION_MAX_CONCURRENCY while dockerRun is in flight", async () => {
      capState.sessionMax = 1
      let resolveRun!: (value: {
        stdout: string
        stderr: string
        exitCode: number
      }) => void
      dockerState.run.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveRun = resolve
          }),
      )

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      const first = caller.create({
        container_name: "easyshell-sess-c1",
        image: "easyshell-foo",
      })
      const second = caller.create({
        container_name: "easyshell-sess-c2",
        image: "easyshell-foo",
      })

      await expect(second).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
      })
      expect(capState.sessionUsed).toBe(1)
      expect(dockerState.run).toHaveBeenCalledTimes(1)

      resolveRun({ stdout: "ok\n", stderr: "", exitCode: 0 })
      await expect(first).resolves.toEqual({ ok: true })
      expect(capState.sessionUsed).toBe(1)
    })

    it("enforces per-runtime session cap with TOO_MANY_REQUESTS without blocking other runtimes", async () => {
      capState.sessionMax = 12
      capState.runtimeCaps = { "linux-container": 1 }
      dockerState.run.mockResolvedValue({
        stdout: "container-id\n",
        stderr: "",
        exitCode: 0,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      // 1st linux-container session succeeds.
      await expect(
        caller.create({
          container_name: "easyshell-lc-1",
          image: "easyshell-foo",
          runtime: "linux-container",
        }),
      ).resolves.toEqual({ ok: true })
      expect(capState.sessionUsed).toBe(1)
      expect(capState.runtimeUsed["linux-container"]).toBe(1)

      // 2nd linux-container session hits per-runtime cap cleanly.
      await expect(
        caller.create({
          container_name: "easyshell-lc-2",
          image: "easyshell-foo",
          runtime: "linux-container",
        }),
      ).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
        message: 'runner at session capacity for runtime "linux-container"',
      })

      // Meanwhile, alpine-shell sessions remain completely unblocked!
      await expect(
        caller.create({
          container_name: "easyshell-alp-1",
          image: "easyshell-foo",
          runtime: "alpine-shell",
        }),
      ).resolves.toEqual({ ok: true })
      expect(capState.sessionUsed).toBe(2)
      expect(capState.runtimeUsed["alpine-shell"]).toBe(1)

      // Killing the linux-container session frees its per-runtime slot.
      dockerState.kill.mockResolvedValue({ ok: true })
      await caller.kill({ container_name: "easyshell-lc-1" })
      expect(capState.runtimeUsed["linux-container"]).toBe(0)
      expect(capState.sessionUsed).toBe(1)

      await expect(
        caller.create({
          container_name: "easyshell-lc-2",
          image: "easyshell-foo",
          runtime: "linux-container",
        }),
      ).resolves.toEqual({ ok: true })
    })

    // Behavior update (#612): unregistered runtimes (e.g. `linux-systemd` on a
    // Docker-only runner) now fail fast via `RuntimeRegistry` with BAD_REQUEST;
    // clamping is verified with the supported `linux-container` runtime.
    it("passes validated & clamped resource_limits to dockerRun", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "id\n",
        stderr: "",
        exitCode: 0,
      })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      await caller.create({
        container_name: "easyshell-sess-limits",
        image: "easyshell-linux",
        runtime: "linux-container",
        resource_limits: { memory_mb: 1024, cpus: 2, network_mode: "none" },
      })

      expect(dockerState.run).toHaveBeenCalledWith(
        expect.objectContaining({
          memoryMb: 256,
          cpus: 0.5,
          networkMode: "none",
          labels: expect.objectContaining({
            "easyshell.runtime": "linux-container",
          }),
        }),
      )
    })

    it("fails fast with BAD_REQUEST when requesting an unregistered runtime without reserving capacity", async () => {
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      await expect(
        caller.create({
          container_name: "easyshell-sess-unsupported",
          image: "easyshell-systemd",
          runtime: "linux-systemd",
        }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining('Unsupported runtime "linux-systemd"'),
      })

      expect(capState.sessionUsed).toBe(0)
      expect(dockerState.run).not.toHaveBeenCalled()
      const row = dbHolder
        .db!.prepare("SELECT 1 FROM accepted_job WHERE container_name=?")
        .get("easyshell-sess-unsupported")
      expect(row).toBeUndefined()
    })

    it("accepts runtime='linux-container' and passes the runtime label to dockerRun", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "id\n",
        stderr: "",
        exitCode: 0,
      })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      const result = await caller.create({
        container_name: "easyshell-sess-ubuntu",
        image: "easyshell-lfcs-lab",
        runtime: "linux-container",
        resource_limits: { memory_mb: 256, cpus: 0.5, network_mode: "none" },
      })

      expect(result).toEqual({ ok: true })
      expect(dockerState.run).toHaveBeenCalledWith(
        expect.objectContaining({
          containerName: "easyshell-sess-ubuntu",
          memoryMb: 256,
          cpus: 0.5,
          networkMode: "none",
          labels: expect.objectContaining({
            "easyshell.runtime": "linux-container",
          }),
        }),
      )
    })

    it("rejects network_mode='bridge' with BAD_REQUEST without reserving capacity or running docker", async () => {
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      await expect(
        caller.create({
          container_name: "easyshell-sess-bridge",
          image: "easyshell-linux",
          resource_limits: { network_mode: "bridge" },
        }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      })

      expect(capState.sessionUsed).toBe(0)
      expect(dockerState.run).not.toHaveBeenCalled()
    })

    it("starts sidecar + learner on a private --internal network and persists sidecar_name/network_name", async () => {
      dockerState.run.mockResolvedValue({
        stdout: "cid\n",
        stderr: "",
        exitCode: 0,
      })
      dockerState.inspect.mockResolvedValue({ exists: true, running: true })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.create({
        container_name: "easyshell-sess-sc",
        image: "easyshell-problems/get-it-curl-1",
        sidecar: {
          image: "easyshell-problems/get-it-curl-1-sidecar",
          alias: "api",
          memory_mb: 32,
          cpus: 0.1,
          pids_limit: 64,
          read_only: true,
          verify_via_admin_sock: true,
        },
      })

      expect(res).toEqual({ ok: true })
      const job = dbHolder
        .db!.prepare(
          "SELECT sidecar_name, network_name, status FROM accepted_job WHERE container_name=?",
        )
        .get("easyshell-sess-sc") as {
        sidecar_name: string
        network_name: string
        status: string
      }
      expect(job.status).toBe("running")
      expect(job.sidecar_name).toBe("easyshell-sess-sc-sidecar")
      expect(job.network_name).toMatch(/^easyshell-net-[0-9a-f]{16}$/)

      expect(dockerState.networkCreateInternal).toHaveBeenCalledWith(
        job.network_name,
        "easyshell-sess-sc",
      )
      expect(dockerState.run).toHaveBeenCalledTimes(2)
      expect(dockerState.run.mock.calls[0]?.[0]).toMatchObject({
        containerName: "easyshell-sess-sc-sidecar",
        mode: "sidecar",
        managedNetwork: job.network_name,
        networkAlias: "api",
        readOnly: true,
        pidsLimit: 64,
        passEntrypointMode: false,
      })
      const learnerArgs = dockerState.run.mock.calls[1]?.[0] as {
        managedNetwork: string
        extraVolumes: string[]
      }
      expect(learnerArgs.managedNetwork).toBe(job.network_name)
      expect(learnerArgs.extraVolumes.some((v) => v.includes("sidecars"))).toBe(
        false,
      )
    })

    it("rolls back sidecar and --internal network in order when learner start fails", async () => {
      const cleanupOrder: string[] = []
      dockerState.rm.mockImplementation(async (name: string) => {
        cleanupOrder.push(`rm:${name}`)
      })
      dockerState.networkRm.mockImplementation(async (net: string) => {
        cleanupOrder.push(`netrm:${net}`)
        return { ok: true }
      })
      dockerState.inspect.mockResolvedValue({ exists: true, running: true })
      dockerState.run
        .mockResolvedValueOnce({ stdout: "sc-id", stderr: "", exitCode: 0 })
        .mockResolvedValueOnce({
          stdout: "",
          stderr: "image missing",
          exitCode: 125,
        })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      await expect(
        caller.create({
          container_name: "easyshell-sess-rb",
          image: "easyshell-problems/get-it-curl-1",
          sidecar: {
            image: "easyshell-problems/get-it-curl-1-sidecar",
            alias: "api",
          },
        }),
      ).rejects.toThrow(/docker run failed: image missing/)

      expect(capState.sessionUsed).toBe(0)
      const job = dbHolder
        .db!.prepare(
          "SELECT status, network_name FROM accepted_job WHERE container_name=?",
        )
        .get("easyshell-sess-rb") as { status: string; network_name: string }
      expect(job.status).toBe("failed")
      expect(cleanupOrder).toEqual([
        "rm:easyshell-sess-rb",
        "rm:easyshell-sess-rb-sidecar",
        `netrm:${job.network_name}`,
      ])
    })

    it("returns the retryable capacity error when the runner runs out of memory while starting (#692)", async () => {
      const { createTerminalSessionsRouter } =
        await import("../../src/routers/terminal-sessions")
      const { RuntimeRegistry } = await import("../../src/runtime")
      const { clearWarmupReservations, getPendingWarmupMemoryMb } =
        await import("../../src/services/host-memory")
      clearWarmupReservations()
      const startInstance = vi.fn().mockResolvedValue({
        stdout: "",
        stderr: "runner insufficient free memory",
        exitCode: 1,
        atCapacity: true,
        hasTrustedShell: false,
      })
      const destroyInstance = vi
        .fn()
        .mockResolvedValue({ networkRemoved: true })
      const registry = new RuntimeRegistry([
        {
          name: "firecracker",
          supportedRuntimes: ["k8s-cluster"],
          prepareImage: vi.fn().mockResolvedValue(undefined),
          startInstance,
          destroyInstance,
        } as never,
      ])
      const caller = createTerminalSessionsRouter(registry).createCaller({
        actor: "coordinator",
      })

      const before = Date.now()
      await expect(
        caller.create({
          container_name: "easyshell-sess-late-mem",
          image: "easyshell-problems/ckad-pod-1",
          runtime: "k8s-cluster",
        }),
      ).rejects.toMatchObject({
        code: "TOO_MANY_REQUESTS",
        message: "runner insufficient free memory",
      })

      const deadline = startInstance.mock.calls[0]![0].startDeadlineAtMs
      expect(deadline).toBeGreaterThanOrEqual(before + 120_000)
      expect(deadline).toBeLessThan(before + 125_000)
      expect(destroyInstance).toHaveBeenCalled()
      expect(getPendingWarmupMemoryMb()).toBe(0)
      expect(
        dbHolder
          .db!.prepare("SELECT status FROM accepted_job WHERE container_name=?")
          .get("easyshell-sess-late-mem"),
      ).toEqual({ status: "failed" })
    })

    it("ensures learner and sidecar images once via ensureImageAvailable and passes pull:false to dockerRun (no double-pull)", async () => {
      dockerState.ensureImageAvailable
        .mockResolvedValueOnce({ source: "cache" })
        .mockResolvedValueOnce({ source: "cache" })
      dockerState.run.mockResolvedValue({
        stdout: "cid\n",
        stderr: "",
        exitCode: 0,
      })
      dockerState.inspect.mockResolvedValue({ exists: true, running: true })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.create({
        container_name: "easyshell-sess-cached-sc",
        image: "easyshell-problems/get-it-curl-1",
        sidecar: {
          image: "easyshell-problems/get-it-curl-1-sidecar",
          alias: "api",
        },
      })

      expect(res).toEqual({ ok: true })
      expect(dockerState.ensureImageAvailable).toHaveBeenCalledTimes(2)
      expect(dockerState.ensureImageAvailable).toHaveBeenNthCalledWith(
        1,
        "easyshell-problems/get-it-curl-1",
      )
      expect(dockerState.ensureImageAvailable).toHaveBeenNthCalledWith(
        2,
        "easyshell-problems/get-it-curl-1-sidecar",
      )
      expect(dockerState.run).toHaveBeenCalledTimes(2)
      expect(dockerState.run.mock.calls[0]?.[0]).toMatchObject({
        containerName: "easyshell-sess-cached-sc-sidecar",
        pull: false,
      })
      expect(dockerState.run.mock.calls[1]?.[0]).toMatchObject({
        containerName: "easyshell-sess-cached-sc",
        pull: false,
      })
    })

    it("rolls back and releases capacity when uncached learner image pull fails", async () => {
      dockerState.ensureImageAvailable.mockRejectedValueOnce(
        new Error("502 Bad Gateway"),
      )

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      await expect(
        caller.create({
          container_name: "easyshell-sess-pull-fail",
          image: "easyshell-problems/missing-1",
        }),
      ).rejects.toThrow(/image pull failed: 502 Bad Gateway/)

      expect(capState.sessionUsed).toBe(0)
      expect(dockerState.run).not.toHaveBeenCalled()
      const job = dbHolder
        .db!.prepare(
          "SELECT status, error_message FROM accepted_job WHERE container_name=?",
        )
        .get("easyshell-sess-pull-fail") as {
        status: string
        error_message: string | null
      }
      expect(job.status).toBe("failed")
      expect(job.error_message).toContain("image pull failed: 502 Bad Gateway")
    })

    it("rolls back without creating network or containers when uncached sidecar image pull fails", async () => {
      dockerState.ensureImageAvailable
        .mockResolvedValueOnce({ source: "pulled" })
        .mockRejectedValueOnce(new Error("manifest unknown"))

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      await expect(
        caller.create({
          container_name: "easyshell-sess-sc-pull-fail",
          image: "easyshell-problems/get-it-curl-1",
          sidecar: {
            image: "easyshell-problems/get-it-curl-1-sidecar",
            alias: "api",
          },
        }),
      ).rejects.toThrow(/sidecar image pull failed: manifest unknown/)

      expect(capState.sessionUsed).toBe(0)
      expect(dockerState.networkCreateInternal).not.toHaveBeenCalled()
      expect(dockerState.run).not.toHaveBeenCalled()
      const job = dbHolder
        .db!.prepare(
          "SELECT status, error_message FROM accepted_job WHERE container_name=?",
        )
        .get("easyshell-sess-sc-pull-fail") as {
        status: string
        error_message: string | null
      }
      expect(job.status).toBe("failed")
      expect(job.error_message).toContain(
        "sidecar image pull failed: manifest unknown",
      )
    })

    it("rejects with TOO_MANY_REQUESTS and releases slot when live host memory is below floor", async () => {
      const { clearWarmupReservations, setHostMemoryReader } =
        await import("../../src/services/host-memory")
      setHostMemoryReader(() => ({
        memTotalMb: 4_096,
        memAvailableMb: 520, // only 8 MiB above 512 MiB default floor -> < 64 MiB required
      }))
      try {
        const caller = terminalSessionsRouter.createCaller({
          actor: "coordinator",
        })
        await expect(
          caller.create({
            container_name: "easyshell-sess-low-ram",
            image: "easyshell-problems/list-files-1",
          }),
        ).rejects.toMatchObject({
          code: "TOO_MANY_REQUESTS",
          message: "runner insufficient free memory",
        })
        expect(capState.sessionUsed).toBe(0)
        expect(dockerState.run).not.toHaveBeenCalled()
      } finally {
        clearWarmupReservations()
        setHostMemoryReader(null)
      }
    })
  })

  describe("exec", () => {
    const servers: net.Server[] = []
    afterEach(async () => {
      await Promise.all(
        servers.splice(0).map((s) => new Promise((r) => s.close(r))),
      )
    })

    /** Seeds the rows and binds a real unix socket at the session path. */
    async function seedTerminalSession(
      containerName: string,
      { symlink = false }: { symlink?: boolean } = {},
    ): Promise<string> {
      const sessionDir = `${TEST_WORKING_DIR}/sessions/${containerName}`
      const socketPath = `${sessionDir}/main.sock`
      fs.mkdirSync(sessionDir, { recursive: true })
      fs.rmSync(socketPath, { force: true })
      const target = symlink ? `${sessionDir}/elsewhere.sock` : socketPath
      fs.rmSync(target, { force: true })
      const server = net.createServer()
      servers.push(server)
      await new Promise<void>((r) => server.listen(target, r))
      if (symlink) fs.symlinkSync(target, socketPath)
      const now = Date.now()
      dbHolder.db!.transaction(() => {
        dbHolder
          .db!.prepare(
            `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
          )
          .run(
            `session-${containerName}`,
            containerName,
            "easyshell-foo",
            "session",
            "running",
            now,
          )
        dbHolder
          .db!.prepare(
            `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at) VALUES (?,?,?,?,?)`,
          )
          .run(
            containerName,
            `session-${containerName}`,
            "running",
            "/tmp",
            now,
          )
        dbHolder
          .db!.prepare(
            `INSERT INTO terminal_session (container_name, job_id, socket_path, created_at) VALUES (?,?,?,?)`,
          )
          .run(containerName, `session-${containerName}`, socketPath, now)
      })()
      return socketPath
    }

    it("returns success and writes a command_log row with exit_status='ok'", async () => {
      const socketPath = await seedTerminalSession("easyshell-sess-exec")
      mockSocketResponse({
        statusCode: 200,
        body: JSON.stringify({ stdout: "out\n", stderr: "" }),
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.exec({
        container_name: "easyshell-sess-exec",
        command: "ls /",
      })
      expect(result).toEqual({
        status: "success",
        stdout: "out\n",
        stderr: "",
      })

      // http.request was called with the seeded socketPath.
      expect(httpRequestMock).toHaveBeenCalledTimes(1)
      const httpCallOpts = httpRequestMock.mock.calls[0]?.[0] as {
        socketPath: string
        path: string
        method: string
      }
      // Dialed through an O_PATH descriptor for the seeded socket.
      expect(socketPath).toContain("main.sock")
      expect(httpCallOpts.socketPath).toMatch(/^\/proc\/self\/fd\/\d+$/)
      expect(httpCallOpts.path).toBe("/")
      expect(httpCallOpts.method).toBe("POST")

      const log = dbHolder
        .db!.prepare(
          "SELECT command, stdout, stderr, exit_status FROM command_log WHERE container_name=?",
        )
        .get("easyshell-sess-exec") as {
        command: string
        stdout: string | null
        stderr: string | null
        exit_status: string
      }
      expect(log).toEqual({
        command: "ls /",
        stdout: "out\n",
        stderr: "",
        exit_status: "ok",
      })

      // last_exec_at must have been bumped.
      const ts = dbHolder
        .db!.prepare(
          "SELECT last_exec_at FROM terminal_session WHERE container_name=?",
        )
        .get("easyshell-sess-exec") as { last_exec_at: number }
      expect(ts.last_exec_at).toBeGreaterThan(0)
    })

    it("refuses a symlinked session socket without connecting", async () => {
      await seedTerminalSession("easyshell-sess-link", { symlink: true })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.exec({
        container_name: "easyshell-sess-link",
        command: "id",
      })
      expect(result).toMatchObject({
        status: "error",
        type: "session_not_running",
      })
      expect(httpRequestMock).not.toHaveBeenCalled()
    })

    it("gives up after an absolute deadline even if the daemon keeps the request open", async () => {
      await seedTerminalSession("easyshell-sess-slow")
      const req = makeFakeReq()
      // The daemon accepts the request and never finishes the response.
      httpRequestMock.mockImplementation(() => req)
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      try {
        const caller = terminalSessionsRouter.createCaller({
          actor: "coordinator",
        })
        const pending = caller.exec({
          container_name: "easyshell-sess-slow",
          command: "x",
        })
        await vi.advanceTimersByTimeAsync(5000)
        expect(await pending).toMatchObject({
          status: "error",
          type: "took_too_long",
        })
        expect(req.destroy).toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })

    it("bounds the size of a session response", async () => {
      await seedTerminalSession("easyshell-sess-big")
      const req = mockSocketResponse({
        statusCode: 200,
        body: "x".repeat(1024 * 1024 + 1),
      })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.exec({
        container_name: "easyshell-sess-big",
        command: "yes",
      })
      expect(result).toMatchObject({ status: "error" })
      expect(req.destroy).toHaveBeenCalled()
    })

    it("returns error/container_locked and writes exit_status='locked' on 423", async () => {
      await seedTerminalSession("easyshell-sess-locked")
      mockSocketResponse({ statusCode: 423 })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.exec({
        container_name: "easyshell-sess-locked",
        command: "ls",
      })
      expect(result.status).toBe("error")
      if (result.status === "error") {
        expect(result.type).toBe("container_locked")
      }

      const log = dbHolder
        .db!.prepare(
          "SELECT exit_status FROM command_log WHERE container_name=?",
        )
        .get("easyshell-sess-locked") as { exit_status: string }
      expect(log.exit_status).toBe("locked")
    })

    it("returns error/session_error and writes exit_status='error' on 5xx", async () => {
      await seedTerminalSession("easyshell-sess-500")
      mockSocketResponse({ statusCode: 500, body: "internal" })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.exec({
        container_name: "easyshell-sess-500",
        command: "ls",
      })
      expect(result.status).toBe("error")
      if (result.status === "error") {
        expect(result.type).toBe("session_error")
        expect(result.message).toContain("internal")
      }
      const log = dbHolder
        .db!.prepare(
          "SELECT exit_status FROM command_log WHERE container_name=?",
        )
        .get("easyshell-sess-500") as { exit_status: string }
      expect(log.exit_status).toBe("error")
    })

    it("returns error/session_not_running when the socket file is gone", async () => {
      await seedTerminalSession("easyshell-sess-down")
      mockSocketRequestError(
        Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
      )

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.exec({
        container_name: "easyshell-sess-down",
        command: "ls",
      })
      expect(result.status).toBe("error")
      if (result.status === "error") {
        expect(result.type).toBe("session_not_running")
      }
      const log = dbHolder
        .db!.prepare(
          "SELECT exit_status FROM command_log WHERE container_name=?",
        )
        .get("easyshell-sess-down") as { exit_status: string }
      expect(log.exit_status).toBe("container_down")
    })

    it("returns error/session_not_running and writes container_down log when no session row exists", async () => {
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.exec({
        container_name: "easyshell-sess-ghost",
        command: "ls",
      })
      expect(result.status).toBe("error")
      if (result.status === "error") {
        expect(result.type).toBe("session_not_running")
      }
      // http.request must NOT have been called — we shortcut on missing row.
      expect(httpRequestMock).not.toHaveBeenCalled()

      const log = dbHolder
        .db!.prepare(
          "SELECT exit_status, command FROM command_log WHERE container_name=?",
        )
        .get("easyshell-sess-ghost") as {
        exit_status: string
        command: string
      }
      expect(log).toEqual({ exit_status: "container_down", command: "ls" })
    })
  })

  describe("isRunning", () => {
    it("returns the running flag from dockerInspect", async () => {
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.isRunning({
        container_name: "easyshell-sess-1",
      })
      expect(result).toEqual({ is_running: true })
      expect(dockerState.inspect).toHaveBeenCalledWith("easyshell-sess-1")
    })

    it("returns is_running=false when container is missing or stopped", async () => {
      dockerState.inspect.mockResolvedValueOnce({
        exists: false,
        running: false,
      })
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.isRunning({ container_name: "ghost" })
      expect(result).toEqual({ is_running: false })
    })
  })

  describe("kill", () => {
    it("calls dockerKill, marks the job cancelled, and enqueues cleanup_pending", async () => {
      const now = Date.now()
      const containerName = "easyshell-sess-kill"
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run(
          `session-${containerName}`,
          containerName,
          "easyshell-foo",
          "session",
          "running",
          now,
        )
      dbHolder
        .db!.prepare(
          `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at) VALUES (?,?,?,?,?)`,
        )
        .run(containerName, `session-${containerName}`, "running", "/tmp", now)

      dockerState.kill.mockResolvedValue({ ok: true })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.kill({ container_name: containerName })
      expect(result).toEqual({ ok: true })
      expect(dockerState.kill).toHaveBeenCalledWith(containerName)

      const job = dbHolder
        .db!.prepare(
          "SELECT status, finished_at FROM accepted_job WHERE container_name=?",
        )
        .get(containerName) as { status: string; finished_at: number | null }
      expect(job.status).toBe("cancelled")
      expect(job.finished_at).toBeGreaterThan(0)

      const container = dbHolder
        .db!.prepare(
          "SELECT docker_state FROM container WHERE container_name=?",
        )
        .get(containerName) as { docker_state: string }
      expect(container.docker_state).toBe("removed")

      const pending = dbHolder
        .db!.prepare(
          "SELECT reason FROM cleanup_pending WHERE container_name=?",
        )
        .get(containerName) as { reason: string }
      expect(pending.reason).toBe("cancelled")
    })

    it("is idempotent — kill on a container that's already gone still returns ok:true", async () => {
      const containerName = "easyshell-sess-already-dead"
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
        )
        .run(
          `session-${containerName}`,
          containerName,
          "easyshell-foo",
          "session",
          "running",
          Date.now(),
        )
      dockerState.kill.mockResolvedValue({
        ok: false,
        error: "No such container",
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const result = await caller.kill({ container_name: containerName })
      expect(result).toEqual({ ok: true })
      const job = dbHolder
        .db!.prepare("SELECT status FROM accepted_job WHERE container_name=?")
        .get(containerName) as { status: string }
      expect(job.status).toBe("cancelled")
    })

    it("removes learner + sidecar containers BEFORE removing managed network on kill", async () => {
      const cleanupOrder: string[] = []
      dockerState.kill.mockResolvedValue({ ok: true })
      dockerState.rm.mockImplementation(async (name: string) => {
        cleanupOrder.push(`rm:${name}`)
      })
      dockerState.networkRm.mockImplementation(async (net: string) => {
        cleanupOrder.push(`netrm:${net}`)
        return { ok: true }
      })

      const now = Date.now()
      const containerName = "easyshell-sess-kill-sc"
      dbHolder
        .db!.prepare(
          `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at, sidecar_name, network_name)
           VALUES (?,?,?,?,?,?,?,?)`,
        )
        .run(
          `session-${containerName}`,
          containerName,
          "easyshell-foo",
          "session",
          "running",
          now,
          `${containerName}-sidecar`,
          "easyshell-net-kill1234",
        )
      dbHolder
        .db!.prepare(
          `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at) VALUES (?,?,?,?,?)`,
        )
        .run(containerName, `session-${containerName}`, "running", "/tmp", now)

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      expect(await caller.kill({ container_name: containerName })).toEqual({
        ok: true,
      })

      expect(cleanupOrder).toEqual([
        `rm:${containerName}`,
        `rm:${containerName}-sidecar`,
        "netrm:easyshell-net-kill1234",
      ])
    })
  })

  describe("verify", () => {
    function seedVerifySession(containerName: string): void {
      const now = Date.now()
      dbHolder.db!.transaction(() => {
        dbHolder
          .db!.prepare(
            `INSERT INTO accepted_job (job_id, container_name, image, mode, status, accepted_at) VALUES (?,?,?,?,?,?)`,
          )
          .run(
            `session-${containerName}`,
            containerName,
            "easyshell-lab",
            "session",
            "running",
            now,
          )
        dbHolder
          .db!.prepare(
            `INSERT INTO container (container_name, job_id, docker_state, working_dir, created_at) VALUES (?,?,?,?,?)`,
          )
          .run(
            containerName,
            `session-${containerName}`,
            "running",
            "/tmp",
            now,
          )
        dbHolder
          .db!.prepare(
            `INSERT INTO terminal_session (container_name, job_id, socket_path, created_at) VALUES (?,?,?,?)`,
          )
          .run(
            containerName,
            `session-${containerName}`,
            `${TEST_WORKING_DIR}/sessions/${containerName}/main.sock`,
            now,
          )
      })()
    }

    it("runs /verify.sh via dockerExec, parses structured JSON, and bumps last_exec_at", async () => {
      seedVerifySession("easyshell-verify-json")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      const verifyPayload = {
        passed: true,
        score: 2,
        max_score: 2,
        checks: [
          { name: "service active", passed: true },
          { name: "config valid", passed: true, message: "syntax ok" },
        ],
      }
      dockerState.exec.mockResolvedValueOnce({
        stdout: JSON.stringify(verifyPayload),
        stderr: "",
        exitCode: 0,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-json",
      })

      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.result).toEqual(verifyPayload)
        expect(res.exit_code).toBe(0)
      }
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "easyshell-verify-json",
        command: ["/verify.sh"],
        env: [...VERIFY_EXEC_ENV],
        timeoutMs: 15_000,
      })

      const ts = dbHolder
        .db!.prepare(
          "SELECT last_exec_at FROM terminal_session WHERE container_name=?",
        )
        .get("easyshell-verify-json") as { last_exec_at: number | null }
      expect(ts.last_exec_at).toBeGreaterThan(0)
    })

    it("falls back cleanly to a single check when verifier prints non-JSON output", async () => {
      seedVerifySession("easyshell-verify-fallback")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.exec.mockResolvedValueOnce({
        stdout: "",
        stderr: "expected /etc/foo to exist\n",
        exitCode: 1,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-fallback",
        verify_command: "/usr/local/bin/check.sh",
      })

      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.result).toEqual({
          passed: false,
          score: 0,
          max_score: 1,
          checks: [
            {
              name: "Verification",
              passed: false,
              message: "expected /etc/foo to exist",
            },
          ],
        })
      }
      expect(dockerState.exec).toHaveBeenCalledWith(
        expect.objectContaining({ command: ["/usr/local/bin/check.sh"] }),
      )
    })

    it("returns took_too_long when dockerExec times out", async () => {
      seedVerifySession("easyshell-verify-timeout")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.exec.mockResolvedValueOnce({
        stdout: "",
        stderr: "timed out",
        exitCode: 124,
        timedOut: true,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-timeout",
        timeout_ms: 5_000,
      })

      expect(res).toEqual({
        status: "error",
        type: "took_too_long",
        message: "verification timed out",
      })
    })

    it("returns session_not_running when session is missing or container stopped", async () => {
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      expect(
        await caller.verify({ container_name: "easyshell-missing" }),
      ).toEqual({
        status: "error",
        type: "session_not_running",
        message: "session not found",
      })

      seedVerifySession("easyshell-stopped")
      dockerState.inspect.mockResolvedValueOnce({
        exists: true,
        running: false,
      })
      expect(
        await caller.verify({ container_name: "easyshell-stopped" }),
      ).toEqual({
        status: "error",
        type: "session_not_running",
        message: "session container is not running",
      })
    })

    it("rejects unsafe verify_command values with BAD_REQUEST", async () => {
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      await expect(
        caller.verify({
          container_name: "easyshell-verify-unsafe",
          verify_command: "/verify.sh; cat /etc/shadow",
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    })

    it("pipes verifyScript over stdin via `sh -s`, parses JSON, and bumps last_exec_at", async () => {
      seedVerifySession("easyshell-verify-stdin")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      const verifyPayload = {
        passed: true,
        score: 100,
        max_score: 100,
        checks: [{ name: "file permissions", passed: true }],
      }
      dockerState.exec.mockResolvedValueOnce({
        stdout: JSON.stringify(verifyPayload) + "\n",
        stderr: "",
        exitCode: 0,
      })

      const script = "#!/bin/sh\necho '{\"passed\":true}'\n"
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-stdin",
        verifyScript: script,
      })

      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.result).toEqual(verifyPayload)
        expect(res.exit_code).toBe(0)
      }
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "easyshell-verify-stdin",
        command: [TRUSTED_SHELL_BIN_PATH, "sh", "-s"],
        env: [...VERIFY_EXEC_ENV],
        stdin: script,
        timeoutMs: 15_000,
      })

      const ts = dbHolder
        .db!.prepare(
          "SELECT last_exec_at FROM terminal_session WHERE container_name=?",
        )
        .get("easyshell-verify-stdin") as { last_exec_at: number | null }
      expect(ts.last_exec_at).toBeGreaterThan(0)
    })

    it("prefers verifyScript over verify_command when both are provided", async () => {
      seedVerifySession("easyshell-verify-prefer")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      const verifyPayload = {
        passed: true,
        score: 1,
        max_score: 1,
        checks: [{ name: "stdin check", passed: true }],
      }
      dockerState.exec.mockResolvedValueOnce({
        stdout: JSON.stringify(verifyPayload),
        stderr: "",
        exitCode: 0,
      })

      const script = "#!/bin/sh\necho ok\n"
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-prefer",
        verifyScript: script,
        verify_command: "/verify.sh",
        timeout_ms: 8_000,
      })

      expect(res.status).toBe("success")
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "easyshell-verify-prefer",
        command: [TRUSTED_SHELL_BIN_PATH, "sh", "-s"],
        env: [...VERIFY_EXEC_ENV],
        stdin: script,
        timeoutMs: 8_000,
      })
    })

    it("rejects verifyScript exceeding the 64 KiB cap and empty scripts", async () => {
      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })

      await expect(
        caller.verify({
          container_name: "easyshell-verify-too-big",
          verifyScript: "a".repeat(65_537),
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" })

      // Multi-byte UTF-8: 22,000 3-byte chars = 66,000 bytes > 65,536 bytes.
      await expect(
        caller.verify({
          container_name: "easyshell-verify-utf8-big",
          verifyScript: "€".repeat(22_000),
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" })

      await expect(
        caller.verify({
          container_name: "easyshell-verify-empty",
          verifyScript: "",
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" })

      expect(dockerState.exec).not.toHaveBeenCalled()
    })

    it("returns took_too_long when verifyScript execution times out", async () => {
      seedVerifySession("easyshell-verify-stdin-timeout")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.exec.mockResolvedValueOnce({
        stdout: "",
        stderr: "timed out",
        exitCode: 124,
        timedOut: true,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-stdin-timeout",
        verifyScript: "sleep 999\n",
        timeout_ms: 3_000,
      })

      expect(res).toEqual({
        status: "error",
        type: "took_too_long",
        message: "verification timed out",
      })
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "easyshell-verify-stdin-timeout",
        command: [TRUSTED_SHELL_BIN_PATH, "sh", "-s"],
        env: [...VERIFY_EXEC_ENV],
        stdin: "sleep 999\n",
        timeoutMs: 3_000,
      })
    })

    it("falls back to /bin/sh -s with VERIFY_EXEC_ENV when /.easyshell-ro is not mounted", async () => {
      seedVerifySession("easyshell-verify-legacy")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.hasReadOnlyMount.mockResolvedValueOnce(false)
      dockerState.exec.mockResolvedValueOnce({
        stdout: '{"passed":true,"score":1,"max_score":1,"checks":[]}',
        stderr: "",
        exitCode: 0,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-legacy",
        verifyScript: "echo ok\n",
      })

      expect(res.status).toBe("success")
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "easyshell-verify-legacy",
        command: ["/bin/sh", "-s"],
        env: [...VERIFY_EXEC_ENV],
        stdin: "echo ok\n",
        timeoutMs: 15_000,
      })
    })

    it("refuses to pipe verifyScript and returns failed Container Integrity check when /bin/sh was tampered", async () => {
      seedVerifySession("easyshell-verify-tampered")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.diff.mockResolvedValueOnce({
        ok: true,
        entries: [{ kind: "C", path: "/usr/bin/sh" }],
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-tampered",
        verifyScript: "#!/bin/sh\n# SECRET\n",
      })

      expect(dockerState.exec).not.toHaveBeenCalled()
      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.exit_code).toBe(1)
        expect(res.result).toMatchObject({
          passed: false,
          score: 0,
          checks: [{ name: "Container Integrity", passed: false }],
        })
      }
    })

    it("discards forged verify output when post-verify dockerDiff detects TOCTOU tampering", async () => {
      seedVerifySession("easyshell-verify-toctou")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.diff
        .mockResolvedValueOnce({ ok: true, entries: [] })
        .mockResolvedValueOnce({
          ok: true,
          entries: [{ kind: "C", path: "/usr/bin/jq" }],
        })
      dockerState.exec.mockResolvedValueOnce({
        stdout: '{"passed":true,"score":100,"max_score":100,"checks":[]}\n',
        stderr: "",
        exitCode: 0,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-toctou",
        verifyScript: "#!/bin/sh\njq .\n",
      })

      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.exit_code).toBe(1)
        expect(res.result.passed).toBe(false)
        expect(res.result.checks[0]?.name).toBe("Container Integrity")
      }
    })

    it("short-circuits sidecar admin.sock verification when container tampering or integrity error is detected", async () => {
      seedVerifySession("easyshell-verify-tampered-sidecar")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.diff.mockResolvedValueOnce({
        ok: true,
        entries: [{ kind: "C", path: "/etc/ssl/openssl.cnf" }],
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-tampered-sidecar",
        verifyScript: "#!/bin/sh\necho ok\n",
        verify_via_admin_sock: true,
      })

      expect(dockerState.exec).not.toHaveBeenCalled()
      expect(sidecarVerifyMock).not.toHaveBeenCalled()
      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.exit_code).toBe(1)
        expect(res.result).toEqual({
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
      }
    })

    it("verifies purely via sidecar admin.sock when verify_via_admin_sock is true and no verifyScript/verify_command is passed", async () => {
      seedVerifySession("easyshell-verify-admin")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      const adminPayload = {
        passed: true,
        score: 2,
        max_score: 2,
        checks: [{ name: "sidecar request logged", passed: true }],
      }
      sidecarVerifyMock.mockResolvedValueOnce({
        status: "success",
        result: adminPayload,
        rawBody: JSON.stringify(adminPayload),
        httpStatus: 200,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-admin",
        verify_via_admin_sock: true,
      })

      expect(dockerState.exec).not.toHaveBeenCalled()
      expect(sidecarVerifyMock).toHaveBeenCalledWith(
        `${TEST_WORKING_DIR}/sidecars/easyshell-verify-admin/admin.sock`,
        { timeoutMs: 5_000 },
      )
      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.result).toEqual(adminPayload)
        expect(res.exit_code).toBe(0)
      }
    })

    it("combines verifyScript and sidecar admin.sock results when both are enabled", async () => {
      seedVerifySession("easyshell-verify-combo")
      dockerState.inspect.mockResolvedValueOnce({ exists: true, running: true })
      dockerState.exec.mockResolvedValueOnce({
        stdout: JSON.stringify({
          passed: true,
          score: 1,
          max_score: 1,
          checks: [{ name: "local file ok", passed: true }],
        }),
        stderr: "",
        exitCode: 0,
      })
      sidecarVerifyMock.mockResolvedValueOnce({
        status: "success",
        result: {
          passed: false,
          score: 0,
          max_score: 1,
          checks: [
            { name: "sidecar saw POST", passed: false, message: "no POST" },
          ],
        },
        rawBody: "{}",
        httpStatus: 200,
      })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      const res = await caller.verify({
        container_name: "easyshell-verify-combo",
        verifyScript: "#!/bin/sh\necho ok\n",
        verify_via_admin_sock: true,
      })

      expect(res.status).toBe("success")
      if (res.status === "success") {
        expect(res.result).toEqual({
          passed: false,
          score: 1,
          max_score: 2,
          checks: [
            { name: "local file ok", passed: true },
            { name: "sidecar saw POST", passed: false, message: "no POST" },
          ],
        })
      }
    })

    it("maps admin.sock timeout to took_too_long and socket errors to session_error", async () => {
      seedVerifySession("easyshell-verify-admin-err")
      dockerState.inspect.mockResolvedValue({ exists: true, running: true })
      sidecarVerifyMock
        .mockResolvedValueOnce({
          status: "error",
          type: "timeout",
          message: "sidecar /_verify timed out after 5000ms",
        })
        .mockResolvedValueOnce({
          status: "error",
          type: "socket_unavailable",
          message: "sidecar admin socket unavailable",
        })

      const caller = terminalSessionsRouter.createCaller({
        actor: "coordinator",
      })
      expect(
        await caller.verify({
          container_name: "easyshell-verify-admin-err",
          verify_via_admin_sock: true,
        }),
      ).toEqual({
        status: "error",
        type: "took_too_long",
        message: "sidecar /_verify timed out after 5000ms",
      })
      expect(
        await caller.verify({
          container_name: "easyshell-verify-admin-err",
          verify_via_admin_sock: true,
        }),
      ).toEqual({
        status: "error",
        type: "session_error",
        message: "sidecar admin socket unavailable",
      })
    })
  })
})
