#!/usr/bin/env node
// ==========================================
// Guardrailed Concurrency Stress-Test Harness for EasyShell Runners.
//
// Speaks directly to a runner's authenticated tRPC HTTP API
// (`health.ping`, `health.capacity`, `terminalSessions.{create,isRunning,exec,kill}`,
// `jobs.{accept,get,cancel}`) using only Node built-ins so it can run via
// `npx tsx scripts/stress-test-runner.ts` or directly under Node 24+ on a
// runner host without copying `node_modules`.
//
// Safety properties:
// - Reads runner credentials exclusively from files (`--runner-id-file`,
//   `--runner-token-file`) in memory and never prints or logs them.
// - Verifies zero active sessions/submissions before starting.
// - Runs a 2-second watchdog aborting and tearing down all synthetic sessions
//   immediately on host memory pressure, systemd cgroup memory pressure, XFS
//   pool usage, kernel OOM events, or runner restarts.
// - Guarantees teardown in `finally` + SIGINT/SIGTERM handlers and verifies
//   zero leaked Firecracker PIDs, chroots, instances, and Docker containers.
// ==========================================
import { execFile } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { parseArgs, promisify } from "node:util"

const execFileAsync = promisify(execFile)

// ─── Types ───────────────────────────────────────────────────────────────────

type StageId = "s0" | "s1" | "s2" | "s3" | "s4"
type RuntimeName =
  "alpine-shell" | "linux-container" | "linux-systemd" | "k8s-cluster"

interface CliConfig {
  runnerUrl: string
  runnerIdFile: string
  runnerTokenFile: string
  stages: StageId[]
  maxUnitMemGib: number
  minHostMemGib: number
  maxXfsPct: number
  systemdUnit: string
  vmPoolDir: string
  chrootDir: string
  k8sSteps: number[]
  systemdSteps: number[]
  maxK8sP95Ms: number
  s3K8sCount?: number
  s3TotalSessions: number
  s3Submissions: number
  s4Waves: number
  guardrailIntervalMs: number
  cleanupWaitSec: number
  dryRun: boolean
}

interface CapacitySnapshot {
  session_used: number
  session_max: number
  submission_used: number
  submission_max: number
}

interface PsiSample {
  someAvg10: number
  fullAvg10: number
  someTotalUs: number
  fullTotalUs: number
}

interface SystemSample {
  ts: number
  hostMemAvailableGib: number
  hostMemTotalGib: number
  unitActiveState: string
  unitMainPid: number
  unitRestarts: number
  unitMemoryCurrentGib: number
  runnerNodeRssMib: number
  xfsUsedPct: number
  xfsUsedHuman: string
  xfsAvailHuman: string
  firecrackerPidCount: number
  firecrackerTotalRssMib: number
  oomEventCount: number
  cpuPsi: PsiSample
  memPsi: PsiSample
}

interface SessionSpec {
  containerName: string
  jobId: string
  problemSlug: string
  image: string
  runtime: RuntimeName
  memoryMb: number
  cpus: number
  execCommand: string
  waitForK8sReady: boolean
}

interface SessionTiming {
  containerName: string
  runtime: RuntimeName
  problemSlug: string
  ok: boolean
  error?: string
  createMs: number
  execMs?: number
  k8sReadyMs?: number
  isRunning?: boolean
  stdoutPreview?: string
}

interface LatencyStats {
  count: number
  minMs: number
  p50Ms: number
  p95Ms: number
  maxMs: number
}

interface StageWatchdogStats {
  samples: number
  peakUnitMemGib: number
  minHostMemAvailGib: number
  peakXfsPct: number
  lastXfsUsedHuman: string
  lastXfsAvailHuman: string
  peakFirecrackerPids: number
  peakFirecrackerRssMib: number
  peakCpuPsiSomeAvg10: number
  peakMemPsiSomeAvg10: number
  peakMemPsiFullAvg10: number
  deltaCpuPsiSomeMs: number
  deltaMemPsiSomeMs: number
  deltaMemPsiFullMs: number
  runnerRssStartMib: number
  runnerRssEndMib: number
  guardrailAborted: boolean
  abortReason?: string
}

interface LeakCheckResult {
  clean: boolean
  firecrackerPids: number
  instanceDirs: number
  chrootDirs: number
  stressDockerContainers: number
  capacitySessionUsed: number
  capacitySubmissionUsed: number
  waitedMs: number
}

class TrpcHttpError extends Error {
  readonly httpStatus: number
  readonly trpcCode?: string

  constructor(message: string, httpStatus: number, trpcCode?: string) {
    super(message)
    this.name = "TrpcHttpError"
    this.httpStatus = httpStatus
    this.trpcCode = trpcCode
  }
}

// ─── Problem Catalog Fixtures ────────────────────────────────────────────────

const PROBLEM_FIXTURES: Record<
  RuntimeName,
  {
    problemSlug: string
    image: string
    memoryMb: number
    cpus: number
    execCommand: string
    waitForK8sReady: boolean
  }
> = {
  "alpine-shell": {
    problemSlug: "say-hello",
    image: "easyshell-problems/say-hello-1",
    memoryMb: 64,
    cpus: 0.1,
    execCommand: 'echo "Hello, World!"',
    waitForK8sReady: false,
  },
  "linux-container": {
    problemSlug: "lfcs-cron-backup-schedule",
    image: "easyshell-problems/lfcs-cron-backup-schedule-1",
    memoryMb: 256,
    cpus: 0.5,
    execCommand: "uname -s && id -u",
    waitForK8sReady: false,
  },
  "linux-systemd": {
    problemSlug: "systemd-broken-service",
    image: "easyshell-problems/systemd-broken-service-1",
    memoryMb: 256,
    cpus: 1,
    execCommand: "ps -p 1 -o comm= && (systemctl is-system-running || true)",
    waitForK8sReady: false,
  },
  "k8s-cluster": {
    problemSlug: "ckad-init-sidecar-pod",
    image: "easyshell-problems/ckad-init-sidecar-pod-1",
    memoryMb: 768,
    cpus: 2,
    execCommand:
      "KUBECONFIG=/etc/rancher/k3s/k3s.yaml kubectl get nodes --no-headers",
    waitForK8sReady: true,
  },
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function nowIso(): string {
  return new Date().toISOString()
}

function logInfo(msg: string): void {
  console.log(`[${nowIso()}] ${msg}`)
}

function logWarn(msg: string): void {
  console.warn(`[${nowIso()}] WARN: ${msg}`)
}

function logError(msg: string): void {
  console.error(`[${nowIso()}] ERROR: ${msg}`)
}

function fmtGib(val: number): string {
  return `${val.toFixed(2)} GiB`
}

function fmtMib(val: number): string {
  return `${val.toFixed(1)} MiB`
}

function fmtMs(val: number): string {
  return `${Math.round(val)} ms`
}

function computeStats(values: number[]): LatencyStats {
  if (values.length === 0) {
    return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 }
  }
  const sorted = [...values].sort((a, b) => a - b)
  const percentile = (p: number): number => {
    const idx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
    )
    return sorted[idx] ?? 0
  }
  return {
    count: sorted.length,
    minMs: sorted[0] ?? 0,
    p50Ms: percentile(50),
    p95Ms: percentile(95),
    maxMs: sorted[sorted.length - 1] ?? 0,
  }
}

function randomId(prefix: string): string {
  const hex = crypto.randomBytes(4).toString("hex")
  return `easyshell-stress-${prefix}-${hex}`.toLowerCase()
}

function parseIntList(raw: string, flagName: string): number[] {
  const values = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number.parseInt(s, 10))
  if (
    values.length === 0 ||
    values.some((n) => !Number.isInteger(n) || n < 1)
  ) {
    throw new Error(
      `${flagName} must be a comma-separated list of positive ints`,
    )
  }
  return values
}

function parsePositiveNumber(raw: string, flagName: string): number {
  const val = Number(raw)
  if (!Number.isFinite(val) || val <= 0) {
    throw new Error(`${flagName} must be a positive number, got "${raw}"`)
  }
  return val
}

function parseStages(raw: string): StageId[] {
  const valid = new Set<StageId>(["s0", "s1", "s2", "s3", "s4"])
  const items = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (items.length === 0) {
    throw new Error("--stages must contain at least one stage (s0..s4)")
  }
  const out: StageId[] = []
  for (const item of items) {
    if (!valid.has(item as StageId)) {
      throw new Error(
        `Invalid stage "${item}" in --stages; expected s0,s1,s2,s3,s4`,
      )
    }
    out.push(item as StageId)
  }
  return out
}

function printUsage(): void {
  console.log(`Usage: scripts/stress-test-runner.ts [options]

Options:
  --runner-url <url>            Runner base URL (default: http://127.0.0.1:4200)
  --runner-id-file <path>       Path to file containing runner ID (read in-memory)
  --runner-token-file <path>    Path to file containing runner token (read in-memory)
  --stages <csv>                Stages to run: s0,s1,s2,s3,s4 (default: s0,s1,s2,s3,s4)
  --max-unit-mem-gib <num>      Abort if systemd MemoryCurrent exceeds GiB (default: 9.5)
  --min-host-mem-gib <num>      Abort if host MemAvailable falls below GiB (default: 6)
  --max-xfs-pct <num>           Abort if vm-pool XFS usage exceeds % (default: 75)
  --systemd-unit <name>         Runner systemd unit (default: easyshell-kvm-runner.service)
  --vm-pool-dir <path>          Firecracker XFS pool mount (default: /srv/easyshell/vm-pool)
  --chroot-dir <path>           Firecracker chroot base (default: /srv/easyshell/vm-pool/chroot/firecracker)
  --systemd-steps <csv>         S1 concurrency ramp (default: 4,8,12)
  --k8s-steps <csv>             S2 concurrency ramp (default: 2,4,6,8)
  --max-k8s-p95-ms <num>        Stop S2 ramp when p95 k8s Ready >= ms (default: 45000)
  --s3-k8s-count <num>          Override k8s-cluster count in S3 (default: S2 safe max)
  --s3-total-sessions <num>     Total concurrent sessions in S3 (default: 12)
  --s3-submissions <num>        Concurrent alpine-shell submissions in S3 (default: 4)
  --s4-waves <num>              Churn soak waves in S4 (default: 3)
  --guardrail-interval-ms <num> Watchdog polling interval ms (default: 2000)
  --cleanup-wait-s <num>        Max seconds to wait for cleanup drain (default: 40)
  --dry-run                     Validate flags & pre-flight without spawning workloads
  --help                        Show this help message
`)
}

function parseCliArgs(argv: string[]): CliConfig {
  const { values } = parseArgs({
    args: argv,
    options: {
      "runner-url": { type: "string", default: "http://127.0.0.1:4200" },
      "runner-id-file": { type: "string", default: "" },
      "runner-token-file": { type: "string", default: "" },
      stages: { type: "string", default: "s0,s1,s2,s3,s4" },
      "max-unit-mem-gib": { type: "string", default: "9.5" },
      "min-host-mem-gib": { type: "string", default: "6" },
      "max-xfs-pct": { type: "string", default: "75" },
      "systemd-unit": {
        type: "string",
        default: "easyshell-kvm-runner.service",
      },
      "vm-pool-dir": { type: "string", default: "/srv/easyshell/vm-pool" },
      "chroot-dir": {
        type: "string",
        default: "/srv/easyshell/vm-pool/chroot/firecracker",
      },
      "systemd-steps": { type: "string", default: "4,8,12" },
      "k8s-steps": { type: "string", default: "2,4,6,8" },
      "max-k8s-p95-ms": { type: "string", default: "45000" },
      "s3-k8s-count": { type: "string" },
      "s3-total-sessions": { type: "string", default: "12" },
      "s3-submissions": { type: "string", default: "4" },
      "s4-waves": { type: "string", default: "3" },
      "guardrail-interval-ms": { type: "string", default: "2000" },
      "cleanup-wait-s": { type: "string", default: "40" },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    strict: true,
  })

  if (values.help) {
    printUsage()
    process.exit(0)
  }

  const runnerUrl = values["runner-url"].replace(/\/+$/, "")
  // Validate URL syntax early.
  new URL(runnerUrl)

  const s3K8sCount =
    values["s3-k8s-count"] !== undefined
      ? Math.floor(
          parsePositiveNumber(values["s3-k8s-count"], "--s3-k8s-count"),
        )
      : undefined

  return {
    runnerUrl,
    runnerIdFile: values["runner-id-file"],
    runnerTokenFile: values["runner-token-file"],
    stages: parseStages(values.stages),
    maxUnitMemGib: parsePositiveNumber(
      values["max-unit-mem-gib"],
      "--max-unit-mem-gib",
    ),
    minHostMemGib: parsePositiveNumber(
      values["min-host-mem-gib"],
      "--min-host-mem-gib",
    ),
    maxXfsPct: parsePositiveNumber(values["max-xfs-pct"], "--max-xfs-pct"),
    systemdUnit: values["systemd-unit"],
    vmPoolDir: values["vm-pool-dir"],
    chrootDir: values["chroot-dir"],
    systemdSteps: parseIntList(values["systemd-steps"], "--systemd-steps"),
    k8sSteps: parseIntList(values["k8s-steps"], "--k8s-steps"),
    maxK8sP95Ms: parsePositiveNumber(
      values["max-k8s-p95-ms"],
      "--max-k8s-p95-ms",
    ),
    ...(s3K8sCount !== undefined ? { s3K8sCount } : {}),
    s3TotalSessions: Math.floor(
      parsePositiveNumber(values["s3-total-sessions"], "--s3-total-sessions"),
    ),
    s3Submissions: Math.floor(
      parsePositiveNumber(values["s3-submissions"], "--s3-submissions"),
    ),
    s4Waves: Math.floor(parsePositiveNumber(values["s4-waves"], "--s4-waves")),
    guardrailIntervalMs: Math.floor(
      parsePositiveNumber(
        values["guardrail-interval-ms"],
        "--guardrail-interval-ms",
      ),
    ),
    cleanupWaitSec: Math.floor(
      parsePositiveNumber(values["cleanup-wait-s"], "--cleanup-wait-s"),
    ),
    dryRun: values["dry-run"],
  }
}

function readSecretFromFile(filePath: string, label: string): string {
  if (!filePath) {
    throw new Error(`Missing required ${label} file path`)
  }
  const value = fs.readFileSync(filePath, "utf8").trim()
  if (!value) {
    throw new Error(`${label} file is empty: ${filePath}`)
  }
  return value
}

// ─── Authenticated tRPC HTTP Client ──────────────────────────────────────────

class RunnerRpcClient {
  private readonly baseUrl: string
  private readonly runnerId: string
  private readonly runnerToken: string

  constructor(baseUrl: string, runnerId: string, runnerToken: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "")
    this.runnerId = runnerId
    this.runnerToken = runnerToken
  }

  private async call<TOutput>(
    method: "GET" | "POST",
    procedure: string,
    input: unknown,
    timeoutMs: number,
  ): Promise<TOutput> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.runnerToken}`,
      "x-coordinator-runner-id": this.runnerId,
    }
    let url = `${this.baseUrl}/${procedure}`
    let body: string | undefined
    if (method === "GET") {
      url += `?input=${encodeURIComponent(JSON.stringify(input))}`
    } else {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(input)
    }

    const response = await fetch(url, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(timeoutMs),
    })

    const text = await response.text()
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new TrpcHttpError(
        `Non-JSON response from ${procedure} (HTTP ${response.status}): ${text.slice(0, 200)}`,
        response.status,
      )
    }

    const obj = parsed as {
      result?: { data?: TOutput }
      error?: { message?: string; data?: { code?: string } }
    }

    if (!response.ok || obj.error) {
      const msg =
        obj.error?.message ?? `HTTP ${response.status} calling ${procedure}`
      const code = obj.error?.data?.code
      throw new TrpcHttpError(msg, response.status, code)
    }

    if (!obj.result || obj.result.data === undefined) {
      throw new TrpcHttpError(
        `Malformed tRPC result from ${procedure}`,
        response.status,
      )
    }

    return obj.result.data
  }

  async ping(): Promise<{ ok: true; version: string }> {
    return this.call("GET", "health.ping", {}, 5_000)
  }

  async capacity(): Promise<CapacitySnapshot> {
    return this.call("GET", "health.capacity", {}, 5_000)
  }

  async createSession(input: {
    container_name: string
    image: string
    job_id?: string
    runtime: RuntimeName
    resource_limits: {
      memory_mb: number
      cpus: number
      network_mode: "none"
    }
  }): Promise<{ ok: true }> {
    return this.call("POST", "terminalSessions.create", input, 130_000)
  }

  async isRunning(containerName: string): Promise<{ is_running: boolean }> {
    return this.call(
      "GET",
      "terminalSessions.isRunning",
      { container_name: containerName },
      10_000,
    )
  }

  async execSession(
    containerName: string,
    command: string,
    timeoutMs = 30_000,
  ): Promise<
    | { status: "success"; stdout: string; stderr: string }
    | { status: "error"; type: string; message: string }
  > {
    return this.call(
      "POST",
      "terminalSessions.exec",
      {
        container_name: containerName,
        command,
        timeout_ms: timeoutMs,
      },
      timeoutMs + 10_000,
    )
  }

  async killSession(containerName: string): Promise<{ ok: true }> {
    return this.call(
      "POST",
      "terminalSessions.kill",
      { container_name: containerName },
      20_000,
    )
  }

  async acceptJob(input: {
    job_id: string
    container_name: string
    mode: "submission"
    image: string
    input: string
    runtime: RuntimeName
    resource_limits: {
      memory_mb: number
      cpus: number
      network_mode: "none"
      timeout_ms: number
    }
  }): Promise<
    { status: "accepted" } | { status: "at_capacity" } | { status: "duplicate" }
  > {
    return this.call("POST", "jobs.accept", input, 10_000)
  }

  async getJob(jobId: string): Promise<{
    status: string
    stdout?: string
    stderr?: string
    exit_code?: number
    error?: string
  }> {
    return this.call("GET", "jobs.get", { job_id: jobId }, 10_000)
  }

  async cancelJob(jobId: string): Promise<{ ok: true; was_running: boolean }> {
    return this.call("POST", "jobs.cancel", { job_id: jobId }, 10_000)
  }
}

// ─── Host Telemetry & Guardrails ─────────────────────────────────────────────

function readProcMeminfo(): { totalGib: number; availGib: number } {
  const raw = fs.readFileSync("/proc/meminfo", "utf8")
  let totalKb = 0
  let availKb = 0
  for (const line of raw.split("\n")) {
    if (line.startsWith("MemTotal:")) {
      totalKb = Number.parseInt(line.replace(/\D+/g, ""), 10)
    } else if (line.startsWith("MemAvailable:")) {
      availKb = Number.parseInt(line.replace(/\D+/g, ""), 10)
    }
  }
  return {
    totalGib: totalKb / (1024 * 1024),
    availGib: availKb / (1024 * 1024),
  }
}

function readPsi(procPath: string): PsiSample {
  try {
    const raw = fs.readFileSync(procPath, "utf8")
    const result: PsiSample = {
      someAvg10: 0,
      fullAvg10: 0,
      someTotalUs: 0,
      fullTotalUs: 0,
    }
    for (const line of raw.split("\n")) {
      const avg10Match = /avg10=([\d.]+)/.exec(line)
      const totalMatch = /total=(\d+)/.exec(line)
      if (line.startsWith("some ")) {
        result.someAvg10 = avg10Match ? Number(avg10Match[1]) : 0
        result.someTotalUs = totalMatch ? Number(totalMatch[1]) : 0
      } else if (line.startsWith("full ")) {
        result.fullAvg10 = avg10Match ? Number(avg10Match[1]) : 0
        result.fullTotalUs = totalMatch ? Number(totalMatch[1]) : 0
      }
    }
    return result
  } catch {
    return { someAvg10: 0, fullAvg10: 0, someTotalUs: 0, fullTotalUs: 0 }
  }
}

function readPidRssMib(pid: number): number {
  if (!Number.isInteger(pid) || pid <= 0) return 0
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, "utf8")
    const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status)
    if (!match?.[1]) return 0
    return Number.parseInt(match[1], 10) / 1024
  } catch {
    return 0
  }
}

function readFirecrackerProcesses(): { count: number; totalRssMib: number } {
  let count = 0
  let totalRssKb = 0
  try {
    for (const entry of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue
      try {
        const comm = fs.readFileSync(`/proc/${entry}/comm`, "utf8").trim()
        if (comm !== "firecracker") continue
        count++
        const status = fs.readFileSync(`/proc/${entry}/status`, "utf8")
        const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status)
        if (match?.[1]) {
          totalRssKb += Number.parseInt(match[1], 10)
        }
      } catch {
        // Process exited between readdir and readFile.
      }
    }
  } catch {
    // Ignore /proc scan error on non-Linux.
  }
  return { count, totalRssMib: totalRssKb / 1024 }
}

async function readSystemdUnitStats(unit: string): Promise<{
  activeState: string
  mainPid: number
  restarts: number
  memoryCurrentGib: number
}> {
  const { stdout } = await execFileAsync(
    "systemctl",
    [
      "show",
      unit,
      "-p",
      "ActiveState",
      "-p",
      "MainPID",
      "-p",
      "NRestarts",
      "-p",
      "MemoryCurrent",
    ],
    { timeout: 5_000 },
  )
  const map: Record<string, string> = {}
  for (const line of stdout.split("\n")) {
    const idx = line.indexOf("=")
    if (idx > 0) {
      map[line.slice(0, idx)] = line.slice(idx + 1).trim()
    }
  }
  const memBytes = Number(map.MemoryCurrent ?? "0")
  return {
    activeState: map.ActiveState ?? "unknown",
    mainPid: Number.parseInt(map.MainPID ?? "0", 10) || 0,
    restarts: Number.parseInt(map.NRestarts ?? "0", 10) || 0,
    memoryCurrentGib:
      Number.isFinite(memBytes) && memBytes > 0
        ? memBytes / (1024 * 1024 * 1024)
        : 0,
  }
}

async function readXfsUsage(poolDir: string): Promise<{
  usedPct: number
  usedHuman: string
  availHuman: string
}> {
  const [{ stdout: posixOut }, { stdout: humanOut }] = await Promise.all([
    execFileAsync("df", ["-P", poolDir], { timeout: 5_000 }),
    execFileAsync("df", ["-h", poolDir], { timeout: 5_000 }),
  ])
  const posixLines = posixOut.trim().split("\n")
  const posixCols = (posixLines[posixLines.length - 1] ?? "")
    .trim()
    .split(/\s+/)
  const pctStr = (posixCols[4] ?? "0%").replace("%", "")
  const usedPct = Number.parseInt(pctStr, 10) || 0

  const humanLines = humanOut.trim().split("\n")
  const humanCols = (humanLines[humanLines.length - 1] ?? "")
    .trim()
    .split(/\s+/)
  return {
    usedPct,
    usedHuman: humanCols[2] ?? "?",
    availHuman: humanCols[3] ?? "?",
  }
}

async function readKernelOomCount(): Promise<number> {
  try {
    const { stdout } = await execFileAsync("dmesg", [], {
      timeout: 5_000,
      maxBuffer: 16 * 1024 * 1024,
    })
    let count = 0
    for (const line of stdout.split("\n")) {
      if (/(out of memory|oom-killer|killed process)/i.test(line)) {
        count++
      }
    }
    return count
  } catch {
    return 0
  }
}

async function countStressDockerContainers(): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      "docker",
      [
        "ps",
        "-a",
        "--filter",
        "name=easyshell-stress-",
        "--format",
        "{{.Names}}",
      ],
      { timeout: 5_000 },
    )
    return stdout
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean).length
  } catch {
    return 0
  }
}

function countDirEntries(dirPath: string): number {
  try {
    if (!fs.existsSync(dirPath)) return 0
    return fs.readdirSync(dirPath).length
  } catch {
    return 0
  }
}

async function takeSystemSample(config: CliConfig): Promise<SystemSample> {
  const mem = readProcMeminfo()
  const [unit, xfs, oomCount] = await Promise.all([
    readSystemdUnitStats(config.systemdUnit),
    readXfsUsage(config.vmPoolDir),
    readKernelOomCount(),
  ])
  const fc = readFirecrackerProcesses()
  return {
    ts: Date.now(),
    hostMemAvailableGib: mem.availGib,
    hostMemTotalGib: mem.totalGib,
    unitActiveState: unit.activeState,
    unitMainPid: unit.mainPid,
    unitRestarts: unit.restarts,
    unitMemoryCurrentGib: unit.memoryCurrentGib,
    runnerNodeRssMib: readPidRssMib(unit.mainPid),
    xfsUsedPct: xfs.usedPct,
    xfsUsedHuman: xfs.usedHuman,
    xfsAvailHuman: xfs.availHuman,
    firecrackerPidCount: fc.count,
    firecrackerTotalRssMib: fc.totalRssMib,
    oomEventCount: oomCount,
    cpuPsi: readPsi("/proc/pressure/cpu"),
    memPsi: readPsi("/proc/pressure/memory"),
  }
}

class GuardrailWatchdog {
  private readonly config: CliConfig
  private readonly baseline: SystemSample
  private readonly onAbort: (reason: string) => void
  private timer: ReturnType<typeof setInterval> | null = null
  private inProgress = false
  private aborted = false
  private abortReason: string | undefined

  private samples = 0
  private startSample: SystemSample | null = null
  private lastSample: SystemSample | null = null
  private peakUnitMemGib = 0
  private minHostMemAvailGib = Number.POSITIVE_INFINITY
  private peakXfsPct = 0
  private peakFirecrackerPids = 0
  private peakFirecrackerRssMib = 0
  private peakCpuPsiSomeAvg10 = 0
  private peakMemPsiSomeAvg10 = 0
  private peakMemPsiFullAvg10 = 0

  constructor(
    config: CliConfig,
    baseline: SystemSample,
    onAbort: (reason: string) => void,
  ) {
    this.config = config
    this.baseline = baseline
    this.onAbort = onAbort
  }

  private record(sample: SystemSample): void {
    this.samples++
    if (!this.startSample) this.startSample = sample
    this.lastSample = sample
    this.peakUnitMemGib = Math.max(
      this.peakUnitMemGib,
      sample.unitMemoryCurrentGib,
    )
    this.minHostMemAvailGib = Math.min(
      this.minHostMemAvailGib,
      sample.hostMemAvailableGib,
    )
    this.peakXfsPct = Math.max(this.peakXfsPct, sample.xfsUsedPct)
    this.peakFirecrackerPids = Math.max(
      this.peakFirecrackerPids,
      sample.firecrackerPidCount,
    )
    this.peakFirecrackerRssMib = Math.max(
      this.peakFirecrackerRssMib,
      sample.firecrackerTotalRssMib,
    )
    this.peakCpuPsiSomeAvg10 = Math.max(
      this.peakCpuPsiSomeAvg10,
      sample.cpuPsi.someAvg10,
    )
    this.peakMemPsiSomeAvg10 = Math.max(
      this.peakMemPsiSomeAvg10,
      sample.memPsi.someAvg10,
    )
    this.peakMemPsiFullAvg10 = Math.max(
      this.peakMemPsiFullAvg10,
      sample.memPsi.fullAvg10,
    )

    if (this.aborted) return

    let reason: string | undefined
    if (sample.hostMemAvailableGib < this.config.minHostMemGib) {
      reason = `Host MemAvailable ${fmtGib(sample.hostMemAvailableGib)} < ${this.config.minHostMemGib} GiB`
    } else if (sample.unitMemoryCurrentGib > this.config.maxUnitMemGib) {
      reason = `${this.config.systemdUnit} MemoryCurrent ${fmtGib(sample.unitMemoryCurrentGib)} > ${this.config.maxUnitMemGib} GiB`
    } else if (sample.xfsUsedPct > this.config.maxXfsPct) {
      reason = `${this.config.vmPoolDir} XFS usage ${sample.xfsUsedPct}% > ${this.config.maxXfsPct}%`
    } else if (sample.oomEventCount > this.baseline.oomEventCount) {
      reason = `Kernel OOM event detected in dmesg (${this.baseline.oomEventCount} -> ${sample.oomEventCount})`
    } else if (sample.unitActiveState !== "active") {
      reason = `${this.config.systemdUnit} state became "${sample.unitActiveState}"`
    } else if (sample.unitRestarts > this.baseline.unitRestarts) {
      reason = `${this.config.systemdUnit} restarted (NRestarts ${this.baseline.unitRestarts} -> ${sample.unitRestarts})`
    } else if (sample.unitMainPid !== this.baseline.unitMainPid) {
      reason = `${this.config.systemdUnit} MainPID changed (${this.baseline.unitMainPid} -> ${sample.unitMainPid})`
    }

    if (reason) {
      this.aborted = true
      this.abortReason = reason
      logError(`GUARDRAIL TRIGGERED: ${reason}`)
      this.onAbort(reason)
    }
  }

  async sampleNow(): Promise<SystemSample> {
    const sample = await takeSystemSample(this.config)
    this.record(sample)
    return sample
  }

  async start(): Promise<void> {
    await this.sampleNow()
    this.timer = setInterval(() => {
      if (this.inProgress) return
      this.inProgress = true
      void this.sampleNow()
        .catch((err: unknown) => {
          logWarn(
            `Watchdog sample error: ${err instanceof Error ? err.message : String(err)}`,
          )
        })
        .finally(() => {
          this.inProgress = false
        })
    }, this.config.guardrailIntervalMs)
  }

  async stop(): Promise<StageWatchdogStats> {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    try {
      await this.sampleNow()
    } catch {
      // Ignore final sample failure.
    }
    const start = this.startSample ?? this.baseline
    const end = this.lastSample ?? start
    return {
      samples: this.samples,
      peakUnitMemGib: this.peakUnitMemGib,
      minHostMemAvailGib:
        this.minHostMemAvailGib === Number.POSITIVE_INFINITY
          ? end.hostMemAvailableGib
          : this.minHostMemAvailGib,
      peakXfsPct: this.peakXfsPct,
      lastXfsUsedHuman: end.xfsUsedHuman,
      lastXfsAvailHuman: end.xfsAvailHuman,
      peakFirecrackerPids: this.peakFirecrackerPids,
      peakFirecrackerRssMib: this.peakFirecrackerRssMib,
      peakCpuPsiSomeAvg10: this.peakCpuPsiSomeAvg10,
      peakMemPsiSomeAvg10: this.peakMemPsiSomeAvg10,
      peakMemPsiFullAvg10: this.peakMemPsiFullAvg10,
      deltaCpuPsiSomeMs:
        Math.max(0, end.cpuPsi.someTotalUs - start.cpuPsi.someTotalUs) / 1000,
      deltaMemPsiSomeMs:
        Math.max(0, end.memPsi.someTotalUs - start.memPsi.someTotalUs) / 1000,
      deltaMemPsiFullMs:
        Math.max(0, end.memPsi.fullTotalUs - start.memPsi.fullTotalUs) / 1000,
      runnerRssStartMib: start.runnerNodeRssMib,
      runnerRssEndMib: end.runnerNodeRssMib,
      guardrailAborted: this.aborted,
      ...(this.abortReason ? { abortReason: this.abortReason } : {}),
    }
  }

  isAborted(): boolean {
    return this.aborted
  }

  getAbortReason(): string | undefined {
    return this.abortReason
  }
}

// ─── Session Tracking & Cleanup ──────────────────────────────────────────────

class StressOrchestrator {
  private readonly config: CliConfig
  private readonly client: RunnerRpcClient
  private readonly activeSessions = new Set<string>()
  private readonly activeJobs = new Set<string>()
  private baseline!: SystemSample
  private globalAborted = false
  private globalAbortReason: string | undefined

  constructor(config: CliConfig, client: RunnerRpcClient) {
    this.config = config
    this.client = client
  }

  makeSpec(runtime: RuntimeName, tag: string): SessionSpec {
    const fixture = PROBLEM_FIXTURES[runtime]
    const containerName = randomId(tag)
    return {
      containerName,
      jobId: `stress-${containerName.slice(-16)}`,
      ...fixture,
      runtime,
    }
  }

  async preflight(): Promise<void> {
    logInfo(`Pre-flight against ${this.config.runnerUrl} ...`)
    const ping = await this.client.ping()
    if (!ping.ok) {
      throw new Error("Runner health.ping failed")
    }
    const cap = await this.client.capacity()
    logInfo(
      `Runner capacity: sessions=${cap.session_used}/${cap.session_max}, submissions=${cap.submission_used}/${cap.submission_max}`,
    )
    if (cap.session_used !== 0 || cap.submission_used !== 0) {
      throw new Error(
        `ABORTING PRE-FLIGHT: runner is NOT idle (session_used=${cap.session_used}, submission_used=${cap.submission_used})`,
      )
    }

    this.baseline = await takeSystemSample(this.config)
    const instancesDir = path.join(this.config.vmPoolDir, "instances")
    const instanceDirs = countDirEntries(instancesDir)
    const chrootDirs = countDirEntries(this.config.chrootDir)
    const stressContainers = await countStressDockerContainers()

    logInfo(
      `Host baseline: MemAvailable=${fmtGib(this.baseline.hostMemAvailableGib)}/${fmtGib(this.baseline.hostMemTotalGib)}, ` +
        `${this.config.systemdUnit}=${this.baseline.unitActiveState} (PID=${this.baseline.unitMainPid}, NRestarts=${this.baseline.unitRestarts}, ` +
        `MemoryCurrent=${fmtGib(this.baseline.unitMemoryCurrentGib)}, NodeRSS=${fmtMib(this.baseline.runnerNodeRssMib)}), ` +
        `XFS=${this.baseline.xfsUsedPct}% (${this.baseline.xfsUsedHuman} used / ${this.baseline.xfsAvailHuman} avail), ` +
        `FC_PIDs=${this.baseline.firecrackerPidCount}, instances=${instanceDirs}, chroots=${chrootDirs}, stressDocker=${stressContainers}`,
    )

    if (this.baseline.unitActiveState !== "active") {
      throw new Error(
        `${this.config.systemdUnit} is not active (${this.baseline.unitActiveState})`,
      )
    }
    if (this.baseline.hostMemAvailableGib < this.config.minHostMemGib) {
      throw new Error(
        `Host MemAvailable ${fmtGib(this.baseline.hostMemAvailableGib)} < guardrail ${this.config.minHostMemGib} GiB`,
      )
    }
    if (this.baseline.unitMemoryCurrentGib > this.config.maxUnitMemGib) {
      throw new Error(
        `Unit MemoryCurrent ${fmtGib(this.baseline.unitMemoryCurrentGib)} > guardrail ${this.config.maxUnitMemGib} GiB`,
      )
    }
    if (this.baseline.xfsUsedPct > this.config.maxXfsPct) {
      throw new Error(
        `XFS usage ${this.baseline.xfsUsedPct}% > guardrail ${this.config.maxXfsPct}%`,
      )
    }
    if (
      this.baseline.firecrackerPidCount > 0 ||
      instanceDirs > 0 ||
      chrootDirs > 0 ||
      stressContainers > 0
    ) {
      throw new Error(
        `Host is not clean before starting: FC_PIDs=${this.baseline.firecrackerPidCount}, instances=${instanceDirs}, chroots=${chrootDirs}, stressDocker=${stressContainers}`,
      )
    }
  }

  async killTrackedSessions(): Promise<void> {
    const sessions = [...this.activeSessions]
    if (sessions.length > 0) {
      logInfo(`Tearing down ${sessions.length} synthetic session(s)...`)
      await Promise.allSettled(
        sessions.map(async (name) => {
          try {
            await this.client.killSession(name)
          } catch (err: unknown) {
            logWarn(
              `killSession(${name}) error: ${err instanceof Error ? err.message : String(err)}`,
            )
          } finally {
            this.activeSessions.delete(name)
          }
        }),
      )
    }
    const jobs = [...this.activeJobs]
    if (jobs.length > 0) {
      await Promise.allSettled(
        jobs.map(async (jobId) => {
          try {
            await this.client.cancelJob(jobId)
          } catch {
            // Best-effort cancel.
          } finally {
            this.activeJobs.delete(jobId)
          }
        }),
      )
    }
  }

  async waitForCleanTeardown(): Promise<LeakCheckResult> {
    const start = Date.now()
    const deadline = start + this.config.cleanupWaitSec * 1000
    const instancesDir = path.join(this.config.vmPoolDir, "instances")

    let last: LeakCheckResult = {
      clean: false,
      firecrackerPids: -1,
      instanceDirs: -1,
      chrootDirs: -1,
      stressDockerContainers: -1,
      capacitySessionUsed: -1,
      capacitySubmissionUsed: -1,
      waitedMs: 0,
    }

    while (true) {
      const fc = readFirecrackerProcesses()
      const instanceDirs = countDirEntries(instancesDir)
      const chrootDirs = countDirEntries(this.config.chrootDir)
      const stressDocker = await countStressDockerContainers()
      const cap = await this.client.capacity()

      const clean =
        fc.count === 0 &&
        instanceDirs === 0 &&
        chrootDirs === 0 &&
        stressDocker === 0 &&
        cap.session_used === 0 &&
        cap.submission_used === 0

      last = {
        clean,
        firecrackerPids: fc.count,
        instanceDirs,
        chrootDirs,
        stressDockerContainers: stressDocker,
        capacitySessionUsed: cap.session_used,
        capacitySubmissionUsed: cap.submission_used,
        waitedMs: Date.now() - start,
      }

      if (clean || Date.now() >= deadline) {
        return last
      }
      await sleep(2_000)
    }
  }

  private async launchAndVerifySession(
    spec: SessionSpec,
    isAborted: () => boolean,
  ): Promise<SessionTiming> {
    this.activeSessions.add(spec.containerName)
    const t0 = Date.now()
    try {
      await this.client.createSession({
        container_name: spec.containerName,
        image: spec.image,
        job_id: spec.jobId,
        runtime: spec.runtime,
        resource_limits: {
          memory_mb: spec.memoryMb,
          cpus: spec.cpus,
          network_mode: "none",
        },
      })
      const createMs = Date.now() - t0

      if (isAborted()) {
        return {
          containerName: spec.containerName,
          runtime: spec.runtime,
          problemSlug: spec.problemSlug,
          ok: false,
          error: "aborted by guardrail",
          createMs,
        }
      }

      const running = await this.client.isRunning(spec.containerName)

      if (spec.waitForK8sReady) {
        const readyDeadline = t0 + 90_000
        let lastOutput = ""
        let lastExecMs = 0
        while (Date.now() < readyDeadline) {
          if (isAborted()) {
            return {
              containerName: spec.containerName,
              runtime: spec.runtime,
              problemSlug: spec.problemSlug,
              ok: false,
              error: "aborted by guardrail while waiting for k8s Ready",
              createMs,
              isRunning: running.is_running,
            }
          }
          const execStart = Date.now()
          const execRes = await this.client.execSession(
            spec.containerName,
            spec.execCommand,
            30_000,
          )
          lastExecMs = Date.now() - execStart
          if (execRes.status === "success") {
            lastOutput = execRes.stdout.trim()
            if (
              /\bReady\b/.test(lastOutput) &&
              !/\bNotReady\b/.test(lastOutput)
            ) {
              const k8sReadyMs = Date.now() - t0
              return {
                containerName: spec.containerName,
                runtime: spec.runtime,
                problemSlug: spec.problemSlug,
                ok: running.is_running,
                ...(running.is_running
                  ? {}
                  : { error: "isRunning returned false" }),
                createMs,
                execMs: lastExecMs,
                k8sReadyMs,
                isRunning: running.is_running,
                stdoutPreview: lastOutput.replace(/\s+/g, " ").slice(0, 120),
              }
            }
          } else {
            lastOutput = `${execRes.type}: ${execRes.message}`
          }
          await sleep(1_000)
        }
        return {
          containerName: spec.containerName,
          runtime: spec.runtime,
          problemSlug: spec.problemSlug,
          ok: false,
          error: `k8s node did not become Ready within 90s (last: ${lastOutput.slice(0, 120)})`,
          createMs,
          execMs: lastExecMs,
          isRunning: running.is_running,
        }
      }

      const execStart = Date.now()
      const execDeadline = execStart + 5_000
      let execRes = await this.client.execSession(
        spec.containerName,
        spec.execCommand,
        30_000,
      )
      // Docker containers return from `docker run -d` before `/entrypoint`
      // finishes binding `main.sock`; retry briefly on transient startup races.
      while (
        execRes.status === "error" &&
        execRes.type === "session_not_running" &&
        Date.now() < execDeadline &&
        !isAborted()
      ) {
        await sleep(150)
        execRes = await this.client.execSession(
          spec.containerName,
          spec.execCommand,
          30_000,
        )
      }
      const execMs = Date.now() - execStart

      if (execRes.status !== "success") {
        return {
          containerName: spec.containerName,
          runtime: spec.runtime,
          problemSlug: spec.problemSlug,
          ok: false,
          error: `exec failed: ${execRes.type} - ${execRes.message}`,
          createMs,
          execMs,
          isRunning: running.is_running,
        }
      }

      return {
        containerName: spec.containerName,
        runtime: spec.runtime,
        problemSlug: spec.problemSlug,
        ok: running.is_running,
        ...(running.is_running ? {} : { error: "isRunning returned false" }),
        createMs,
        execMs,
        isRunning: running.is_running,
        stdoutPreview: execRes.stdout.trim().replace(/\s+/g, " ").slice(0, 120),
      }
    } catch (err: unknown) {
      return {
        containerName: spec.containerName,
        runtime: spec.runtime,
        problemSlug: spec.problemSlug,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        createMs: Date.now() - t0,
      }
    }
  }

  private async withWatchdog<T>(
    label: string,
    fn: (watchdog: GuardrailWatchdog) => Promise<T>,
  ): Promise<{
    result: T
    stats: StageWatchdogStats
    leakCheck: LeakCheckResult
  }> {
    const watchdog = new GuardrailWatchdog(
      this.config,
      this.baseline,
      (reason) => {
        this.globalAborted = true
        this.globalAbortReason = reason
        void this.killTrackedSessions()
      },
    )

    await watchdog.start()
    try {
      const result = await fn(watchdog)
      const stats = await watchdog.stop()
      await this.killTrackedSessions()
      const leakCheck = await this.waitForCleanTeardown()
      if (!leakCheck.clean) {
        this.globalAborted = true
        this.globalAbortReason = `Leaked resources after ${label}: ${JSON.stringify(leakCheck)}`
        logError(this.globalAbortReason)
      }
      return { result, stats, leakCheck }
    } finally {
      await watchdog.stop().catch(() => {})
      await this.killTrackedSessions()
    }
  }

  // ─── Stage S0: Warm Baseline ──────────────────────────────────────────────

  async runS0(): Promise<void> {
    logInfo("========================================================")
    logInfo("STAGE S0 — Warm Baseline (1x each runtime)")
    logInfo("========================================================")

    const runtimes: RuntimeName[] = [
      "alpine-shell",
      "linux-container",
      "linux-systemd",
      "k8s-cluster",
    ]

    for (const runtime of runtimes) {
      if (this.globalAborted) return
      const runOnce = async (tagSuffix: string) =>
        this.withWatchdog(`S0-${runtime}-${tagSuffix}`, async (wd) => {
          const spec = this.makeSpec(runtime, `s0-${tagSuffix}`)
          const timing = await this.launchAndVerifySession(spec, () =>
            wd.isAborted(),
          )
          await wd.sampleNow()
          return timing
        })

      let run = await runOnce("1")
      // If a Docker runtime took > 3s on first create, it likely pulled the
      // image cold from registry; run a second warm measurement so S0 records
      // an honest warm baseline.
      if (
        (runtime === "alpine-shell" || runtime === "linux-container") &&
        run.result.ok &&
        run.result.createMs > 3_000 &&
        !this.globalAborted
      ) {
        logInfo(
          `S0 ${runtime}: initial cold pull took ${fmtMs(run.result.createMs)}; taking warm baseline pass...`,
        )
        run = await runOnce("warm")
      }

      const t = run.result
      const s = run.stats
      logInfo(
        `S0 [${runtime}] (${t.problemSlug}): ok=${t.ok}, create=${fmtMs(t.createMs)}, ` +
          `exec=${t.execMs !== undefined ? fmtMs(t.execMs) : "n/a"}` +
          (t.k8sReadyMs !== undefined
            ? `, k8sReady=${fmtMs(t.k8sReadyMs)}`
            : "") +
          `, peakUnitMem=${fmtGib(s.peakUnitMemGib)}, minHostAvail=${fmtGib(s.minHostMemAvailGib)}, ` +
          `peakFcRss=${fmtMib(s.peakFirecrackerRssMib)}, nodeRss=${fmtMib(s.runnerRssEndMib)}, ` +
          `XFS=${s.peakXfsPct}%, leaksClean=${run.leakCheck.clean} (drain ${fmtMs(run.leakCheck.waitedMs)})` +
          (t.stdoutPreview ? `, out="${t.stdoutPreview}"` : "") +
          (t.error ? `, err="${t.error}"` : ""),
      )
      if (!t.ok || !run.leakCheck.clean || s.guardrailAborted) {
        throw new Error(
          `Stage S0 failed for ${runtime}: ${t.error ?? s.abortReason ?? "leak"}`,
        )
      }
    }
  }

  // ─── Stage S1: linux-systemd Ramp ─────────────────────────────────────────

  async runS1(): Promise<void> {
    logInfo("========================================================")
    logInfo(
      `STAGE S1 — linux-systemd Ramp (${this.config.systemdSteps.join(" -> ")} simultaneous 256MiB/1vCPU VMs)`,
    )
    logInfo("========================================================")

    for (const count of this.config.systemdSteps) {
      if (this.globalAborted) return
      logInfo(`S1 step: launching ${count}x linux-systemd simultaneously...`)
      const {
        result: timings,
        stats,
        leakCheck,
      } = await this.withWatchdog(`S1-${count}`, async (wd) => {
        const specs = Array.from({ length: count }, (_, idx) =>
          this.makeSpec("linux-systemd", `s1-${count}-${idx + 1}`),
        )
        const results = await Promise.all(
          specs.map((spec) =>
            this.launchAndVerifySession(spec, () => wd.isAborted()),
          ),
        )
        await wd.sampleNow()
        return results
      })

      const passed = timings.filter((t) => t.ok)
      const failed = timings.filter((t) => !t.ok)
      const createStats = computeStats(passed.map((t) => t.createMs))
      const execStats = computeStats(
        passed.map((t) => t.execMs).filter((v): v is number => v !== undefined),
      )

      logInfo(
        `S1 [${count}x linux-systemd]: ${passed.length}/${count} OK, ` +
          `boot p50=${fmtMs(createStats.p50Ms)} p95=${fmtMs(createStats.p95Ms)} max=${fmtMs(createStats.maxMs)}, ` +
          `exec p50=${fmtMs(execStats.p50Ms)} p95=${fmtMs(execStats.p95Ms)}, ` +
          `peakUnitMem=${fmtGib(stats.peakUnitMemGib)}, minHostAvail=${fmtGib(stats.minHostMemAvailGib)}, ` +
          `peakFcRss=${fmtMib(stats.peakFirecrackerRssMib)}, ` +
          `XFS=${stats.peakXfsPct}% (${stats.lastXfsUsedHuman}/${stats.lastXfsAvailHuman}), ` +
          `PSI(cpu some10=${stats.peakCpuPsiSomeAvg10.toFixed(2)}%, mem some10=${stats.peakMemPsiSomeAvg10.toFixed(2)}%), ` +
          `leaksClean=${leakCheck.clean} (drain ${fmtMs(leakCheck.waitedMs)})`,
      )
      for (const f of failed) {
        logWarn(`  S1 failure [${f.containerName}]: ${f.error ?? "unknown"}`)
      }
      if (stats.guardrailAborted || !leakCheck.clean) {
        logWarn(`Stopping S1 ramp at ${count}x due to guardrail/leak.`)
        break
      }
    }
  }

  // ─── Stage S2: k8s-cluster Ramp (Critical!) ───────────────────────────────

  async runS2(): Promise<number> {
    logInfo("========================================================")
    logInfo(
      `STAGE S2 — k8s-cluster Ramp (${this.config.k8sSteps.join(" -> ")} simultaneous 768MiB/2vCPU k3s VMs)`,
    )
    logInfo("========================================================")

    let safeMax = 0

    for (const count of this.config.k8sSteps) {
      if (this.globalAborted) break
      logInfo(`S2 step: launching ${count}x k8s-cluster simultaneously...`)
      const {
        result: timings,
        stats,
        leakCheck,
      } = await this.withWatchdog(`S2-${count}`, async (wd) => {
        const specs = Array.from({ length: count }, (_, idx) =>
          this.makeSpec("k8s-cluster", `s2-${count}-${idx + 1}`),
        )
        const results = await Promise.all(
          specs.map((spec) =>
            this.launchAndVerifySession(spec, () => wd.isAborted()),
          ),
        )
        await wd.sampleNow()
        return results
      })

      const passed = timings.filter((t) => t.ok)
      const failed = timings.filter((t) => !t.ok)
      const createStats = computeStats(passed.map((t) => t.createMs))
      const readyStats = computeStats(
        passed
          .map((t) => t.k8sReadyMs)
          .filter((v): v is number => v !== undefined),
      )

      logInfo(
        `S2 [${count}x k8s-cluster]: ${passed.length}/${count} Ready, ` +
          `vmBoot p50=${fmtMs(createStats.p50Ms)} p95=${fmtMs(createStats.p95Ms)} max=${fmtMs(createStats.maxMs)}, ` +
          `kubectlReady p50=${fmtMs(readyStats.p50Ms)} p95=${fmtMs(readyStats.p95Ms)} max=${fmtMs(readyStats.maxMs)}, ` +
          `peakUnitMem=${fmtGib(stats.peakUnitMemGib)}, minHostAvail=${fmtGib(stats.minHostMemAvailGib)}, ` +
          `peakFcRss=${fmtMib(stats.peakFirecrackerRssMib)}, ` +
          `XFS=${stats.peakXfsPct}% (${stats.lastXfsUsedHuman}/${stats.lastXfsAvailHuman}), ` +
          `PSI(cpu some10=${stats.peakCpuPsiSomeAvg10.toFixed(2)}% +${Math.round(stats.deltaCpuPsiSomeMs)}ms, ` +
          `mem some10=${stats.peakMemPsiSomeAvg10.toFixed(2)}% full10=${stats.peakMemPsiFullAvg10.toFixed(2)}%), ` +
          `leaksClean=${leakCheck.clean} (drain ${fmtMs(leakCheck.waitedMs)})`,
      )
      for (const f of failed) {
        logWarn(`  S2 failure [${f.containerName}]: ${f.error ?? "unknown"}`)
      }

      const stepHealthy =
        passed.length === count &&
        !stats.guardrailAborted &&
        leakCheck.clean &&
        readyStats.p95Ms < this.config.maxK8sP95Ms

      if (stepHealthy) {
        safeMax = count
      } else {
        logWarn(
          `Stopping S2 ramp cleanly at ${count}x (passed=${passed.length}/${count}, ` +
            `readyP95=${fmtMs(readyStats.p95Ms)} vs limit ${fmtMs(this.config.maxK8sP95Ms)}, ` +
            `guardrailAborted=${stats.guardrailAborted}, leaksClean=${leakCheck.clean}). ` +
            `Empirical safe max k8s-cluster = ${safeMax}.`,
        )
        // If S2 hit a latency or guardrail boundary cleanly and leaked nothing,
        // clear globalAborted only if the teardown was clean & runner stayed healthy
        // so S3 can run at the empirically safe count!
        if (leakCheck.clean && stats.guardrailAborted) {
          const post = await takeSystemSample(this.config)
          if (
            post.unitActiveState === "active" &&
            post.unitRestarts === this.baseline.unitRestarts &&
            post.oomEventCount === this.baseline.oomEventCount &&
            post.hostMemAvailableGib >= this.config.minHostMemGib &&
            post.unitMemoryCurrentGib <= this.config.maxUnitMemGib
          ) {
            logInfo(
              "Post-S2 host & runner verified 100% healthy after guardrail abort; continuing to S3 with safe k8s count.",
            )
            this.globalAborted = false
            this.globalAbortReason = undefined
          }
        }
        break
      }
    }

    logInfo(`S2 empirical safe max concurrent k8s-cluster VMs: ${safeMax}`)
    return safeMax
  }

  // ─── Stage S3: Mixed Realistic Traffic + 13th Rejection + 4 Submissions ───

  async runS3(empiricalSafeK8s: number): Promise<void> {
    if (this.globalAborted) return
    const total = this.config.s3TotalSessions
    // Leave at least 4 slots for non-k8s runtimes so S3 tests realistic mixed traffic.
    const desiredK8s =
      this.config.s3K8sCount ??
      Math.max(1, Math.min(empiricalSafeK8s || 4, Math.max(1, total - 4)))
    const remaining = Math.max(0, total - desiredK8s)
    const systemdCount = Math.max(1, Math.ceil(remaining * 0.5))
    const leftover = Math.max(0, remaining - systemdCount)
    const containerCount = Math.max(1, Math.floor(leftover / 2))
    const alpineCount = Math.max(0, remaining - systemdCount - containerCount)

    logInfo("========================================================")
    logInfo(
      `STAGE S3 — Mixed Realistic Traffic (${total} sessions: ` +
        `${desiredK8s}x k8s-cluster + ${systemdCount}x linux-systemd + ` +
        `${containerCount}x linux-container + ${alpineCount}x alpine-shell) ` +
        `+ 13th rejection + ${this.config.s3Submissions} concurrent alpine-shell submissions`,
    )
    logInfo("========================================================")

    const { result, stats, leakCheck } = await this.withWatchdog(
      "S3-mixed",
      async (wd) => {
        const specs: SessionSpec[] = [
          ...Array.from({ length: desiredK8s }, (_, i) =>
            this.makeSpec("k8s-cluster", `s3-k8s-${i + 1}`),
          ),
          ...Array.from({ length: systemdCount }, (_, i) =>
            this.makeSpec("linux-systemd", `s3-sys-${i + 1}`),
          ),
          ...Array.from({ length: containerCount }, (_, i) =>
            this.makeSpec("linux-container", `s3-cnt-${i + 1}`),
          ),
          ...Array.from({ length: alpineCount }, (_, i) =>
            this.makeSpec("alpine-shell", `s3-alp-${i + 1}`),
          ),
        ]

        const timings = await Promise.all(
          specs.map((spec) =>
            this.launchAndVerifySession(spec, () => wd.isAborted()),
          ),
        )
        await wd.sampleNow()

        const capAtPeak = await this.client.capacity()

        // 13th session capacity rejection check.
        let rejectionHttpStatus: number | undefined
        let rejectionCode: string | undefined
        let rejectionMessage: string | undefined
        let rejectedCleanly = false
        const extraSpec = this.makeSpec("alpine-shell", "s3-overflow-13")
        try {
          await this.client.createSession({
            container_name: extraSpec.containerName,
            image: extraSpec.image,
            job_id: extraSpec.jobId,
            runtime: extraSpec.runtime,
            resource_limits: {
              memory_mb: extraSpec.memoryMb,
              cpus: extraSpec.cpus,
              network_mode: "none",
            },
          })
          // Should NOT succeed; track for cleanup if it did.
          this.activeSessions.add(extraSpec.containerName)
          rejectionMessage = "UNEXPECTED: 13th session succeeded!"
        } catch (err: unknown) {
          if (err instanceof TrpcHttpError) {
            rejectionHttpStatus = err.httpStatus
            rejectionCode = err.trpcCode
            rejectionMessage = err.message
            rejectedCleanly =
              err.httpStatus === 429 || err.trpcCode === "TOO_MANY_REQUESTS"
          } else {
            rejectionMessage = err instanceof Error ? err.message : String(err)
          }
        }

        // Run concurrent alpine-shell submissions while all 12 sessions remain active!
        const subStart = Date.now()
        const subResults = await Promise.all(
          Array.from({ length: this.config.s3Submissions }, async (_, idx) => {
            const jobId = randomId(`s3-sub-${idx + 1}`)
            const containerName = randomId(`s3-subc-${idx + 1}`)
            const tSub = Date.now()
            this.activeJobs.add(jobId)
            try {
              const accepted = await this.client.acceptJob({
                job_id: jobId,
                container_name: containerName,
                mode: "submission",
                image: PROBLEM_FIXTURES["alpine-shell"].image,
                input: 'echo "Hello, World!"',
                runtime: "alpine-shell",
                resource_limits: {
                  memory_mb: 64,
                  cpus: 0.1,
                  network_mode: "none",
                  timeout_ms: 30_000,
                },
              })
              if (accepted.status !== "accepted") {
                return {
                  jobId,
                  ok: false,
                  durationMs: Date.now() - tSub,
                  detail: `accept status=${accepted.status}`,
                }
              }
              const pollDeadline = Date.now() + 60_000
              while (Date.now() < pollDeadline) {
                const state = await this.client.getJob(jobId)
                if (state.status === "succeeded") {
                  const ok =
                    state.exit_code === 0 && state.stdout === "Hello, World!\n"
                  return {
                    jobId,
                    ok,
                    durationMs: Date.now() - tSub,
                    detail: `exit=${state.exit_code} stdout=${JSON.stringify(state.stdout)}`,
                  }
                }
                if (state.status === "failed" || state.status === "cancelled") {
                  return {
                    jobId,
                    ok: false,
                    durationMs: Date.now() - tSub,
                    detail: `${state.status}: ${state.error ?? ""}`,
                  }
                }
                await sleep(250)
              }
              return {
                jobId,
                ok: false,
                durationMs: Date.now() - tSub,
                detail: "submission poll timed out",
              }
            } finally {
              this.activeJobs.delete(jobId)
            }
          }),
        )
        const subWallMs = Date.now() - subStart
        await wd.sampleNow()

        return {
          timings,
          capAtPeak,
          rejectedCleanly,
          rejectionHttpStatus,
          rejectionCode,
          rejectionMessage,
          subResults,
          subWallMs,
        }
      },
    )

    const passedSessions = result.timings.filter((t) => t.ok)
    const passedSubs = result.subResults.filter((s) => s.ok)
    const k8sReadyStats = computeStats(
      passedSessions
        .filter(
          (t) => t.runtime === "k8s-cluster" && t.k8sReadyMs !== undefined,
        )
        .map((t) => t.k8sReadyMs!),
    )
    const bootStats = computeStats(passedSessions.map((t) => t.createMs))
    const subStats = computeStats(result.subResults.map((s) => s.durationMs))

    logInfo(
      `S3 [Mixed ${total} + 13th reject + ${this.config.s3Submissions} subs]: ` +
        `sessions=${passedSessions.length}/${total} OK (cap=${result.capAtPeak.session_used}/${result.capAtPeak.session_max}), ` +
        `boot p50=${fmtMs(bootStats.p50Ms)} p95=${fmtMs(bootStats.p95Ms)}, ` +
        `k8sReady p50=${fmtMs(k8sReadyStats.p50Ms)} p95=${fmtMs(k8sReadyStats.p95Ms)}, ` +
        `13thRejected=${result.rejectedCleanly} (HTTP ${result.rejectionHttpStatus ?? "?"} / ${result.rejectionCode ?? "?"}: "${result.rejectionMessage ?? ""}"), ` +
        `submissions=${passedSubs.length}/${this.config.s3Submissions} OK (p50=${fmtMs(subStats.p50Ms)}, max=${fmtMs(subStats.maxMs)}, wall=${fmtMs(result.subWallMs)}), ` +
        `peakUnitMem=${fmtGib(stats.peakUnitMemGib)}, minHostAvail=${fmtGib(stats.minHostMemAvailGib)}, ` +
        `peakFcRss=${fmtMib(stats.peakFirecrackerRssMib)}, ` +
        `PSI(cpu some10=${stats.peakCpuPsiSomeAvg10.toFixed(2)}%, mem some10=${stats.peakMemPsiSomeAvg10.toFixed(2)}%), ` +
        `XFS=${stats.peakXfsPct}% (${stats.lastXfsUsedHuman}/${stats.lastXfsAvailHuman}), ` +
        `leaksClean=${leakCheck.clean} (drain ${fmtMs(leakCheck.waitedMs)})`,
    )
    for (const f of result.timings.filter((t) => !t.ok)) {
      logWarn(
        `  S3 session failure [${f.containerName}]: ${f.error ?? "unknown"}`,
      )
    }
    for (const f of result.subResults.filter((s) => !s.ok)) {
      logWarn(`  S3 submission failure [${f.jobId}]: ${f.detail}`)
    }
  }

  // ─── Stage S4: Rapid Churn Soak ───────────────────────────────────────────

  async runS4(): Promise<void> {
    if (this.globalAborted) return
    logInfo("========================================================")
    logInfo(
      `STAGE S4 — Rapid Churn Soak (${this.config.s4Waves} waves x [4x linux-systemd + 2x k8s-cluster])`,
    )
    logInfo("========================================================")

    const rssSamples: number[] = []

    for (let wave = 1; wave <= this.config.s4Waves; wave++) {
      if (this.globalAborted) break
      const preSample = await takeSystemSample(this.config)
      if (wave === 1) rssSamples.push(preSample.runnerNodeRssMib)

      logInfo(
        `S4 wave ${wave}/${this.config.s4Waves}: launching 4x linux-systemd + 2x k8s-cluster...`,
      )
      const {
        result: timings,
        stats,
        leakCheck,
      } = await this.withWatchdog(`S4-wave-${wave}`, async (wd) => {
        const specs: SessionSpec[] = [
          ...Array.from({ length: 4 }, (_, i) =>
            this.makeSpec("linux-systemd", `s4-w${wave}-sys-${i + 1}`),
          ),
          ...Array.from({ length: 2 }, (_, i) =>
            this.makeSpec("k8s-cluster", `s4-w${wave}-k8s-${i + 1}`),
          ),
        ]
        const results = await Promise.all(
          specs.map((spec) =>
            this.launchAndVerifySession(spec, () => wd.isAborted()),
          ),
        )
        await wd.sampleNow()
        return results
      })

      const postSample = await takeSystemSample(this.config)
      rssSamples.push(postSample.runnerNodeRssMib)

      const passed = timings.filter((t) => t.ok)
      const sysBoot = computeStats(
        passed
          .filter((t) => t.runtime === "linux-systemd")
          .map((t) => t.createMs),
      )
      const k8sReady = computeStats(
        passed
          .filter(
            (t) => t.runtime === "k8s-cluster" && t.k8sReadyMs !== undefined,
          )
          .map((t) => t.k8sReadyMs!),
      )

      logInfo(
        `S4 [Wave ${wave}/${this.config.s4Waves}]: ${passed.length}/${timings.length} OK, ` +
          `systemdBoot p50=${fmtMs(sysBoot.p50Ms)} max=${fmtMs(sysBoot.maxMs)}, ` +
          `k8sReady p50=${fmtMs(k8sReady.p50Ms)} max=${fmtMs(k8sReady.maxMs)}, ` +
          `peakUnitMem=${fmtGib(stats.peakUnitMemGib)}, minHostAvail=${fmtGib(stats.minHostMemAvailGib)}, ` +
          `nodeRss=${fmtMib(preSample.runnerNodeRssMib)} -> ${fmtMib(postSample.runnerNodeRssMib)}, ` +
          `XFS=${postSample.xfsUsedPct}% (${postSample.xfsUsedHuman}/${postSample.xfsAvailHuman}), ` +
          `leaksClean=${leakCheck.clean} (drain ${fmtMs(leakCheck.waitedMs)})`,
      )
      for (const f of timings.filter((t) => !t.ok)) {
        logWarn(
          `  S4 wave ${wave} failure [${f.containerName}]: ${f.error ?? "unknown"}`,
        )
      }
    }

    logInfo(
      `S4 runner node VmRSS trajectory: ${rssSamples.map((r) => fmtMib(r)).join(" -> ")}`,
    )
  }

  async finalVerification(): Promise<void> {
    logInfo("========================================================")
    logInfo("FINAL POST-RUN SPOTLESSNESS VERIFICATION")
    logInfo("========================================================")
    const leak = await this.waitForCleanTeardown()
    const post = await takeSystemSample(this.config)
    logInfo(
      `Post-run host: ${this.config.systemdUnit}=${post.unitActiveState} ` +
        `(PID=${post.unitMainPid}, NRestarts=${post.unitRestarts} [baseline ${this.baseline.unitRestarts}], ` +
        `MemoryCurrent=${fmtGib(post.unitMemoryCurrentGib)}, NodeRSS=${fmtMib(post.runnerNodeRssMib)}), ` +
        `HostMemAvail=${fmtGib(post.hostMemAvailableGib)}, ` +
        `XFS=${post.xfsUsedPct}% (${post.xfsUsedHuman} used / ${post.xfsAvailHuman} avail), ` +
        `dmesgOOMs=${post.oomEventCount} [baseline ${this.baseline.oomEventCount}], ` +
        `leaksClean=${leak.clean} (FC=${leak.firecrackerPids}, instances=${leak.instanceDirs}, ` +
        `chroots=${leak.chrootDirs}, stressDocker=${leak.stressDockerContainers}, ` +
        `cap=${leak.capacitySessionUsed}/${leak.capacitySubmissionUsed})`,
    )
    if (
      !leak.clean ||
      post.unitActiveState !== "active" ||
      post.unitRestarts > this.baseline.unitRestarts ||
      post.oomEventCount > this.baseline.oomEventCount
    ) {
      throw new Error("Post-run spotlessness check failed!")
    }
  }

  async run(): Promise<void> {
    await this.preflight()

    if (this.config.dryRun) {
      logInfo(
        `DRY RUN complete. Planned stages: ${this.config.stages.join(", ")} ` +
          `(guardrails: unitMem<=${this.config.maxUnitMemGib} GiB, hostAvail>=${this.config.minHostMemGib} GiB, XFS<=${this.config.maxXfsPct}%).`,
      )
      return
    }

    let safeK8sMax = 0
    for (const stage of this.config.stages) {
      if (this.globalAborted) {
        logWarn(
          `Skipping remaining stage ${stage} due to prior abort: ${this.globalAbortReason ?? "unknown"}`,
        )
        break
      }
      switch (stage) {
        case "s0":
          await this.runS0()
          break
        case "s1":
          await this.runS1()
          break
        case "s2":
          safeK8sMax = await this.runS2()
          break
        case "s3":
          await this.runS3(safeK8sMax)
          break
        case "s4":
          await this.runS4()
          break
      }
    }

    await this.finalVerification()

    if (this.globalAborted) {
      throw new Error(
        `Stress test aborted by guardrail: ${this.globalAbortReason ?? "unknown"}`,
      )
    }
  }
}

// ─── Entrypoint ──────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const config = parseCliArgs(process.argv.slice(2))

  if (config.dryRun && (!config.runnerIdFile || !config.runnerTokenFile)) {
    logInfo(
      `DRY RUN (offline flag check): runnerUrl=${config.runnerUrl}, stages=${config.stages.join(",")}, ` +
        `guardrails=(unitMem<=${config.maxUnitMemGib} GiB, hostAvail>=${config.minHostMemGib} GiB, XFS<=${config.maxXfsPct}%).`,
    )
    return
  }

  const runnerId = readSecretFromFile(config.runnerIdFile, "runner-id")
  const runnerToken = readSecretFromFile(config.runnerTokenFile, "runner-token")
  const client = new RunnerRpcClient(config.runnerUrl, runnerId, runnerToken)
  const orchestrator = new StressOrchestrator(config, client)

  const handleSignal = (sig: string) => {
    logWarn(`Received ${sig}; tearing down all synthetic sessions...`)
    void orchestrator.killTrackedSessions().finally(() => process.exit(130))
  }
  process.on("SIGINT", () => handleSignal("SIGINT"))
  process.on("SIGTERM", () => handleSignal("SIGTERM"))

  try {
    await orchestrator.run()
  } finally {
    await orchestrator.killTrackedSessions()
  }
}

main().catch((err: unknown) => {
  logError(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
