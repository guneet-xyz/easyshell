import Database from "better-sqlite3"
import { describe, expect, it, vi } from "vitest"

import type { ProblemRuntime } from "@easyshell/problems/schema"

import {
  createDefaultRuntimeRegistry,
  RuntimeRegistry,
  UnsupportedRuntimeError,
  type RuntimeBackend,
} from "../../src/runtime"

vi.mock("../../src/env", () => ({
  env: {
    WORKING_DIR: "/tmp/opencode/easyshell-test-registry",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

function makeMockBackend(
  name: string,
  supportedRuntimes: readonly ProblemRuntime[],
  overrides: Partial<RuntimeBackend> = {},
): RuntimeBackend {
  return {
    name,
    supportedRuntimes,
    init: vi.fn().mockResolvedValue(undefined),
    checkHealth: vi.fn().mockResolvedValue(undefined),
    prepareImage: vi.fn().mockResolvedValue(undefined),
    startInstance: vi.fn(),
    exec: vi.fn(),
    execSessionCommand: vi.fn(),
    attachPty: vi.fn().mockResolvedValue(null),
    inspectInstance: vi
      .fn()
      .mockResolvedValue({ exists: false, running: false }),
    isOomKilled: vi.fn().mockResolvedValue(false),
    snapshotHome: vi.fn().mockResolvedValue({ status: "ok", fs: {} }),
    verifyLive: vi.fn(),
    killInstance: vi.fn().mockResolvedValue({ ok: true }),
    destroyInstance: vi.fn().mockResolvedValue({ networkRemoved: true }),
    listExpiredSessions: vi.fn().mockResolvedValue([]),
    recoverOrphans: vi.fn().mockResolvedValue({ removedNetworks: 0 }),
    ...overrides,
  }
}

describe("runtime/RuntimeRegistry", () => {
  it("registers backends, resolves runtimes, and defaults undefined to alpine-shell", () => {
    const docker = makeMockBackend("docker", [
      "alpine-shell",
      "linux-container",
    ])
    const firecracker = makeMockBackend("firecracker", ["linux-systemd"])
    const registry = new RuntimeRegistry([docker, firecracker])

    expect(registry.getBackend()).toBe(docker)
    expect(registry.getBackend(undefined)).toBe(docker)
    expect(registry.getBackend("alpine-shell")).toBe(docker)
    expect(registry.getBackend("linux-container")).toBe(docker)
    expect(registry.getBackend("linux-systemd")).toBe(firecracker)

    expect(registry.hasRuntime("alpine-shell")).toBe(true)
    expect(registry.hasRuntime("linux-systemd")).toBe(true)
    expect(registry.hasRuntime("k8s-cluster")).toBe(false)

    expect(registry.getBackendByName("docker")).toBe(docker)
    expect(registry.getBackendByName("firecracker")).toBe(firecracker)
    expect(registry.getBackendByName("missing")).toBeUndefined()

    expect(registry.getSupportedRuntimes()).toEqual([
      "alpine-shell",
      "linux-container",
      "linux-systemd",
    ])
    expect(registry.getBackends()).toEqual([docker, firecracker])
  })

  it("throws UnsupportedRuntimeError with descriptive details for unregistered runtimes", () => {
    const docker = makeMockBackend("docker", [
      "alpine-shell",
      "linux-container",
    ])
    const registry = new RuntimeRegistry([docker])

    let caught: unknown
    try {
      registry.getBackend("linux-systemd")
    } catch (err: unknown) {
      caught = err
    }

    expect(caught).toBeInstanceOf(UnsupportedRuntimeError)
    const err = caught as UnsupportedRuntimeError
    expect(err.requestedRuntime).toBe("linux-systemd")
    expect(err.supportedRuntimes).toEqual(["alpine-shell", "linux-container"])
    expect(err.message).toContain('Unsupported runtime "linux-systemd"')
    expect(err.message).toContain("alpine-shell, linux-container")

    const empty = new RuntimeRegistry()
    expect(() => empty.getBackend()).toThrow(/none registered/)
  })

  it("resolveBackendOrSole handles explicit runtimes, default alpine-shell, and KVM-only single-backend hosts", () => {
    const firecrackerOnly = new RuntimeRegistry([
      makeMockBackend("firecracker", ["linux-systemd"]),
    ])
    expect(firecrackerOnly.resolveBackendOrSole("linux-systemd").name).toBe(
      "firecracker",
    )
    // Null/undefined falls back to sole registered backend on KVM-only hosts.
    expect(firecrackerOnly.resolveBackendOrSole(null).name).toBe("firecracker")
    expect(firecrackerOnly.resolveBackendOrSole(undefined).name).toBe(
      "firecracker",
    )
    // Explicit unsupported runtime still fails fast.
    expect(() => firecrackerOnly.resolveBackendOrSole("alpine-shell")).toThrow(
      UnsupportedRuntimeError,
    )

    // Multi-backend without default alpine-shell fails on ambiguous null runtime.
    const multiNoDefault = new RuntimeRegistry([
      makeMockBackend("firecracker", ["linux-systemd"]),
      makeMockBackend("k8s", ["k8s-cluster"]),
    ])
    expect(() => multiNoDefault.resolveBackendOrSole(null)).toThrow(
      UnsupportedRuntimeError,
    )
  })

  it("validates registration invariants atomically", () => {
    const registry = new RuntimeRegistry()

    expect(() =>
      registry.register(makeMockBackend("   ", ["alpine-shell"])),
    ).toThrow(/non-empty/)
    expect(() => registry.register(makeMockBackend("empty", []))).toThrow(
      /at least one supported runtime/,
    )
    expect(() =>
      registry.register(
        makeMockBackend("dup-internal", ["alpine-shell", "alpine-shell"]),
      ),
    ).toThrow(/duplicate runtime "alpine-shell"/)

    const docker = makeMockBackend("docker", [
      "alpine-shell",
      "linux-container",
    ])
    registry.register(docker)

    // Duplicate backend name
    expect(() =>
      registry.register(makeMockBackend("docker", ["linux-systemd"])),
    ).toThrow(/already registered/)

    // Conflicting runtime must NOT partially register the non-conflicting runtime
    expect(() =>
      registry.register(
        makeMockBackend("other", ["linux-systemd", "linux-container"]),
      ),
    ).toThrow(/Runtime "linux-container" is already registered/)
    expect(registry.hasRuntime("linux-systemd")).toBe(false)
    expect(registry.getBackendByName("other")).toBeUndefined()
  })

  it("fans out initAll, checkHealthAll, recoverOrphansAll, and listExpiredSessionsAll", async () => {
    const db = new Database(":memory:")
    const docker = makeMockBackend("docker", ["alpine-shell"], {
      recoverOrphans: vi.fn().mockResolvedValue({ removedNetworks: 2 }),
      listExpiredSessions: vi.fn().mockResolvedValue(["sess-1", "sess-shared"]),
    })
    const fc = makeMockBackend("firecracker", ["linux-systemd"], {
      recoverOrphans: vi.fn().mockResolvedValue({ removedNetworks: 1 }),
      listExpiredSessions: vi.fn().mockResolvedValue(["sess-shared", "sess-2"]),
    })
    const registry = new RuntimeRegistry([docker, fc])

    await registry.initAll()
    expect(docker.init).toHaveBeenCalledTimes(1)
    expect(fc.init).toHaveBeenCalledTimes(1)

    await registry.checkHealthAll({ timeoutMs: 2_500 })
    expect(docker.checkHealth).toHaveBeenCalledWith({ timeoutMs: 2_500 })
    expect(fc.checkHealth).toHaveBeenCalledWith({ timeoutMs: 2_500 })

    const orphans = await registry.recoverOrphansAll({
      db,
      isJobInFlight: () => false,
    })
    expect(orphans).toEqual({ removedNetworks: 3 })

    const expired = await registry.listExpiredSessionsAll(1_700_000_000_000)
    expect(expired).toEqual([
      { backend: docker, instanceName: "sess-1" },
      { backend: docker, instanceName: "sess-shared" },
      { backend: fc, instanceName: "sess-2" },
    ])

    db.close()
  })

  it("propagates backend errors from checkHealthAll", async () => {
    const bad = makeMockBackend("firecracker", ["linux-systemd"], {
      checkHealth: vi.fn().mockRejectedValue(new Error("/dev/kvm missing")),
    })
    const registry = new RuntimeRegistry([
      makeMockBackend("docker", ["alpine-shell"]),
      bad,
    ])

    await expect(registry.checkHealthAll()).rejects.toThrow("/dev/kvm missing")
  })

  it("createDefaultRuntimeRegistry registers DockerBackend for alpine-shell and linux-container", () => {
    const registry = createDefaultRuntimeRegistry()
    expect(registry.getSupportedRuntimes()).toEqual([
      "alpine-shell",
      "linux-container",
    ])
    expect(registry.getBackend().name).toBe("docker")
    expect(registry.getBackend("linux-container").name).toBe("docker")
    expect(() => registry.getBackend("linux-systemd")).toThrow(
      UnsupportedRuntimeError,
    )
  })
})
