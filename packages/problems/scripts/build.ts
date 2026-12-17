import { cp, mkdir, readFile, rm, stat, writeFile } from "fs/promises"
import { resolve } from "path"
import { pathToFileURL } from "url"
import { $ } from "execa"

import { getProblemInfo, getProblems } from "@easyshell/problems"
import {
  problemImageName,
  problemSidecarImageName,
} from "@easyshell/problems/image"
import {
  DEFAULT_PROBLEM_RUNTIME,
  type ProblemRuntime,
} from "@easyshell/problems/schema"
import { PROBLEMS_DIR, PROJECT_ROOT } from "@easyshell/utils/build"

import { env } from "../env"
import { RunParallelStuff, Task } from "./_utils"

const WORKING_DIR = `${env.WORKING_DIR}/build`
/** Written by `--contexts-only`: every image to build and its context. */
const IMAGES_JSON_PATH = `${WORKING_DIR}/images.json`

export type ImageContext = {
  problem: string
  testcase: number
  /** Image name without a registry, e.g. `easyshell-problems/say-hello-1`. */
  image: string
  /** Build context directory, containing a self-contained Dockerfile. */
  context: string
}

/** Core Alpine 3.21 shell toolkit and lightweight man/help documentation. */
export const ALPINE_APK_PACKAGES = [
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
] as const

/** Core LFCS userland packages installed in the Ubuntu 24.04 base stage. */
export const LFCS_APT_PACKAGES = [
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
] as const

/**
 * Pre-installed Ubuntu 24.04 base packages whose `/usr/share/man` pages were
 * stripped by `/etc/dpkg/dpkg.cfg.d/excludes` and must be reinstalled once the
 * man-page exclusion is removed.
 */
export const UBUNTU_MAN_REINSTALL_PACKAGES = [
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
  "dash",
  "hostname",
  "ncurses-bin",
  "debianutils",
] as const

// Shared static entrypoint builder stage. Compiling with CGO_ENABLED=0 produces
// a single statically linked binary that runs identically on both Alpine (musl)
// and Ubuntu 24.04 (glibc) for amd64 and arm64.
export const ENTRYPOINT_BUILD_STAGE = `
FROM alpine:3.21 AS entrypoint-build

RUN apk add --no-cache go

COPY entrypoint /src/entrypoint

RUN CGO_ENABLED=0 go build -C /src/entrypoint -o /bin/entrypoint
`

// Every alpine-shell problem image starts from alpine:3.21 with the shell tools
// and man/help documentation problems rely on, plus the static entrypoint.
// BuildKit caches the identical stages across images.
export const ALPINE_BASE_STAGE = `
FROM alpine:3.21 AS easyshell-base

RUN apk add --no-cache ${ALPINE_APK_PACKAGES.join(" ")}

RUN rm -f /tmp/makewhatis.lock /usr/share/man/mandoc.db.tmp && \\
    makewhatis -T utf8 /usr/share/man

COPY --from=entrypoint-build /bin/entrypoint /entrypoint
`

// Every linux-container problem image starts from Ubuntu 24.04 with standard
// LFCS userland tools, restored `/usr/share/man` pages (for both base packages
// and per-problem `Dockerfile.extra` installs), and the static entrypoint.
export const UBUNTU_BASE_STAGE = `
FROM ubuntu:24.04 AS easyshell-base

RUN sed -i '\\|/usr/share/man|d' /etc/dpkg/dpkg.cfg.d/excludes && \\
    if [ "$(dpkg-divert --truename /usr/bin/man)" = "/usr/bin/man.REAL" ]; then \\
      rm -f /usr/bin/man && dpkg-divert --quiet --remove --rename /usr/bin/man; \\
    fi && \\
    rm -f /etc/update-motd.d/60-unminimize && \\
    DEBIAN_FRONTEND=noninteractive apt-get update && \\
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --reinstall \\
    ${[...LFCS_APT_PACKAGES, ...UBUNTU_MAN_REINSTALL_PACKAGES].join(" ")} && \\
    rm -rf /var/lib/apt/lists/*

COPY --from=entrypoint-build /bin/entrypoint /entrypoint
`

/** Core packages installed in the Ubuntu 24.04 real-systemd microVM base stage. */
export const SYSTEMD_APT_PACKAGES = [
  "systemd",
  "systemd-sysv",
  "dbus",
  "bash",
  "procps",
  "iproute2",
  "iputils-ping",
  "curl",
  "jq",
  "gawk",
  "man-db",
  "manpages",
  "ca-certificates",
  "sudo",
  "less",
  "vim-tiny",
  "nano",
  "lsof",
  "netcat-openbsd",
  "python3",
  "tar",
  "gzip",
] as const

/**
 * Hardware, VT, network-wait, and background maintenance units masked in
 * `easyshell-base-systemd` so Firecracker microVMs boot rapidly to
 * `multi-user.target` with `systemctl is-system-running` == `running`.
 */
export const SYSTEMD_MASKED_UNITS = [
  "systemd-udevd.service",
  "systemd-udevd-kernel.socket",
  "systemd-udevd-control.socket",
  "systemd-udev-trigger.service",
  "systemd-udev-settle.service",
  "getty@tty1.service",
  "getty-static.service",
  "console-getty.service",
  "serial-getty@ttyS0.service",
  "systemd-networkd.service",
  "systemd-networkd.socket",
  "systemd-networkd-wait-online.service",
  "systemd-resolved.service",
  "systemd-timesyncd.service",
  "systemd-binfmt.service",
  "proc-sys-fs-binfmt_misc.automount",
  "systemd-modules-load.service",
  "kmod-static-nodes.service",
  "systemd-pstore.service",
  "systemd-fsck-root.service",
  "systemd-fsck@.service",
  "systemd-machine-id-commit.service",
  "systemd-update-utmp.service",
  "systemd-update-utmp-runlevel.service",
  "systemd-firstboot.service",
  "apt-daily.timer",
  "apt-daily.service",
  "apt-daily-upgrade.timer",
  "apt-daily-upgrade.service",
  "dpkg-db-backup.timer",
  "dpkg-db-backup.service",
  "e2scrub_all.timer",
  "e2scrub_reap.service",
  "fstrim.timer",
  "fstrim.service",
  "man-db.timer",
  "man-db.service",
  "motd-news.timer",
  "motd-news.service",
  "systemd-tmpfiles-clean.timer",
] as const

// Every linux-systemd problem image starts from Ubuntu 24.04 with real PID 1
// systemd, volatile journald, masked hardware/container-irrelevant units, and
// the baked `easyshell-vm-agent.service` mounting host `/dev/vdb` (`agent.ext4`)
// read-only at `/.easyshell-ro`.
export const SYSTEMD_BASE_STAGE = `
FROM ubuntu:24.04 AS easyshell-base-systemd

RUN sed -i '\\|/usr/share/man|d' /etc/dpkg/dpkg.cfg.d/excludes && \\
    if [ "$(dpkg-divert --truename /usr/bin/man)" = "/usr/bin/man.REAL" ]; then \\
      rm -f /usr/bin/man && dpkg-divert --quiet --remove --rename /usr/bin/man; \\
    fi && \\
    rm -f /etc/update-motd.d/60-unminimize && \\
    DEBIAN_FRONTEND=noninteractive apt-get update && \\
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \\
    ${SYSTEMD_APT_PACKAGES.join(" ")} && \\
    rm -rf /var/lib/apt/lists/*

RUN : > /etc/machine-id && \\
    printf '/dev/vda / ext4 defaults,noatime 0 1\\n' > /etc/fstab && \\
    printf 'easyshell-vm\\n' > /etc/hostname && \\
    mkdir -p /.easyshell-ro /etc/systemd/journald.conf.d /etc/systemd/system/multi-user.target.wants && \\
    chmod 0755 /.easyshell-ro && \\
    printf '[Journal]\\nStorage=volatile\\nRuntimeMaxUse=32M\\n' > /etc/systemd/journald.conf.d/easyshell.conf && \\
    ln -sf /lib/systemd/system/multi-user.target /etc/systemd/system/default.target && \\
    for unit in ${SYSTEMD_MASKED_UNITS.join(" ")}; do \\
      ln -sf /dev/null "/etc/systemd/system/$unit"; \\
    done && \\
    printf '%s\\n' \\
      '[Unit]' \\
      'Description=EasyShell Guest VM Agent' \\
      'After=local-fs.target' \\
      '' \\
      '[Service]' \\
      'Type=simple' \\
      "ExecStartPre=/bin/sh -c 'mkdir -p /.easyshell-ro && (mountpoint -q /.easyshell-ro || mount -t ext4 -o ro,noload,noatime,nosuid,nodev /dev/vdb /.easyshell-ro)'" \\
      'ExecStart=/.easyshell-ro/entrypoint -mode vm-agent -vm-agent-listen vsock://:10789 -verify-shell /.easyshell-ro/busybox -verify-shell-args sh,-s' \\
      'Restart=always' \\
      'RestartSec=1' \\
      'KillMode=process' \\
      '' \\
      '[Install]' \\
      'WantedBy=multi-user.target' \\
      > /etc/systemd/system/easyshell-vm-agent.service && \\
    chmod 0644 /etc/systemd/system/easyshell-vm-agent.service && \\
    ln -sf /etc/systemd/system/easyshell-vm-agent.service /etc/systemd/system/multi-user.target.wants/easyshell-vm-agent.service
`

export type GenerateProblemDockerfileOptions = {
  runtime?: ProblemRuntime
  copyRoot?: boolean
  daemonBuildSteps?: string
  /** Optional raw Dockerfile instructions appended after the base stage. */
  dockerfileExtra?: string
  /** Whether problem-level `setup.sh` is present in the build context. */
  hasProblemSetup?: boolean
  /** Whether testcase-level `testcase-setup.sh` is present in the build context. */
  hasTestcaseSetup?: boolean
  /** Whether problem-level `boot.sh` is present in the build context (runs at container startup). */
  hasProblemBoot?: boolean
  /** Whether testcase-level `testcase-boot.sh` is present in the build context (runs at container startup). */
  hasTestcaseBoot?: boolean
}

/**
 * Generates a self-contained multi-stage Dockerfile for a single problem
 * testcase image. Pure function so unit tests can verify generated Dockerfiles
 * without invoking Docker.
 *
 * NOTE: `verify.sh` is intentionally never copied into problem images;
 * verifiers are delivered via stdin at evaluation time.
 */
export function generateProblemDockerfile(
  options: GenerateProblemDockerfileOptions = {},
): string {
  const runtime = options.runtime ?? DEFAULT_PROBLEM_RUNTIME
  const isSystemd = runtime === "linux-systemd"
  const baseStage = isSystemd
    ? SYSTEMD_BASE_STAGE
    : runtime === "linux-container"
      ? UBUNTU_BASE_STAGE
      : ALPINE_BASE_STAGE
  const baseStageAlias = isSystemd ? "easyshell-base-systemd" : "easyshell-base"
  const setupShell = runtime === "linux-container" || isSystemd ? "bash" : "sh"
  const extra = options.dockerfileExtra?.trim()

  const sections: string[] = isSystemd
    ? [baseStage.trim()]
    : [ENTRYPOINT_BUILD_STAGE.trim(), baseStage.trim()]

  if (options.daemonBuildSteps) {
    sections.push(
      `FROM alpine:3.21 AS daemon-build\n${options.daemonBuildSteps}`,
    )
  }

  const finalLines: string[] = [`FROM ${baseStageAlias}`]

  if (extra) {
    finalLines.push("", extra)
  }

  finalLines.push("", "COPY home /home")

  if (options.copyRoot) {
    finalLines.push("COPY root/* .")
  }

  if (options.daemonBuildSteps) {
    finalLines.push("COPY --from=daemon-build /daemon /daemon")
  }

  if (options.hasProblemSetup) {
    finalLines.push(
      "COPY setup.sh /tmp/easyshell-setup.sh",
      `RUN ${setupShell} /tmp/easyshell-setup.sh && rm -f /tmp/easyshell-setup.sh`,
    )
  }

  if (options.hasTestcaseSetup) {
    finalLines.push(
      "COPY testcase-setup.sh /tmp/easyshell-testcase-setup.sh",
      `RUN ${setupShell} /tmp/easyshell-testcase-setup.sh && rm -f /tmp/easyshell-testcase-setup.sh`,
    )
  }

  if (options.hasProblemBoot) {
    finalLines.push(
      "COPY boot.sh /easyshell-problem-boot.sh",
      "RUN chmod 0700 /easyshell-problem-boot.sh",
    )
  }

  if (options.hasTestcaseBoot) {
    finalLines.push(
      "COPY testcase-boot.sh /easyshell-testcase-boot.sh",
      "RUN chmod 0700 /easyshell-testcase-boot.sh",
    )
  }

  finalLines.push(
    "",
    isSystemd ? 'ENTRYPOINT ["/sbin/init"]' : 'ENTRYPOINT ["/entrypoint"]',
  )

  sections.push(finalLines.join("\n"))

  return `${sections.join("\n\n")}\n`
}

export type GenerateSidecarDockerfileOptions = {
  /**
   * Builder steps executed in `FROM alpine:3.21 AS sidecar-build` that produce
   * a statically linked executable at `/sidecar` (copied into `FROM scratch`).
   */
  buildSteps?: string
  /**
   * Complete custom Dockerfile for non-scratch sidecars (e.g. preconfigured
   * Postgres, Redis, or Nginx images). Mutually exclusive with `buildSteps`.
   */
  customDockerfile?: string
}

/**
 * Generates a self-contained Dockerfile for a problem testcase's isolated
 * sidecar container. Pure function so unit tests can validate generated
 * sidecar Dockerfiles without invoking Docker.
 */
export function generateSidecarDockerfile(
  options: GenerateSidecarDockerfileOptions,
): string {
  const buildSteps = options.buildSteps?.trim()
  const customDockerfile = options.customDockerfile?.trim()

  if (buildSteps && customDockerfile) {
    throw new Error(
      "Sidecar Dockerfile options cannot specify both buildSteps and customDockerfile",
    )
  }

  if (customDockerfile) {
    if (!/^FROM\s+\S+/im.test(customDockerfile)) {
      throw new Error("Custom sidecar Dockerfile must contain a FROM directive")
    }
    return `${customDockerfile}\n`
  }

  if (!buildSteps) {
    throw new Error(
      "Sidecar Dockerfile requires either buildSteps or customDockerfile",
    )
  }

  return (
    [
      `FROM alpine:3.21 AS sidecar-build\n${buildSteps}`,
      [
        "FROM scratch",
        "COPY --from=sidecar-build /sidecar /sidecar",
        'ENTRYPOINT ["/sidecar"]',
      ].join("\n"),
    ].join("\n\n") + "\n"
  )
}

async function _existsAndIsDir(path: string) {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

async function _existsAndIsFile(path: string) {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

async function _readOptionalFile(path: string): Promise<string | undefined> {
  if (!(await _existsAndIsFile(path))) return undefined
  return await readFile(path, "utf8")
}

/**
 * Top-level files inside a testcase directory that control build/verification
 * and must never be copied into `/home` inside the container image.
 */
const RESERVED_TESTCASE_FILES = new Set([
  "setup.sh",
  "boot.sh",
  "Dockerfile.extra",
  "Dockerfile.sidecar",
  "verify.sh",
])

async function prepareProblemContexts(
  problem: string,
): Promise<Array<ImageContext>> {
  const contexts: Array<ImageContext> = []
  const info = await getProblemInfo(problem)
  const PROBLEM_DIR = `${PROBLEMS_DIR}/${problem}`
  const problemDockerfileExtra = await _readOptionalFile(
    `${PROBLEM_DIR}/Dockerfile.extra`,
  )
  const problemSidecarDockerfile = await _readOptionalFile(
    `${PROBLEM_DIR}/Dockerfile.sidecar`,
  )
  const hasProblemSetup = await _existsAndIsFile(`${PROBLEM_DIR}/setup.sh`)
  const hasProblemBoot = await _existsAndIsFile(`${PROBLEM_DIR}/boot.sh`)

  for (const testcase of info.testcases) {
    const image = problemImageName(problem, testcase.id)

    const IMAGE_DIR = `${WORKING_DIR}/images/${problem}-${testcase.id}`
    await mkdir(IMAGE_DIR, {
      recursive: true,
    })

    if (info.runtime !== "linux-systemd") {
      await cp(`${PROJECT_ROOT}/apps/entrypoint`, `${IMAGE_DIR}/entrypoint`, {
        recursive: true,
      })
    }

    const TESTCASE_DIR = `${PROBLEM_DIR}/testcases/${testcase.id}`
    await mkdir(TESTCASE_DIR, {
      recursive: true,
    })

    let copyRoot = false

    if (await _existsAndIsDir(TESTCASE_DIR)) {
      if (
        (await _existsAndIsDir(`${TESTCASE_DIR}/home`)) ||
        (await _existsAndIsDir(`${TESTCASE_DIR}/root`))
      ) {
        if (await _existsAndIsDir(`${TESTCASE_DIR}/home`)) {
          await cp(`${TESTCASE_DIR}/home`, `${IMAGE_DIR}/home`, {
            recursive: true,
          })
        }

        if (await _existsAndIsDir(`${TESTCASE_DIR}/root`)) {
          copyRoot = true
          await cp(`${TESTCASE_DIR}/root`, `${IMAGE_DIR}/root`, {
            recursive: true,
          })
        }
      } else {
        await cp(TESTCASE_DIR, `${IMAGE_DIR}/home`, {
          recursive: true,
          filter: (src) => {
            if (!src.startsWith(`${TESTCASE_DIR}/`)) return true
            const rel = src.slice(TESTCASE_DIR.length + 1)
            // Only skip top-level reserved control files; nested files (e.g.
            // `scripts/setup.sh`) remain part of the problem fixture.
            if (!rel.includes("/") && RESERVED_TESTCASE_FILES.has(rel)) {
              return false
            }
            return true
          },
        })
      }
    }
    if (!(await _existsAndIsDir(`${IMAGE_DIR}/home`))) {
      await mkdir(`${IMAGE_DIR}/home`, {
        recursive: true,
      })
    }

    if (hasProblemSetup) {
      await cp(`${PROBLEM_DIR}/setup.sh`, `${IMAGE_DIR}/setup.sh`)
    }

    const hasTestcaseSetup = await _existsAndIsFile(`${TESTCASE_DIR}/setup.sh`)
    if (hasTestcaseSetup) {
      await cp(`${TESTCASE_DIR}/setup.sh`, `${IMAGE_DIR}/testcase-setup.sh`)
    }

    if (hasProblemBoot) {
      await cp(`${PROBLEM_DIR}/boot.sh`, `${IMAGE_DIR}/boot.sh`)
    }

    const hasTestcaseBoot = await _existsAndIsFile(`${TESTCASE_DIR}/boot.sh`)
    if (hasTestcaseBoot) {
      await cp(`${TESTCASE_DIR}/boot.sh`, `${IMAGE_DIR}/testcase-boot.sh`)
    }

    const testcaseDockerfileExtra = await _readOptionalFile(
      `${TESTCASE_DIR}/Dockerfile.extra`,
    )
    const dockerfileExtra = [problemDockerfileExtra, testcaseDockerfileExtra]
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part && part.length > 0))
      .join("\n\n")

    let daemon_build_steps: string | undefined

    if (testcase.daemonSetup !== undefined) {
      daemon_build_steps = await testcase.daemonSetup({
        image_dir: IMAGE_DIR,
        testcase_dir: TESTCASE_DIR,
        problem_dir: PROBLEM_DIR,
      })
    }

    await writeFile(
      `${IMAGE_DIR}/Dockerfile`,
      generateProblemDockerfile({
        runtime: info.runtime,
        copyRoot,
        daemonBuildSteps: daemon_build_steps,
        dockerfileExtra: dockerfileExtra || undefined,
        hasProblemSetup,
        hasTestcaseSetup,
        hasProblemBoot,
        hasTestcaseBoot,
      }),
    )

    contexts.push({
      problem,
      testcase: testcase.id,
      image,
      context: IMAGE_DIR,
    })

    // Optional per-testcase isolated sidecar image (`<slug>-<tc>-sidecar`).
    const testcaseSidecarDockerfile = await _readOptionalFile(
      `${TESTCASE_DIR}/Dockerfile.sidecar`,
    )
    const hasSidecarBuilder =
      testcase.sidecarSetup !== undefined ||
      testcase.sidecarDockerfile !== undefined ||
      testcaseSidecarDockerfile !== undefined ||
      problemSidecarDockerfile !== undefined

    if (hasSidecarBuilder) {
      const effectiveSidecar = testcase.sidecar ?? info.sidecar
      if (!effectiveSidecar) {
        throw new Error(
          `Problem "${problem}" testcase ${testcase.id} defines a sidecar build hook/Dockerfile without a sidecar config`,
        )
      }
      if (
        testcase.sidecarSetup !== undefined &&
        testcase.sidecarDockerfile !== undefined
      ) {
        throw new Error(
          `Problem "${problem}" testcase ${testcase.id} cannot define both sidecarSetup and sidecarDockerfile`,
        )
      }

      const sidecarImage = problemSidecarImageName(problem, testcase.id)
      const SIDECAR_IMAGE_DIR = `${WORKING_DIR}/images/${problem}-${testcase.id}-sidecar`
      await mkdir(SIDECAR_IMAGE_DIR, { recursive: true })

      let sidecarDockerfileContent: string
      if (testcase.sidecarSetup !== undefined) {
        const buildSteps = await testcase.sidecarSetup({
          image_dir: SIDECAR_IMAGE_DIR,
          testcase_dir: TESTCASE_DIR,
          problem_dir: PROBLEM_DIR,
        })
        sidecarDockerfileContent = generateSidecarDockerfile({ buildSteps })
      } else if (testcase.sidecarDockerfile !== undefined) {
        const customDockerfile =
          typeof testcase.sidecarDockerfile === "function"
            ? await testcase.sidecarDockerfile({
                image_dir: SIDECAR_IMAGE_DIR,
                testcase_dir: TESTCASE_DIR,
                problem_dir: PROBLEM_DIR,
              })
            : testcase.sidecarDockerfile
        sidecarDockerfileContent = generateSidecarDockerfile({
          customDockerfile,
        })
      } else {
        const fileDockerfile =
          testcaseSidecarDockerfile ?? problemSidecarDockerfile
        sidecarDockerfileContent = generateSidecarDockerfile({
          customDockerfile: fileDockerfile,
        })
      }

      await writeFile(
        `${SIDECAR_IMAGE_DIR}/Dockerfile`,
        sidecarDockerfileContent,
      )

      contexts.push({
        problem,
        testcase: testcase.id,
        image: sidecarImage,
        context: SIDECAR_IMAGE_DIR,
      })
    }
  }
  return contexts
}

function buildTask({ image, context }: ImageContext): Task {
  return {
    name: `build-${image}`,
    callable: async () => {
      await $`docker build -t ${image} ${context}`
    },
  }
}

async function main() {
  const args = process.argv.slice(2)
  const contextsOnly = args.includes("--contexts-only")
  const slugs = args.filter((arg) => arg !== "--contexts-only")
  if (slugs.length === 0) {
    console.error(
      "Provide one or more problem slugs to build, or 'all' to build all problems. Pass --contexts-only to only write the build contexts.",
    )
    process.exit(1)
  }

  const problems = await getProblems()
  let selected: Array<string>
  if (slugs.length === 1 && slugs[0] === "all") {
    selected = problems
  } else {
    for (const slug of slugs) {
      if (!problems.includes(slug)) {
        console.error(`Problem not found: ${slug}`)
        process.exit(1)
      }
    }
    selected = [...new Set(slugs)]
  }

  await rm(WORKING_DIR, { recursive: true, force: true })

  const contexts: Array<ImageContext> = []
  for (const problem of selected)
    contexts.push(...(await prepareProblemContexts(problem)))

  if (contextsOnly) {
    await writeFile(IMAGES_JSON_PATH, JSON.stringify(contexts, null, 2))
    console.log(
      `Wrote ${contexts.length} build contexts to ${IMAGES_JSON_PATH}`,
    )
    return
  }

  console.log()
  console.log(
    "=================================== Building ===================================",
  )
  console.log()
  await RunParallelStuff({
    tasks: contexts.map(buildTask),
    parallel_limit: env.PARALLEL_LIMIT,
  })
  console.log(
    "================================================================================",
  )
  console.log()
  console.log("All Done!")
}

function isDirectExecution(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  return import.meta.url === pathToFileURL(resolve(entry)).href
}

if (isDirectExecution()) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
