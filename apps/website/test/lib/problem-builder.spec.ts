import { describe, expect, it, vi } from "vitest"

import { problemSidecarImageName } from "@easyshell/problems/image"
import {
  DEFAULT_SIDECAR_CONFIG,
  ProblemConfigSchema,
  ProblemInfoSchema,
  ProblemResourceLimitsSchema,
  resolveProblemResourceLimits,
  resolveSidecarSpec,
  SidecarConfigSchema,
} from "@easyshell/problems/schema"

import {
  ALPINE_APK_PACKAGES,
  ALPINE_BASE_STAGE,
  ENTRYPOINT_BUILD_STAGE,
  generateProblemDockerfile,
  generateSidecarDockerfile,
  K8S_AIRGAP_LAB_IMAGES,
  K8S_AIRGAP_SYSTEM_IMAGES,
  K8S_APT_PACKAGES,
  K8S_ARTIFACT_SHA256,
  K8S_BASE_STAGE,
  K8S_HELM_VERSION,
  K8S_K3S_VERSION,
  K8S_KUSTOMIZE_VERSION,
  LFCS_APT_PACKAGES,
  SYSTEMD_APT_PACKAGES,
  SYSTEMD_BASE_STAGE,
  SYSTEMD_MASKED_UNITS,
  UBUNTU_BASE_STAGE,
  UBUNTU_MAN_REINSTALL_PACKAGES,
} from "../../../../packages/problems/scripts/build"
import {
  DAEMON_READINESS_PROBE_SCRIPT,
  isKvmOnlyRuntime,
  parseLiveVerifyOutput,
  waitForDaemonReady,
} from "../../../../packages/problems/scripts/test"

describe("problem image Dockerfile generation (build.ts)", () => {
  it("compiles /entrypoint statically with CGO_ENABLED=0", () => {
    expect(ENTRYPOINT_BUILD_STAGE).toContain(
      "FROM alpine:3.21 AS entrypoint-build",
    )
    expect(ENTRYPOINT_BUILD_STAGE).toContain(
      "RUN CGO_ENABLED=0 go build -C /src/entrypoint -o /bin/entrypoint",
    )
  })

  it("builds the alpine:3.21 base stage with core tools and mandoc man pages for default / alpine-shell problems", () => {
    const defaultDf = generateProblemDockerfile()
    const explicitDf = generateProblemDockerfile({ runtime: "alpine-shell" })

    expect(defaultDf).toBe(explicitDf)
    expect(defaultDf).toContain("FROM alpine:3.21 AS entrypoint-build")
    expect(defaultDf).toContain("CGO_ENABLED=0 go build")
    expect(defaultDf).toContain("FROM alpine:3.21 AS easyshell-base")
    expect(defaultDf).toContain("RUN apk add --no-cache zip jq curl grep")
    expect(defaultDf).toContain("makewhatis -T utf8 /usr/share/man")
    expect(defaultDf).toContain(
      "COPY --from=entrypoint-build /bin/entrypoint /entrypoint",
    )
    expect(defaultDf).toContain("COPY home /home")
    expect(defaultDf).toContain('ENTRYPOINT ["/entrypoint"]')

    for (const pkg of [
      "zip",
      "jq",
      "curl",
      "grep",
      "mandoc",
      "mandoc-apropos",
      "less",
      "busybox-doc",
      "grep-doc",
      "curl-doc",
      "jq-doc",
      "zip-doc",
      "unzip-doc",
      "tar-doc",
      "man-pages",
      "man-pages-posix",
    ]) {
      expect(ALPINE_APK_PACKAGES).toContain(pkg)
      expect(ALPINE_BASE_STAGE).toContain(pkg)
      expect(defaultDf).toContain(pkg)
    }

    expect(defaultDf).not.toContain("ubuntu:24.04")
    expect(defaultDf).not.toContain("COPY root/* .")
    expect(defaultDf).not.toContain("daemon-build")
    expect(defaultDf).not.toContain("verify.sh")
  })

  it("supports copyRoot and daemonBuildSteps for alpine-shell problems", () => {
    const df = generateProblemDockerfile({
      runtime: "alpine-shell",
      copyRoot: true,
      daemonBuildSteps: "RUN go build -o /daemon",
    })

    expect(df).toContain("FROM alpine:3.21 AS daemon-build")
    expect(df).toContain("RUN go build -o /daemon")
    expect(df).toContain("COPY root/* .")
    expect(df).toContain("COPY --from=daemon-build /daemon /daemon")
    expect(df).not.toContain("verify.sh")
  })

  it("generates an Ubuntu 24.04 base stage with all LFCS userland packages for linux-container", () => {
    const df = generateProblemDockerfile({ runtime: "linux-container" })

    expect(df).toContain("FROM alpine:3.21 AS entrypoint-build")
    expect(df).toContain(
      "RUN CGO_ENABLED=0 go build -C /src/entrypoint -o /bin/entrypoint",
    )
    expect(df).toContain("FROM ubuntu:24.04 AS easyshell-base")
    expect(df).toContain(
      "sed -i '\\|/usr/share/man|d' /etc/dpkg/dpkg.cfg.d/excludes",
    )
    expect(df).toContain("dpkg-divert --quiet --remove --rename /usr/bin/man")
    expect(df).toContain("DEBIAN_FRONTEND=noninteractive apt-get update")
    expect(df).toContain(
      "DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --reinstall",
    )
    expect(df).toContain("rm -rf /var/lib/apt/lists/*")
    expect(df.indexOf("/etc/dpkg/dpkg.cfg.d/excludes")).toBeLessThan(
      df.indexOf("apt-get install"),
    )
    expect(df.indexOf("dpkg-divert")).toBeLessThan(
      df.indexOf("apt-get install"),
    )
    expect(df).toContain(
      "COPY --from=entrypoint-build /bin/entrypoint /entrypoint",
    )
    expect(df).toContain("COPY home /home")
    expect(df).toContain('ENTRYPOINT ["/entrypoint"]')

    for (const pkg of [
      "bash",
      "vim",
      "nano",
      "sudo",
      "acl",
      "iproute2",
      "iputils-ping",
      "procps",
      "cron",
      "openssh-client",
      "openssl",
      "git",
      "rsync",
      "curl",
      "jq",
      "gawk",
      "man-db",
      "manpages",
      "manpages-posix",
      "less",
      "lsof",
      "dnsutils",
      "netcat-openbsd",
      "ca-certificates",
      "tar",
      "gzip",
      "bzip2",
      "xz-utils",
      "zip",
      "unzip",
      "passwd",
      "login",
    ]) {
      expect(LFCS_APT_PACKAGES).toContain(pkg)
      expect(UBUNTU_BASE_STAGE).toContain(pkg)
      expect(df).toContain(pkg)
    }

    for (const pkg of [
      "coreutils",
      "findutils",
      "grep",
      "sed",
      "diffutils",
      "util-linux",
      "bsdutils",
      "mount",
      "e2fsprogs",
      "dpkg",
      "apt",
    ]) {
      expect(UBUNTU_MAN_REINSTALL_PACKAGES).toContain(pkg)
      expect(UBUNTU_BASE_STAGE).toContain(pkg)
      expect(df).toContain(pkg)
    }

    expect(df).not.toContain(ALPINE_BASE_STAGE.trim())
    expect(df).not.toContain("verify.sh")
  })

  it("generates an Ubuntu 24.04 real PID 1 systemd base stage for linux-systemd without container entrypoint-build", () => {
    const df = generateProblemDockerfile({
      runtime: "linux-systemd",
      hasTestcaseSetup: true,
    })

    expect(df).toContain("FROM ubuntu:24.04 AS easyshell-base-systemd")
    expect(df).toContain("FROM easyshell-base-systemd")
    expect(df).toContain('ENTRYPOINT ["/sbin/init"]')
    expect(df).toContain(
      "RUN bash /tmp/easyshell-testcase-setup.sh && rm -f /tmp/easyshell-testcase-setup.sh",
    )
    expect(df).toContain("easyshell-vm-agent.service")
    expect(df).toContain("/.easyshell-ro/entrypoint -mode vm-agent")
    expect(df).toContain("/.easyshell-ro/busybox")
    expect(df).toContain(": > /etc/machine-id")
    expect(df).not.toContain("entrypoint-build")
    expect(df).not.toContain('ENTRYPOINT ["/entrypoint"]')
    expect(df).not.toContain("verify.sh")

    for (const pkg of [
      "systemd",
      "systemd-sysv",
      "dbus",
      "procps",
      "iproute2",
      "curl",
      "jq",
      "man-db",
      "ca-certificates",
      "sudo",
      "less",
      "vim-tiny",
      "nano",
    ]) {
      expect(SYSTEMD_APT_PACKAGES).toContain(pkg)
      expect(SYSTEMD_BASE_STAGE).toContain(pkg)
    }

    for (const unit of [
      "systemd-udevd.service",
      "getty@tty1.service",
      "apt-daily.timer",
      "e2scrub_all.timer",
      "fstrim.timer",
    ]) {
      expect(SYSTEMD_MASKED_UNITS).toContain(unit)
    }

    expect(isKvmOnlyRuntime("linux-systemd")).toBe(true)
    expect(isKvmOnlyRuntime("k8s-cluster")).toBe(true)
    expect(isKvmOnlyRuntime("linux-container")).toBe(false)
    expect(isKvmOnlyRuntime("alpine-shell")).toBe(false)

    // LVM udev-free configuration is baked into easyshell-base-systemd
    expect(SYSTEMD_APT_PACKAGES).toContain("lvm2")
    expect(SYSTEMD_BASE_STAGE).toContain("udev_sync = 0")
    expect(SYSTEMD_BASE_STAGE).toContain("udev_rules = 0")
    expect(SYSTEMD_BASE_STAGE).toContain("/etc/lvm/lvm.conf")
    expect(SYSTEMD_MASKED_UNITS).toContain("lvm2-monitor.service")
  })

  it("generates an airgapped k3s base stage extending easyshell-base-systemd for k8s-cluster", () => {
    const df = generateProblemDockerfile({
      runtime: "k8s-cluster",
      hasProblemSetup: true,
    })

    expect(df).toContain("FROM ubuntu:24.04 AS easyshell-base-systemd")
    expect(df).toContain("FROM easyshell-base-systemd AS easyshell-base-k8s")
    expect(df).toContain("FROM easyshell-base-k8s")
    expect(df).toContain('ENTRYPOINT ["/sbin/init"]')
    expect(df).not.toContain("entrypoint-build")
    expect(df).not.toContain('ENTRYPOINT ["/entrypoint"]')
    expect(df).not.toContain("verify.sh")
    expect(df).toContain(
      "RUN bash /tmp/easyshell-setup.sh && rm -f /tmp/easyshell-setup.sh",
    )

    // Pinned k3s, helm, kustomize & kubectl ergonomics + SHA-256 verification (zero unverified curl | tar)
    expect(K8S_BASE_STAGE).toContain(encodeURIComponent(K8S_K3S_VERSION))
    expect(K8S_BASE_STAGE).toContain(K8S_HELM_VERSION)
    expect(K8S_BASE_STAGE).toContain(K8S_KUSTOMIZE_VERSION)
    expect(K8S_BASE_STAGE).toContain("sha256sum -c -")
    expect(K8S_BASE_STAGE).not.toMatch(/curl[^\n]*\|\s*tar/)
    for (const hashes of Object.values(K8S_ARTIFACT_SHA256)) {
      expect(K8S_BASE_STAGE).toContain(hashes.amd64)
      expect(K8S_BASE_STAGE).toContain(hashes.arm64)
    }
    expect(K8S_BASE_STAGE).toContain(
      "ln -sf /usr/local/bin/k3s /usr/local/bin/kubectl",
    )
    expect(K8S_BASE_STAGE).toContain("alias k=kubectl")
    expect(K8S_BASE_STAGE).toContain("kubectl completion bash")

    // Networking & airgapped pre-loaded images
    for (const pkg of ["iptables", "ipset", "conntrack", "socat"]) {
      expect(K8S_APT_PACKAGES).toContain(pkg)
      expect(K8S_BASE_STAGE).toContain(pkg)
    }
    for (const img of [...K8S_AIRGAP_SYSTEM_IMAGES, ...K8S_AIRGAP_LAB_IMAGES]) {
      expect(K8S_BASE_STAGE).toContain(img)
    }
    expect(K8S_AIRGAP_LAB_IMAGES).toContain("docker.io/library/busybox:1.36")
    expect(K8S_AIRGAP_LAB_IMAGES).toContain(
      "docker.io/library/nginx:1.27-alpine",
    )
    expect(K8S_AIRGAP_LAB_IMAGES).toContain("docker.io/library/alpine:3.21")

    // Zero-TAP dummy0 service + lean k3s flags + GOMEMLIMIT
    expect(K8S_BASE_STAGE).toContain("easyshell-dummy-net.service")
    expect(K8S_BASE_STAGE).toContain("Before=k3s.service")
    expect(K8S_BASE_STAGE).toContain("10.250.0.1/24")
    expect(K8S_BASE_STAGE).toContain("--disable=traefik")
    expect(K8S_BASE_STAGE).toContain("--disable=servicelb")
    expect(K8S_BASE_STAGE).toContain("--disable=metrics-server")
    expect(K8S_BASE_STAGE).toContain("--disable-cloud-controller")
    expect(K8S_BASE_STAGE).toContain("--flannel-iface=dummy0")
    expect(K8S_BASE_STAGE).toContain("GOMEMLIMIT")
  })

  it("validates optional extra_disks and rootfs_size_mb in ProblemResourceLimitsSchema", () => {
    const parsed = ProblemResourceLimitsSchema.parse({
      memory_mb: 384,
      cpus: 1,
      extra_disks: [{ size_mb: 256 }, { size_mb: 256 }],
      rootfs_size_mb: 4096,
    })
    expect(resolveProblemResourceLimits(parsed, "session")).toEqual({
      memory_mb: 384,
      cpus: 1,
      network_mode: "none",
      timeout_ms: 5_000,
      extra_disks: [{ size_mb: 256 }, { size_mb: 256 }],
      rootfs_size_mb: 4096,
    })

    // Backward-compatible omission when not specified
    expect(resolveProblemResourceLimits(undefined, "session")).toEqual({
      memory_mb: 64,
      cpus: 0.1,
      network_mode: "none",
      timeout_ms: 5_000,
    })

    // Out-of-bounds rejections
    expect(
      ProblemResourceLimitsSchema.safeParse({
        extra_disks: [{ size_mb: 8 }],
      }).success,
    ).toBe(false)
    expect(
      ProblemResourceLimitsSchema.safeParse({
        extra_disks: [
          { size_mb: 64 },
          { size_mb: 64 },
          { size_mb: 64 },
          { size_mb: 64 },
          { size_mb: 64 },
        ],
      }).success,
    ).toBe(false)
    expect(
      ProblemResourceLimitsSchema.safeParse({ rootfs_size_mb: 256 }).success,
    ).toBe(false)
    expect(
      ProblemResourceLimitsSchema.safeParse({ rootfs_size_mb: 16_384 }).success,
    ).toBe(false)
  })

  it("appends Dockerfile.extra after base stage and runs + removes setup.sh scripts", () => {
    const df = generateProblemDockerfile({
      runtime: "linux-container",
      dockerfileExtra:
        "RUN DEBIAN_FRONTEND=noninteractive apt-get update && apt-get install -y nginx && rm -rf /var/lib/apt/lists/*",
      hasProblemSetup: true,
      hasTestcaseSetup: true,
    })

    const baseIdx = df.indexOf("FROM easyshell-base")
    const extraIdx = df.indexOf("apt-get install -y nginx")
    const copyHomeIdx = df.indexOf("COPY home /home")
    const problemSetupIdx = df.indexOf("COPY setup.sh /tmp/easyshell-setup.sh")
    const testcaseSetupIdx = df.indexOf(
      "COPY testcase-setup.sh /tmp/easyshell-testcase-setup.sh",
    )
    const entrypointIdx = df.indexOf('ENTRYPOINT ["/entrypoint"]')

    expect(baseIdx).toBeGreaterThan(-1)
    expect(extraIdx).toBeGreaterThan(baseIdx)
    expect(copyHomeIdx).toBeGreaterThan(extraIdx)
    expect(problemSetupIdx).toBeGreaterThan(copyHomeIdx)
    expect(testcaseSetupIdx).toBeGreaterThan(problemSetupIdx)
    expect(entrypointIdx).toBeGreaterThan(testcaseSetupIdx)

    expect(df).toContain(
      "RUN bash /tmp/easyshell-setup.sh && rm -f /tmp/easyshell-setup.sh",
    )
    expect(df).toContain(
      "RUN bash /tmp/easyshell-testcase-setup.sh && rm -f /tmp/easyshell-testcase-setup.sh",
    )
    expect(df).not.toContain("verify.sh")
  })

  it("runs setup.sh with sh (not bash) on alpine-shell images and cleans it up", () => {
    const df = generateProblemDockerfile({
      runtime: "alpine-shell",
      hasProblemSetup: true,
    })

    expect(df).toContain("COPY setup.sh /tmp/easyshell-setup.sh")
    expect(df).toContain(
      "RUN sh /tmp/easyshell-setup.sh && rm -f /tmp/easyshell-setup.sh",
    )
    expect(df).not.toContain("bash /tmp/easyshell-setup.sh")
  })

  it("installs optional runtime boot.sh scripts with mode 0700 before ENTRYPOINT", () => {
    const df = generateProblemDockerfile({
      runtime: "linux-container",
      hasProblemBoot: true,
      hasTestcaseBoot: true,
    })

    expect(df).toContain("COPY boot.sh /easyshell-problem-boot.sh")
    expect(df).toContain("RUN chmod 0700 /easyshell-problem-boot.sh")
    expect(df).toContain("COPY testcase-boot.sh /easyshell-testcase-boot.sh")
    expect(df).toContain("RUN chmod 0700 /easyshell-testcase-boot.sh")
    expect(df.indexOf("/easyshell-testcase-boot.sh")).toBeLessThan(
      df.indexOf('ENTRYPOINT ["/entrypoint"]'),
    )
  })
})

describe("parseLiveVerifyOutput (test.ts)", () => {
  it("parses valid LiveVerifyResult JSON directly from stdout", () => {
    const res = parseLiveVerifyOutput({
      stdout: JSON.stringify({
        passed: true,
        score: 100,
        max_score: 100,
        checks: [{ name: "ACL set", passed: true, weight: 100 }],
      }),
      stderr: "",
      exitCode: 0,
    })

    expect(res.passed).toBe(true)
    expect(res.score).toBe(100)
    expect(res.checks).toHaveLength(1)
  })

  it("extracts trailing JSON line when diagnostic lines precede it", () => {
    const payload = JSON.stringify({
      passed: false,
      score: 50,
      max_score: 100,
      checks: [
        { name: "user exists", passed: true, weight: 50 },
        {
          name: "group membership",
          passed: false,
          message: "missing wheel",
          weight: 50,
        },
      ],
    })

    const res = parseLiveVerifyOutput({
      stdout: `checking user...\n${payload}\n`,
      stderr: "",
      exitCode: 1,
    })

    expect(res.passed).toBe(false)
    expect(res.score).toBe(50)
    expect(res.checks[1]?.message).toBe("missing wheel")
  })

  it("falls back to exit code when stdout is not valid LiveVerifyResult JSON", () => {
    const passedRes = parseLiveVerifyOutput({
      stdout: "all checks ok",
      stderr: "",
      exitCode: 0,
    })
    expect(passedRes.passed).toBe(true)
    expect(passedRes.score).toBe(1)
    expect(passedRes.max_score).toBe(1)

    const failedRes = parseLiveVerifyOutput({
      stdout: "not json",
      stderr: "nginx config test failed",
      exitCode: 2,
    })
    expect(failedRes.passed).toBe(false)
    expect(failedRes.score).toBe(0)
    expect(failedRes.checks[0]?.message).toBe("nginx config test failed")
  })
})

describe("waitForDaemonReady (test.ts)", () => {
  it("probes /daemon existence and port 4000 readiness without HTTP side effects", () => {
    expect(DAEMON_READINESS_PROBE_SCRIPT).toContain("if [ ! -x /daemon ]")
    expect(DAEMON_READINESS_PROBE_SCRIPT).toContain("nc -z 127.0.0.1 4000")
    expect(DAEMON_READINESS_PROBE_SCRIPT).toContain(":0FA0")
    expect(DAEMON_READINESS_PROBE_SCRIPT).not.toContain("curl")
  })

  it("incurs zero sleep when the container has no /daemon (probe exit 2)", async () => {
    const probe = vi.fn().mockResolvedValue(2)
    const sleepFn = vi.fn().mockResolvedValue(undefined)
    const isContainerRunning = vi.fn().mockResolvedValue(true)

    await waitForDaemonReady("test-container", {
      probe,
      sleep: sleepFn,
      isContainerRunning,
    })

    expect(probe).toHaveBeenCalledTimes(1)
    expect(sleepFn).not.toHaveBeenCalled()
    expect(isContainerRunning).not.toHaveBeenCalled()
  })

  it("returns immediately with zero sleep when /daemon is already listening (probe exit 0)", async () => {
    const probe = vi.fn().mockResolvedValue(0)
    const sleepFn = vi.fn().mockResolvedValue(undefined)

    await waitForDaemonReady("test-container", {
      probe,
      sleep: sleepFn,
    })

    expect(probe).toHaveBeenCalledTimes(1)
    expect(sleepFn).not.toHaveBeenCalled()
  })

  it("polls until /daemon starts listening on port 4000", async () => {
    let clock = 0
    const probe = vi
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
    const sleepFn = vi.fn(async (ms: number) => {
      clock += ms
    })
    const isContainerRunning = vi.fn().mockResolvedValue(true)

    await waitForDaemonReady("test-container", {
      probe,
      sleep: sleepFn,
      isContainerRunning,
      now: () => clock,
      timeoutMs: 5_000,
      pollIntervalMs: 100,
    })

    expect(probe).toHaveBeenCalledTimes(3)
    expect(sleepFn).toHaveBeenCalledTimes(2)
    expect(sleepFn).toHaveBeenCalledWith(100)
  })

  it("fails fast with container logs if the container exits before /daemon is ready", async () => {
    const probe = vi.fn().mockResolvedValue(1)
    const sleepFn = vi.fn().mockResolvedValue(undefined)
    const isContainerRunning = vi.fn().mockResolvedValue(false)
    const getLogs = vi
      .fn()
      .mockResolvedValue("panic: Error starting daemon : bind failed")

    await expect(
      waitForDaemonReady("test-container", {
        probe,
        sleep: sleepFn,
        isContainerRunning,
        getLogs,
      }),
    ).rejects.toThrow(
      "session container test-container exited before /daemon became ready: panic: Error starting daemon : bind failed",
    )
    expect(sleepFn).not.toHaveBeenCalled()
  })

  it("throws a bounded timeout error when /daemon never binds port 4000", async () => {
    let clock = 0
    const probe = vi.fn().mockResolvedValue(1)
    const sleepFn = vi.fn(async (ms: number) => {
      clock += ms
    })
    const isContainerRunning = vi.fn().mockResolvedValue(true)

    await expect(
      waitForDaemonReady("test-container", {
        probe,
        sleep: sleepFn,
        isContainerRunning,
        now: () => clock,
        timeoutMs: 300,
        pollIntervalMs: 100,
      }),
    ).rejects.toThrow(
      "/daemon in container test-container did not start listening on port 4000 within 300ms",
    )
    expect(sleepFn).toHaveBeenCalledTimes(3)
  })
})

describe("sidecar schema, image naming, and Dockerfile generation", () => {
  it("computes problemSidecarImageName consistently with testcase images", () => {
    expect(problemSidecarImageName("get-it-curl", 1)).toBe(
      "easyshell-problems/get-it-curl-1-sidecar",
    )
  })

  it("validates SidecarConfigSchema and resolves defaults via resolveSidecarSpec", () => {
    const parsed = SidecarConfigSchema.parse({
      alias: "api",
      verify_via_admin_sock: true,
    })
    const resolved = resolveSidecarSpec(
      parsed,
      problemSidecarImageName("get-it-curl", 2),
    )

    expect(resolved).toEqual({
      image: "easyshell-problems/get-it-curl-2-sidecar",
      alias: "api",
      memory_mb: DEFAULT_SIDECAR_CONFIG.memory_mb,
      cpus: DEFAULT_SIDECAR_CONFIG.cpus,
      pids_limit: DEFAULT_SIDECAR_CONFIG.pids_limit,
      read_only: true,
      verify_via_admin_sock: true,
    })

    // Rejects invalid DNS labels, localhost, path traversal images, and out-of-range limits.
    expect(SidecarConfigSchema.safeParse({ alias: "localhost" }).success).toBe(
      false,
    )
    expect(SidecarConfigSchema.safeParse({ alias: "BAD_ALIAS" }).success).toBe(
      false,
    )
    expect(
      SidecarConfigSchema.safeParse({ alias: "api", memory_mb: 512 }).success,
    ).toBe(false)
    expect(
      SidecarConfigSchema.safeParse({ alias: "api", cpus: 2 }).success,
    ).toBe(false)
    expect(
      SidecarConfigSchema.safeParse({
        alias: "api",
        image: "bad/../image",
      }).success,
    ).toBe(false)
  })

  it("keeps ProblemInfoSchema public-safe (strips sidecar config from website cache)", () => {
    const config = ProblemConfigSchema.parse({
      id: 999,
      slug: "sidecar-demo",
      title: "Sidecar Demo",
      description: "Demo",
      difficulty: "easy",
      tags: ["http"],
      sidecar: { alias: "api", verify_via_admin_sock: true },
      testcases: [{ id: 1, public: true }],
    })
    expect(config.sidecar?.alias).toBe("api")

    const publicInfo = ProblemInfoSchema.parse(config)
    expect(publicInfo).not.toHaveProperty("sidecar")
  })

  it("generates minimal FROM scratch static Go sidecar Dockerfile from buildSteps", () => {
    const df = generateSidecarDockerfile({
      buildSteps: [
        "RUN apk add --no-cache go",
        "COPY sidecar /src/sidecar",
        "RUN CGO_ENABLED=0 go build -C /src/sidecar -o /sidecar",
      ].join("\n"),
    })

    expect(df).toContain("FROM alpine:3.21 AS sidecar-build")
    expect(df).toContain("CGO_ENABLED=0 go build -C /src/sidecar -o /sidecar")
    expect(df).toContain("FROM scratch")
    expect(df).toContain("COPY --from=sidecar-build /sidecar /sidecar")
    expect(df).toContain('ENTRYPOINT ["/sidecar"]')
  })

  it("supports custom non-scratch sidecar Dockerfiles and rejects invalid inputs", () => {
    const custom = generateSidecarDockerfile({
      customDockerfile: "FROM redis:7-alpine\nCOPY redis.conf /etc/redis.conf",
    })
    expect(custom).toBe(
      "FROM redis:7-alpine\nCOPY redis.conf /etc/redis.conf\n",
    )

    expect(() =>
      generateSidecarDockerfile({
        customDockerfile: "RUN echo missing-from",
      }),
    ).toThrow(/FROM/)

    expect(() => generateSidecarDockerfile({})).toThrow(/requires either/)

    expect(() =>
      generateSidecarDockerfile({
        buildSteps: "RUN true",
        customDockerfile: "FROM scratch",
      }),
    ).toThrow(/both buildSteps and customDockerfile/)
  })
})
