// How the coordinator recovers a testcase whose runner went away, on a real
// Postgres. Sweeps can overlap in production. These tests hold one open while
// newer work overtakes it, so nothing depends on timing.

import { execSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import postgres from "postgres"
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest"

import { ROOT_DIR } from "./helpers"

const RUNNER_ID = "watchdog-runner"
const USER_ID = "watchdog-user"
const MAX_ATTEMPTS = 3

const runner = vi.hoisted(() => ({ get: vi.fn(), accept: vi.fn() }))

vi.mock("../../coordinator/src/services/runner-client", () => ({
  createRunnerClientFromDb: async () => ({
    jobs: { get: { query: runner.get } },
  }),
  createRunnerClientFromCreds: () => ({
    jobs: { accept: { mutate: runner.accept } },
  }),
  pingRunnerHealth: async () => true,
}))
vi.mock("../../coordinator/src/services/runner-picker", () => ({
  pickRunner: async () => ({
    id: "watchdog-runner",
    publicUrl: "http://runner.test",
    secretCiphertext: "secret",
    secretNonce: "plaintext",
  }),
}))
vi.mock("../../coordinator/src/services/problems", () => ({
  getProblemSlugFromId: async () => "say-hello",
  getProblemInfo: async () => ({ runtime: "alpine-shell" }),
  findProblemEntryByImage: async () => null,
  findProblemEntryById: async () => ({
    info: {
      slug: "say-hello",
      testcases: [{ id: 1, expected_stdout: "ok\n" }],
    },
  }),
  extractTestcaseIdFromImage: () => 1,
  getSidecarForTestcase: () => undefined,
}))

let sql: postgres.Sql
let watchdog: typeof import("../../coordinator/src/workers/watchdog")
let poller: typeof import("../../coordinator/src/workers/queue-poller")
let jobs: typeof import("../../coordinator/src/routers/jobs")
let closeDb: (typeof import("../../coordinator/src/db"))["closeDb"]

beforeAll(async () => {
  const { databaseUrl } = JSON.parse(
    fs.readFileSync(
      path.join(os.tmpdir(), "easyshell-e2e-backend-state.json"),
      "utf8",
    ),
  ) as { databaseUrl: string }

  // Its own database, out of reach of the coordinator the other tests use.
  const name = `watchdog_${randomBytes(4).toString("hex")}`
  const admin = postgres(databaseUrl, { max: 1 })
  await admin.unsafe(`create database ${name}`)
  await admin.end()
  const url = new URL(databaseUrl)
  url.pathname = `/${name}`
  execSync("pnpm exec drizzle-kit migrate", {
    cwd: ROOT_DIR,
    env: { ...process.env, DATABASE_URL: url.href },
    stdio: "ignore",
  })

  vi.stubEnv("DATABASE_URL", url.href)
  vi.stubEnv("WEBSITE_TOKEN", "watchdog")
  vi.stubEnv("MAX_ATTEMPTS", String(MAX_ATTEMPTS))
  vi.stubEnv("LOG_LEVEL", "fatal")
  watchdog = await import("../../coordinator/src/workers/watchdog")
  poller = await import("../../coordinator/src/workers/queue-poller")
  jobs = await import("../../coordinator/src/routers/jobs")
  ;({ closeDb } = await import("../../coordinator/src/db"))

  sql = postgres(url.href, { max: 2, onnotice: () => {} })
  await sql`
    insert into easyshell_user (id, email) values (${USER_ID}, 'queue@easyshell.test')`
  await sql`
    insert into easyshell_runner
      (id, name, public_url, secret_hash, secret_ciphertext, secret_nonce)
    values (${RUNNER_ID}, 'r', 'http://runner.test', 'hash', 'secret', 'plaintext')`
})

afterAll(async () => {
  await closeDb?.()
  await sql?.end({ timeout: 5 })
  vi.unstubAllEnvs()
})

beforeEach(async () => {
  runner.get.mockReset().mockResolvedValue({ status: "unknown" })
  runner.accept.mockReset().mockResolvedValue({ status: "accepted" })
  await sql`
    truncate easyshell_submission_testcase_queue, easyshell_submission_testcase,
      easyshell_execution_job, easyshell_submissions cascade`
})

async function submit(): Promise<number> {
  const [submission] = await sql<Array<{ id: number }>>`
    insert into easyshell_submissions (user_id, problem_id, input)
    values (${USER_ID}, 1, 'echo ok') returning id`
  await sql`
    insert into easyshell_submission_testcase_queue (submission_id, testcase_id, status)
    values (${submission!.id}, 1, 'pending')`
  return submission!.id
}

/** Claims the waiting testcase and hands it to the runner. */
async function startAttempt(): Promise<string> {
  const item = await poller.claimNextQueueItem()
  if (!item) throw new Error("Nothing is waiting to be graded")
  expect(await poller.processClaimedItem(item)).toBe(true)
  return item.jobId
}

/** Makes the watchdog due to check on the job. */
async function goQuiet(jobId: string) {
  await sql`
    update easyshell_execution_job set dispatched_at = now() - interval '1 minute'
    where id = ${jobId}`
}

/** Starts a sweep that has read the job but is still waiting for its runner. */
async function startSlowSweep() {
  let answer!: () => void
  runner.get.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => resolve({ status: "unknown" })
      }),
  )
  const sweep = watchdog.watchdogJobs()
  await vi.waitFor(() => expect(runner.get).toHaveBeenCalledTimes(1))
  return async () => {
    answer()
    await sweep
  }
}

function report(jobId: string) {
  return jobs.jobsRouter
    .createCaller({ actor: "runner", runnerId: RUNNER_ID })
    .reportResult({
      job_id: jobId,
      outcome: {
        status: "succeeded",
        stdout: "ok\n",
        stderr: "",
        exit_code: 0,
        fs: {},
        started_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
      },
    })
}

async function stateOf(submissionId: number) {
  const [row] = await sql<
    Array<{ status: string; attempts: number; claimedBy: string | null }>
  >`
    select status, attempts, claimed_by as "claimedBy"
    from easyshell_submission_testcase_queue where submission_id = ${submissionId}`
  const results = await sql<Array<{ success: boolean; stderr: string }>>`
    select success, stderr from easyshell_submission_testcase
    where submission_id = ${submissionId}`
  return { ...row!, results: results.map((result) => ({ ...result })) }
}

async function jobStatus(jobId: string) {
  const [job] = await sql<Array<{ status: string }>>`
    select status from easyshell_execution_job where id = ${jobId}`
  return job!.status
}

const PASSED = { success: true, stderr: "" }

it("requeues a lost testcase in one sweep, and its next attempt finishes", async () => {
  const id = await submit()
  const lost = await startAttempt()
  await goQuiet(lost)

  await watchdog.watchdogJobs()

  expect(await jobStatus(lost)).toBe("lost")
  expect(await stateOf(id)).toEqual({
    status: "pending",
    attempts: 1,
    claimedBy: null,
    results: [],
  })
  await report(await startAttempt())
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    results: [PASSED],
  })
})

it("fails a testcase with an explanation when its last attempt is lost", async () => {
  const id = await submit()
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await goQuiet(await startAttempt())
    await watchdog.watchdogJobs()
  }

  expect(await stateOf(id)).toMatchObject({
    status: "failed",
    attempts: MAX_ATTEMPTS,
    results: [
      {
        success: false,
        stderr: expect.stringContaining("max attempts exceeded") as string,
      },
    ],
  })
})

it("keeps a result that arrives while a sweep is checking its job", async () => {
  const id = await submit()
  const job = await startAttempt()
  await goQuiet(job)
  const finishSweep = await startSlowSweep()
  await report(job)

  await finishSweep()

  expect(await jobStatus(job)).toBe("succeeded")
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    results: [PASSED],
  })
})

it("leaves a newer attempt alone when sweeps overlap", async () => {
  const id = await submit()
  const old = await startAttempt()
  await goQuiet(old)
  const finishSweep = await startSlowSweep()
  await watchdog.watchdogJobs()
  const newer = await startAttempt()

  await finishSweep()

  expect(await stateOf(id)).toMatchObject({
    status: "running",
    attempts: 2,
    claimedBy: newer,
  })
  await report(newer)
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 2,
    results: [PASSED],
  })
})

it("keeps a newer attempt's result when an old sweep ends late", async () => {
  const id = await submit()
  await goQuiet(await startAttempt())
  const finishSweep = await startSlowSweep()
  await watchdog.watchdogJobs()
  await report(await startAttempt())

  await finishSweep()

  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 2,
    results: [PASSED],
  })
})

it("doesn't fail a testcase whose last attempt finished when an old sweep ends late", async () => {
  const id = await submit()
  await goQuiet(await startAttempt())
  await watchdog.watchdogJobs()
  runner.get.mockClear()
  await goQuiet(await startAttempt())
  const finishSweep = await startSlowSweep()
  await watchdog.watchdogJobs()
  await report(await startAttempt())

  await finishSweep()

  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: MAX_ATTEMPTS,
    results: [PASSED],
  })
})

it("requeues a testcase if the coordinator died after marking its job lost", async () => {
  const id = await submit()
  const job = await startAttempt()
  await goQuiet(job)
  await sql.unsafe(`
    create function refuse() returns trigger language plpgsql as
      $$ begin raise exception 'the coordinator died here'; end $$;
    create trigger refuse before update on easyshell_submission_testcase_queue
      for each row execute function refuse()`)
  try {
    await watchdog.watchdogJobs()
  } finally {
    await sql.unsafe(`drop function refuse() cascade`)
  }
  expect(await jobStatus(job)).toBe("lost")
  expect(await stateOf(id)).toMatchObject({ status: "running" })

  await watchdog.requeueLostJobs()

  expect(await stateOf(id)).toMatchObject({
    status: "pending",
    claimedBy: null,
  })
})
