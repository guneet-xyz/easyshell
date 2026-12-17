import { describe, expect, it, vi } from "vitest"

vi.mock("../../../src/env", () => ({
  env: {
    WORKING_DIR: "/tmp/opencode/easyshell-fc-config-test",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

const {
  DEFAULT_FIRECRACKER_BOOT_TIMEOUT_MS,
  DEFAULT_FIRECRACKER_K8S_BOOT_TIMEOUT_MS,
  DEFAULT_FIRECRACKER_K8S_ROOTFS_SIZE_MB,
  DEFAULT_FIRECRACKER_MAX_ROOTFS_SIZE_MB,
  DEFAULT_FIRECRACKER_ROOTFS_SIZE_MB,
  MIN_FIRECRACKER_ROOTFS_SIZE_MB,
  resolveBootTimeoutMsForRuntime,
  resolveFirecrackerConfig,
  resolveRootfsSizeMbForRuntime,
} = await import("../../../src/runtime/firecracker/config")

describe("firecracker/config runtime rootfsSizeMb & bootTimeoutMs bounds", () => {
  it("resolves per-runtime defaults when requestedSizeMb is omitted", () => {
    const config = resolveFirecrackerConfig()
    expect(resolveRootfsSizeMbForRuntime(config, "linux-systemd")).toBe(
      DEFAULT_FIRECRACKER_ROOTFS_SIZE_MB,
    )
    expect(resolveRootfsSizeMbForRuntime(config, "k8s-cluster")).toBe(
      DEFAULT_FIRECRACKER_K8S_ROOTFS_SIZE_MB,
    )
    expect(config.maxRootfsSizeMb).toBe(DEFAULT_FIRECRACKER_MAX_ROOTFS_SIZE_MB)
  })

  it("unconditionally clamps default runtime rootfs size against maxRootfsSizeMb when requestedSizeMb is omitted", () => {
    // Host sets FIRECRACKER_MAX_ROOTFS_SIZE_MB=2048 without overriding k8sRootfsSizeMb (4096)
    const capped = resolveFirecrackerConfig({ maxRootfsSizeMb: 2048 })
    expect(resolveRootfsSizeMbForRuntime(capped, "k8s-cluster")).toBe(2048)
    expect(resolveRootfsSizeMbForRuntime(capped, "linux-systemd")).toBe(2048)

    // Even lower maxRootfsSizeMb clamps both linux-systemd and k8s-cluster defaults
    const tight = resolveFirecrackerConfig({ maxRootfsSizeMb: 1024 })
    expect(resolveRootfsSizeMbForRuntime(tight, "k8s-cluster")).toBe(1024)
    expect(resolveRootfsSizeMbForRuntime(tight, "linux-systemd")).toBe(1024)

    // Floor clamping still applies when defaults or overrides are below MIN_FIRECRACKER_ROOTFS_SIZE_MB
    const tiny = resolveFirecrackerConfig({
      rootfsSizeMb: 128,
      maxRootfsSizeMb: 2048,
    })
    expect(resolveRootfsSizeMbForRuntime(tiny, "linux-systemd")).toBe(
      MIN_FIRECRACKER_ROOTFS_SIZE_MB,
    )
  })

  it("clamps explicit requestedSizeMb to [MIN_FIRECRACKER_ROOTFS_SIZE_MB, maxRootfsSizeMb]", () => {
    const config = resolveFirecrackerConfig({ maxRootfsSizeMb: 4096 })
    expect(resolveRootfsSizeMbForRuntime(config, "linux-systemd", 256)).toBe(
      MIN_FIRECRACKER_ROOTFS_SIZE_MB,
    )
    expect(resolveRootfsSizeMbForRuntime(config, "linux-systemd", 3072)).toBe(
      3072,
    )
    expect(resolveRootfsSizeMbForRuntime(config, "k8s-cluster", 8192)).toBe(
      4096,
    )
  })

  it("resolves per-runtime bootTimeoutMs bounded by optional caller timeout", () => {
    const config = resolveFirecrackerConfig()
    expect(resolveBootTimeoutMsForRuntime(config, "linux-systemd")).toBe(
      DEFAULT_FIRECRACKER_BOOT_TIMEOUT_MS,
    )
    expect(resolveBootTimeoutMsForRuntime(config, "k8s-cluster")).toBe(
      DEFAULT_FIRECRACKER_K8S_BOOT_TIMEOUT_MS,
    )
    expect(resolveBootTimeoutMsForRuntime(config, "k8s-cluster", 30_000)).toBe(
      30_000,
    )
    expect(resolveBootTimeoutMsForRuntime(config, "k8s-cluster", 120_000)).toBe(
      DEFAULT_FIRECRACKER_K8S_BOOT_TIMEOUT_MS,
    )
  })
})
