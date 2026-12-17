import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../../../src/env", () => ({
  env: {
    WORKING_DIR: "/tmp/opencode/easyshell-fc-cache-test",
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

const { ensureGuestVmAgentContract, FirecrackerImageCache } =
  await import("../../../src/runtime/firecracker/image-cache")

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  const dir = fs.mkdtempSync(`/tmp/opencode/${prefix}-`)
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

const DIGEST_A = "a".repeat(64)
const DIGEST_B = "b".repeat(64)

describe("firecracker/image-cache", () => {
  it("stages /.easyshell-ro and easyshell-vm-agent.service without overwriting image-baked units", () => {
    const stageDir = makeTempDir("fc-stage")
    ensureGuestVmAgentContract(stageDir, 10789)

    expect(
      fs.statSync(path.join(stageDir, ".easyshell-ro")).isDirectory(),
    ).toBe(true)
    const unitPath = path.join(
      stageDir,
      "etc/systemd/system/easyshell-vm-agent.service",
    )
    const unitContent = fs.readFileSync(unitPath, "utf8")
    expect(unitContent).toContain("/dev/vdb")
    expect(unitContent).toContain("ro,noload,noatime,nosuid,nodev")
    expect(unitContent).toContain("/.easyshell-ro/entrypoint -mode vm-agent")
    expect(unitContent).toContain("vsock://:10789")
    expect(unitContent).toContain("-verify-shell /.easyshell-ro/busybox")

    const wantsLink = path.join(
      stageDir,
      "etc/systemd/system/multi-user.target.wants/easyshell-vm-agent.service",
    )
    expect(fs.readlinkSync(wantsLink)).toBe(
      "/etc/systemd/system/easyshell-vm-agent.service",
    )

    // Pre-existing unit is preserved
    fs.writeFileSync(unitPath, "[Unit]\nDescription=Custom\n")
    ensureGuestVmAgentContract(stageDir, 10789)
    expect(fs.readFileSync(unitPath, "utf8")).toBe(
      "[Unit]\nDescription=Custom\n",
    )
  })

  it("caches ext4 by OCI digest, pulls on local miss, and coalesces concurrent builds via singleflight", async () => {
    const dir = makeTempDir("fc-cache")
    const poolDir = path.join(dir, "pool")
    const agentDisk = path.join(dir, "agent.ext4")
    fs.writeFileSync(agentDisk, "fake-agent-ext4")

    let mkfsCalls = 0
    let pullCalls = 0
    let localPresent = false

    const runCmd = vi.fn(async (file: string, args: readonly string[]) => {
      if (file === "docker" && args[0] === "image" && args[1] === "inspect") {
        if (!localPresent) {
          return { stdout: "", stderr: "No such image", exitCode: 1 }
        }
        return { stdout: `sha256:${DIGEST_A}\n`, stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "pull") {
        pullCalls++
        localPresent = true
        return { stdout: "pulled\n", stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "create") {
        return { stdout: "tmp-cid-123\n", stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "export") {
        const outIdx = args.indexOf("-o")
        fs.writeFileSync(args[outIdx + 1]!, "tar-bytes")
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "rm") {
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "tar") {
        expect(args[0]).toBe("--numeric-owner")
        expect(args[1]).toBe("-xpf")
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "mkfs.ext4") {
        mkfsCalls++
        // Delay slightly so concurrent callers overlap on the in-flight build
        await new Promise((r) => setTimeout(r, 40))
        const target = args[args.length - 1]!
        fs.writeFileSync(target, "ext4-image-bytes")
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      return { stdout: "", stderr: `unexpected ${file}`, exitCode: 1 }
    })

    const cache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      dockerRegistry: "registry.example.com",
      rootfsSizeMb: 1,
      commandRunner: runCmd,
    })

    // Fire two concurrent prepareImage calls for the same image digest
    const [r1, r2] = await Promise.all([
      cache.prepareImage("easyshell-problems/systemd-lab:v1"),
      cache.prepareImage("easyshell-problems/systemd-lab:v1"),
    ])

    expect(pullCalls).toBe(1)
    expect(mkfsCalls).toBe(1) // Coalesced!
    expect(r1.digest).toBe(DIGEST_A)
    expect(r2.digest).toBe(DIGEST_A)
    expect(r1.ext4Path).toBe(path.join(poolDir, "images", `${DIGEST_A}.ext4`))
    expect(r1.fullImageRef).toBe(
      "registry.example.com/easyshell-problems/systemd-lab:v1",
    )
    expect(fs.existsSync(r1.ext4Path)).toBe(true)

    // Subsequent call hits disk cache immediately without mkfs.ext4
    const r3 = await cache.prepareImage("easyshell-problems/systemd-lab:v1")
    expect(r3.cached).toBe(true)
    expect(mkfsCalls).toBe(1)
    expect(
      cache.getPreparedImageForRef("easyshell-problems/systemd-lab:v1")
        ?.ext4Path,
    ).toBe(r1.ext4Path)
  })

  it("cleans up temp staging files, temp container, and lockfile atomically when mkfs.ext4 fails", async () => {
    const dir = makeTempDir("fc-cache-fail")
    const poolDir = path.join(dir, "pool")
    const agentDisk = path.join(dir, "agent.ext4")
    fs.writeFileSync(agentDisk, "fake-agent")

    const rmCalls: string[] = []
    const runCmd = vi.fn(async (file: string, args: readonly string[]) => {
      if (file === "docker" && args[0] === "image") {
        return { stdout: `sha256:${DIGEST_B}\n`, stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "create") {
        return { stdout: "cid-cleanup\n", stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "export") {
        const outIdx = args.indexOf("-o")
        fs.writeFileSync(args[outIdx + 1]!, "tar")
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "rm") {
        rmCalls.push(args[args.length - 1]!)
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "tar") {
        expect(args[0]).toBe("--numeric-owner")
        expect(args[1]).toBe("-xpf")
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "mkfs.ext4") {
        return { stdout: "", stderr: "no space left on device", exitCode: 1 }
      }
      return { stdout: "", stderr: "", exitCode: 1 }
    })

    const cache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      rootfsSizeMb: 1,
      commandRunner: runCmd,
    })

    await expect(
      cache.prepareImage("easyshell-problems/broken-lab"),
    ).rejects.toThrow(/mkfs\.ext4 failed.*no space left/)

    // Temp container was cleaned up
    expect(rmCalls).toEqual(["cid-cleanup"])
    // Zero partial ext4, staging dir, tar, or lockfile left behind!
    const leftover = fs.readdirSync(path.join(poolDir, "images"))
    expect(leftover).toEqual([])
  })

  it("invokes cp --reflink=<mode> --sparse=auto for CoW rootfs clones and validates agent.ext4", async () => {
    const dir = makeTempDir("fc-clone")
    const poolDir = path.join(dir, "pool")
    const baseExt4 = path.join(dir, "base.ext4")
    const destExt4 = path.join(dir, "instances/vm-1/rootfs.ext4")
    const agentDisk = path.join(dir, "agent.ext4")
    fs.writeFileSync(baseExt4, "base-ext4-data")
    fs.chmodSync(baseExt4, 0o444)

    const cpCalls: Array<{ file: string; args: readonly string[] }> = []
    const runCmd = vi.fn(async (file: string, args: readonly string[]) => {
      cpCalls.push({ file, args })
      if (file === "cp") {
        const src = args[args.length - 2]!
        const dst = args[args.length - 1]!
        fs.copyFileSync(src, dst)
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      return { stdout: "", stderr: "", exitCode: 1 }
    })

    const cache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      reflinkMode: "always",
      commandRunner: runCmd,
    })

    // Missing agent disk fails clearly
    expect(() => cache.ensureAgentDisk()).toThrow(/not found/)
    // Empty agent disk fails clearly
    fs.writeFileSync(agentDisk, "")
    expect(() => cache.ensureAgentDisk()).toThrow(/non-empty/)
    // Valid agent disk passes
    fs.writeFileSync(agentDisk, "ext4-agent-contents")
    expect(cache.ensureAgentDisk()).toBe(agentDisk)

    // CoW clone invokes cp --reflink=always --sparse=auto (GNU cp rejects --sparse=always with --reflink)
    await cache.cloneRootfs(baseExt4, destExt4)
    expect(cpCalls).toEqual([
      {
        file: "cp",
        args: ["--reflink=always", "--sparse=auto", "--", baseExt4, destExt4],
      },
    ])
    expect(fs.readFileSync(destExt4, "utf8")).toBe("base-ext4-data")
    expect(fs.statSync(destExt4).mode & 0o777).toBe(0o640)

    // Rejects invalid image refs and bad digests
    expect(() => cache.expandImageRef("bad/../image")).toThrow(/Invalid OCI/)
    expect(() => cache.getCachedImagePath("../escape")).toThrow(
      /Invalid SHA-256/,
    )

    // cloneRootfs rejects missing base image and cleans up on cp failure
    await expect(
      cache.cloneRootfs(path.join(dir, "nope.ext4"), destExt4),
    ).rejects.toThrow(/does not exist/)

    const failCache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      reflinkMode: "always",
      commandRunner: async () => ({
        stdout: "",
        stderr: "Operation not supported",
        exitCode: 1,
      }),
    })
    await expect(
      failCache.cloneRootfs(baseExt4, path.join(dir, "bad-clone.ext4")),
    ).rejects.toThrow(/CoW rootfs clone failed/)
  })

  it("waits on cross-process lockfile, handles lock timeout, pull failure, and bad digest", async () => {
    const dir = makeTempDir("fc-lock")
    const poolDir = path.join(dir, "pool")
    const agentDisk = path.join(dir, "agent.ext4")
    fs.writeFileSync(agentDisk, "agent")

    const cache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      lockTimeoutMs: 120,
      lockPollMs: 15,
      isPidAlive: () => true,
      commandRunner: async (file, args) => {
        if (file === "docker" && args[0] === "image") {
          return { stdout: `sha256:${DIGEST_A}\n`, stderr: "", exitCode: 0 }
        }
        return { stdout: "", stderr: "unexpected", exitCode: 1 }
      },
    })
    cache.ensureDirectories()

    // Simulate another live process holding the lockfile and finishing the ext4 file
    const lockPath = path.join(poolDir, "images", `.${DIGEST_A}.lock`)
    const finalPath = path.join(poolDir, "images", `${DIGEST_A}.ext4`)
    fs.writeFileSync(lockPath, "99999\n")
    setTimeout(() => {
      fs.writeFileSync(finalPath, "built-by-other-process")
      fs.rmSync(lockPath, { force: true })
    }, 30)

    const prepared = await cache.prepareImage("easyshell-problems/shared-lab")
    expect(prepared.cached).toBe(true)
    expect(prepared.ext4Path).toBe(finalPath)

    // Lock timeout when another live process never finishes
    const staleLock = path.join(poolDir, "images", `.${DIGEST_B}.lock`)
    fs.writeFileSync(staleLock, "88888\n")
    const timeoutCache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      lockTimeoutMs: 50,
      lockPollMs: 15,
      isPidAlive: () => true,
      commandRunner: async () => ({
        stdout: `sha256:${DIGEST_B}\n`,
        stderr: "",
        exitCode: 0,
      }),
    })
    await expect(
      timeoutCache.prepareImage("easyshell-problems/locked-lab"),
    ).rejects.toThrow(/Timed out waiting for image build lock/)

    // Stale lock recovery when previous owner PID is dead -> reclaims lock and builds!
    const deadPidCache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      rootfsSizeMb: 1,
      isPidAlive: () => false,
      commandRunner: async (file, args) => {
        if (file === "docker" && args[0] === "image") {
          return { stdout: `sha256:${DIGEST_B}\n`, stderr: "", exitCode: 0 }
        }
        if (file === "docker" && args[0] === "create") {
          return { stdout: "cid-recovered\n", stderr: "", exitCode: 0 }
        }
        if (file === "docker" && args[0] === "export") {
          fs.writeFileSync(args[args.indexOf("-o") + 1]!, "tar")
          return { stdout: "", stderr: "", exitCode: 0 }
        }
        if (file === "docker" && args[0] === "rm") {
          return { stdout: "", stderr: "", exitCode: 0 }
        }
        if (file === "tar") {
          return { stdout: "", stderr: "", exitCode: 0 }
        }
        if (file === "mkfs.ext4") {
          fs.writeFileSync(args[args.length - 1]!, "recovered-ext4")
          return { stdout: "", stderr: "", exitCode: 0 }
        }
        return { stdout: "", stderr: "unexpected", exitCode: 1 }
      },
    })
    const recovered = await deadPidCache.prepareImage(
      "easyshell-problems/recovered-lab",
    )
    expect(recovered.cached).toBe(false)
    expect(recovered.digest).toBe(DIGEST_B)
    expect(fs.existsSync(staleLock)).toBe(false)
    expect(fs.existsSync(recovered.ext4Path)).toBe(true)

    // Pull failure & bad digest errors
    const pullFailCache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      commandRunner: async (_f, args) => {
        if (args[0] === "pull") {
          return { stdout: "", stderr: "unauthorized", exitCode: 1 }
        }
        return { stdout: "", stderr: "missing", exitCode: 1 }
      },
    })
    await expect(
      pullFailCache.resolveImageDigest("easyshell-problems/private"),
    ).rejects.toThrow(/docker pull.*unauthorized/)

    const badDigestCache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      commandRunner: async () => ({
        stdout: "not-a-sha256\n",
        stderr: "",
        exitCode: 0,
      }),
    })
    await expect(
      badDigestCache.resolveImageDigest("easyshell-problems/weird"),
    ).rejects.toThrow(/Unexpected OCI image digest/)
  })

  it("keys cached ext4 artifacts cleanly by rootfsSizeMb so different sizes for the same digest never collide", async () => {
    const dir = makeTempDir("fc-size-key")
    const poolDir = path.join(dir, "pool")
    const agentDisk = path.join(dir, "agent.ext4")
    fs.writeFileSync(agentDisk, "agent")

    const mkfsTargets: string[] = []
    const runCmd = vi.fn(async (file: string, args: readonly string[]) => {
      if (file === "docker" && args[0] === "image") {
        return { stdout: `sha256:${DIGEST_A}\n`, stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "create") {
        return { stdout: "cid-size\n", stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "export") {
        fs.writeFileSync(args[args.indexOf("-o") + 1]!, "tar")
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "docker" && args[0] === "rm") {
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "tar") {
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      if (file === "mkfs.ext4") {
        const target = args[args.length - 1]!
        mkfsTargets.push(target)
        fs.writeFileSync(target, "ext4-bytes")
        return { stdout: "", stderr: "", exitCode: 0 }
      }
      return { stdout: "", stderr: `unexpected ${file}`, exitCode: 1 }
    })

    const cache = new FirecrackerImageCache({
      poolDir,
      agentDiskPath: agentDisk,
      rootfsSizeMb: 2,
      commandRunner: runCmd,
    })

    const defaultPrepared = await cache.prepareImage(
      "easyshell-problems/shared-digest:v1",
    )
    const largePrepared = await cache.prepareImage(
      "easyshell-problems/shared-digest:v1",
      { rootfsSizeMb: 4 },
    )

    expect(defaultPrepared.ext4Path).toBe(
      path.join(poolDir, "images", `${DIGEST_A}.ext4`),
    )
    expect(largePrepared.ext4Path).toBe(
      path.join(poolDir, "images", `${DIGEST_A}-4m.ext4`),
    )
    expect(defaultPrepared.ext4Path).not.toBe(largePrepared.ext4Path)
    expect(mkfsTargets).toHaveLength(2)

    expect(
      cache.getPreparedImageForRef("easyshell-problems/shared-digest:v1", 2)
        ?.ext4Path,
    ).toBe(defaultPrepared.ext4Path)
    expect(
      cache.getPreparedImageForRef("easyshell-problems/shared-digest:v1", 4)
        ?.ext4Path,
    ).toBe(largePrepared.ext4Path)
    expect(
      cache.getPreparedImageForRef("easyshell-problems/shared-digest:v1", 8),
    ).toBeUndefined()

    await expect(
      cache.prepareImage("easyshell-problems/shared-digest:v1", {
        rootfsSizeMb: 0,
      }),
    ).rejects.toThrow(/Invalid Firecracker rootfsSizeMb/)
  })
})
