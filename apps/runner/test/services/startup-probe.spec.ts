import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ─────────────────────
const { envState, loggerMock, dockerPingMock } = vi.hoisted(() => ({
  envState: {
    RUNNER_ID: "test-runner-id",
    RUNNER_TOKEN: "test-runner-token",
    RUNNER_NAME: "test-runner",
    RUNNER_PUBLIC_URL: "http://test-runner:4200",
    COORDINATOR_URL: "http://coordinator:4100",
    RUNNER_DB_PATH: ":memory:",
    WORKING_DIR: "/tmp/easyshell-test",
    SUBMISSION_MAX_CONCURRENCY: 4,
    SESSION_MAX_CONCURRENCY: 64,
    STARTUP_PROBE_TIMEOUT_MS: 15_000,
    SKIP_STARTUP_PROBES: false,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  loggerMock: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  },
  dockerPingMock: vi.fn(),
}))

vi.mock("../../src/env", () => ({ env: envState }))
vi.mock("@easyshell/logger", () => ({
  createLogger: () => loggerMock,
}))
vi.mock("../../src/docker/cli", () => ({
  dockerPing: dockerPingMock,
}))

// ── Import the SUT after mocks are registered ─────────────────────────────
const {
  buildCoordinatorHealthUrl,
  redactUrl,
  runRunnerStartupProbes,
  sanitizeErrorMessage,
  StartupProbeError,
} = await import("../../src/services/startup-probe")

function makeOkHealthResponse(): Response {
  return new Response(
    JSON.stringify({ result: { data: { ok: true, version: "0.1.0" } } }),
    { status: 200, headers: { "content-type": "application/json" } },
  )
}

function makeFakeClock() {
  let time = 0
  const sleeps: number[] = []
  return {
    now: () => time,
    sleep: async (ms: number) => {
      sleeps.push(ms)
      time += ms
    },
    advance: (ms: number) => {
      time += ms
    },
    sleeps,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  envState.COORDINATOR_URL = "http://coordinator:4100"
  envState.STARTUP_PROBE_TIMEOUT_MS = 15_000
  envState.SKIP_STARTUP_PROBES = false
})

describe("startup-probe URL & error helpers", () => {
  it("builds the tRPC health.ping URL with and without trailing slashes", () => {
    expect(buildCoordinatorHealthUrl("http://coordinator:4100")).toBe(
      "http://coordinator:4100/health.ping?input=%7B%7D",
    )
    expect(buildCoordinatorHealthUrl("https://coord.example/api/")).toBe(
      "https://coord.example/api/health.ping?input=%7B%7D",
    )
  })

  it("redacts credentials and query strings from URLs and error messages", () => {
    expect(redactUrl("http://user:supersecret@coordinator:4100/base?a=1")).toBe(
      "http://coordinator:4100/base",
    )
    expect(redactUrl("not a url")).toBe("[redacted-url]")
    expect(
      sanitizeErrorMessage(
        new Error("connect failed postgres://admin:s3cr3t@db:5432/easyshell"),
      ),
    ).toBe("connect failed postgres://[redacted]@db:5432/easyshell")
    expect(
      sanitizeErrorMessage(
        new AggregateError([new Error("ECONNREFUSED 127.0.0.1:4100")], ""),
      ),
    ).toBe("ECONNREFUSED 127.0.0.1:4100")
  })
})

describe("runRunnerStartupProbes", () => {
  it("succeeds immediately when both Docker daemon and Coordinator are reachable", async () => {
    const clock = makeFakeClock()
    const pingDocker = vi.fn().mockResolvedValue({ ok: true })
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())

    await expect(
      runRunnerStartupProbes({
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).resolves.toBeUndefined()

    expect(pingDocker).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://coordinator:4100/health.ping?input=%7B%7D",
      expect.objectContaining({ method: "GET" }),
    )
    expect(clock.sleeps).toEqual([])
    expect(loggerMock.fatal).not.toHaveBeenCalled()
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ dependency: "docker", attempts: 1 }),
      "runner.boot.docker-ok",
    )
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ dependency: "coordinator", attempts: 1 }),
      "runner.boot.coordinator-ok",
    )
  })

  it("retries transient boot races for both Docker and Coordinator and succeeds", async () => {
    const clock = makeFakeClock()
    const pingDocker = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "socket not ready" })
      .mockResolvedValueOnce({ ok: false, error: "daemon starting" })
      .mockResolvedValue({ ok: true })

    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
      .mockResolvedValueOnce(new Response("starting", { status: 503 }))
      .mockResolvedValue(makeOkHealthResponse())

    await expect(
      runRunnerStartupProbes({
        timeoutMs: 5_000,
        retryIntervalMs: 500,
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).resolves.toBeUndefined()

    expect(pingDocker).toHaveBeenCalledTimes(3)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(loggerMock.fatal).not.toHaveBeenCalled()
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ dependency: "docker", attempts: 3 }),
      "runner.boot.docker-ok",
    )
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ dependency: "coordinator", attempts: 3 }),
      "runner.boot.coordinator-ok",
    )
  })

  it("fails fast with a fatal log when Docker daemon is unreachable", async () => {
    const clock = makeFakeClock()
    const pingDocker = vi.fn().mockResolvedValue({
      ok: false,
      error:
        "Cannot connect to the Docker daemon at unix:///run/dind/docker.sock",
    })
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())

    await expect(
      runRunnerStartupProbes({
        timeoutMs: 1_500,
        retryIntervalMs: 500,
        dockerHost: "unix:///run/dind/docker.sock",
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(StartupProbeError)

    expect(pingDocker).toHaveBeenCalledTimes(3)
    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        dependency: "docker",
        attempts: 3,
        timeout_ms: 1_500,
        error: expect.stringContaining("Cannot connect to the Docker daemon"),
      }),
      expect.stringContaining("runner.boot.docker-unreachable"),
    )
  })

  it("fails fast with a fatal log when Coordinator is unreachable", async () => {
    const clock = makeFakeClock()
    const pingDocker = vi.fn().mockResolvedValue({ ok: true })
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new Error("fetch failed: ECONNREFUSED"))

    await expect(
      runRunnerStartupProbes({
        timeoutMs: 1_000,
        retryIntervalMs: 500,
        coordinatorUrl: "http://secretuser:secretpass@coordinator:4100",
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(StartupProbeError)

    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        dependency: "coordinator",
        coordinator_url: "http://coordinator:4100",
        attempts: 2,
        timeout_ms: 1_000,
      }),
      expect.stringContaining("runner.boot.coordinator-unreachable"),
    )
    // Credentials must never appear in fatal logs
    const serialized = JSON.stringify(loggerMock.fatal.mock.calls)
    expect(serialized).not.toContain("secretpass")
    expect(serialized).not.toContain("secretuser")
  })

  it("fails fast when Coordinator health endpoint returns non-200 status", async () => {
    const clock = makeFakeClock()
    const pingDocker = vi.fn().mockResolvedValue({ ok: true })
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response("Not Found", { status: 404 }))

    await expect(
      runRunnerStartupProbes({
        timeoutMs: 1_000,
        retryIntervalMs: 500,
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(/HTTP 404/)

    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        dependency: "coordinator",
        error: "HTTP 404",
      }),
      expect.stringContaining("runner.boot.coordinator-unreachable"),
    )
  })

  it("fails fast when Coordinator health endpoint returns HTTP 200 with unexpected payload", async () => {
    const clock = makeFakeClock()
    const pingDocker = vi.fn().mockResolvedValue({ ok: true })
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response("<html>wrong service</html>", { status: 200 }),
      )

    await expect(
      runRunnerStartupProbes({
        timeoutMs: 500,
        retryIntervalMs: 500,
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(/not valid JSON/)
  })

  it("fails fast on per-attempt Coordinator request timeout", async () => {
    const clock = makeFakeClock()
    const pingDocker = vi.fn().mockResolvedValue({ ok: true })
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"))
          })
        }),
    )

    await expect(
      runRunnerStartupProbes({
        timeoutMs: 30,
        retryIntervalMs: 15,
        attemptTimeoutMs: 10,
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: () => {
          // Advance slightly on each call so deadline terminates quickly
          clock.advance(15)
          return clock.now()
        },
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(/timed out/)
  })

  it("skips all probes and logs a warning when SKIP_STARTUP_PROBES is true", async () => {
    envState.SKIP_STARTUP_PROBES = true
    const pingDocker = vi.fn()
    const fetchImpl = vi.fn()

    await expect(
      runRunnerStartupProbes({
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined()

    expect(pingDocker).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(loggerMock.warn).toHaveBeenCalledWith(
      expect.stringContaining("runner.boot.startup-probes-skipped"),
    )
  })

  it("fails immediately on invalid COORDINATOR_URL without invoking probes", async () => {
    const pingDocker = vi.fn()
    const fetchImpl = vi.fn()

    await expect(
      runRunnerStartupProbes({
        coordinatorUrl: "not-a-valid-url",
        pingDocker,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(StartupProbeError)

    expect(pingDocker).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({ coordinator_url: "[redacted-url]" }),
      expect.stringContaining("runner.boot.invalid-coordinator-url"),
    )
  })

  it("probes registered non-Docker runtime backends via runtimeRegistry without requiring Docker", async () => {
    const { RuntimeRegistry } = await import("../../src/runtime/registry")
    const clock = makeFakeClock()
    const checkHealth = vi.fn().mockResolvedValue(undefined)
    const kvmRegistry = new RuntimeRegistry([
      {
        name: "firecracker",
        supportedRuntimes: ["linux-systemd"],
        init: vi.fn(),
        checkHealth,
        prepareImage: vi.fn(),
        startInstance: vi.fn(),
        exec: vi.fn(),
        execSessionCommand: vi.fn(),
        attachPty: vi.fn(),
        inspectInstance: vi.fn(),
        isOomKilled: vi.fn(),
        snapshotHome: vi.fn(),
        verifyLive: vi.fn(),
        killInstance: vi.fn(),
        destroyInstance: vi.fn(),
        listExpiredSessions: vi.fn(),
        recoverOrphans: vi.fn(),
      },
    ])
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())

    await expect(
      runRunnerStartupProbes({
        runtimeRegistry: kvmRegistry,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).resolves.toBeUndefined()

    expect(dockerPingMock).not.toHaveBeenCalled()
    expect(checkHealth).toHaveBeenCalledTimes(1)
    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ dependency: "firecracker", attempts: 1 }),
      "runner.boot.firecracker-ok",
    )
  })

  it("fails fast with runner.boot.firecracker-unreachable when Firecracker backend is unhealthy", async () => {
    const { RuntimeRegistry } = await import("../../src/runtime/registry")
    const clock = makeFakeClock()
    const checkHealth = vi
      .fn()
      .mockRejectedValue(new Error("/dev/kvm is not accessible"))
    const kvmRegistry = new RuntimeRegistry([
      {
        name: "firecracker",
        supportedRuntimes: ["linux-systemd"],
        init: vi.fn(),
        checkHealth,
        prepareImage: vi.fn(),
        startInstance: vi.fn(),
        exec: vi.fn(),
        execSessionCommand: vi.fn(),
        attachPty: vi.fn(),
        inspectInstance: vi.fn(),
        isOomKilled: vi.fn(),
        snapshotHome: vi.fn(),
        verifyLive: vi.fn(),
        killInstance: vi.fn(),
        destroyInstance: vi.fn(),
        listExpiredSessions: vi.fn(),
        recoverOrphans: vi.fn(),
      },
    ])
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())

    await expect(
      runRunnerStartupProbes({
        timeoutMs: 1_000,
        retryIntervalMs: 500,
        runtimeRegistry: kvmRegistry,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(/firecracker \(\/dev\/kvm is not accessible\)/)

    expect(dockerPingMock).not.toHaveBeenCalled()
    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        dependency: "firecracker",
        error: "/dev/kvm is not accessible",
      }),
      expect.stringContaining("runner.boot.firecracker-unreachable"),
    )
  })

  it("logs runner.boot.runtime-ok and runner.boot.runtime-unreachable for other non-Docker backends", async () => {
    const { RuntimeRegistry } = await import("../../src/runtime/registry")
    const clock = makeFakeClock()
    const checkHealth = vi.fn().mockResolvedValue(undefined)
    const customRegistry = new RuntimeRegistry([
      {
        name: "custom-k8s",
        supportedRuntimes: ["k8s-cluster"],
        init: vi.fn(),
        checkHealth,
        prepareImage: vi.fn(),
        startInstance: vi.fn(),
        exec: vi.fn(),
        execSessionCommand: vi.fn(),
        attachPty: vi.fn(),
        inspectInstance: vi.fn(),
        isOomKilled: vi.fn(),
        snapshotHome: vi.fn(),
        verifyLive: vi.fn(),
        killInstance: vi.fn(),
        destroyInstance: vi.fn(),
        listExpiredSessions: vi.fn(),
        recoverOrphans: vi.fn(),
      },
    ])
    const fetchImpl = vi.fn().mockResolvedValue(makeOkHealthResponse())

    await expect(
      runRunnerStartupProbes({
        runtimeRegistry: customRegistry,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).resolves.toBeUndefined()

    expect(loggerMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ dependency: "custom-k8s", attempts: 1 }),
      "runner.boot.runtime-ok",
    )

    checkHealth.mockRejectedValue(new Error("cluster unreachable"))
    await expect(
      runRunnerStartupProbes({
        timeoutMs: 1_000,
        retryIntervalMs: 500,
        runtimeRegistry: customRegistry,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toThrow(/custom-k8s \(cluster unreachable\)/)

    expect(loggerMock.fatal).toHaveBeenCalledWith(
      expect.objectContaining({
        dependency: "custom-k8s",
        error: "cluster unreachable",
      }),
      expect.stringContaining("runner.boot.runtime-unreachable"),
    )
  })
})
