// How the coordinator recovers a testcase whose runner went away or whose result
// can't be stored, on a real Postgres. Sweeps and dispatches can overlap in
// production. These tests hold one open while newer work overtakes it, so nothing
// depends on timing.

import { execSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import postgres from "postgres"
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest"

import { ROOT_DIR } from "./helpers"

const RUNNER_ID = "watchdog-runner"
const USER_ID = "watchdog-user"
const MAX_ATTEMPTS = 3

const runner = vi.hoisted(() => ({
  get: vi.fn(),
  accept: vi.fn<(input: { job_id: string }) => Promise<{ status: string }>>(),
}))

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
let dispatcher: typeof import("../../coordinator/src/services/dispatcher")
let jobs: typeof import("../../coordinator/src/routers/jobs")
let closeDb: (typeof import("../../coordinator/src/db"))["closeDb"]

/**
 * The coordinator's way to Postgres. `dropConnection` ends the connection that
 * sends the bytes in `at`, right `before` Postgres gets them, or `after` Postgres
 * handled them but before the coordinator hears so.
 */
let dropConnection: { when: "before" | "after"; at: Buffer } | null = null
let proxy: net.Server
/** The new status with its length in front, unlike the `accepted_at` column. */
const ACCEPTED_VALUE = Buffer.from("\0\0\0\x08accepted")
const JOB_INSERT = Buffer.from('insert into "easyshell_execution_job"')
const COMMIT = Buffer.from("commit")

async function startProxy(databaseUrl: string): Promise<string> {
  const url = new URL(databaseUrl)
  const postgresAddress = {
    host: url.hostname,
    port: Number(url.port || 5432),
  }
  proxy = net.createServer((client) => {
    const server = net.connect(postgresAddress)
    let dropNextReply = false
    client.on("data", (data) => {
      if (dropConnection && data.includes(dropConnection.at)) {
        const { when } = dropConnection
        dropConnection = null
        if (when === "before") return client.destroy()
        dropNextReply = true
      }
      server.write(data)
    })
    server.on("data", (data) => {
      if (dropNextReply) client.destroy()
      else client.write(data)
    })
    for (const [from, to] of [
      [client, server],
      [server, client],
    ] as const) {
      from.on("close", () => to.destroy())
      from.on("error", () => to.destroy())
    }
  })
  await new Promise<void>((resolve) =>
    proxy.listen(0, "127.0.0.1", () => resolve()),
  )
  url.hostname = "127.0.0.1"
  url.port = String((proxy.address() as net.AddressInfo).port)
  return url.href
}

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

  vi.stubEnv("DATABASE_URL", await startProxy(url.href))
  vi.stubEnv("WEBSITE_TOKEN", "watchdog")
  vi.stubEnv("MAX_ATTEMPTS", String(MAX_ATTEMPTS))
  vi.stubEnv("LOG_LEVEL", "fatal")
  watchdog = await import("../../coordinator/src/workers/watchdog")
  poller = await import("../../coordinator/src/workers/queue-poller")
  dispatcher = await import("../../coordinator/src/services/dispatcher")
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
  proxy?.close()
  vi.unstubAllEnvs()
})

beforeEach(async () => {
  runner.get.mockReset().mockResolvedValue({ status: "unknown" })
  runner.accept.mockReset().mockResolvedValue({ status: "accepted" })
  dropConnection = null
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
  const { jobId, dispatched } = await startDispatch()
  expect(await dispatched).toBe(true)
  return jobId
}

async function startDispatch() {
  const item = await poller.claimNextQueueItem()
  if (!item) throw new Error("Nothing is waiting to be graded")
  return { jobId: item.jobId, dispatched: dispatcher.dispatch(item.jobId) }
}

/** Starts an attempt whose runner hasn't answered yet when it is declared lost. */
async function startOvertakenDispatch() {
  let accept!: () => void
  let fail!: () => void
  runner.accept.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        accept = () => resolve({ status: "accepted" })
        fail = () => reject(new Error("runner timed out"))
      }),
  )
  const { jobId, dispatched } = await startDispatch()
  await vi.waitFor(() => expect(runner.accept).toHaveBeenCalledTimes(1))
  await goQuiet(jobId)
  await watchdog.watchdogJobs()
  return { jobId, dispatched, accept, fail }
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

type Outcome = Parameters<
  ReturnType<typeof jobs.jobsRouter.createCaller>["reportResult"]
>[0]["outcome"]

function graded(result: { exit_code?: number; fs?: Record<string, string> }) {
  return {
    status: "succeeded" as const,
    stdout: "ok\n",
    stderr: "",
    exit_code: 0,
    fs: {},
    started_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
    ...result,
  }
}

function report(jobId: string, outcome: Outcome = graded({})) {
  return jobs.jobsRouter
    .createCaller({ actor: "runner", runnerId: RUNNER_ID })
    .reportResult({ job_id: jobId, outcome })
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

it("grades an answer again if its runner was stopped and doesn't come back", async () => {
  const id = await submit()
  const job = await startAttempt()
  await goQuiet(job)
  const session = "session-of-stopped-runner"
  await sql`
    insert into easyshell_execution_job
      (id, container_name, runner_id, mode, image, status, dispatched_at)
    values (${session}, ${session}, ${RUNNER_ID}, 'session', '', 'running', now() - interval '1 hour')`
  const stopRunner = (secondsAgo: number) => sql`
    update easyshell_runner
    set status = 'draining', last_seen_at = now() - ${secondsAgo} * interval '1 second'
    where id = ${RUNNER_ID}`
  runner.get.mockRejectedValue(new Error("connection refused"))

  try {
    // It may only be restarting.
    await stopRunner(40)
    await watchdog.watchdogJobs()
    expect(await jobStatus(job)).toBe("accepted")

    await stopRunner(70)
    await watchdog.watchdogJobs()
    expect(await jobStatus(job)).toBe("lost")
    expect(await stateOf(id)).toMatchObject({ status: "pending", results: [] })
    expect(await jobStatus(session)).toBe("running")
  } finally {
    await sql`
      update easyshell_runner set status = 'active', last_seen_at = now()
      where id = ${RUNNER_ID}`
  }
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

it("keeps a newer attempt's result when an old dispatch fails late", async () => {
  const id = await submit()
  const old = await startOvertakenDispatch()
  await report(await startAttempt())

  old.fail()
  await old.dispatched

  expect(await jobStatus(old.jobId)).toBe("lost")
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 1,
    results: [PASSED],
  })
})

it("doesn't bring a lost job back when its runner accepts it late", async () => {
  const id = await submit()
  const old = await startOvertakenDispatch()
  const newer = await startAttempt()

  old.accept()
  await old.dispatched

  expect(await jobStatus(old.jobId)).toBe("lost")
  // Acknowledged, so the runner stops sending it, but it changes nothing.
  await expect(report(old.jobId)).resolves.toEqual({ acked: true })
  expect(await stateOf(id)).toMatchObject({
    status: "running",
    claimedBy: newer,
    results: [],
  })
})

it("takes a result that arrives before its runner's answer", async () => {
  const id = await submit()
  runner.accept.mockImplementationOnce(async ({ job_id }) => {
    await expect(report(job_id)).resolves.toEqual({ acked: true })
    return { status: "accepted" }
  })

  const job = await startAttempt()

  expect(await jobStatus(job)).toBe("succeeded")
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 1,
    results: [PASSED],
  })
})

it.each(["before", "after"])(
  "doesn't grade again when the runner's answer is lost, with the result %s that",
  async (when) => {
    const id = await submit()
    let asked = 0
    runner.accept.mockImplementation(async ({ job_id }) => {
      if (asked++ > 0) return { status: "duplicate" }
      if (when === "before") await report(job_id)
      throw new Error("fetch failed")
    })

    const job = await startAttempt()
    await report(job)

    expect(await jobStatus(job)).toBe("succeeded")
    expect(await stateOf(id)).toMatchObject({
      status: "finished",
      attempts: 1,
      claimedBy: job,
      results: [PASSED],
    })
  },
)

it("keeps a result that arrives although its runner never answers", async () => {
  const id = await submit()
  runner.accept.mockImplementation(async ({ job_id }) => {
    await report(job_id)
    throw new Error("timed out")
  })
  const { jobId, dispatched } = await startDispatch()
  await dispatched

  expect(await jobStatus(jobId)).toBe("succeeded")
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 1,
    results: [PASSED],
  })
})

it("takes the result of a job whose coordinator stopped while dispatching it", async () => {
  const id = await submit()
  runner.accept.mockImplementation(() => new Promise(() => {}))
  const { jobId } = await startDispatch()
  await vi.waitFor(() => expect(runner.accept).toHaveBeenCalledTimes(1))
  await goQuiet(jobId)
  runner.get.mockResolvedValue({ status: "running" })

  await watchdog.watchdogJobs()
  await report(jobId)

  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 1,
    results: [PASSED],
  })
})

it.each(["before", "after"] as const)(
  "keeps an accepted job when the database connection drops %s it is saved",
  async (when) => {
    const id = await submit()
    runner.accept.mockImplementationOnce(async () => {
      dropConnection = { when, at: ACCEPTED_VALUE }
      return { status: "accepted" }
    })

    const job = await startAttempt()

    expect(dropConnection).toBeNull()
    expect(await jobStatus(job)).toBe(
      when === "before" ? "dispatched" : "accepted",
    )
    await report(job)
    expect(await stateOf(id)).toMatchObject({
      status: "finished",
      attempts: 1,
      claimedBy: job,
      results: [PASSED],
    })
  },
)

it.each([
  { status: "failed", error: "container died" },
  { status: "failed", error: "full", reason: "at_capacity" },
] satisfies Outcome[])(
  "ignores a failure ($error) from a job that no longer holds the testcase",
  async (outcome) => {
    const id = await submit()
    const old = await startAttempt()
    await sql`
      update easyshell_submission_testcase_queue
      set status = 'finished', claimed_by = 'a-newer-job'
      where submission_id = ${id}`

    await report(old, outcome)

    expect(await stateOf(id)).toMatchObject({
      status: "finished",
      attempts: 1,
    })
  },
)

it("stores a result with broken Unicode in it", async () => {
  const id = await submit()

  await report(await startAttempt(), graded({ fs: { a: "x\ud800y" } }))

  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    results: [PASSED],
  })
})

it("ends a testcase whose result can never be stored, without calling it wrong", async () => {
  const id = await submit()
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    // Too large for the column.
    const outcome = graded({ exit_code: 3_000_000_000 })
    await expect(report(await startAttempt(), outcome)).resolves.toEqual({
      acked: true,
    })
  }

  expect(await stateOf(id)).toMatchObject({
    status: "failed",
    attempts: MAX_ATTEMPTS,
    results: [
      {
        success: false,
        stderr:
          "coordinator: max attempts exceeded (3): The result couldn't be saved. This doesn't mean your answer is wrong.",
      },
    ],
  })
})

it("doesn't give up on a result while the database is failing", async () => {
  const id = await submit()
  const job = await startAttempt()
  await sql.unsafe(`
    create function refuse() returns trigger language plpgsql as
      $$ begin raise exception using errcode = '53100', message = 'disk full'; end $$;
    create trigger refuse before insert on easyshell_submission_testcase
      for each row execute function refuse()`)
  try {
    await expect(report(job)).rejects.toThrow()
  } finally {
    await sql.unsafe(`drop function refuse() cascade`)
  }
  expect(await jobStatus(job)).toBe("accepted")

  await report(job)

  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 1,
    results: [PASSED],
  })
})

/** Runs `check` while a claim is halfway: what a coordinator killed then leaves. */
async function claimHalfway(check: () => Promise<void>) {
  await sql.unsafe(`
    create function wait() returns trigger language plpgsql as
      $$ begin perform pg_advisory_xact_lock(731); return new; end $$;
    create trigger wait before insert on easyshell_execution_job
      for each row execute function wait()`)
  const lock = await sql.reserve()
  try {
    await lock`select pg_advisory_lock(731)`
    const claim = poller.claimNextQueueItem()
    await vi.waitFor(async () => {
      const waiting = await sql`
        select 1 from pg_locks where locktype = 'advisory' and not granted`
      expect(waiting).toHaveLength(1)
    })
    await check()
    await lock`select pg_advisory_unlock(731)`
    return await claim
  } finally {
    await lock`select pg_advisory_unlock_all()`
    lock.release()
    await sql.unsafe(`drop function wait() cascade`)
  }
}

const WAITING = { status: "pending", attempts: 0, claimedBy: null, results: [] }

it("leaves a testcase waiting if the coordinator stops before its job exists", async () => {
  const id = await submit()

  const item = await claimHalfway(async () => {
    expect(await stateOf(id)).toEqual(WAITING)
    // Another coordinator skips it instead of claiming it too.
    await expect(poller.claimNextQueueItem()).resolves.toBeNull()
  })

  expect(await stateOf(id)).toMatchObject({
    status: "running",
    attempts: 1,
    claimedBy: item!.jobId,
  })
  expect(await jobStatus(item!.jobId)).toBe("dispatched")
})

it("survives losing the database connection while it claims a testcase", async () => {
  const id = await submit()
  dropConnection = { when: "before", at: JOB_INSERT }

  await expect(poller.claimNextQueueItem()).rejects.toThrow()

  expect(dropConnection).toBeNull()
  expect(await stateOf(id)).toEqual(WAITING)
  await report(await startAttempt())
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 1,
    results: [PASSED],
  })
})

it("requeues a claimed testcase if the coordinator never hears that its claim was saved", async () => {
  const id = await submit()
  dropConnection = { when: "after", at: COMMIT }

  await expect(poller.claimNextQueueItem()).rejects.toThrow()

  const { status, claimedBy } = await stateOf(id)
  expect(status).toBe("running")
  await goQuiet(claimedBy!)
  await watchdog.watchdogJobs()
  expect(await stateOf(id)).toEqual(WAITING)
})

it("doesn't use up attempts when the coordinator keeps stopping before a runner has the job", async () => {
  const id = await submit()
  for (let i = 0; i <= MAX_ATTEMPTS; i++) {
    const { jobId } = (await poller.claimNextQueueItem())!
    await goQuiet(jobId)
    if (i % 2) {
      // This time a runner was chosen, but the request never reached it.
      await sql`
        update easyshell_execution_job set runner_id = ${RUNNER_ID}
        where id = ${jobId}`
    }
    await watchdog.watchdogJobs()
    expect(await jobStatus(jobId)).toBe("lost")
    expect(await stateOf(id)).toEqual(WAITING)
  }

  await report(await startAttempt())
  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    attempts: 1,
    results: [PASSED],
  })
})

it("doesn't let a testcase that can't be claimed block the others", async () => {
  const broken = await submit()
  const id = await submit()
  await sql.unsafe(`
    create function refuse() returns trigger language plpgsql as
      $$ begin
        if new.submission_id = ${broken} then raise exception 'refused'; end if;
        return new;
      end $$;
    create trigger refuse before insert on easyshell_execution_job
      for each row execute function refuse()`)
  try {
    await expect(poller.claimNextQueueItem()).rejects.toThrow()
    expect((await poller.claimNextQueueItem())?.submissionId).toBe(id)
  } finally {
    await sql.unsafe(`drop function refuse() cascade`)
  }
  expect(await stateOf(broken)).toEqual(WAITING)
})

it("never claims a testcase twice when many claims run at once", async () => {
  for (let i = 0; i < 12; i++) await submit()

  const items = await Promise.all(
    Array.from({ length: 20 }, () => poller.claimNextQueueItem()),
  )

  const claimed = items.flatMap((item) => (item ? [item.submissionId] : []))
  expect(claimed.length).toBeGreaterThan(0)
  expect(new Set(claimed).size).toBe(claimed.length)
  const jobsPerTestcase = await sql<Array<{ jobs: number }>>`
    select count(*)::int as jobs from easyshell_execution_job
    group by submission_id`
  expect(jobsPerTestcase.map(({ jobs }) => jobs)).toEqual(claimed.map(() => 1))
})

/** A row as an older coordinator leaves it when it stops at the wrong moment. */
async function submitClaimed({
  claimedBy = "no-such-job" as string | null,
  secondsAgo = 60,
  attempts = 1,
} = {}) {
  const id = await submit()
  await sql`
    update easyshell_submission_testcase_queue
    set status = 'running', attempts = ${attempts}, claimed_by = ${claimedBy},
      claimed_at = now() - make_interval(secs => ${secondsAgo})
    where submission_id = ${id}`
  return id
}

it("recovers testcases that an older coordinator left without a job", async () => {
  const id = await submitClaimed()
  const noClaim = await submitClaimed({ claimedBy: null })
  const lastAttempt = await submitClaimed({ attempts: MAX_ATTEMPTS })

  await watchdog.requeueAbandonedRows()

  expect(await stateOf(id)).toEqual(WAITING)
  expect(await stateOf(noClaim)).toEqual(WAITING)
  expect(await stateOf(lastAttempt)).toEqual({
    ...WAITING,
    attempts: MAX_ATTEMPTS - 1,
  })
  for (let i = 0; i < 3; i++) await report(await startAttempt())
  expect(await stateOf(lastAttempt)).toMatchObject({
    status: "finished",
    results: [PASSED],
  })
})

it("recovers a testcase whose job failed without putting it back", async () => {
  const id = await submit()
  const { jobId } = (await poller.claimNextQueueItem())!
  await sql`
    update easyshell_submission_testcase_queue
    set claimed_at = now() - interval '1 minute' where submission_id = ${id}`
  await sql`
    update easyshell_execution_job set status = 'failed', finished_at = now()
    where id = ${jobId}`

  // An older coordinator may be about to put it back itself.
  await watchdog.requeueAbandonedRows()
  expect(await stateOf(id)).toMatchObject({ status: "running" })

  await sql`
    update easyshell_execution_job set finished_at = now() - interval '1 minute'
    where id = ${jobId}`
  await watchdog.requeueAbandonedRows()
  expect(await stateOf(id)).toEqual(WAITING)
})

it("leaves a testcase alone while an older coordinator may still create its job", async () => {
  const id = await submitClaimed({ secondsAgo: 20 })

  await watchdog.requeueAbandonedRows()

  expect(await stateOf(id)).toMatchObject({ status: "running", attempts: 1 })
})

it.each(["dispatched", "accepted", "running"])(
  "leaves a testcase alone while its job is %s, however long that takes",
  async (status) => {
    const id = await submit()
    const job = await startAttempt()
    await sql`
      update easyshell_execution_job set status = ${status} where id = ${job}`
    await sql`
      update easyshell_submission_testcase_queue
      set claimed_at = now() - interval '1 day' where submission_id = ${id}`

    await watchdog.requeueAbandonedRows()

    expect(await stateOf(id)).toMatchObject({
      status: "running",
      attempts: 1,
      claimedBy: job,
    })
  },
)

it("shows a stored result instead of grading an abandoned testcase again", async () => {
  const id = await submitClaimed()
  await sql`
    insert into easyshell_submission_testcase
      (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
    values (${id}, 1, 'ok', '', 0, now(), now(), true)`

  await watchdog.requeueAbandonedRows()

  expect(await stateOf(id)).toMatchObject({
    status: "finished",
    results: [PASSED],
  })
})
