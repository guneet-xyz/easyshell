import Database from "better-sqlite3"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { migrate } from "../../src/db/migrations"
import { OOM_EXIT_CODE, OOM_STDERR_MESSAGE } from "../../src/schemas"

const { dbHolder } = vi.hoisted(() => ({
  dbHolder: { db: null as Database.Database | null },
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
    WORKING_DIR: "/tmp/easyshell-test-jobs",
    RUNNER_DB_PATH: ":memory:",
    SESSION_MAX_CONCURRENCY: 64,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    RUNNER_LABELS: {},
    RUNNER_RUNTIME_LABELS: [],
    DOCKER_REGISTRY: undefined,
  },
}))

vi.mock("../../src/db/sqlite", () => ({
  getDb: () => {
    if (!dbHolder.db) throw new Error("test db not initialized")
    return dbHolder.db
  },
}))

const { jobsRouter } = await import("../../src/routers/jobs")

function makeMemDb(): Database.Database {
  const db = new Database(":memory:")
  db.pragma("foreign_keys = ON")
  migrate(db)
  return db
}

function seedJob(
  db: Database.Database,
  row: {
    job_id: string
    status: string
    stdout?: string | null
    stderr?: string | null
    exit_code?: number | null
    fs?: string | null
    error_message?: string | null
    started_at?: number | null
    finished_at?: number | null
  },
): void {
  db.prepare(
    `INSERT INTO accepted_job
      (job_id, container_name, image, mode, status, accepted_at,
       stdout, stderr, exit_code, fs, error_message, started_at, finished_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    row.job_id,
    `cnt-${row.job_id}`,
    "easyshell-problems/demo-1",
    "session",
    row.status,
    Date.now(),
    row.stdout ?? null,
    row.stderr ?? null,
    row.exit_code ?? null,
    row.fs ?? null,
    row.error_message ?? null,
    row.started_at ?? null,
    row.finished_at ?? null,
  )
}

beforeEach(() => {
  dbHolder.db = makeMemDb()
})

const coordinatorCtx = { actor: "coordinator" as const }

describe("routers/jobs — jobs.get", () => {
  it("rejects non-coordinator callers with UNAUTHORIZED", async () => {
    const caller = jobsRouter.createCaller({ actor: "unauth" })
    await expect(caller.get({ job_id: "j-1" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    })
  })

  it("returns unknown when the job does not exist", async () => {
    const caller = jobsRouter.createCaller(coordinatorCtx)
    expect(await caller.get({ job_id: "missing" })).toEqual({
      status: "unknown",
    })
  })

  it("maps accepted, starting, running, cancelled, failed, and lost rows", async () => {
    const db = dbHolder.db!
    seedJob(db, { job_id: "j-acc", status: "accepted" })
    seedJob(db, { job_id: "j-start", status: "starting" })
    seedJob(db, { job_id: "j-run", status: "running" })
    seedJob(db, { job_id: "j-cancel", status: "cancelled" })
    seedJob(db, {
      job_id: "j-fail",
      status: "failed",
      error_message: "docker error",
    })
    seedJob(db, {
      job_id: "j-lost",
      status: "lost",
      error_message: "container disappeared",
    })

    const caller = jobsRouter.createCaller(coordinatorCtx)
    expect(await caller.get({ job_id: "j-acc" })).toEqual({
      status: "accepted",
    })
    expect(await caller.get({ job_id: "j-start" })).toEqual({
      status: "running",
    })
    expect(await caller.get({ job_id: "j-run" })).toEqual({ status: "running" })
    expect(await caller.get({ job_id: "j-cancel" })).toEqual({
      status: "cancelled",
    })
    expect(await caller.get({ job_id: "j-fail" })).toEqual({
      status: "failed",
      error: "docker error",
    })
    expect(await caller.get({ job_id: "j-lost" })).toEqual({
      status: "failed",
      error: "container disappeared",
    })
  })

  it("maps succeeded rows including fs JSON and OOM flag", async () => {
    const db = dbHolder.db!
    seedJob(db, {
      job_id: "j-ok",
      status: "succeeded",
      stdout: "done",
      stderr: "",
      exit_code: 0,
      fs: JSON.stringify({ "out.txt": "hi" }),
      started_at: 1_700_000_000_000,
      finished_at: 1_700_000_002_000,
    })
    seedJob(db, {
      job_id: "j-oom",
      status: "succeeded",
      stdout: "",
      stderr: OOM_STDERR_MESSAGE,
      exit_code: OOM_EXIT_CODE,
      fs: "{}",
      started_at: 1_700_000_000_000,
      finished_at: 1_700_000_002_000,
    })

    const caller = jobsRouter.createCaller(coordinatorCtx)
    expect(await caller.get({ job_id: "j-ok" })).toEqual({
      status: "succeeded",
      stdout: "done",
      stderr: "",
      exit_code: 0,
      fs: { "out.txt": "hi" },
      started_at: new Date(1_700_000_000_000).toISOString(),
      finished_at: new Date(1_700_000_002_000).toISOString(),
    })
    expect(await caller.get({ job_id: "j-oom" })).toMatchObject({
      status: "succeeded",
      exit_code: OOM_EXIT_CODE,
      stderr: OOM_STDERR_MESSAGE,
      oom_killed: true,
    })
  })
})
