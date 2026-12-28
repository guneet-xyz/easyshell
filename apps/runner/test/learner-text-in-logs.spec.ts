// Runs submissions whose output, files and file names contain a marker, makes
// their checks fail in different ways, and searches everything the runner logs
// for the marker. The real logger is used, as it also writes out nested errors.
// Docker is a shell script, and vm-agent a socket server: nothing here runs in a
// real container or microVM.

import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import path from "node:path"
import { PassThrough } from "node:stream"
import { createHTTPHandler } from "@trpc/server/adapters/standalone"
import Database from "better-sqlite3"
import pino from "pino"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { WebSocket } from "ws"

import { migrate } from "../src/db/migrations"
import {
  encodeFrame,
  encodeJsonFrame,
  FrameDecoder,
  FrameType,
  VmAgentClient,
} from "../src/runtime/firecracker/vm-agent-client"

const MARKER = "LEARNER-TEXT-51f0"

const { logged, holder, env } = vi.hoisted(() => ({
  logged: [] as string[],
  holder: { db: null as unknown },
  env: {
    COORDINATOR_URL: "http://localhost:4100",
    DOCKER_REGISTRY: undefined,
    FIRECRACKER_AGENT_DISK_PATH: "/nonexistent/agent.ext4",
    FIRECRACKER_BIN: "/nonexistent/firecracker",
    FIRECRACKER_BOOT_TIMEOUT_MS: 15_000,
    FIRECRACKER_CHROOT_BASE_DIR: "/nonexistent/jailer",
    FIRECRACKER_DEFAULT_MEM_MIB: 512,
    FIRECRACKER_DEFAULT_VCPUS: 2,
    FIRECRACKER_JAILER_BIN: "/nonexistent/jailer-bin",
    FIRECRACKER_JAILER_GID: 1000,
    FIRECRACKER_JAILER_UID: 1000,
    FIRECRACKER_K8S_BOOT_TIMEOUT_MS: 45_000,
    FIRECRACKER_K8S_ROOTFS_SIZE_MB: 4_096,
    FIRECRACKER_KERNEL_PATH: "/nonexistent/vmlinux",
    FIRECRACKER_MAX_EXTRA_DISKS: 4,
    FIRECRACKER_MAX_EXTRA_DISK_MB: 1_024,
    FIRECRACKER_MAX_ROOTFS_SIZE_MB: 8_192,
    FIRECRACKER_POOL_DIR: "/nonexistent/pool",
    FIRECRACKER_REFLINK_MODE: "auto",
    FIRECRACKER_ROOTFS_SIZE_MB: 2_048,
    FIRECRACKER_VSOCK_PORT: 10789,
    LOG_LEVEL: "trace",
    NODE_ENV: "test",
    RUNNER_ALLOW_BRIDGE_NETWORK: false,
    RUNNER_BACKENDS: "docker",
    RUNNER_DB_PATH: ":memory:",
    RUNNER_ID: "test-runner",
    RUNNER_LABELS: {},
    RUNNER_MAX_CPUS: 2,
    RUNNER_MAX_EXEC_TIMEOUT_MS: 30_000,
    RUNNER_MAX_MEMORY_MB: 1_024,
    RUNNER_MAX_SUBMISSION_TIMEOUT_MS: 120_000,
    RUNNER_RUNTIME_LABELS: [],
    RUNNER_TOKEN: "test-token",
    SESSION_MAX_CONCURRENCY: 64,
    SUBMISSION_MAX_CONCURRENCY: 4,
    WORKING_DIR: "",
  },
}))

vi.mock("../src/env", () => ({ env }))
vi.mock("@easyshell/logger", () => {
  const log = pino(
    { level: "trace" },
    { write: (line: string) => logged.push(line) },
  )
  return { createLogger: () => log }
})
vi.mock("../src/db/sqlite", () => ({ getDb: () => holder.db }))
vi.mock("../src/workers/push-retry", () => ({
  pushGradedResult: vi.fn().mockResolvedValue(undefined),
  resumeGivenUp: vi.fn(),
}))

const { createLogger } = await import("@easyshell/logger")
const { createJobsRouter } = await import("../src/routers/jobs")
const { createAppRouter } = await import("../src/router")
const { DockerBackend, FirecrackerBackend, RuntimeRegistry } =
  await import("../src/runtime")
const { setHostMemoryReader } = await import("../src/services/host-memory")
const { bridgePtyStreams } = await import("../src/services/pty-ws")
const { logTrpcError } = await import("../src/services/trpc-errors")

type Row = {
  status: string
  error_message: string | null
  stdout: string | null
  verify_result: string | null
}

let dir: string
let db: Database.Database
const realPath = process.env.PATH
const servers: net.Server[] = []

beforeEach(() => {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  dir = fs.mkdtempSync("/tmp/opencode/runner-log-")
  env.WORKING_DIR = dir
  db = new Database(":memory:")
  migrate(db)
  holder.db = db
  setHostMemoryReader(() => ({ memTotalMb: 32_768, memAvailableMb: 28_672 }))
  logged.length = 0
})

afterEach(async () => {
  process.env.PATH = realPath
  for (const server of servers.splice(0)) {
    await new Promise((resolve) => server.close(resolve))
  }
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

function lines(message: string): Record<string, unknown>[] {
  return logged
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line.msg === message)
}

function expectNoLearnerText(): void {
  expect(logged.length).toBeGreaterThan(0)
  expect(logged.filter((line) => line.includes(MARKER))).toEqual([])
}

async function runSubmission(
  registry: InstanceType<typeof RuntimeRegistry>,
  runtime: "alpine-shell" | "linux-container" | "linux-systemd" | "k8s-cluster",
): Promise<Row> {
  await createJobsRouter(registry)
    .createCaller({ actor: "coordinator" })
    .accept({
      job_id: "job-1",
      container_name: "cnt-1",
      mode: "submission",
      image: "easyshell-problems/some-problem-1",
      input: `echo ${MARKER}`,
      verify_script: "true",
      runtime,
      resource_limits: { memory_mb: 64, cpus: 0.1 },
    })
  return vi.waitFor(
    () => {
      const row = db
        .prepare(
          `SELECT status, error_message, stdout, verify_result
             FROM accepted_job WHERE job_id='job-1'`,
        )
        .get() as Row
      expect(["succeeded", "failed"]).toContain(row.status)
      return row
    },
    { timeout: 10_000, interval: 20 },
  )
}

const FAILED_CHECK = `echo 'cat: ${MARKER}: No such file or directory' >&2; echo '${MARKER}'; exit 1`

describe("Docker", () => {
  /** Puts a `docker` on the PATH that runs these snippets. */
  function fakeDocker(
    snippets: {
      prepare?: string
      verify?: string
      diff?: string
      cp?: string
      run?: string
    } = {},
  ): InstanceType<typeof RuntimeRegistry> {
    const bin = path.join(dir, "bin")
    fs.mkdirSync(bin)
    fs.writeFileSync(
      path.join(bin, "docker"),
      `#!/bin/sh
case "$*" in
  run*) ${snippets.run ?? "echo cid"} ;;
  exec*/input.sh) ${FAILED_CHECK} ;;
  exec*" -s") cat >/dev/null; ${snippets.verify ?? FAILED_CHECK} ;;
  exec*chown*) ${snippets.prepare ?? ":"} ;;
  exec*) : ;;
  diff*) ${snippets.diff ?? ":"} ;;
  cp*) ${snippets.cp ?? "tar -cf - -T /dev/null"} ;;
  inspect*OOMKilled*) echo false ;;
  inspect*Running*) echo true ;;
esac
`,
      { mode: 0o755 },
    )
    process.env.PATH = `${bin}:${realPath}`
    return new RuntimeRegistry([new DockerBackend({ workingDir: dir })])
  }

  for (const runtime of ["alpine-shell", "linux-container"] as const) {
    it(`${runtime}: a check that prints the learner's text and no result`, async () => {
      const row = await runSubmission(fakeDocker(), runtime)
      expect(row).toMatchObject({ status: "succeeded" })
      expect(row.stdout).toContain(MARKER)
      expectNoLearnerText()
      expect(lines("job.submission.succeeded")).toHaveLength(1)
    })
  }

  it("a filesystem check that fails on one of the learner's files", async () => {
    await runSubmission(
      fakeDocker({
        diff: `echo 'Error: lstat /merged/home/${MARKER}: input/output error' >&2; exit 1`,
      }),
      "linux-container",
    )
    expectNoLearnerText()
    expect(lines("docker.diff.failed")).toMatchObject([
      { container_name: "cnt-1", error_type: "Error", exit_code: 1 },
    ])
    expect(lines("verify-hardening.diff-failed")).toMatchObject([
      { container_name: "cnt-1", phase: "pre" },
    ])
  })

  it("a changed system folder, where the learner named the file", async () => {
    await runSubmission(
      fakeDocker({
        diff: `printf 'A /usr/bin/${MARKER}\\nA /usr/bin/${MARKER}-2\\nA /usr/local/lib/python3.12/${MARKER}\\n'`,
      }),
      "linux-container",
    )
    expectNoLearnerText()
    expect(lines("verify-hardening.tamper-detected")).toMatchObject([
      {
        tampered_areas: ["/usr/bin", "/usr/local/lib/python*"],
        tampered_count: 3,
      },
    ])
  })

  it("a failed copy of the learner's files", async () => {
    const row = await runSubmission(
      fakeDocker({
        cp: `echo 'Error: open /home/${MARKER}: permission denied' >&2; exit 1`,
      }),
      "linux-container",
    )
    expect(row.error_message).toContain(MARKER)
    expectNoLearnerText()
    expect(lines("job.submission.snapshot-failed")).toMatchObject([
      { job_id: "job-1", error_type: "docker_cp_failed", exit_code: 1 },
    ])
  })

  it("an unreadable copy of the learner's files", async () => {
    const row = await runSubmission(
      // A tar header with text where the file's size belongs.
      fakeDocker({
        cp: `printf '%-124s%-388s' home/a '${MARKER.slice(0, 11)}'`,
      }),
      "linux-container",
    )
    expect(row).toMatchObject({ status: "failed" })
    expect(lines("job.submission.snapshot-failed")).toMatchObject([
      { job_id: "job-1", error_type: "SnapshotTarError" },
    ])
    expect(logged.join("")).not.toContain(MARKER.slice(0, 11))
  })

  it("a failed preparation of the home folder", async () => {
    const row = await runSubmission(
      fakeDocker({ prepare: FAILED_CHECK }),
      "alpine-shell",
    )
    expect(row.error_message).toContain(MARKER)
    expectNoLearnerText()
    expect(lines("job.submission.error")).toMatchObject([
      { job_id: "job-1", error_type: "Error", exit_code: 1 },
    ])
  })
})

describe("Firecracker", () => {
  type Agent = Partial<
    Record<
      "health" | "verify" | "snapshot" | "exec" | "pty",
      (conn: net.Socket) => void
    >
  >

  const started = encodeJsonFrame(FrameType.RESP, { ok: true })

  function finish(
    conn: net.Socket,
    out: { stdout?: string; stderr?: string; code?: unknown },
  ): void {
    conn.write(started)
    if (out.stdout)
      conn.write(encodeFrame(FrameType.STDOUT, Buffer.from(out.stdout)))
    if (out.stderr)
      conn.write(encodeFrame(FrameType.STDERR, Buffer.from(out.stderr)))
    conn.write(encodeJsonFrame(FrameType.EXIT, { code: out.code ?? 0 }))
  }

  /** Runs microVM jobs against a vm-agent that answers this way. */
  async function fakeAgent(agent: Agent = {}) {
    const socketPath = path.join(dir, "agent.sock")
    const server = net.createServer((conn) => {
      conn.on("error", () => {})
      const decoder = new FrameDecoder()
      conn.on("data", (chunk) => {
        for (const frame of decoder.push(chunk)) {
          if (frame.type !== FrameType.REQ) continue
          const req = JSON.parse(frame.payload.toString()) as {
            op: keyof Agent
            args?: string[]
          }
          const isLearnerScript = req.args?.[0] === "/input.sh"
          const answer = agent[req.op]
          if (answer) answer(conn)
          else if (req.op !== "exec" && req.op !== "verify")
            conn.write(
              encodeJsonFrame(FrameType.RESP, { ok: true, snapshot: "{}" }),
            )
          else finish(conn, isLearnerScript ? { stdout: MARKER, code: 1 } : {})
        }
      })
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(socketPath, resolve))

    const vm = { id: "cnt-1", vsockPath: socketPath, vsockPort: 1 }
    const backend = new FirecrackerBackend({
      workingDir: dir,
      snapshotEnabled: false,
      imageCache: {
        getPreparedImageForRef: () => undefined,
        prepareImage: () =>
          Promise.resolve({ ext4Path: "/nonexistent/base.ext4" }),
      } as never,
      jailer: {
        launchVm: () => Promise.resolve(vm),
        getVmMetadata: () => vm,
        inspectVm: () => ({ exists: true, running: true }),
        isVmOomKilled: () => false,
        destroyVm: () => Promise.resolve(),
      } as never,
      createVmAgentClient: () =>
        new VmAgentClient({ kind: "unix", socketPath }),
    })
    return { backend, registry: new RuntimeRegistry([backend]) }
  }

  for (const runtime of ["linux-systemd", "k8s-cluster"] as const) {
    it(`${runtime}: a check that prints the learner's text and no result`, async () => {
      const { registry } = await fakeAgent({
        verify: (conn) =>
          finish(conn, { stdout: MARKER, stderr: MARKER, code: 1 }),
      })
      const row = await runSubmission(registry, runtime)
      expect(row).toMatchObject({ status: "succeeded", stdout: MARKER })
      expectNoLearnerText()
      expect(lines("firecracker.verify.invalid-json")).toMatchObject([
        {
          instance_name: "cnt-1",
          exit_code: 1,
          stdout_length: MARKER.length,
          stderr_length: MARKER.length,
        },
      ])
    })
  }

  it.each([
    [
      "an error that quotes the learner's text",
      encodeJsonFrame(FrameType.RESP, {
        ok: false,
        error: `spawn failed: ${MARKER}`,
        error_code: "spawn_failed",
      }),
      { error_type: "VmAgentRpcError", error_code: "spawn_failed" },
    ],
    [
      "an error code that is the learner's text",
      encodeJsonFrame(FrameType.RESP, {
        ok: false,
        error: "failed",
        error_code: MARKER,
      }),
      { error_type: "VmAgentRpcError", error_code: "unrecognized" },
    ],
    [
      "the learner's text instead of JSON",
      Buffer.concat([
        started,
        encodeFrame(FrameType.EXIT, Buffer.from(MARKER)),
      ]),
      { error_type: "VmAgentProtocolError", error_code: "invalid_json" },
    ],
    [
      "the learner's text as its exit code",
      Buffer.concat([
        started,
        encodeJsonFrame(FrameType.EXIT, { code: MARKER }),
      ]),
      { error_type: "VmAgentProtocolError", error_code: "invalid_exit" },
    ],
  ])("a check answered with %s", async (_, answer, expected) => {
    const { registry } = await fakeAgent({
      verify: (conn) => conn.write(answer),
    })
    const row = await runSubmission(registry, "k8s-cluster")
    expect(row.verify_result).toContain('"passed":false')
    expectNoLearnerText()
    expect(lines("firecracker.verify.rpc-failed")).toMatchObject([
      { instance_name: "cnt-1", ...expected },
    ])
  })

  it.each([
    ["isn't JSON", `${MARKER} {`, "SyntaxError"],
    ["has an entry that isn't text", `{"${MARKER}":1}`, "Error"],
  ])("a copy of the learner's files that %s", async (_, snapshot, type) => {
    const { registry } = await fakeAgent({
      snapshot: (conn) =>
        conn.write(encodeJsonFrame(FrameType.RESP, { ok: true, snapshot })),
    })
    const row = await runSubmission(registry, "k8s-cluster")
    expect(row.error_message).toContain(MARKER)
    expectNoLearnerText()
    const [line] = lines("job.submission.snapshot-failed")
    expect(line).toMatchObject({ job_id: "job-1", error_type: type })
    expect(String(line?.error_at)).toContain("parseSnapshotJson")
  })

  it("a terminal that can't be opened", async () => {
    const { backend } = await fakeAgent({
      pty: (conn) =>
        conn.write(
          encodeJsonFrame(FrameType.RESP, { ok: false, error: MARKER }),
        ),
    })
    expect(await backend.attachPty({ instanceName: "cnt-1" })).toBeNull()
    expectNoLearnerText()
    expect(lines("firecracker.attach-pty.failed")).toMatchObject([
      { instance_name: "cnt-1", error_type: "VmAgentRpcError" },
    ])
  })
})

it("a terminal connection that breaks on the learner's text", async () => {
  const ws = Object.assign(new PassThrough(), {
    readyState: 1,
    bufferedAmount: 0,
    send: vi.fn(),
    close: vi.fn(),
    terminate: vi.fn(),
    ping: vi.fn(),
  }) as unknown as WebSocket
  const stream = new PassThrough()
  bridgePtyStreams(ws, stream, "cnt-1")
  stream.destroy(new Error(`bad frame: ${MARKER}`))
  await vi.waitFor(() =>
    expect(lines("pty-ws.socket-error")).toMatchObject([
      { container_name: "cnt-1", error_type: "Error" },
    ]),
  )
  expectNoLearnerText()
})

describe("requests", () => {
  it("one that isn't valid JSON", async () => {
    const log = createLogger("runner")
    const server = http.createServer(
      createHTTPHandler({
        router: createAppRouter(new RuntimeRegistry([])),
        createContext: () => ({ actor: "coordinator" as const }),
        onError: (failure) => logTrpcError(log, failure),
      }),
    )
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, resolve))
    const { port } = server.address() as net.AddressInfo
    const res = await fetch(`http://127.0.0.1:${port}/jobs.accept`, {
      method: "POST",
      headers: { "content-type": "application/json", connection: "close" },
      body: `${MARKER} {"input":`,
    })
    expect(await res.text()).toContain(MARKER.slice(0, 5))
    expect(lines("tRPC error")).toMatchObject([
      { path: "jobs.accept", error_type: "TRPCError" },
    ])
    expect(logged.join("")).not.toContain(MARKER.slice(0, 5))
  })

  it("one that fails because of an error with nested causes", () => {
    const innermost = new Error(MARKER)
    const cause = Object.assign(new Error(MARKER, { cause: innermost }), {
      code: "ENOENT",
      stderr: MARKER,
    })
    const error = Object.assign(new Error(MARKER, { cause }), {
      name: "TRPCError",
      code: "INTERNAL_SERVER_ERROR",
    })
    logTrpcError(createLogger("runner"), {
      error: error as never,
      path: "jobs.accept",
    })
    expectNoLearnerText()
    expect(lines("tRPC error")).toMatchObject([
      {
        path: "jobs.accept",
        error_type: "TRPCError",
        error_code: "INTERNAL_SERVER_ERROR",
        cause: {
          error_code: "ENOENT",
          stderr_length: MARKER.length,
          cause: { error_type: "Error" },
        },
      },
    ])
  })
})
