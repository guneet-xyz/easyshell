// ==========================================
// Unit tests for sidecar lifecycle helpers (validation/clamping, readiness
// polling, and strict container-before-network teardown ordering).
// ==========================================

import fs from "node:fs"
import path from "node:path"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

const { envState, dockerState } = vi.hoisted(() => ({
  envState: {
    DOCKER_REGISTRY: "" as string | undefined,
    RUNNER_MAX_MEMORY_MB: 256,
    RUNNER_MAX_CPUS: 0.5,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  dockerState: {
    inspect: vi.fn(),
    rm: vi.fn(),
    networkRm: vi.fn(),
  },
}))

vi.mock("../../src/env", () => ({ env: envState }))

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

vi.mock("../../src/docker/cli", async () => {
  return {
    MANAGED_NETWORK_PREFIX: "easyshell-net-",
    dockerInspect: (...args: unknown[]) => dockerState.inspect(...args),
    dockerRm: (...args: unknown[]) => dockerState.rm(...args),
    dockerNetworkRm: (...args: unknown[]) => dockerState.networkRm(...args),
    expandImageName: (image: string) =>
      envState.DOCKER_REGISTRY ? `${envState.DOCKER_REGISTRY}/${image}` : image,
    isSafeContainerName: (name: string) =>
      /^[a-z0-9][a-z0-9_.-]{0,127}$/.test(name),
    isSafeImage: (img: string) =>
      /^[a-z0-9][a-z0-9._/:@-]{0,254}$/.test(img) && !img.includes(".."),
    isSafeNetworkAlias: (alias: string) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(alias) &&
      alias !== "localhost",
  }
})

const {
  cleanupSidecarResources,
  managedNetworkName,
  SidecarConfigError,
  sidecarContainerName,
  validateAndClampSidecarSpec,
  waitForSidecarReady,
} = await import("../../src/services/sidecar-lifecycle")

const TEST_WORK_DIR = `/tmp/easyshell-sidecar-lifecycle-${process.pid}`

afterAll(() => {
  fs.rmSync(TEST_WORK_DIR, { recursive: true, force: true })
})

describe("services/sidecar-lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    envState.DOCKER_REGISTRY = ""
    envState.RUNNER_MAX_MEMORY_MB = 256
    envState.RUNNER_MAX_CPUS = 0.5
    dockerState.rm.mockResolvedValue(undefined)
    dockerState.networkRm.mockResolvedValue({ ok: true })
    dockerState.inspect.mockResolvedValue({ exists: true, running: true })
  })

  it("derives deterministic sidecar container names and safe managed network names", () => {
    expect(sidecarContainerName("easyshell-abc")).toBe("easyshell-abc-sidecar")
    const net1 = managedNetworkName()
    const net2 = managedNetworkName()
    expect(net1).toMatch(/^easyshell-net-[0-9a-f]{16}$/)
    expect(net2).toMatch(/^easyshell-net-[0-9a-f]{16}$/)
    expect(net1).not.toBe(net2)
  })

  it("validates and clamps sidecar specs against runner ceilings", () => {
    envState.RUNNER_MAX_MEMORY_MB = 64
    envState.RUNNER_MAX_CPUS = 0.2

    const clamped = validateAndClampSidecarSpec({
      image: "easyshell-problems/get-it-curl-1-sidecar",
      alias: "api",
      memory_mb: 128,
      cpus: 0.5,
      pids_limit: 256,
      read_only: true,
      verify_via_admin_sock: true,
    })

    expect(clamped).toEqual({
      image: "easyshell-problems/get-it-curl-1-sidecar",
      alias: "api",
      memoryMb: 64,
      cpus: 0.2,
      pidsLimit: 256,
      readOnly: true,
      verifyViaAdminSock: true,
      clamped: true,
    })
  })

  it("rejects unsafe sidecar alias or image with SidecarConfigError", () => {
    expect(() =>
      validateAndClampSidecarSpec({
        image: "easyshell-problems/foo-1-sidecar",
        alias: "localhost",
        memory_mb: 32,
        cpus: 0.1,
        pids_limit: 64,
        read_only: true,
        verify_via_admin_sock: false,
      }),
    ).toThrow(SidecarConfigError)

    expect(() =>
      validateAndClampSidecarSpec({
        image: "a/../evil",
        alias: "api",
        memory_mb: 32,
        cpus: 0.1,
        pids_limit: 64,
        read_only: true,
        verify_via_admin_sock: false,
      }),
    ).toThrow(SidecarConfigError)
  })

  it("waitForSidecarReady polls until admin.sock appears and fails fast if sidecar exits", async () => {
    let clock = 0
    const openSocket = vi
      .fn()
      .mockReturnValueOnce(null)
      .mockReturnValueOnce(null)
      // Return a real fd for /dev/null so fs.closeSync succeeds cleanly.
      .mockImplementationOnce(() => fs.openSync("/dev/null", "r"))
    const sleepFn = vi.fn(async (ms: number) => {
      clock += ms
    })

    await waitForSidecarReady(
      {
        containerName: "cnt-1",
        sidecarName: "cnt-1-sidecar",
        workingDir: TEST_WORK_DIR,
        verifyViaAdminSock: true,
      },
      {
        inspect: dockerState.inspect,
        openSocket,
        sleep: sleepFn,
        now: () => clock,
        timeoutMs: 1_000,
        pollIntervalMs: 50,
      },
    )

    expect(openSocket).toHaveBeenCalledTimes(3)
    expect(sleepFn).toHaveBeenCalledTimes(2)

    // Exited sidecar fails fast without sleeping.
    const exitedInspect = vi
      .fn()
      .mockResolvedValue({ exists: true, running: false })
    const neverSocket = vi.fn().mockReturnValue(null)
    const noSleep = vi.fn()
    await expect(
      waitForSidecarReady(
        {
          containerName: "cnt-2",
          sidecarName: "cnt-2-sidecar",
          workingDir: TEST_WORK_DIR,
          verifyViaAdminSock: true,
        },
        {
          inspect: exitedInspect,
          openSocket: neverSocket,
          sleep: noSleep,
        },
      ),
    ).rejects.toThrow(/exited before becoming ready/)
    expect(noSleep).not.toHaveBeenCalled()

    // Timeout when socket never binds.
    let timeoutClock = 0
    await expect(
      waitForSidecarReady(
        {
          containerName: "cnt-3",
          sidecarName: "cnt-3-sidecar",
          workingDir: TEST_WORK_DIR,
          verifyViaAdminSock: true,
        },
        {
          inspect: dockerState.inspect,
          openSocket: vi.fn().mockReturnValue(null),
          sleep: vi.fn(async (ms: number) => {
            timeoutClock += ms
          }),
          now: () => timeoutClock,
          timeoutMs: 150,
          pollIntervalMs: 50,
        },
      ),
    ).rejects.toThrow(/did not bind admin\.sock within 150ms/)
  })

  it("cleanupSidecarResources strictly removes learner -> sidecar -> network -> sidecar dir", async () => {
    const order: string[] = []
    dockerState.rm.mockImplementation(async (name: string) => {
      order.push(`rm:${name}`)
    })
    dockerState.networkRm.mockImplementation(async (net: string) => {
      order.push(`netrm:${net}`)
      return { ok: true }
    })

    const sidecarDir = path.join(TEST_WORK_DIR, "sidecars", "easyshell-c1")
    fs.mkdirSync(sidecarDir, { recursive: true })
    fs.writeFileSync(path.join(sidecarDir, "marker"), "1")

    const res = await cleanupSidecarResources({
      containerName: "easyshell-c1",
      sidecarName: "easyshell-c1-sidecar",
      networkName: "easyshell-net-1234abcd",
      workingDir: TEST_WORK_DIR,
    })

    expect(res).toEqual({ networkRemoved: true })
    expect(order).toEqual([
      "rm:easyshell-c1",
      "rm:easyshell-c1-sidecar",
      "netrm:easyshell-net-1234abcd",
    ])
    expect(fs.existsSync(sidecarDir)).toBe(false)
  })

  it("cleanupSidecarResources reports network removal failures without throwing", async () => {
    dockerState.networkRm.mockResolvedValueOnce({
      ok: false,
      error: "network has active endpoints",
    })

    const res = await cleanupSidecarResources({
      containerName: "easyshell-c2",
      sidecarName: "easyshell-c2-sidecar",
      networkName: "easyshell-net-busy",
      workingDir: TEST_WORK_DIR,
    })

    expect(res).toEqual({
      networkRemoved: false,
      networkError: "network has active endpoints",
    })
  })
})
