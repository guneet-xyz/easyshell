import { execSync, spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql"

import {
  buildCoordinatorBundleWithProblems,
  findFreePort,
  killProcess,
  ROOT_DIR,
  spawnCoordinatorProcess,
  waitForHttpHealth,
} from "../test/helpers"

export const BROWSER_STATE_PATH = path.join(
  os.tmpdir(),
  "easyshell-e2e-browser-state.json",
)

const WEBSITE_DIR = path.join(ROOT_DIR, "apps/website")
const STANDALONE_APP_DIR = path.join(
  WEBSITE_DIR,
  ".next/standalone/apps/website",
)
const STANDALONE_SERVER_PATH = path.join(STANDALONE_APP_DIR, "server.mjs")

function ensureWebsiteBuilt(): void {
  const skipBuild =
    process.env.E2E_SKIP_WEBSITE_BUILD === "1" &&
    fs.existsSync(STANDALONE_SERVER_PATH)

  if (!skipBuild) {
    process.stdout.write(
      "e2e-browser: generating website problem/wiki cache...\n",
    )
    execSync("pnpm --filter @easyshell/problems run cache:website", {
      cwd: ROOT_DIR,
      stdio: "inherit",
    })

    process.stdout.write(
      "e2e-browser: building standalone Next.js website...\n",
    )
    execSync("pnpm --filter @easyshell/website build", {
      cwd: ROOT_DIR,
      stdio: "inherit",
    })
  }

  if (!fs.existsSync(STANDALONE_SERVER_PATH)) {
    throw new Error(
      `Standalone website server missing at ${STANDALONE_SERVER_PATH}`,
    )
  }

  // Mirror apps/website/Dockerfile asset placement so server.mjs serves
  // /_next/static/* and /public/* assets cleanly.
  const staticSrc = path.join(WEBSITE_DIR, ".next/static")
  const staticDest = path.join(STANDALONE_APP_DIR, ".next/static")
  fs.rmSync(staticDest, { recursive: true, force: true })
  fs.cpSync(staticSrc, staticDest, { recursive: true })

  const publicSrc = path.join(WEBSITE_DIR, "public")
  const publicDest = path.join(STANDALONE_APP_DIR, "public")
  if (fs.existsSync(publicSrc)) {
    fs.rmSync(publicDest, { recursive: true, force: true })
    fs.cpSync(publicSrc, publicDest, { recursive: true })
  }
}

function spawnWebsiteProcess(opts: {
  port: number
  databaseUrl: string
  coordinatorUrl: string
  websiteToken: string
  betterAuthSecret: string
}): ChildProcess {
  const websiteUrl = `http://127.0.0.1:${opts.port}`
  const stderrChunks: string[] = []
  const proc = spawn(process.execPath, [STANDALONE_SERVER_PATH], {
    cwd: STANDALONE_APP_DIR,
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(opts.port),
      DATABASE_URL: opts.databaseUrl,
      COORDINATOR_URL: opts.coordinatorUrl,
      WEBSITE_TOKEN: opts.websiteToken,
      BETTER_AUTH_SECRET: opts.betterAuthSecret,
      BETTER_AUTH_URL: websiteUrl,
      NEXT_PUBLIC_APP_URL: websiteUrl,
      ADMIN_EMAILS: "admin@easyshell.test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  })

  proc.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8")
    stderrChunks.push(text)
    if (stderrChunks.length > 50) stderrChunks.shift()
  })

  proc.on("exit", (code, signal) => {
    if (code !== 0 && code !== null && signal !== "SIGTERM") {
      process.stderr.write(
        `e2e-browser: website exited unexpectedly code=${String(code)} signal=${String(signal)}\n${stderrChunks.join("")}`,
      )
    }
  })

  return proc
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  let pgContainer: StartedPostgreSqlContainer | undefined
  let coordinatorProc: ChildProcess | undefined
  let websiteProc: ChildProcess | undefined
  let createdCoordinatorBundlePath: string | undefined

  const cleanup = async () => {
    await killProcess(websiteProc, "website")
    await killProcess(coordinatorProc, "coordinator")
    if (pgContainer) {
      try {
        await pgContainer.stop({ timeout: 10_000 })
      } catch (err) {
        process.stderr.write(
          `e2e-browser: failed to stop pg container: ${String(err)}\n`,
        )
      }
    }
    if (createdCoordinatorBundlePath) {
      try {
        fs.rmSync(createdCoordinatorBundlePath, { force: true })
      } catch {
        // Ignore bundle cleanup errors.
      }
    }
    try {
      fs.rmSync(BROWSER_STATE_PATH, { force: true })
    } catch {
      // Ignore state file removal error.
    }
  }

  try {
    // 1. Build Coordinator bundle (with problem cache) + standalone Next.js website.
    const coordinatorBuild = buildCoordinatorBundleWithProblems()
    if (coordinatorBuild.createdBundle) {
      createdCoordinatorBundlePath = coordinatorBuild.bundlePath
    }
    ensureWebsiteBuilt()

    // 2. Boot Postgres 18 + apply real Drizzle migrations.
    pgContainer = await new PostgreSqlContainer("postgres:18-alpine")
      .withDatabase("easyshell_e2e_browser")
      .withUsername("postgres")
      .withPassword("postgres")
      .start()
    const databaseUrl = pgContainer.getConnectionUri()

    execSync("pnpm exec drizzle-kit migrate", {
      cwd: ROOT_DIR,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "inherit",
    })

    // 3. Boot Coordinator on an ephemeral port and wait for health.ping.
    const coordinatorPort = await findFreePort("127.0.0.1")
    const websitePort = await findFreePort("127.0.0.1")
    const coordinatorUrl = `http://127.0.0.1:${coordinatorPort}`
    const websiteUrl = `http://127.0.0.1:${websitePort}`
    const websiteToken = `e2e-browser-token-${randomBytes(16).toString("hex")}`
    const coordinatorSecretKey = randomBytes(32).toString("hex")
    const betterAuthSecret = randomBytes(32).toString("hex")

    coordinatorProc = spawnCoordinatorProcess({
      bundlePath: coordinatorBuild.bundlePath,
      databaseUrl,
      port: coordinatorPort,
      websiteToken,
      coordinatorSecretKey,
    })
    await waitForHttpHealth(
      `${coordinatorUrl}/health.ping?input=${encodeURIComponent("{}")}`,
      "coordinator",
    )

    // 4. Boot real standalone Next.js website backed by Postgres + Coordinator.
    websiteProc = spawnWebsiteProcess({
      port: websitePort,
      databaseUrl,
      coordinatorUrl,
      websiteToken,
      betterAuthSecret,
    })
    await waitForHttpHealth(`${websiteUrl}/`, "website", 45_000)

    fs.writeFileSync(
      BROWSER_STATE_PATH,
      JSON.stringify({
        websiteUrl,
        coordinatorUrl,
        databaseUrl,
      }),
    )
    process.stdout.write(`e2e-browser: website ready at ${websiteUrl}\n`)

    return cleanup
  } catch (err) {
    await cleanup()
    throw err
  }
}
