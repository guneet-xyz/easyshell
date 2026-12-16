// ==========================================
// Unit tests for the Docker CLI adapter.
//
// We mock `node:child_process.execFile` and replace `node:util.promisify`
// with an identity passthrough so `execFileAsync` IS the mocked execFile.
// This lets us assert the exact argv array passed to docker — proving
// no shell interpolation happens — without spawning any real processes.
//
// `vi.hoisted` lets us mutate the mocked env across tests so we can cover
// both the DOCKER_REGISTRY-set and unset branches of expandImageName /
// ensureImageAvailable / dockerRun from a single mock factory.
//
// Behavior update (#598): replaced unconditional `--pull=always` (`pullArgs`)
// with `dockerImageExists` + `ensureImageAvailable` best-effort pull with
// local-cache fallback and `--pull=never` on `docker run`.
// ==========================================

import { beforeEach, describe, expect, it, vi } from "vitest"

const { envState, execFileMock, loggerMock } = vi.hoisted(() => ({
  envState: {
    DOCKER_REGISTRY: "" as string | undefined,
    RUNNER_ALLOW_BRIDGE_NETWORK: false,
  },
  execFileMock: vi.fn(),
  loggerMock: { debug: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}))

vi.mock("node:child_process", () => ({
  execFile: execFileMock,
}))
vi.mock("node:util", () => ({
  promisify: <T>(fn: T): T => fn,
}))
vi.mock("../../src/env", () => ({ env: envState }))
vi.mock("@easyshell/logger", () => ({
  createLogger: () => loggerMock,
}))

const {
  DEFAULT_CACHED_PULL_TIMEOUT_MS,
  DEFAULT_COLD_PULL_TIMEOUT_MS,
  dockerDiff,
  dockerExec,
  dockerHasReadOnlyMount,
  dockerImageExists,
  dockerInspect,
  dockerIsOomKilled,
  dockerKill,
  dockerNetworkCreateInternal,
  dockerNetworkListManaged,
  dockerNetworkRm,
  dockerPing,
  dockerPull,
  dockerRm,
  dockerRun,
  ensureImageAvailable,
  expandImageName,
  isSafeContainerName,
  isSafeImage,
  isSafeManagedNetworkName,
  isSafeNetworkAlias,
  listExpiredSessions,
} = await import("../../src/docker/cli")

describe("docker CLI adapter", () => {
  beforeEach(() => {
    execFileMock.mockReset()
    loggerMock.debug.mockReset()
    loggerMock.warn.mockReset()
    loggerMock.info.mockReset()
    loggerMock.error.mockReset()
    envState.DOCKER_REGISTRY = ""
    envState.RUNNER_ALLOW_BRIDGE_NETWORK = false
  })

  describe("expandImageName", () => {
    it("returns image as-is when no registry", () => {
      envState.DOCKER_REGISTRY = ""
      expect(expandImageName("easyshell-problems/foo-7")).toBe(
        "easyshell-problems/foo-7",
      )
    })

    it("returns image as-is when registry is undefined", () => {
      envState.DOCKER_REGISTRY = undefined
      expect(expandImageName("easyshell-problems/foo-7")).toBe(
        "easyshell-problems/foo-7",
      )
    })

    it("prefixes with the registry when registry is set", () => {
      envState.DOCKER_REGISTRY = "ghcr.io/myorg"
      expect(expandImageName("easyshell-problems/foo-7")).toBe(
        "ghcr.io/myorg/easyshell-problems/foo-7",
      )
    })
  })

  describe("dockerImageExists", () => {
    it("returns true when docker image inspect exits 0 with non-empty image ID", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock.mockResolvedValue({
        stdout: "sha256:abcdef1234567890\n",
        stderr: "",
      })

      const exists = await dockerImageExists("easyshell-problems/foo-7")

      expect(exists).toBe(true)
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        [
          "image",
          "inspect",
          "--format",
          "{{.Id}}",
          "cr.example/easyshell-problems/foo-7",
        ],
        {
          timeout: 5_000,
          maxBuffer: 64 * 1024,
          killSignal: "SIGKILL",
        },
      )
    })

    it("returns false when docker image inspect returns empty stdout", async () => {
      execFileMock.mockResolvedValue({ stdout: "   \n", stderr: "" })
      expect(await dockerImageExists("easyshell-problems/foo-7")).toBe(false)
    })

    it("returns false when image is missing or inspect fails/times out", async () => {
      execFileMock.mockRejectedValueOnce(
        Object.assign(new Error("exit 1"), {
          stderr: "Error: No such image: easyshell-problems/foo-7",
        }),
      )
      expect(await dockerImageExists("easyshell-problems/foo-7")).toBe(false)

      execFileMock.mockRejectedValueOnce(
        Object.assign(new Error("killed"), { killed: true, signal: "SIGKILL" }),
      )
      expect(await dockerImageExists("easyshell-problems/foo-7")).toBe(false)
    })

    it("returns false without invoking docker for unsafe image names", async () => {
      expect(await dockerImageExists("--privileged")).toBe(false)
      expect(await dockerImageExists("a/../b")).toBe(false)
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  describe("ensureImageAvailable", () => {
    it("skips pull and returns { source: 'local' } when DOCKER_REGISTRY is unset", async () => {
      envState.DOCKER_REGISTRY = ""
      expect(await ensureImageAvailable("easyshell-problems/foo-7")).toEqual({
        source: "local",
      })
      envState.DOCKER_REGISTRY = undefined
      expect(await ensureImageAvailable("easyshell-problems/foo-7")).toEqual({
        source: "local",
      })
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("pulls fresh uncached image using coldPullTimeoutMs (120_000) and returns { source: 'pulled' }", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock
        .mockRejectedValueOnce(new Error("No such image")) // docker image inspect
        .mockResolvedValueOnce({ stdout: "", stderr: "" }) // docker pull

      const res = await ensureImageAvailable("easyshell-problems/foo-7")

      expect(res).toEqual({ source: "pulled" })
      expect(execFileMock).toHaveBeenCalledTimes(2)
      expect(execFileMock).toHaveBeenNthCalledWith(
        1,
        "docker",
        [
          "image",
          "inspect",
          "--format",
          "{{.Id}}",
          "cr.example/easyshell-problems/foo-7",
        ],
        expect.objectContaining({ timeout: 5_000, killSignal: "SIGKILL" }),
      )
      expect(execFileMock).toHaveBeenNthCalledWith(
        2,
        "docker",
        ["pull", "--quiet", "cr.example/easyshell-problems/foo-7"],
        { timeout: DEFAULT_COLD_PULL_TIMEOUT_MS, killSignal: "SIGKILL" },
      )
      expect(DEFAULT_COLD_PULL_TIMEOUT_MS).toBe(120_000)
    })

    it("uses snappy cachedPullTimeoutMs (15_000) when image exists locally and pull succeeds", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock
        .mockResolvedValueOnce({ stdout: "sha256:cached123\n", stderr: "" }) // docker image inspect
        .mockResolvedValueOnce({ stdout: "", stderr: "" }) // docker pull

      const res = await ensureImageAvailable("easyshell-problems/foo-7")

      expect(res).toEqual({ source: "pulled" })
      expect(execFileMock).toHaveBeenNthCalledWith(
        2,
        "docker",
        ["pull", "--quiet", "cr.example/easyshell-problems/foo-7"],
        { timeout: DEFAULT_CACHED_PULL_TIMEOUT_MS, killSignal: "SIGKILL" },
      )
      expect(DEFAULT_CACHED_PULL_TIMEOUT_MS).toBe(15_000)
    })

    it("falls back to local cache with structured warning when pull fails with 502 Bad Gateway", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock
        .mockResolvedValueOnce({ stdout: "sha256:cached123\n", stderr: "" }) // docker image inspect
        .mockRejectedValueOnce(
          Object.assign(new Error("Command failed"), {
            stderr:
              "Error response from daemon: received unexpected HTTP status: 502 Bad Gateway\n",
          }),
        )

      const res = await ensureImageAvailable("easyshell-problems/foo-7")

      expect(res).toEqual({ source: "cache" })
      expect(loggerMock.warn).toHaveBeenCalledWith(
        {
          image: "cr.example/easyshell-problems/foo-7",
          error:
            "Error response from daemon: received unexpected HTTP status: 502 Bad Gateway",
          timeout_ms: 15_000,
        },
        "runner.docker.pull-fallback-to-cache",
      )
    })

    it("falls back to local cache when pull times out against an unreachable registry", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock
        .mockResolvedValueOnce({ stdout: "sha256:cached123\n", stderr: "" }) // docker image inspect
        .mockRejectedValueOnce(
          Object.assign(new Error("killed"), {
            killed: true,
            signal: "SIGKILL",
          }),
        )

      const res = await ensureImageAvailable("easyshell-problems/foo-7", {
        cachedPullTimeoutMs: 8_000,
      })

      expect(res).toEqual({ source: "cache" })
      expect(execFileMock).toHaveBeenNthCalledWith(
        2,
        "docker",
        ["pull", "--quiet", "cr.example/easyshell-problems/foo-7"],
        { timeout: 8_000, killSignal: "SIGKILL" },
      )
      expect(loggerMock.warn).toHaveBeenCalledWith(
        {
          image: "cr.example/easyshell-problems/foo-7",
          error: "image pull timed out after 8000ms",
          timeout_ms: 8_000,
        },
        "runner.docker.pull-fallback-to-cache",
      )
    })

    it("throws the pull error cleanly when pull fails and image is NOT cached locally", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock
        .mockRejectedValueOnce(new Error("No such image")) // docker image inspect
        .mockRejectedValueOnce(
          Object.assign(new Error("Command failed"), {
            stderr:
              "Error response from daemon: received unexpected HTTP status: 502 Bad Gateway\n",
          }),
        )

      await expect(
        ensureImageAvailable("easyshell-problems/missing-7", {
          coldPullTimeoutMs: 60_000,
        }),
      ).rejects.toThrow(/502 Bad Gateway/)

      expect(execFileMock).toHaveBeenNthCalledWith(
        2,
        "docker",
        ["pull", "--quiet", "cr.example/easyshell-problems/missing-7"],
        { timeout: 60_000, killSignal: "SIGKILL" },
      )
      expect(loggerMock.warn).not.toHaveBeenCalledWith(
        expect.anything(),
        "runner.docker.pull-fallback-to-cache",
      )
    })

    it("rejects unsafe image names without invoking docker when registry is set", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      await expect(ensureImageAvailable("a/../b")).rejects.toThrow(
        /invalid image name/,
      )
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  describe("dockerKill", () => {
    it("calls docker container kill with argv array (no shell)", async () => {
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })

      const result = await dockerKill("test-container")

      expect(execFileMock).toHaveBeenCalledTimes(1)
      expect(execFileMock).toHaveBeenCalledWith("docker", [
        "container",
        "kill",
        "test-container",
      ])
      expect(result).toEqual({ ok: true })
    })

    it("returns ok:false with error message on failure", async () => {
      execFileMock.mockRejectedValue(
        new Error("No such container: missing-container"),
      )

      const result = await dockerKill("missing-container")

      expect(result.ok).toBe(false)
      expect(result.error).toContain("No such container")
    })
  })

  describe("dockerInspect", () => {
    it("returns running:true when container is running", async () => {
      execFileMock.mockResolvedValue({ stdout: "true\n", stderr: "" })

      const result = await dockerInspect("running-container")

      expect(execFileMock).toHaveBeenCalledWith("docker", [
        "inspect",
        "--format",
        "{{.State.Running}}",
        "running-container",
      ])
      expect(result).toEqual({ exists: true, running: true })
    })

    it("returns exists:true running:false when container is stopped", async () => {
      execFileMock.mockResolvedValue({ stdout: "false\n", stderr: "" })

      const result = await dockerInspect("stopped-container")

      expect(result).toEqual({ exists: true, running: false })
    })

    it("returns exists:false when container not found", async () => {
      execFileMock.mockRejectedValue(new Error("No such object: missing"))

      const result = await dockerInspect("missing")

      expect(result).toEqual({ exists: false, running: false })
    })

    it("throws, rather than reporting the container gone, when the engine fails", async () => {
      execFileMock.mockRejectedValue(
        Object.assign(new Error("exit 1"), {
          stderr:
            "Cannot connect to the Docker daemon at unix:///run/dind/docker.sock",
        }),
      )

      await expect(dockerInspect("easyshell-x")).rejects.toThrow(
        /Cannot connect to the Docker daemon/,
      )
    })
  })

  describe("dockerIsOomKilled", () => {
    it("returns true when Docker reports State.OOMKilled=true", async () => {
      execFileMock.mockResolvedValue({ stdout: "true\n", stderr: "" })

      const result = await dockerIsOomKilled("oom-container")

      expect(execFileMock).toHaveBeenCalledWith("docker", [
        "inspect",
        "--format",
        "{{.State.OOMKilled}}",
        "oom-container",
      ])
      expect(result).toBe(true)
    })

    it("returns false for non-OOM, missing, or unsafe container names", async () => {
      execFileMock.mockResolvedValueOnce({ stdout: "false\n", stderr: "" })
      expect(await dockerIsOomKilled("normal-container")).toBe(false)

      execFileMock.mockRejectedValueOnce(new Error("No such object"))
      expect(await dockerIsOomKilled("gone-container")).toBe(false)

      execFileMock.mockClear()
      expect(await dockerIsOomKilled("bad;name")).toBe(false)
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  describe("dockerRm", () => {
    it("calls docker rm -f with argv array (no shell)", async () => {
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })

      await dockerRm("doomed-container")

      expect(execFileMock).toHaveBeenCalledWith("docker", [
        "rm",
        "-f",
        "doomed-container",
      ])
    })

    it("does not throw when container is already gone", async () => {
      execFileMock.mockRejectedValue(new Error("No such container"))

      await expect(dockerRm("ghost-container")).resolves.toBeUndefined()
    })
  })

  describe("dockerRun", () => {
    it("builds a session-mode argv with detach + bind mount (no shell)", async () => {
      execFileMock.mockResolvedValue({ stdout: "abc123\n", stderr: "" })

      const result = await dockerRun({
        containerName: "easyshell-session-x",
        image: "easyshell-problems/foo-7",
        mode: "session",
        detach: true,
        extraVolumes: [
          "/tmp/easyshell/sessions/easyshell-session-x:/tmp/easyshell",
        ],
      })

      expect(result).toEqual({ stdout: "abc123\n", stderr: "", exitCode: 0 })
      expect(execFileMock).toHaveBeenCalledTimes(1)

      const [bin, argv] = execFileMock.mock.calls[0] as [string, string[]]
      expect(bin).toBe("docker")
      expect(argv).toEqual([
        "run",
        "--rm",
        "--name",
        "easyshell-session-x",
        "--network",
        "none",
        "--pids-limit",
        "256",
        "--ulimit",
        "fsize=16777216",
        "--ulimit",
        "core=0",
        "-m",
        "64m",
        "--cpus",
        "0.1",
        "--label",
        "easyshell.mode=session",
        "-d",
        "-v",
        "/tmp/easyshell/sessions/easyshell-session-x:/tmp/easyshell",
        "easyshell-problems/foo-7",
        "-mode",
        "session",
      ])
    })

    it("builds a submission-mode argv with two volume mounts (no shell, no -d)", async () => {
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })

      await dockerRun({
        containerName: "easyshell-foo-7-submission-42-deadbeef",
        image: "easyshell-problems/foo-7",
        mode: "submission",
        extraVolumes: [
          "/tmp/easyshell/submissions/x/input.sh:/input.sh",
          "/tmp/easyshell/submissions/x/output.json:/output.json",
        ],
      })

      const [, argv] = execFileMock.mock.calls[0] as [string, string[]]
      expect(argv).not.toContain("-d")
      expect(argv).toContain("-v")
      expect(argv.filter((a) => a === "-v")).toHaveLength(2)
      expect(argv).toContain("/tmp/easyshell/submissions/x/input.sh:/input.sh")
      expect(argv).toContain(
        "/tmp/easyshell/submissions/x/output.json:/output.json",
      )
      expect(argv[argv.length - 2]).toBe("-mode")
      expect(argv[argv.length - 1]).toBe("submission")
    })

    it("ensures image via best-effort pull and runs with --pull=never (never --pull=always) when DOCKER_REGISTRY is set", async () => {
      envState.DOCKER_REGISTRY = "ghcr.io/myorg"
      execFileMock
        .mockRejectedValueOnce(new Error("No such image")) // docker image inspect (cold)
        .mockResolvedValueOnce({ stdout: "", stderr: "" }) // docker pull
        .mockResolvedValueOnce({ stdout: "cid\n", stderr: "" }) // docker run

      const res = await dockerRun({
        containerName: "easyshell-session-x",
        image: "easyshell-problems/foo-7",
        mode: "session",
        detach: true,
      })

      expect(res.exitCode).toBe(0)
      expect(execFileMock).toHaveBeenCalledTimes(3)
      const [, runArgv] = execFileMock.mock.calls[2] as [string, string[]]
      expect(runArgv).toContain("--pull=never")
      expect(runArgv).not.toContain("--pull=always")
      expect(runArgv).toContain("ghcr.io/myorg/easyshell-problems/foo-7")
      expect(runArgv).not.toContain("easyshell-problems/foo-7")
    })

    it("falls back to locally cached image and starts container cleanly when registry pull fails with 502", async () => {
      envState.DOCKER_REGISTRY = "ghcr.io/myorg"
      execFileMock
        .mockResolvedValueOnce({ stdout: "sha256:cached123\n", stderr: "" }) // docker image inspect (cached)
        .mockRejectedValueOnce(
          Object.assign(new Error("pull failed"), {
            stderr: "502 Bad Gateway\n",
          }),
        ) // docker pull fails
        .mockResolvedValueOnce({ stdout: "cid-from-cache\n", stderr: "" }) // docker run succeeds

      const res = await dockerRun({
        containerName: "easyshell-session-cached",
        image: "easyshell-problems/foo-7",
        mode: "session",
        detach: true,
      })

      expect(res).toEqual({
        stdout: "cid-from-cache\n",
        stderr: "",
        exitCode: 0,
      })
      expect(loggerMock.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          image: "ghcr.io/myorg/easyshell-problems/foo-7",
          error: "502 Bad Gateway",
        }),
        "runner.docker.pull-fallback-to-cache",
      )
      const [, runArgv] = execFileMock.mock.calls[2] as [string, string[]]
      expect(runArgv).toContain("--pull=never")
      expect(runArgv).not.toContain("--pull=always")
    })

    it("falls back to locally cached sidecar image when registry pull fails", async () => {
      envState.DOCKER_REGISTRY = "ghcr.io/myorg"
      execFileMock
        .mockResolvedValueOnce({ stdout: "sha256:sidecar123\n", stderr: "" }) // docker image inspect (cached)
        .mockRejectedValueOnce(
          Object.assign(new Error("pull failed"), {
            stderr: "502 Bad Gateway\n",
          }),
        ) // docker pull fails
        .mockResolvedValueOnce({ stdout: "sc-cid\n", stderr: "" }) // docker run succeeds

      const res = await dockerRun({
        containerName: "easyshell-1-sidecar",
        image: "easyshell-problems/get-it-curl-1-sidecar",
        mode: "sidecar",
        passEntrypointMode: false,
        autoRemove: false,
        detach: true,
        managedNetwork: "easyshell-net-abcd1234",
        networkAlias: "api",
      })

      expect(res.exitCode).toBe(0)
      expect(loggerMock.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          image: "ghcr.io/myorg/easyshell-problems/get-it-curl-1-sidecar",
        }),
        "runner.docker.pull-fallback-to-cache",
      )
      const [, runArgv] = execFileMock.mock.calls[2] as [string, string[]]
      expect(runArgv).toContain("--pull=never")
      expect(runArgv).not.toContain("--pull=always")
    })

    it("throws cleanly without invoking docker run when pull fails and image is NOT cached locally", async () => {
      envState.DOCKER_REGISTRY = "ghcr.io/myorg"
      execFileMock
        .mockRejectedValueOnce(new Error("No such image")) // docker image inspect (miss)
        .mockRejectedValueOnce(
          Object.assign(new Error("pull failed"), {
            stderr: "manifest unknown\n",
          }),
        ) // docker pull fails

      await expect(
        dockerRun({
          containerName: "easyshell-session-miss",
          image: "easyshell-problems/missing-7",
          mode: "session",
          detach: true,
        }),
      ).rejects.toThrow(/manifest unknown/)

      // Must NOT invoke `docker run` after uncached pull failure.
      expect(execFileMock).toHaveBeenCalledTimes(2)
    })

    it("returns non-zero exit code and captures stderr on docker failure", async () => {
      const err = Object.assign(new Error("Command failed"), {
        stdout: "",
        stderr: "Error response from daemon: pull access denied\n",
        code: 125,
      })
      execFileMock.mockRejectedValue(err)

      const result = await dockerRun({
        containerName: "fail",
        image: "missing-image",
        mode: "session",
      })

      expect(result.exitCode).toBe(125)
      expect(result.stderr).toContain("pull access denied")
      expect(loggerMock.warn).toHaveBeenCalledWith(
        expect.objectContaining({ exit_code: 125 }),
        "docker.run.failed",
      )
    })

    it("falls back to exit code 1 and error message when err has no code/stderr", async () => {
      execFileMock.mockRejectedValue(new Error("spawn ENOENT docker"))

      const result = await dockerRun({
        containerName: "no-docker",
        image: "img",
        mode: "session",
      })

      expect(result.exitCode).toBe(1)
      expect(result.stderr).toBe("spawn ENOENT docker")
    })

    it("honors custom memoryMb, numeric cpus, and bridge networkMode when enabled", async () => {
      envState.RUNNER_ALLOW_BRIDGE_NETWORK = true
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })

      await dockerRun({
        containerName: "custom-mb",
        image: "img",
        mode: "submission",
        memoryMb: 512,
        cpus: 1,
        networkMode: "bridge",
      })

      const [, argv] = execFileMock.mock.calls[0] as [string, string[]]
      expect(argv[argv.indexOf("-m") + 1]).toBe("512m")
      expect(argv[argv.indexOf("--cpus") + 1]).toBe("1")
      expect(argv[argv.indexOf("--network") + 1]).toBe("bridge")
    })

    it("refuses bridge networkMode without invoking docker when RUNNER_ALLOW_BRIDGE_NETWORK is false", async () => {
      envState.RUNNER_ALLOW_BRIDGE_NETWORK = false

      const result = await dockerRun({
        containerName: "no-bridge",
        image: "img",
        mode: "session",
        networkMode: "bridge",
      })

      expect(result.exitCode).toBe(1)
      expect(result.stderr).toMatch(/bridge/)
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("honors custom memory and cpus overrides", async () => {
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })

      await dockerRun({
        containerName: "custom",
        image: "img",
        mode: "submission",
        memory: "256m",
        cpus: "0.5",
      })

      const [, argv] = execFileMock.mock.calls[0] as [string, string[]]
      const memIdx = argv.indexOf("-m")
      const cpuIdx = argv.indexOf("--cpus")
      expect(argv[memIdx + 1]).toBe("256m")
      expect(argv[cpuIdx + 1]).toBe("0.5")
    })

    it("supports detached hold entrypointMode with autoRemove: false and read-only mount", async () => {
      execFileMock.mockResolvedValue({ stdout: "cid\n", stderr: "" })

      await dockerRun({
        containerName: "easyshell-sub-hold",
        image: "easyshell-problems/foo-7",
        mode: "submission",
        entrypointMode: "hold",
        detach: true,
        autoRemove: false,
        extraVolumes: ["/tmp/easyshell/submissions/x/input.sh:/input.sh:ro"],
        pull: false,
      })

      const [, argv] = execFileMock.mock.calls[0] as [string, string[]]
      expect(argv).not.toContain("--rm")
      expect(argv).toContain("-d")
      expect(argv).toContain("easyshell.mode=submission")
      expect(argv).toContain(
        "/tmp/easyshell/submissions/x/input.sh:/input.sh:ro",
      )
      expect(argv[argv.length - 2]).toBe("-mode")
      expect(argv[argv.length - 1]).toBe("hold")
    })

    it("flattens extraEnv entries with --env tokens", async () => {
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })

      await dockerRun({
        containerName: "envy",
        image: "img",
        mode: "submission",
        extraEnv: ["FOO=bar", "BAZ=qux"],
      })

      const [, argv] = execFileMock.mock.calls[0] as [string, string[]]
      expect(argv.filter((a) => a === "--env")).toHaveLength(2)
      expect(argv).toContain("FOO=bar")
      expect(argv).toContain("BAZ=qux")
    })
  })

  describe("sandbox hardening", () => {
    it("validates container names and image references", () => {
      for (const ok of ["easyshell-say-hello-1-session-42", "a", "x.y_z-1"])
        expect(isSafeContainerName(ok)).toBe(true)
      for (const bad of [
        "",
        "-rm",
        "x;id",
        "../etc",
        "a/b",
        "A",
        "x y",
        "a".repeat(129),
      ])
        expect(isSafeContainerName(bad)).toBe(false)
      for (const ok of [
        "easyshell-problems/foo-7",
        "cr.guneet.dev/easyshell-problems/foo-7",
        "localhost:5000/a/b@sha256:abc",
      ])
        expect(isSafeImage(ok)).toBe(true)
      for (const bad of ["", "--privileged", "x;id", "a/../b", "a b"])
        expect(isSafeImage(bad)).toBe(false)
    })

    it("refuses unsafe names without invoking docker", async () => {
      const result = await dockerRun({
        containerName: "x;id",
        image: "easyshell-problems/foo-7",
        mode: "session",
      })
      expect(result.exitCode).toBe(1)
      expect(await dockerKill("--all")).toEqual({
        ok: false,
        error: "invalid container name",
      })
      expect(await dockerInspect("a/../b")).toEqual({
        exists: false,
        running: false,
      })
      await dockerRm("$(id)")
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("adds labels and a timeout, and removes the container when it expires", async () => {
      const killed = Object.assign(new Error("killed"), {
        killed: true,
        signal: "SIGTERM",
      })
      execFileMock
        .mockRejectedValueOnce(killed)
        .mockResolvedValue({ stdout: "", stderr: "" })

      const result = await dockerRun({
        containerName: "easyshell-foo-7-submission-1",
        image: "easyshell-problems/foo-7",
        mode: "submission",
        labels: { "easyshell.session-expires": "123" },
        timeoutMs: 5000,
      })

      expect(result.exitCode).toBe(124)
      const [, argv, options] = execFileMock.mock.calls[0] as [
        string,
        string[],
        { timeout: number },
      ]
      expect(argv).toEqual(
        expect.arrayContaining(["--network", "none", "--pids-limit", "256"]),
      )
      expect(argv).toContain("easyshell.session-expires=123")
      expect(options.timeout).toBe(5000)
      expect(execFileMock).toHaveBeenLastCalledWith("docker", [
        "rm",
        "-f",
        "easyshell-foo-7-submission-1",
      ])
    })

    it("lists only expired, well-formed session containers", async () => {
      execFileMock.mockResolvedValue({
        stdout:
          "old-session 100\nfresh-session 9999999999\nno-label \nBAD;name 1\n",
        stderr: "",
      })
      expect(await listExpiredSessions(200_000)).toEqual(["old-session"])
      const [, argv] = execFileMock.mock.calls[0] as [string, string[]]
      expect(argv).toEqual(
        expect.arrayContaining(["--filter", "label=easyshell.mode=session"]),
      )
    })
  })

  describe("separate pull", () => {
    it("is a no-op without a registry", async () => {
      expect(await dockerPull("easyshell-problems/foo-7", 1000)).toEqual({
        ok: true,
      })
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("pulls the registry image, and runs with --pull=never when asked", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })
      expect(await dockerPull("easyshell-problems/foo-7", 1000)).toEqual({
        ok: true,
      })
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        ["pull", "--quiet", "cr.example/easyshell-problems/foo-7"],
        { timeout: 1000, killSignal: "SIGKILL" },
      )
      await dockerRun({
        containerName: "easyshell-x",
        image: "easyshell-problems/foo-7",
        mode: "submission",
        pull: false,
      })
      const [, argv] = execFileMock.mock.calls[1] as [string, string[]]
      expect(argv).toContain("--pull=never")
      expect(argv).not.toContain("--pull=always")
    })

    it("reports a failed pull", async () => {
      envState.DOCKER_REGISTRY = "cr.example"
      execFileMock.mockRejectedValue(
        Object.assign(new Error("x"), { stderr: "manifest unknown" }),
      )
      expect(await dockerPull("easyshell-problems/foo-7", 1000)).toEqual({
        ok: false,
        error: "manifest unknown",
      })
    })
  })

  describe("user-caused run failures", () => {
    it("kills the CLI with SIGKILL on timeout", async () => {
      execFileMock.mockResolvedValue({ stdout: "", stderr: "" })
      await dockerRun({
        containerName: "easyshell-x",
        image: "easyshell-problems/foo-7",
        mode: "submission",
        timeoutMs: 1000,
      })
      const [, , options] = execFileMock.mock.calls[0] as [
        string,
        string[],
        { killSignal: string },
      ]
      expect(options.killSignal).toBe("SIGKILL")
    })

    it("reports oversized output and removes the container", async () => {
      execFileMock
        .mockRejectedValueOnce(
          Object.assign(new Error("maxBuffer"), {
            code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
          }),
        )
        .mockResolvedValue({ stdout: "", stderr: "" })
      const result = await dockerRun({
        containerName: "easyshell-x",
        image: "easyshell-problems/foo-7",
        mode: "submission",
      })
      expect(result).toMatchObject({ outputTooLarge: true })
      expect(execFileMock).toHaveBeenLastCalledWith("docker", [
        "rm",
        "-f",
        "easyshell-x",
      ])
    })

    it("flags oomKilled when docker run exits with code 137", async () => {
      execFileMock.mockRejectedValueOnce(
        Object.assign(new Error("Command failed"), {
          stdout: "",
          stderr: "",
          code: 137,
        }),
      )

      const result = await dockerRun({
        containerName: "easyshell-oom",
        image: "easyshell-problems/foo-7",
        mode: "submission",
      })

      expect(result).toEqual({
        stdout: "",
        stderr: "",
        exitCode: 137,
        oomKilled: true,
      })
    })
  })

  describe("dockerExec", () => {
    it("runs docker exec without -i when stdin is omitted", async () => {
      execFileMock.mockResolvedValue({ stdout: "ok\n", stderr: "" })

      const result = await dockerExec({
        containerName: "easyshell-sess-1",
        command: ["/verify.sh"],
        timeoutMs: 10_000,
      })

      expect(result).toEqual({ stdout: "ok\n", stderr: "", exitCode: 0 })
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        ["exec", "easyshell-sess-1", "/verify.sh"],
        {
          timeout: 10_000,
          maxBuffer: 1024 * 1024,
          killSignal: "SIGKILL",
        },
      )
    })

    it("passes -i and pipes stdin to child.stdin then ends it (argv-only)", async () => {
      const stdinOn = vi.fn()
      const stdinWrite = vi.fn()
      const stdinEnd = vi.fn()

      execFileMock.mockImplementation(
        (
          _bin: string,
          _argv: string[],
          _opts: unknown,
          cb: (err: Error | null, stdout: string, stderr: string) => void,
        ) => {
          queueMicrotask(() => cb(null, '{"passed":true}\n', ""))
          return {
            stdin: { on: stdinOn, write: stdinWrite, end: stdinEnd },
          }
        },
      )

      const script = "#!/bin/sh\necho '{\"passed\":true}'\n"
      const result = await dockerExec({
        containerName: "easyshell-sess-stdin",
        command: ["sh", "-s"],
        stdin: script,
        timeoutMs: 12_000,
        maxOutputBytes: 512 * 1024,
      })

      expect(result).toEqual({
        stdout: '{"passed":true}\n',
        stderr: "",
        exitCode: 0,
      })
      expect(execFileMock).toHaveBeenCalledTimes(1)
      const [bin, argv, opts] = execFileMock.mock.calls[0] as [
        string,
        string[],
        { timeout: number; maxBuffer: number; killSignal: string },
      ]
      expect(bin).toBe("docker")
      expect(argv).toEqual(["exec", "-i", "easyshell-sess-stdin", "sh", "-s"])
      expect(opts).toEqual({
        timeout: 12_000,
        maxBuffer: 512 * 1024,
        killSignal: "SIGKILL",
      })
      expect(stdinOn).toHaveBeenCalledWith("error", expect.any(Function))
      expect(stdinWrite).toHaveBeenCalledWith(script)
      expect(stdinEnd).toHaveBeenCalledTimes(1)
    })

    it("returns timedOut:true without removing the container when stdin exec times out", async () => {
      const stdinEnd = vi.fn()
      execFileMock.mockImplementation(
        (
          _bin: string,
          _argv: string[],
          _opts: unknown,
          cb: (err: Error | null, stdout: string, stderr: string) => void,
        ) => {
          queueMicrotask(() =>
            cb(
              Object.assign(new Error("killed"), {
                killed: true,
                signal: "SIGKILL",
              }),
              "partial",
              "",
            ),
          )
          return {
            stdin: { on: vi.fn(), write: vi.fn(), end: stdinEnd },
          }
        },
      )

      const result = await dockerExec({
        containerName: "easyshell-sess-timeout",
        command: ["sh", "-s"],
        stdin: "sleep 60\n",
        timeoutMs: 2_000,
      })

      expect(result).toEqual({
        stdout: "partial",
        stderr: "timed out",
        exitCode: 124,
        timedOut: true,
      })
      // Never calls docker rm on an exec timeout.
      expect(execFileMock).toHaveBeenCalledTimes(1)
    })

    it("returns outputTooLarge:true when stdin exec exceeds maxOutputBytes", async () => {
      execFileMock.mockImplementation(
        (
          _bin: string,
          _argv: string[],
          _opts: unknown,
          cb: (err: Error | null, stdout: string, stderr: string) => void,
        ) => {
          queueMicrotask(() =>
            cb(
              Object.assign(new Error("maxBuffer"), {
                code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
              }),
              "",
              "",
            ),
          )
          return {
            stdin: { on: vi.fn(), write: vi.fn(), end: vi.fn() },
          }
        },
      )

      const result = await dockerExec({
        containerName: "easyshell-sess-big",
        command: ["sh", "-s"],
        stdin: "yes\n",
      })

      expect(result).toEqual({
        stdout: "",
        stderr: "output too large",
        exitCode: 1,
        outputTooLarge: true,
      })
    })

    it("preserves non-zero exit code, stdout, and stderr for stdin exec", async () => {
      execFileMock.mockImplementation(
        (
          _bin: string,
          _argv: string[],
          _opts: unknown,
          cb: (err: Error | null, stdout: string, stderr: string) => void,
        ) => {
          queueMicrotask(() =>
            cb(
              Object.assign(new Error("exit 2"), { code: 2 }),
              '{"passed":false}\n',
              "check failed\n",
            ),
          )
          return {
            stdin: { on: vi.fn(), write: vi.fn(), end: vi.fn() },
          }
        },
      )

      const result = await dockerExec({
        containerName: "easyshell-sess-fail",
        command: ["sh", "-s"],
        stdin: "exit 2\n",
      })

      expect(result).toEqual({
        stdout: '{"passed":false}\n',
        stderr: "check failed\n",
        exitCode: 2,
      })
    })

    it("passes -w <workdir> when workdir is provided and refuses unsafe workdir", async () => {
      execFileMock.mockResolvedValue({ stdout: "hi\n", stderr: "" })

      const ok = await dockerExec({
        containerName: "easyshell-sub-1",
        command: ["sh", "/input.sh"],
        workdir: "/home",
        timeoutMs: 10_000,
      })
      expect(ok).toEqual({ stdout: "hi\n", stderr: "", exitCode: 0 })
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        ["exec", "-w", "/home", "easyshell-sub-1", "sh", "/input.sh"],
        {
          timeout: 10_000,
          maxBuffer: 1024 * 1024,
          killSignal: "SIGKILL",
        },
      )

      execFileMock.mockClear()
      const bad = await dockerExec({
        containerName: "easyshell-sub-1",
        command: ["sh", "/input.sh"],
        workdir: "/home/../etc",
      })
      expect(bad.exitCode).toBe(1)
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("refuses unsafe container name or empty command without invoking docker", async () => {
      const badName = await dockerExec({
        containerName: "bad;name",
        command: ["sh", "-s"],
        stdin: "echo hi\n",
      })
      const emptyCmd = await dockerExec({
        containerName: "easyshell-ok",
        command: [],
        stdin: "echo hi\n",
      })

      expect(badName.exitCode).toBe(1)
      expect(emptyCmd.exitCode).toBe(1)
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("passes -u and -e flags cleanly and refuses unsafe user/env specs", async () => {
      execFileMock.mockResolvedValue({ stdout: "nobody\n", stderr: "" })

      const ok = await dockerExec({
        containerName: "easyshell-sub-u",
        command: ["sh", "/input.sh"],
        user: "65534:65534",
        workdir: "/home",
        env: ["HOME=/home", "ENV="],
      })
      expect(ok.exitCode).toBe(0)
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        [
          "exec",
          "-u",
          "65534:65534",
          "-w",
          "/home",
          "-e",
          "HOME=/home",
          "-e",
          "ENV=",
          "easyshell-sub-u",
          "sh",
          "/input.sh",
        ],
        {
          timeout: 15_000,
          maxBuffer: 1024 * 1024,
          killSignal: "SIGKILL",
        },
      )

      execFileMock.mockClear()
      expect(
        (
          await dockerExec({
            containerName: "easyshell-sub-u",
            command: ["id"],
            user: "0;id",
          })
        ).exitCode,
      ).toBe(1)
      expect(
        (
          await dockerExec({
            containerName: "easyshell-sub-u",
            command: ["id"],
            env: ["NOT_AN_ASSIGNMENT"],
          })
        ).exitCode,
      ).toBe(1)
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  describe("dockerDiff", () => {
    it("parses A/C/D lines from docker diff via argv array", async () => {
      execFileMock.mockResolvedValueOnce({
        stdout: "C /usr/bin\nC /usr/bin/sh\nA /home/a.txt\nD /boot.sh\n",
        stderr: "",
      })

      const res = await dockerDiff("easyshell-diff-1")
      expect(res).toEqual({
        ok: true,
        entries: [
          { kind: "C", path: "/usr/bin" },
          { kind: "C", path: "/usr/bin/sh" },
          { kind: "A", path: "/home/a.txt" },
          { kind: "D", path: "/boot.sh" },
        ],
      })
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        ["diff", "easyshell-diff-1"],
        expect.objectContaining({ killSignal: "SIGKILL" }),
      )
    })

    it("refuses unsafe container names and reports daemon errors / timeouts", async () => {
      expect(await dockerDiff("bad;name")).toEqual({
        ok: false,
        error: "invalid container name",
      })
      expect(execFileMock).not.toHaveBeenCalled()

      execFileMock.mockRejectedValueOnce(
        Object.assign(new Error("killed"), { killed: true, signal: "SIGKILL" }),
      )
      expect(await dockerDiff("easyshell-slow", 2_000)).toEqual({
        ok: false,
        error: "docker diff timed out after 2000ms",
      })

      execFileMock.mockRejectedValueOnce(
        Object.assign(new Error("exit 1"), {
          stderr: "Error response from daemon: No such container\n",
        }),
      )
      expect(await dockerDiff("easyshell-gone")).toEqual({
        ok: false,
        error: "Error response from daemon: No such container",
      })
    })
  })

  describe("dockerHasReadOnlyMount", () => {
    it("returns true only when destination exists with RW === false", async () => {
      execFileMock.mockResolvedValueOnce({
        stdout: JSON.stringify([
          { Destination: "/tmp/easyshell", RW: true },
          { Destination: "/.easyshell-ro", RW: false },
        ]),
        stderr: "",
      })
      expect(
        await dockerHasReadOnlyMount("easyshell-m1", "/.easyshell-ro"),
      ).toBe(true)

      execFileMock.mockResolvedValueOnce({
        stdout: JSON.stringify([{ Destination: "/.easyshell-ro", RW: true }]),
        stderr: "",
      })
      expect(
        await dockerHasReadOnlyMount("easyshell-m2", "/.easyshell-ro"),
      ).toBe(false)

      execFileMock.mockRejectedValueOnce(new Error("no such container"))
      expect(
        await dockerHasReadOnlyMount("easyshell-m3", "/.easyshell-ro"),
      ).toBe(false)

      execFileMock.mockClear()
      expect(await dockerHasReadOnlyMount("bad;name", "/.easyshell-ro")).toBe(
        false,
      )
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })

  describe("dockerPing", () => {
    it("runs docker version with argv array and returns ok:true when daemon responds", async () => {
      execFileMock.mockResolvedValue({ stdout: "28.0.1\n", stderr: "" })

      const result = await dockerPing(2_500)

      expect(result).toEqual({ ok: true })
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        ["version", "--format", "{{.Server.Version}}"],
        {
          timeout: 2_500,
          maxBuffer: 64 * 1024,
          killSignal: "SIGKILL",
        },
      )
    })

    it("returns ok:false when docker version returns empty server version", async () => {
      execFileMock.mockResolvedValue({
        stdout: "\n",
        stderr: "Cannot connect to the Docker daemon\n",
      })

      const result = await dockerPing(3_000)

      expect(result).toEqual({
        ok: false,
        error: "Cannot connect to the Docker daemon",
      })
    })

    it("returns ok:false with stderr detail when Docker daemon is unreachable", async () => {
      execFileMock.mockRejectedValue(
        Object.assign(new Error("exit 1"), {
          stderr:
            "Cannot connect to the Docker daemon at unix:///run/dind/docker.sock\n",
        }),
      )

      const result = await dockerPing(3_000)

      expect(result).toEqual({
        ok: false,
        error:
          "Cannot connect to the Docker daemon at unix:///run/dind/docker.sock",
      })
    })

    it("returns a timeout error when docker version is killed on timeout", async () => {
      execFileMock.mockRejectedValue(
        Object.assign(new Error("killed"), {
          killed: true,
          signal: "SIGKILL",
        }),
      )

      const result = await dockerPing(1_500)

      expect(result).toEqual({
        ok: false,
        error: "docker version timed out after 1500ms",
      })
    })
  })

  describe("isolated --internal sidecar networks & dockerRun extensions", () => {
    it("validates managed network names and RFC 1123 network aliases", () => {
      expect(isSafeManagedNetworkName("easyshell-net-abc123")).toBe(true)
      expect(isSafeManagedNetworkName("bridge")).toBe(false)
      expect(isSafeManagedNetworkName("easyshell")).toBe(false)
      expect(isSafeManagedNetworkName("easyshell-net-bad;id")).toBe(false)

      expect(isSafeNetworkAlias("api")).toBe(true)
      expect(isSafeNetworkAlias("mock-db-1")).toBe(true)
      expect(isSafeNetworkAlias("localhost")).toBe(false)
      expect(isSafeNetworkAlias("-bad")).toBe(false)
      expect(isSafeNetworkAlias("BAD")).toBe(false)
    })

    it("dockerNetworkCreateInternal creates a labeled --internal bridge network", async () => {
      execFileMock.mockResolvedValue({ stdout: "netid\n", stderr: "" })

      const res = await dockerNetworkCreateInternal(
        "easyshell-net-deadbeef",
        "easyshell-sess-1",
      )

      expect(res).toEqual({ ok: true })
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        [
          "network",
          "create",
          "--driver",
          "bridge",
          "--internal",
          "--label",
          "easyshell.managed=true",
          "--label",
          "easyshell.owner=easyshell-sess-1",
          "easyshell-net-deadbeef",
        ],
        expect.objectContaining({ killSignal: "SIGKILL" }),
      )
    })

    it("dockerNetworkCreateInternal refuses unsafe names without invoking docker", async () => {
      expect(
        await dockerNetworkCreateInternal("bridge", "easyshell-sess-1"),
      ).toEqual({
        ok: false,
        error: "invalid network or owner name",
      })
      expect(
        await dockerNetworkCreateInternal("easyshell-net-ok", "bad;owner"),
      ).toEqual({
        ok: false,
        error: "invalid network or owner name",
      })
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("dockerNetworkRm is idempotent on missing networks and refuses non-managed names", async () => {
      execFileMock.mockResolvedValueOnce({ stdout: "", stderr: "" })
      expect(await dockerNetworkRm("easyshell-net-1")).toEqual({ ok: true })
      expect(execFileMock).toHaveBeenCalledWith(
        "docker",
        ["network", "rm", "easyshell-net-1"],
        expect.objectContaining({ killSignal: "SIGKILL" }),
      )

      execFileMock.mockRejectedValueOnce(
        Object.assign(new Error("exit 1"), {
          stderr:
            "Error response from daemon: network easyshell-net-2 not found",
        }),
      )
      expect(await dockerNetworkRm("easyshell-net-2")).toEqual({ ok: true })

      execFileMock.mockRejectedValueOnce(
        Object.assign(new Error("exit 1"), {
          stderr: "network easyshell-net-3 has active endpoints",
        }),
      )
      expect(await dockerNetworkRm("easyshell-net-3")).toEqual({
        ok: false,
        error: "network easyshell-net-3 has active endpoints",
      })

      execFileMock.mockClear()
      expect(await dockerNetworkRm("bridge")).toEqual({
        ok: false,
        error: "invalid managed network name",
      })
      expect(execFileMock).not.toHaveBeenCalled()
    })

    it("dockerNetworkListManaged parses owner label and live container count", async () => {
      execFileMock
        .mockResolvedValueOnce({
          stdout: "easyshell-net-a\neasyshell-net-b\nignored-net\n",
          stderr: "",
        })
        .mockResolvedValueOnce({
          stdout: [
            JSON.stringify({
              Name: "easyshell-net-a",
              Labels: {
                "easyshell.managed": "true",
                "easyshell.owner": "easyshell-1",
              },
              Containers: {},
            }),
            JSON.stringify({
              Name: "easyshell-net-b",
              Labels: {
                "easyshell.managed": "true",
                "easyshell.owner": "easyshell-2",
              },
              Containers: { c1: {}, c2: {} },
            }),
          ].join("\n"),
          stderr: "",
        })

      const nets = await dockerNetworkListManaged()
      expect(nets).toEqual([
        { name: "easyshell-net-a", owner: "easyshell-1", containerCount: 0 },
        { name: "easyshell-net-b", owner: "easyshell-2", containerCount: 2 },
      ])
    })

    it("dockerNetworkListManaged returns [] without calling inspect when no managed networks exist", async () => {
      execFileMock.mockResolvedValueOnce({ stdout: "\n", stderr: "" })
      expect(await dockerNetworkListManaged()).toEqual([])
      expect(execFileMock).toHaveBeenCalledTimes(1)
    })

    it("dockerRun supports sidecar options (managedNetwork, networkAlias, readOnly, pidsLimit, passEntrypointMode: false)", async () => {
      execFileMock.mockResolvedValue({ stdout: "sc-id\n", stderr: "" })

      const res = await dockerRun({
        containerName: "easyshell-1-sidecar",
        image: "easyshell-problems/get-it-curl-1-sidecar",
        mode: "sidecar",
        passEntrypointMode: false,
        autoRemove: false,
        detach: true,
        managedNetwork: "easyshell-net-abcd1234",
        networkAlias: "api",
        memoryMb: 32,
        cpus: 0.1,
        pidsLimit: 64,
        readOnly: true,
        extraVolumes: ["/tmp/work/sidecars/easyshell-1:/run/easyshell-admin"],
        labels: {
          "easyshell.managed": "true",
          "easyshell.owner": "easyshell-1",
        },
      })

      expect(res.exitCode).toBe(0)
      const [, argv] = execFileMock.mock.calls[0] as [string, string[]]
      expect(argv).toContain("--network")
      expect(argv[argv.indexOf("--network") + 1]).toBe("easyshell-net-abcd1234")
      expect(argv[argv.indexOf("--network-alias") + 1]).toBe("api")
      expect(argv[argv.indexOf("--pids-limit") + 1]).toBe("64")
      expect(argv).toContain("--read-only")
      expect(argv).toContain("easyshell.mode=sidecar")
      expect(argv).not.toContain("--rm")
      expect(argv).not.toContain("-mode")
      expect(argv[argv.length - 1]).toBe(
        "easyshell-problems/get-it-curl-1-sidecar",
      )
    })

    it("dockerRun refuses invalid managedNetwork, networkAlias without managedNetwork, and invalid pidsLimit", async () => {
      const badNet = await dockerRun({
        containerName: "easyshell-1",
        image: "img",
        mode: "session",
        managedNetwork: "host",
      })
      const orphanAlias = await dockerRun({
        containerName: "easyshell-1",
        image: "img",
        mode: "session",
        networkAlias: "api",
      })
      const badPids = await dockerRun({
        containerName: "easyshell-1",
        image: "img",
        mode: "sidecar",
        pidsLimit: 9999,
      })

      expect(badNet.exitCode).toBe(1)
      expect(orphanAlias.exitCode).toBe(1)
      expect(badPids.exitCode).toBe(1)
      expect(execFileMock).not.toHaveBeenCalled()
    })
  })
})
