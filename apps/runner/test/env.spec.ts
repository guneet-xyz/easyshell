import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// env.ts calls createEnv() at module-load time. Each test resets the module
// cache and stubs process.env explicitly so host environment variables never
// leak into assertions.
const BASE_ENV: Record<string, string | undefined> = {
  RUNNER_ID: "test-runner-id",
  RUNNER_TOKEN: "test-runner-token",
  RUNNER_NAME: "test-runner",
  RUNNER_PUBLIC_URL: "http://100.106.99.23:4200",
  COORDINATOR_URL: "http://localhost:4100",
  RUNNER_HOST: undefined,
  NODE_ENV: "test",
}

beforeEach(() => {
  vi.resetModules()
  for (const [k, v] of Object.entries(BASE_ENV)) {
    vi.stubEnv(k, v)
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("runner env — RUNNER_HOST parsing", () => {
  it("returns undefined when RUNNER_HOST is omitted", async () => {
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBeUndefined()
  })

  it("returns undefined when RUNNER_HOST is empty string", async () => {
    vi.stubEnv("RUNNER_HOST", "")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBeUndefined()
  })

  it("returns undefined when RUNNER_HOST is whitespace-only", async () => {
    vi.stubEnv("RUNNER_HOST", "   \t  ")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBeUndefined()
  })

  it("parses an explicit IPv4 bind address such as a Tailscale IP", async () => {
    vi.stubEnv("RUNNER_HOST", "100.106.99.23")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBe("100.106.99.23")
  })

  it("trims surrounding whitespace around RUNNER_HOST", async () => {
    vi.stubEnv("RUNNER_HOST", "  100.106.99.23  ")
    const { env } = await import("../src/env")
    expect(env.RUNNER_HOST).toBe("100.106.99.23")
  })
})

describe("runner env — RUNNER_LABELS & RUNNER_PRIORITY parsing", () => {
  it("parses key=value RUNNER_LABELS (e.g. priority=100,tier=dedicated)", async () => {
    vi.stubEnv("RUNNER_LABELS", "priority=100, tier=dedicated")
    const { env } = await import("../src/env")
    expect(env.RUNNER_LABELS).toEqual({
      priority: "100",
      tier: "dedicated",
    })
  })

  it("parses JSON RUNNER_LABELS and coerces numeric priority to string for heartbeat schema compatibility", async () => {
    vi.stubEnv("RUNNER_LABELS", '{"priority":100,"kvm":true}')
    const { env } = await import("../src/env")
    expect(env.RUNNER_LABELS).toEqual({
      priority: "100",
      kvm: "true",
    })
  })

  it("parses optional RUNNER_PRIORITY integer and ignores empty string", async () => {
    vi.stubEnv("RUNNER_PRIORITY", "")
    const { env: emptyEnv } = await import("../src/env")
    expect(emptyEnv.RUNNER_PRIORITY).toBeUndefined()

    vi.resetModules()
    vi.stubEnv("RUNNER_PRIORITY", "100")
    const { env: priorityEnv } = await import("../src/env")
    expect(priorityEnv.RUNNER_PRIORITY).toBe(100)
  })

  it("rejects malformed RUNNER_LABELS entries synchronously", async () => {
    vi.stubEnv("RUNNER_LABELS", "missing-equals")
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )

    vi.resetModules()
    vi.stubEnv("RUNNER_LABELS", "{}")
    const { parseRunnerLabelsEnv } = await import("../src/env")
    expect(() => parseRunnerLabelsEnv("missing-equals")).toThrow(/key=value/)
    expect(() => parseRunnerLabelsEnv('{"nested":{}}')).toThrow(
      /string, finite number, or boolean/,
    )
  })
})

describe("runner env — RUNNER_RUNTIME_SESSION_CAPS & RUNNER_RUNTIME_SUBMISSION_CAPS parsing", () => {
  it("defaults both runtime cap maps to {} when omitted, empty, or whitespace", async () => {
    const { env } = await import("../src/env")
    expect(env.RUNNER_RUNTIME_SESSION_CAPS).toEqual({})
    expect(env.RUNNER_RUNTIME_SUBMISSION_CAPS).toEqual({})

    vi.resetModules()
    vi.stubEnv("RUNNER_RUNTIME_SESSION_CAPS", "")
    vi.stubEnv("RUNNER_RUNTIME_SUBMISSION_CAPS", "   ")
    const { env: blankEnv } = await import("../src/env")
    expect(blankEnv.RUNNER_RUNTIME_SESSION_CAPS).toEqual({})
    expect(blankEnv.RUNNER_RUNTIME_SUBMISSION_CAPS).toEqual({})
  })

  it("parses valid JSON per-runtime positive integer caps", async () => {
    vi.stubEnv(
      "RUNNER_RUNTIME_SESSION_CAPS",
      '{"k8s-cluster": 6, "linux-systemd": 12}',
    )
    vi.stubEnv("RUNNER_RUNTIME_SUBMISSION_CAPS", '{"k8s-cluster": 2}')
    const { env } = await import("../src/env")
    expect(env.RUNNER_RUNTIME_SESSION_CAPS).toEqual({
      "k8s-cluster": 6,
      "linux-systemd": 12,
    })
    expect(env.RUNNER_RUNTIME_SUBMISSION_CAPS).toEqual({
      "k8s-cluster": 2,
    })
  })

  it("rejects zero, negative, float, string, non-object, malformed JSON, and unknown runtime keys", async () => {
    const invalidCases = [
      '{"k8s-cluster": 0}',
      '{"k8s-cluster": -3}',
      '{"k8s-cluster": 2.5}',
      '{"k8s-cluster": "6"}',
      '{"k8s-cluster": true}',
      '{"unknown-runtime": 4}',
      "[1, 2, 3]",
      "null",
      "not-json",
    ]
    for (const raw of invalidCases) {
      vi.resetModules()
      vi.stubEnv("RUNNER_RUNTIME_SESSION_CAPS", raw)
      await expect(import("../src/env")).rejects.toThrow(
        /Invalid environment variables/,
      )
    }

    vi.resetModules()
    vi.stubEnv("RUNNER_RUNTIME_SUBMISSION_CAPS", '{"k8s-cluster": 0}')
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )
  })
})

describe("runner env — FIRECRACKER_SNAPSHOT_* parsing", () => {
  it("defaults snapshot settings safely (disabled, k8s-cluster, 12 entries, undefined dir override)", async () => {
    const { env } = await import("../src/env")
    expect(env.FIRECRACKER_SNAPSHOT_ENABLED).toBe(false)
    expect(env.FIRECRACKER_SNAPSHOT_RUNTIMES).toEqual(["k8s-cluster"])
    expect(env.FIRECRACKER_SNAPSHOT_MAX_ENTRIES).toBe(12)
    expect(env.FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS).toBe(1)
    expect(env.FIRECRACKER_SNAPSHOT_DIR).toBeUndefined()
  })

  it("parses explicit FIRECRACKER_SNAPSHOT_* values and deduplicates runtimes", async () => {
    vi.stubEnv("FIRECRACKER_SNAPSHOT_ENABLED", "true")
    vi.stubEnv(
      "FIRECRACKER_SNAPSHOT_RUNTIMES",
      "k8s-cluster, linux-systemd, k8s-cluster",
    )
    vi.stubEnv("FIRECRACKER_SNAPSHOT_MAX_ENTRIES", "20")
    vi.stubEnv("FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS", "2")
    vi.stubEnv("FIRECRACKER_SNAPSHOT_DIR", "  /mnt/xfs/snapshots  ")
    const { env } = await import("../src/env")
    expect(env.FIRECRACKER_SNAPSHOT_ENABLED).toBe(true)
    expect(env.FIRECRACKER_SNAPSHOT_RUNTIMES).toEqual([
      "k8s-cluster",
      "linux-systemd",
    ])
    expect(env.FIRECRACKER_SNAPSHOT_MAX_ENTRIES).toBe(20)
    expect(env.FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS).toBe(2)
    expect(env.FIRECRACKER_SNAPSHOT_DIR).toBe("/mnt/xfs/snapshots")
  })

  it("rejects invalid FIRECRACKER_SNAPSHOT_RUNTIMES and non-positive FIRECRACKER_SNAPSHOT_MAX_ENTRIES", async () => {
    vi.stubEnv("FIRECRACKER_SNAPSHOT_RUNTIMES", "alpine-shell")
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )

    vi.resetModules()
    vi.stubEnv("FIRECRACKER_SNAPSHOT_RUNTIMES", undefined)
    vi.stubEnv("FIRECRACKER_SNAPSHOT_MAX_ENTRIES", "0")
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )

    vi.resetModules()
    vi.stubEnv("FIRECRACKER_SNAPSHOT_MAX_ENTRIES", undefined)
    vi.stubEnv("FIRECRACKER_SNAPSHOT_DIR", "   ")
    const { env } = await import("../src/env")
    expect(env.FIRECRACKER_SNAPSHOT_DIR).toBeUndefined()
  })
})

describe("runner env — RUNNER_MIN_FREE_MEM_MB & RUNNER_MEM_WARMUP_TTL_MS parsing", () => {
  it("defaults RUNNER_MIN_FREE_MEM_MB to 512 and RUNNER_MEM_WARMUP_TTL_MS to 15000", async () => {
    const { env } = await import("../src/env")
    expect(env.RUNNER_MIN_FREE_MEM_MB).toBe(512)
    expect(env.RUNNER_MEM_WARMUP_TTL_MS).toBe(15_000)
  })

  it("accepts non-negative integer RUNNER_MIN_FREE_MEM_MB (including 0 and 6144) and positive RUNNER_MEM_WARMUP_TTL_MS", async () => {
    vi.stubEnv("RUNNER_MIN_FREE_MEM_MB", "0")
    vi.stubEnv("RUNNER_MEM_WARMUP_TTL_MS", "20000")
    const { env: zeroFloorEnv } = await import("../src/env")
    expect(zeroFloorEnv.RUNNER_MIN_FREE_MEM_MB).toBe(0)
    expect(zeroFloorEnv.RUNNER_MEM_WARMUP_TTL_MS).toBe(20_000)

    vi.resetModules()
    vi.stubEnv("RUNNER_MIN_FREE_MEM_MB", "6144")
    vi.stubEnv("RUNNER_MEM_WARMUP_TTL_MS", "15000")
    const { env: kojiroEnv } = await import("../src/env")
    expect(kojiroEnv.RUNNER_MIN_FREE_MEM_MB).toBe(6_144)
    expect(kojiroEnv.RUNNER_MEM_WARMUP_TTL_MS).toBe(15_000)
  })

  it("rejects negative RUNNER_MIN_FREE_MEM_MB and non-positive RUNNER_MEM_WARMUP_TTL_MS", async () => {
    vi.stubEnv("RUNNER_MIN_FREE_MEM_MB", "-1")
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )

    vi.resetModules()
    vi.stubEnv("RUNNER_MIN_FREE_MEM_MB", undefined)
    vi.stubEnv("RUNNER_MEM_WARMUP_TTL_MS", "0")
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )
  })
})

describe("runner env — RUNNER_SHUTDOWN_DRAIN_MS parsing", () => {
  it("defaults to 20000ms and accepts 0 or custom values up to 300000ms", async () => {
    const { env: defaultEnv } = await import("../src/env")
    expect(defaultEnv.RUNNER_SHUTDOWN_DRAIN_MS).toBe(20_000)

    vi.resetModules()
    vi.stubEnv("RUNNER_SHUTDOWN_DRAIN_MS", "0")
    const { env: zeroEnv } = await import("../src/env")
    expect(zeroEnv.RUNNER_SHUTDOWN_DRAIN_MS).toBe(0)

    vi.resetModules()
    vi.stubEnv("RUNNER_SHUTDOWN_DRAIN_MS", "45000")
    const { env: customEnv } = await import("../src/env")
    expect(customEnv.RUNNER_SHUTDOWN_DRAIN_MS).toBe(45_000)
  })

  it("rejects negative or excessively large RUNNER_SHUTDOWN_DRAIN_MS", async () => {
    vi.stubEnv("RUNNER_SHUTDOWN_DRAIN_MS", "-1")
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )

    vi.resetModules()
    vi.stubEnv("RUNNER_SHUTDOWN_DRAIN_MS", "300001")
    await expect(import("../src/env")).rejects.toThrow(
      /Invalid environment variables/,
    )
  })
})
