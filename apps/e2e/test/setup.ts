// Full-stack E2E global setup — boots Postgres 18, Drizzle migrations,
// say-hello problem image, built Coordinator, and built Runner connected over
// real HTTP + WebSocket + Docker.

import { execSync, spawn, type ChildProcess } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql"
import postgres from "postgres"

import {
  buildCoordinatorBundleWithProblems,
  buildRunnerBundle,
  encryptRunnerSecretAesGcm,
  ensureProblemImageBuilt,
  ensureTrustedBusybox,
  findFreePort,
  forceRemoveDockerContainers,
  killProcess,
  ROOT_DIR,
  spawnCoordinatorProcess,
  waitForHttpHealth,
} from "./helpers"

export const BACKEND_STATE_PATH = path.join(
  os.tmpdir(),
  "easyshell-e2e-backend-state.json",
)

const PROBLEM_SLUG = "say-hello"
const PROBLEM_IMAGE = "easyshell-problems/say-hello-1"

let pgContainer: StartedPostgreSqlContainer | undefined
let coordinatorProcess: ChildProcess | undefined
let runnerProcess: ChildProcess | undefined
let workingDir: string | undefined
let databaseUrlForTeardown: string | undefined
let createdCoordinatorBundlePath: string | undefined
let createdRunnerBundlePath: string | undefined

async function seedRunnerAndUser(args: {
  databaseUrl: string
  runnerPublicUrl: string
  coordinatorSecretKey: string
}): Promise<{
  runnerId: string
  runnerToken: string
  userId: string
}> {
  const sql = postgres(args.databaseUrl, { max: 1 })
  const runnerId = randomBytes(16).toString("hex")
  const runnerToken = randomBytes(32).toString("hex")
  const secretHash = createHash("sha256").update(runnerToken).digest("hex")
  const { ciphertext, nonce } = encryptRunnerSecretAesGcm(
    runnerToken,
    args.coordinatorSecretKey,
  )
  const userId = `e2e-user-${randomBytes(8).toString("hex")}`

  try {
    await sql`
      INSERT INTO easyshell_user (
        id, name, username, email, email_verified, is_anonymous
      ) VALUES (
        ${userId}, ${"E2E Learner"}, ${userId}, ${`${userId}@easyshell.test`}, ${true}, ${false}
      )
    `
    await sql`
      INSERT INTO easyshell_runner (
        id, name, public_url, secret_hash, secret_ciphertext, secret_nonce
      ) VALUES (
        ${runnerId}, ${"e2e-runner"}, ${args.runnerPublicUrl},
        ${secretHash}, ${ciphertext}, ${nonce}
      )
    `
    await sql`
      INSERT INTO easyshell_runner_capability (runner_id, mode, concurrency)
      VALUES
        (${runnerId}, ${"submission"}, ${4}),
        (${runnerId}, ${"session"}, ${64})
    `
  } finally {
    await sql.end({ timeout: 5 })
  }

  process.stdout.write(`e2e: seeded runner_id=${runnerId} user_id=${userId}\n`)
  return { runnerId, runnerToken, userId }
}

async function waitForRunnerHeartbeat(
  databaseUrl: string,
  runnerId: string,
  timeoutMs = 30_000,
): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1 })
  const deadline = Date.now() + timeoutMs
  try {
    while (Date.now() < deadline) {
      const rows = await sql<
        { runner_id: string; submission_concurrency_max: number }[]
      >`
        SELECT runner_id, submission_concurrency_max
        FROM easyshell_runner_heartbeat
        WHERE runner_id = ${runnerId}
        LIMIT 1
      `
      if (rows[0] && rows[0].submission_concurrency_max > 0) {
        return
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error(
      `Runner ${runnerId} did not post an initial heartbeat within ${timeoutMs}ms`,
    )
  } finally {
    await sql.end({ timeout: 5 })
  }
}

function spawnRunnerProcess(opts: {
  bundlePath: string
  runnerId: string
  runnerToken: string
  runnerPort: number
  runnerPublicUrl: string
  coordinatorUrl: string
  workingDir: string
  trustedShellPath: string
  logPath: string
}): ChildProcess {
  const stderrChunks: string[] = []
  const proc = spawn(process.execPath, [opts.bundlePath], {
    env: {
      ...process.env,
      RUNNER_HOST: "127.0.0.1",
      RUNNER_ID: opts.runnerId,
      RUNNER_TOKEN: opts.runnerToken,
      RUNNER_NAME: "e2e-runner",
      RUNNER_PUBLIC_URL: opts.runnerPublicUrl,
      RUNNER_PORT: String(opts.runnerPort),
      COORDINATOR_URL: opts.coordinatorUrl,
      RUNNER_DB_PATH: path.join(opts.workingDir, "runner.db"),
      WORKING_DIR: opts.workingDir,
      TRUSTED_SHELL_PATH: opts.trustedShellPath,
      SUBMISSION_MAX_CONCURRENCY: "4",
      SESSION_MAX_CONCURRENCY: "64",
      LOG_LEVEL: "info",
      NODE_ENV: "production",
    },
    stdio: ["ignore", fs.openSync(opts.logPath, "a"), "pipe"],
  })
  proc.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8")
    stderrChunks.push(text)
    if (stderrChunks.length > 50) stderrChunks.shift()
  })
  proc.on("exit", (code, signal) => {
    if (code !== 0 && code !== null && signal !== "SIGTERM") {
      process.stderr.write(
        `e2e: runner exited unexpectedly code=${String(code)} signal=${String(signal)}\n${stderrChunks.join("")}`,
      )
    }
  })
  return proc
}

export async function setup(): Promise<void> {
  workingDir = fs.mkdtempSync(path.join(os.tmpdir(), "easyshell-e2e-"))
  fs.chmodSync(workingDir, 0o755)

  // 1. Ensure say-hello problem image & trusted static BusyBox exist.
  ensureProblemImageBuilt(PROBLEM_SLUG, PROBLEM_IMAGE)
  const trustedShellPath = ensureTrustedBusybox(workingDir)

  // 2. Build standalone Coordinator (with real problem cache) & Runner bundles.
  const coordinatorBuild = buildCoordinatorBundleWithProblems()
  if (coordinatorBuild.createdBundle) {
    createdCoordinatorBundlePath = coordinatorBuild.bundlePath
  }
  const runnerBuild = buildRunnerBundle()
  if (runnerBuild.createdBundle) {
    createdRunnerBundlePath = runnerBuild.bundlePath
  }

  // 3. Pick ephemeral ports so concurrent or local stacks never collide.
  const coordinatorPort = await findFreePort("127.0.0.1")
  const runnerPort = await findFreePort("127.0.0.1")
  const coordinatorUrl = `http://127.0.0.1:${coordinatorPort}`
  const runnerPublicUrl = `http://127.0.0.1:${runnerPort}`
  const websiteToken = `e2e-website-${randomBytes(16).toString("hex")}`
  const coordinatorSecretKey = randomBytes(32).toString("hex")
  const coordinatorLogPath = path.join(workingDir, "coordinator.log")
  const runnerLogPath = path.join(workingDir, "runner.log")

  // 4. Boot Postgres 18 (matching production) + run real Drizzle migrations.
  pgContainer = await new PostgreSqlContainer("postgres:18-alpine")
    .withDatabase("easyshell_e2e")
    .withUsername("postgres")
    .withPassword("postgres")
    .start()
  const databaseUrl = pgContainer.getConnectionUri()
  databaseUrlForTeardown = databaseUrl

  execSync("pnpm exec drizzle-kit migrate", {
    cwd: ROOT_DIR,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
  })

  // 5. Seed test user & runner credentials (AES-256-GCM encrypted).
  const { runnerId, runnerToken, userId } = await seedRunnerAndUser({
    databaseUrl,
    runnerPublicUrl,
    coordinatorSecretKey,
  })

  // 6. Boot Coordinator and wait for health.ping.
  coordinatorProcess = spawnCoordinatorProcess({
    bundlePath: coordinatorBuild.bundlePath,
    databaseUrl,
    port: coordinatorPort,
    websiteToken,
    coordinatorSecretKey,
    logLevel: "info",
    logPath: coordinatorLogPath,
  })
  await waitForHttpHealth(
    `${coordinatorUrl}/health.ping?input=${encodeURIComponent("{}")}`,
    "coordinator",
  )

  // 7. Boot Runner against real Docker + trusted BusyBox and wait for health + live heartbeat.
  runnerProcess = spawnRunnerProcess({
    bundlePath: runnerBuild.bundlePath,
    runnerId,
    runnerToken,
    runnerPort,
    runnerPublicUrl,
    coordinatorUrl,
    workingDir,
    trustedShellPath,
    logPath: runnerLogPath,
  })
  await waitForHttpHealth(
    `${runnerPublicUrl}/health.ping?input=${encodeURIComponent("{}")}`,
    "runner",
  )
  await waitForRunnerHeartbeat(databaseUrl, runnerId)

  // 8. Persist shared state for test worker.
  fs.writeFileSync(
    BACKEND_STATE_PATH,
    JSON.stringify({
      coordinatorUrl,
      runnerPublicUrl,
      coordinatorToken: websiteToken,
      databaseUrl,
      runnerId,
      userId,
      problemImage: PROBLEM_IMAGE,
      workingDir,
      trustedShellPath,
      coordinatorLogPath,
      runnerLogPath,
    }),
  )
}

export async function teardown(): Promise<void> {
  // Best-effort cleanup of any containers created during this E2E run.
  if (databaseUrlForTeardown) {
    const sql = postgres(databaseUrlForTeardown, { max: 1 })
    try {
      const jobs = await sql<{ container_name: string }[]>`
        SELECT container_name FROM easyshell_execution_job
      `
      forceRemoveDockerContainers(jobs.map((j) => j.container_name))
    } catch {
      // Ignore if Postgres is already unavailable.
    } finally {
      await sql.end({ timeout: 3 }).catch(() => undefined)
    }
  }

  await killProcess(runnerProcess, "runner")
  await killProcess(coordinatorProcess, "coordinator")

  if (pgContainer) {
    try {
      await pgContainer.stop({ timeout: 10_000 })
    } catch (err) {
      process.stderr.write(`failed to stop pg container: ${String(err)}\n`)
    }
  }

  if (workingDir) {
    try {
      fs.rmSync(workingDir, { recursive: true, force: true })
    } catch {
      // Ignore temp dir removal errors.
    }
  }

  if (createdCoordinatorBundlePath) {
    try {
      fs.rmSync(createdCoordinatorBundlePath, { force: true })
    } catch {
      // Ignore bundle cleanup errors.
    }
  }

  if (createdRunnerBundlePath) {
    try {
      fs.rmSync(createdRunnerBundlePath, { force: true })
    } catch {
      // Ignore bundle cleanup errors.
    }
  }

  try {
    fs.rmSync(BACKEND_STATE_PATH, { force: true })
  } catch {
    // Ignore state file removal errors.
  }
}
