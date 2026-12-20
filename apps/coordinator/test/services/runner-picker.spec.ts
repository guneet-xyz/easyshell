import { beforeEach, describe, expect, it, vi } from "vitest"

import { runnerHeartbeats } from "@easyshell/db/schema"

// ── Mocks MUST be registered before importing the SUT ───────────────────────
vi.mock("../../src/env", () => ({
  env: {
    DATABASE_URL: "postgres://test",
    WEBSITE_TOKEN: "test-website-token",
    COORDINATOR_PORT: 4100,
    MAX_ATTEMPTS: 3,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
    COORDINATOR_SECRET_KEY: undefined,
  },
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    trace: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

// Select chain: db.select(cols).from(t).innerJoin(...).leftJoin(...)
//   .where(...).orderBy(...)
type AnyFn = (...args: unknown[]) => unknown
const selectColumnsSpy = vi.fn<AnyFn>()
const selectFromSpy = vi.fn<AnyFn>()
const innerJoinSpy = vi.fn<AnyFn>()
const leftJoinSpy = vi.fn<AnyFn>()
const selectWhereSpy = vi.fn<AnyFn>()
const orderBySpy = vi.fn<AnyFn>()

vi.mock("../../src/db", () => {
  const chain = {
    from: (t: unknown) => {
      selectFromSpy(t)
      return chain
    },
    innerJoin: (t: unknown, cond: unknown) => {
      innerJoinSpy(t, cond)
      return chain
    },
    leftJoin: (t: unknown, cond: unknown) => {
      leftJoinSpy(t, cond)
      return chain
    },
    where: (c: unknown) => {
      selectWhereSpy(c)
      return chain
    },
    orderBy: (c: unknown) => orderBySpy(c),
  }
  return {
    db: {
      select: (cols: unknown) => {
        selectColumnsSpy(cols)
        return chain
      },
    },
  }
})

// ── Import the SUT after all mocks are in place ─────────────────────────────
const {
  clearAllRunnerMemoryState,
  reserveRunnerMemory,
  updateRunnerHostMemory,
} = await import("../../src/services/runner-memory-state")
const {
  extractRunnerPriority,
  extractRunnerRuntimes,
  pickRunner,
  pickRunnerWithReason,
  runnerMatchesRuntime,
} = await import("../../src/services/runner-picker")

beforeEach(() => {
  selectColumnsSpy.mockReset()
  selectFromSpy.mockReset()
  innerJoinSpy.mockReset()
  leftJoinSpy.mockReset()
  selectWhereSpy.mockReset()
  orderBySpy.mockReset().mockResolvedValue([])
  clearAllRunnerMemoryState()
})

/**
 * Walks a drizzle `SQL` template (or any nested chunk) and yields every
 * non-SQL chunk so tests can assert specific column references appear.
 */
function flattenChunks(node: unknown): unknown[] {
  if (node == null) return []
  if (typeof node !== "object") return [node]
  // drizzle SQL has `.queryChunks`; SQL.Aliased wraps it in `.sql`.
  const queryChunks = (node as { queryChunks?: unknown[] }).queryChunks
  if (Array.isArray(queryChunks)) {
    return queryChunks.flatMap((c) => flattenChunks(c))
  }
  const innerSql = (node as { sql?: unknown }).sql
  if (innerSql && typeof innerSql === "object") {
    return flattenChunks(innerSql)
  }
  return [node]
}

describe("extractRunnerRuntimes & runnerMatchesRuntime", () => {
  it("treats empty / unlabeled runners as matching ONLY alpine-shell (backward compatibility)", () => {
    for (const labels of [{}, null, undefined, { tier: "prod" }]) {
      expect(extractRunnerRuntimes(labels)).toEqual([])
      expect(runnerMatchesRuntime(labels, "alpine-shell")).toBe(true)
      expect(runnerMatchesRuntime(labels, "linux-container")).toBe(false)
      expect(runnerMatchesRuntime(labels, "linux-systemd")).toBe(false)
      expect(runnerMatchesRuntime(labels, "docker-dind")).toBe(false)
      expect(runnerMatchesRuntime(labels, "k8s-cluster")).toBe(false)
    }
  })

  it("matches linux-container strictly to explicitly labeled runners and keeps it separate from linux-systemd", () => {
    const musashiLabels = { runtime: "alpine-shell,linux-container" }
    expect(extractRunnerRuntimes(musashiLabels)).toEqual([
      "alpine-shell",
      "linux-container",
    ])
    expect(runnerMatchesRuntime(musashiLabels, "alpine-shell")).toBe(true)
    expect(runnerMatchesRuntime(musashiLabels, "linux-container")).toBe(true)
    expect(runnerMatchesRuntime(musashiLabels, "linux-systemd")).toBe(false)
    expect(runnerMatchesRuntime(musashiLabels, "docker-dind")).toBe(false)
    expect(runnerMatchesRuntime(musashiLabels, "k8s-cluster")).toBe(false)

    const containerOnly = { runtime: "linux-container" }
    expect(runnerMatchesRuntime(containerOnly, "linux-container")).toBe(true)
    expect(runnerMatchesRuntime(containerOnly, "alpine-shell")).toBe(false)
    expect(runnerMatchesRuntime(containerOnly, "linux-systemd")).toBe(false)

    const systemdOnly = { runtime: "linux-systemd" }
    expect(runnerMatchesRuntime(systemdOnly, "linux-container")).toBe(false)
  })

  it("matches explicit single runtime string strictly", () => {
    const labels = { runtime: "linux-systemd" }
    expect(extractRunnerRuntimes(labels)).toEqual(["linux-systemd"])
    expect(runnerMatchesRuntime(labels, "linux-systemd")).toBe(true)
    expect(runnerMatchesRuntime(labels, "alpine-shell")).toBe(false)
    expect(runnerMatchesRuntime(labels, "k8s-cluster")).toBe(false)
  })

  it("supports comma-separated runtime strings", () => {
    const labels = { runtime: "alpine-shell, linux-systemd" }
    expect(extractRunnerRuntimes(labels)).toEqual([
      "alpine-shell",
      "linux-systemd",
    ])
    expect(runnerMatchesRuntime(labels, "alpine-shell")).toBe(true)
    expect(runnerMatchesRuntime(labels, "linux-systemd")).toBe(true)
    expect(runnerMatchesRuntime(labels, "docker-dind")).toBe(false)
  })

  it("supports runtimes array and comma-separated runtimes string", () => {
    expect(
      runnerMatchesRuntime(
        { runtimes: ["docker-dind", "k8s-cluster"] },
        "k8s-cluster",
      ),
    ).toBe(true)
    expect(
      runnerMatchesRuntime(
        { runtimes: ["docker-dind", "k8s-cluster"] },
        "alpine-shell",
      ),
    ).toBe(false)
    expect(
      runnerMatchesRuntime(
        { runtimes: "linux-systemd,k8s-cluster" },
        "linux-systemd",
      ),
    ).toBe(true)
  })
})

describe("pickRunner", () => {
  it("returns null when the query returns no rows", async () => {
    orderBySpy.mockResolvedValueOnce([])
    expect(await pickRunner("submission")).toBeNull()
    expect(selectColumnsSpy).toHaveBeenCalledTimes(1)
  })

  it("returns null when the best compatible row has spareCapacity <= 0", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "r1",
        publicUrl: "http://localhost:4200",
        secretCiphertext: "c",
        secretNonce: "n",
        labels: {},
        spareCapacity: 0,
      },
    ])
    expect(await pickRunner("submission")).toBeNull()
  })

  it("returns null when spareCapacity is negative", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "r1",
        publicUrl: "http://localhost:4200",
        secretCiphertext: "c",
        secretNonce: "n",
        labels: {},
        spareCapacity: -3,
      },
    ])
    expect(await pickRunner("session")).toBeNull()
  })

  it("returns an unlabeled runner for default alpine-shell when spareCapacity > 0", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "runner-best",
        publicUrl: "http://10.0.0.5:4200",
        secretCiphertext: "cipher-abc",
        secretNonce: "nonce-xyz",
        labels: {},
        spareCapacity: 3,
      },
    ])
    const result = await pickRunner("submission")
    expect(result).toEqual({
      id: "runner-best",
      publicUrl: "http://10.0.0.5:4200",
      secretCiphertext: "cipher-abc",
      secretNonce: "nonce-xyz",
    })
  })

  it("picks the first compatible runner in SQL capacity order", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "first",
        publicUrl: "http://first",
        secretCiphertext: "c1",
        secretNonce: "n1",
        labels: { runtime: "alpine-shell" },
        spareCapacity: 5,
      },
      {
        id: "second",
        publicUrl: "http://second",
        secretCiphertext: "c2",
        secretNonce: "n2",
        labels: {},
        spareCapacity: 1,
      },
    ])
    const result = await pickRunner("submission")
    expect(result?.id).toBe("first")
  })

  it("routes linux-systemd and k8s-cluster only to explicitly labeled runners, skipping higher-capacity alpine runners", async () => {
    const runnersList = [
      {
        id: "musashi-alpine",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c1",
        secretNonce: "n1",
        labels: {},
        spareCapacity: 60,
      },
      {
        id: "linux-box",
        publicUrl: "http://linux:4200",
        secretCiphertext: "c2",
        secretNonce: "n2",
        labels: { runtime: "linux-systemd" },
        spareCapacity: 8,
      },
      {
        id: "k8s-box",
        publicUrl: "http://k8s:4200",
        secretCiphertext: "c3",
        secretNonce: "n3",
        labels: { runtimes: ["k8s-cluster"] },
        spareCapacity: 4,
      },
    ]

    orderBySpy.mockResolvedValueOnce(runnersList)
    expect((await pickRunner("session", "linux-systemd"))?.id).toBe("linux-box")

    orderBySpy.mockResolvedValueOnce(runnersList)
    expect((await pickRunner("session", "k8s-cluster"))?.id).toBe("k8s-box")

    orderBySpy.mockResolvedValueOnce(runnersList)
    expect((await pickRunner("session", "alpine-shell"))?.id).toBe(
      "musashi-alpine",
    )
  })

  it("routes linux-container only to explicitly labeled runners, skipping unlabeled and linux-systemd runners", async () => {
    const runnersList = [
      {
        id: "legacy-unlabeled",
        publicUrl: "http://legacy:4200",
        secretCiphertext: "c0",
        secretNonce: "n0",
        labels: {},
        spareCapacity: 100,
      },
      {
        id: "vm-systemd",
        publicUrl: "http://vm:4200",
        secretCiphertext: "c1",
        secretNonce: "n1",
        labels: { runtime: "linux-systemd" },
        spareCapacity: 32,
      },
      {
        id: "musashi-container",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c2",
        secretNonce: "n2",
        labels: { runtime: "alpine-shell,linux-container" },
        spareCapacity: 12,
      },
    ]

    orderBySpy.mockResolvedValueOnce(runnersList)
    expect((await pickRunner("session", "linux-container"))?.id).toBe(
      "musashi-container",
    )

    // Stage B linux-systemd labs must NOT route to musashi-container
    orderBySpy.mockResolvedValueOnce([runnersList[0]!, runnersList[2]!])
    expect(await pickRunner("session", "linux-systemd")).toBeNull()

    // Unlabeled + linux-systemd-only runners must NOT accept linux-container
    orderBySpy.mockResolvedValueOnce([runnersList[0]!, runnersList[1]!])
    expect(await pickRunner("session", "linux-container")).toBeNull()
  })

  it("returns null when no online runner matches the requested non-default runtime", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "musashi-alpine",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c1",
        secretNonce: "n1",
        labels: {},
        spareCapacity: 60,
      },
    ])
    expect(await pickRunner("submission", "linux-systemd")).toBeNull()

    orderBySpy.mockResolvedValueOnce([
      {
        id: "musashi-alpine",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c1",
        secretNonce: "n1",
        labels: { runtime: "alpine-shell" },
        spareCapacity: 60,
      },
    ])
    expect(await pickRunner("session", "k8s-cluster")).toBeNull()
  })

  it("returns null when the only matching runtime runner has zero spare capacity", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "musashi-alpine",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c1",
        secretNonce: "n1",
        labels: {},
        spareCapacity: 50,
      },
      {
        id: "linux-full",
        publicUrl: "http://linux:4200",
        secretCiphertext: "c2",
        secretNonce: "n2",
        labels: { runtime: "linux-systemd" },
        spareCapacity: 0,
      },
    ])
    expect(await pickRunner("session", "linux-systemd")).toBeNull()
  })

  it("selects the submission concurrency columns when mode='submission'", async () => {
    orderBySpy.mockResolvedValueOnce([])
    await pickRunner("submission")

    expect(selectColumnsSpy).toHaveBeenCalledTimes(1)
    const cols = selectColumnsSpy.mock.calls[0]?.[0] as {
      spareCapacity: unknown
    }
    const chunks = flattenChunks(cols.spareCapacity)
    expect(chunks).toContain(runnerHeartbeats.submissionConcurrencyUsed)
    expect(chunks).toContain(runnerHeartbeats.submissionConcurrencyMax)
    expect(chunks).not.toContain(runnerHeartbeats.sessionConcurrencyUsed)
    expect(chunks).not.toContain(runnerHeartbeats.sessionConcurrencyMax)
  })

  it("selects the session concurrency columns when mode='session'", async () => {
    orderBySpy.mockResolvedValueOnce([])
    await pickRunner("session")

    const cols = selectColumnsSpy.mock.calls[0]?.[0] as {
      spareCapacity: unknown
    }
    const chunks = flattenChunks(cols.spareCapacity)
    expect(chunks).toContain(runnerHeartbeats.sessionConcurrencyUsed)
    expect(chunks).toContain(runnerHeartbeats.sessionConcurrencyMax)
    expect(chunks).not.toContain(runnerHeartbeats.submissionConcurrencyUsed)
    expect(chunks).not.toContain(runnerHeartbeats.submissionConcurrencyMax)
  })
})

describe("pickRunnerWithReason", () => {
  it("returns picked with runner details when a compatible runner has spare capacity", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "musashi",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c",
        secretNonce: "n",
        labels: { runtime: "alpine-shell,linux-container" },
        spareCapacity: 4,
      },
    ])

    await expect(
      pickRunnerWithReason("session", "linux-container"),
    ).resolves.toEqual({
      status: "picked",
      runner: {
        id: "musashi",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c",
        secretNonce: "n",
      },
    })
  })

  it("returns no_capacity when compatible active runners exist but all have zero spare capacity", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "musashi",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c",
        secretNonce: "n",
        labels: { runtime: "alpine-shell" },
        spareCapacity: 0,
      },
    ])

    await expect(
      pickRunnerWithReason("session", "alpine-shell"),
    ).resolves.toEqual({
      status: "no_capacity",
      compatibleRunners: 1,
    })
  })

  it("returns no_matching_runtime when no active runner supports the requested runtime", async () => {
    orderBySpy.mockResolvedValueOnce([
      {
        id: "musashi",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "c",
        secretNonce: "n",
        labels: { runtime: "alpine-shell" },
        spareCapacity: 12,
      },
    ])

    await expect(
      pickRunnerWithReason("session", "k8s-cluster"),
    ).resolves.toEqual({
      status: "no_matching_runtime",
      totalActiveRunners: 1,
    })
  })
})

describe("extractRunnerPriority & priority-aware runner routing", () => {
  it("parses finite numbers and numeric strings and safely defaults invalid/missing priority to 0", () => {
    expect(extractRunnerPriority({ priority: 100 })).toBe(100)
    expect(extractRunnerPriority({ priority: "100" })).toBe(100)
    expect(extractRunnerPriority({ priority: "  -5  " })).toBe(-5)
    expect(extractRunnerPriority({ priority: 0 })).toBe(0)
    expect(extractRunnerPriority({ priority: "0" })).toBe(0)

    for (const invalid of [
      null,
      undefined,
      {},
      [],
      { priority: "" },
      { priority: "   " },
      { priority: "high" },
      { priority: Number.NaN },
      { priority: Number.POSITIVE_INFINITY },
      { priority: Number.NEGATIVE_INFINITY },
      { priority: true },
      { priority: {} },
    ]) {
      expect(extractRunnerPriority(invalid)).toBe(0)
    }
  })

  it("always prefers higher-priority kojiro (priority=100) over musashi (priority=0) for alpine-shell, linux-container, and linux-systemd even when musashi has more spare capacity", async () => {
    const fleet = [
      {
        id: "musashi",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "cm",
        secretNonce: "nm",
        labels: { runtime: "alpine-shell,linux-container", priority: "0" },
        spareCapacity: 64,
      },
      {
        id: "kojiro",
        publicUrl: "http://kojiro:4200",
        secretCiphertext: "ck",
        secretNonce: "nk",
        labels: {
          runtime: "alpine-shell,linux-container,linux-systemd",
          priority: "100",
        },
        spareCapacity: 4,
      },
    ]

    for (const runtime of [
      "alpine-shell",
      "linux-container",
      "linux-systemd",
    ] as const) {
      orderBySpy.mockResolvedValueOnce(fleet)
      const picked = await pickRunnerWithReason("session", runtime)
      expect(picked.status).toBe("picked")
      if (picked.status === "picked") {
        expect(picked.runner.id).toBe("kojiro")
      }
    }
  })

  it("breaks equal-priority ties by higher spareCapacity, then deterministically by runner.id ASC", async () => {
    // Equal priority, different spare capacity -> higher spareCapacity wins
    orderBySpy.mockResolvedValueOnce([
      {
        id: "runner-a",
        publicUrl: "http://a:4200",
        secretCiphertext: "ca",
        secretNonce: "na",
        labels: { runtime: "alpine-shell", priority: "50" },
        spareCapacity: 4,
      },
      {
        id: "runner-b",
        publicUrl: "http://b:4200",
        secretCiphertext: "cb",
        secretNonce: "nb",
        labels: { runtime: "alpine-shell", priority: 50 },
        spareCapacity: 12,
      },
    ])
    expect((await pickRunner("session", "alpine-shell"))?.id).toBe("runner-b")

    // Equal priority AND equal spare capacity -> lowest runner.id ASC wins regardless of DB row order
    orderBySpy.mockResolvedValueOnce([
      {
        id: "runner-z",
        publicUrl: "http://z:4200",
        secretCiphertext: "cz",
        secretNonce: "nz",
        labels: { runtime: "alpine-shell", priority: "50" },
        spareCapacity: 8,
      },
      {
        id: "runner-a",
        publicUrl: "http://a:4200",
        secretCiphertext: "ca",
        secretNonce: "na",
        labels: { runtime: "alpine-shell", priority: "50" },
        spareCapacity: 8,
      },
      {
        id: "runner-m",
        publicUrl: "http://m:4200",
        secretCiphertext: "cm",
        secretNonce: "nm",
        labels: { runtime: "alpine-shell", priority: "50" },
        spareCapacity: 8,
      },
    ])
    expect((await pickRunner("session", "alpine-shell"))?.id).toBe("runner-a")
  })

  it("seamlessly overflows alpine-shell & linux-container to musashi when kojiro is at 0 spare slots, while linux-systemd reports no_capacity", async () => {
    const fleet = [
      {
        id: "kojiro",
        publicUrl: "http://kojiro:4200",
        secretCiphertext: "ck",
        secretNonce: "nk",
        labels: {
          runtime: "alpine-shell,linux-container,linux-systemd",
          priority: "100",
        },
        spareCapacity: 0,
      },
      {
        id: "musashi",
        publicUrl: "http://musashi:4200",
        secretCiphertext: "cm",
        secretNonce: "nm",
        labels: { runtime: "alpine-shell,linux-container" },
        spareCapacity: 10,
      },
    ]

    orderBySpy.mockResolvedValueOnce(fleet)
    expect((await pickRunner("session", "alpine-shell"))?.id).toBe("musashi")

    orderBySpy.mockResolvedValueOnce(fleet)
    expect((await pickRunner("submission", "linux-container"))?.id).toBe(
      "musashi",
    )

    orderBySpy.mockResolvedValueOnce(fleet)
    await expect(
      pickRunnerWithReason("session", "linux-systemd"),
    ).resolves.toEqual({
      status: "no_capacity",
      compatibleRunners: 1,
    })
  })
})

describe("live RAM-aware filtering, burst reservations & failover", () => {
  const kojiroRow = {
    id: "kojiro",
    publicUrl: "http://kojiro:4200",
    secretCiphertext: "ck",
    secretNonce: "nk",
    labels: {
      runtime: "alpine-shell,linux-container,linux-systemd,k8s-cluster",
      priority: "100",
    },
    spareCapacity: 32,
  }
  const musashiRow = {
    id: "musashi",
    publicUrl: "http://musashi:4200",
    secretCiphertext: "cm",
    secretNonce: "nm",
    labels: {
      runtime: "alpine-shell,linux-container",
      priority: "0",
    },
    spareCapacity: 16,
  }

  it("automatically fails over container workloads from RAM-tight kojiro (priority=100) to musashi (priority=0)", async () => {
    updateRunnerHostMemory("kojiro", {
      mem_total_mb: 30_720,
      mem_available_mb: 6_250,
      min_free_mem_mb: 6_144,
      effective_free_mem_mb: 106, // < 256 MiB linux-container
    })
    updateRunnerHostMemory("musashi", {
      mem_total_mb: 8_192,
      mem_available_mb: 4_096,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 3_584,
    })

    // linux-container (256 MiB) skips RAM-tight kojiro -> picks musashi
    orderBySpy.mockResolvedValueOnce([kojiroRow, musashiRow])
    expect((await pickRunner("session", "linux-container", 256))?.id).toBe(
      "musashi",
    )

    // alpine-shell (64 MiB) still fits on higher-priority kojiro (106 >= 64)
    orderBySpy.mockResolvedValueOnce([kojiroRow, musashiRow])
    expect((await pickRunner("submission", "alpine-shell", 64))?.id).toBe(
      "kojiro",
    )
  })

  it("returns no_capacity for k8s-cluster and linux-systemd when kojiro is RAM-tight despite spare slots", async () => {
    updateRunnerHostMemory("kojiro", {
      mem_total_mb: 30_720,
      mem_available_mb: 6_300,
      min_free_mem_mb: 6_144,
      effective_free_mem_mb: 156, // < 512 MiB / 768 MiB
    })
    updateRunnerHostMemory("musashi", {
      mem_total_mb: 8_192,
      mem_available_mb: 4_096,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 3_584,
    })

    orderBySpy.mockResolvedValueOnce([kojiroRow, musashiRow])
    await expect(
      pickRunnerWithReason("submission", "k8s-cluster", 768),
    ).resolves.toEqual({
      status: "no_capacity",
      compatibleRunners: 1,
    })

    orderBySpy.mockResolvedValueOnce([kojiroRow, musashiRow])
    await expect(
      pickRunnerWithReason("session", "linux-systemd", 512),
    ).resolves.toEqual({
      status: "no_capacity",
      compatibleRunners: 1,
    })
  })

  it("prevents oversubscription across burst dispatches using coordinator-side reservations", async () => {
    updateRunnerHostMemory("kojiro", {
      mem_total_mb: 30_720,
      mem_available_mb: 7_168,
      min_free_mem_mb: 6_144,
      effective_free_mem_mb: 1_024, // room for exactly 2 x 512 MiB
    })

    // First two 512 MiB bursts pick kojiro and reserve 512 MiB each
    orderBySpy.mockResolvedValueOnce([kojiroRow])
    const first = await pickRunnerWithReason("session", "linux-systemd", 512)
    expect(first).toMatchObject({ status: "picked", runner: { id: "kojiro" } })
    reserveRunnerMemory("kojiro", "burst-1", 512)

    orderBySpy.mockResolvedValueOnce([kojiroRow])
    const second = await pickRunnerWithReason("session", "linux-systemd", 512)
    expect(second).toMatchObject({ status: "picked", runner: { id: "kojiro" } })
    reserveRunnerMemory("kojiro", "burst-2", 512)

    // Third concurrent 512 MiB burst sees 0 MiB effective free -> cleanly queues
    orderBySpy.mockResolvedValueOnce([kojiroRow])
    await expect(
      pickRunnerWithReason("session", "linux-systemd", 512),
    ).resolves.toEqual({
      status: "no_capacity",
      compatibleRunners: 1,
    })
  })

  it("prefers higher effectiveFreeMemMb among equal-priority runners before spareCapacity", async () => {
    const runnerA = {
      id: "runner-a",
      publicUrl: "http://a:4200",
      secretCiphertext: "ca",
      secretNonce: "na",
      labels: { runtime: "alpine-shell", priority: "50" },
      spareCapacity: 60, // more slots, less free RAM
    }
    const runnerB = {
      id: "runner-b",
      publicUrl: "http://b:4200",
      secretCiphertext: "cb",
      secretNonce: "nb",
      labels: { runtime: "alpine-shell", priority: "50" },
      spareCapacity: 10, // fewer slots, much more free RAM
    }

    updateRunnerHostMemory("runner-a", {
      mem_total_mb: 8_192,
      mem_available_mb: 1_536,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 1_024,
    })
    updateRunnerHostMemory("runner-b", {
      mem_total_mb: 16_384,
      mem_available_mb: 12_288,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 11_776,
    })

    orderBySpy.mockResolvedValueOnce([runnerA, runnerB])
    expect((await pickRunner("session", "alpine-shell", 64))?.id).toBe(
      "runner-b",
    )
  })

  it("remains backward compatible with legacy runners that report no host_memory", async () => {
    const legacyRunner = {
      id: "legacy-node",
      publicUrl: "http://legacy:4200",
      secretCiphertext: "cl",
      secretNonce: "nl",
      labels: { runtime: "alpine-shell,linux-container" },
      spareCapacity: 8,
    }

    // No updateRunnerHostMemory call for legacy-node -> falls back to slot-only
    orderBySpy.mockResolvedValueOnce([legacyRunner])
    expect((await pickRunner("submission", "linux-container", 256))?.id).toBe(
      "legacy-node",
    )
  })

  it("matches Runner runtime memory formula exactly (warm snapshot k8s-cluster 256 MiB vs cold 832 MiB, linux-systemd 320 MiB)", async () => {
    // 1. Warm-snapshot kojiro with 300 MiB free admits 768 MiB k8s-cluster (needs 256 MiB)
    //    while cold kvm-cold with 800 MiB free rejects it (needs 832 MiB)
    const coldKvmRow = {
      id: "kvm-cold",
      publicUrl: "http://kvm-cold:4200",
      secretCiphertext: "cc",
      secretNonce: "nc",
      labels: { runtime: "k8s-cluster,linux-systemd", priority: "100" },
      spareCapacity: 8,
    }
    updateRunnerHostMemory("kojiro", {
      mem_total_mb: 30_720,
      mem_available_mb: 6_444,
      min_free_mem_mb: 6_144,
      effective_free_mem_mb: 300,
      snapshot_runtimes: ["k8s-cluster"],
    })
    updateRunnerHostMemory("kvm-cold", {
      mem_total_mb: 16_384,
      mem_available_mb: 1_312,
      min_free_mem_mb: 512,
      effective_free_mem_mb: 800,
    })

    orderBySpy.mockResolvedValueOnce([coldKvmRow, kojiroRow])
    expect((await pickRunner("session", "k8s-cluster", 768))?.id).toBe("kojiro")

    // Cold runner alone with 800 MiB free returns no_capacity for 768 MiB k8s-cluster (needs 832 MiB)
    orderBySpy.mockResolvedValueOnce([coldKvmRow])
    await expect(
      pickRunnerWithReason("session", "k8s-cluster", 768),
    ).resolves.toEqual({
      status: "no_capacity",
      compatibleRunners: 1,
    })

    // 2. linux-systemd with memory_mb: 256 requires 320 MiB (256 + 64 VMM overhead):
    //    runner with 300 MiB free is rejected (prevents dispatch-then-reject thrashing)
    orderBySpy.mockResolvedValueOnce([kojiroRow])
    await expect(
      pickRunnerWithReason("session", "linux-systemd", 256),
    ).resolves.toEqual({
      status: "no_capacity",
      compatibleRunners: 1,
    })

    // 3. linux-systemd with memory_mb: 512 requires 320 MiB (min(512, 256) + 64):
    //    runner with 400 MiB free IS admitted (no false no_capacity rejection)
    updateRunnerHostMemory("kojiro", {
      mem_total_mb: 30_720,
      mem_available_mb: 6_544,
      min_free_mem_mb: 6_144,
      effective_free_mem_mb: 400,
    })
    orderBySpy.mockResolvedValueOnce([kojiroRow])
    expect((await pickRunner("session", "linux-systemd", 512))?.id).toBe(
      "kojiro",
    )
  })
})
