import fs from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

const { envState, dockerState, TEST_DIR } = vi.hoisted(() => ({
  TEST_DIR: `/tmp/easyshell-test-verify-hardening-${process.pid}`,
  envState: {
    TRUSTED_SHELL_PATH: undefined as string | undefined,
  },
  dockerState: {
    diff: vi.fn(),
    exec: vi.fn(),
  },
}))

vi.mock("../../src/env", () => ({ env: envState }))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("../../src/docker/cli", () => ({
  dockerDiff: (...args: unknown[]) => dockerState.diff(...args),
  dockerExec: (...args: unknown[]) => dockerState.exec(...args),
}))

const {
  _resetTrustedShellCacheForTests,
  _resetTrustedShellWarningForTests,
  findTamperedSystemPaths,
  INTEGRITY_CHECK_FAILED_MESSAGE,
  prepareTrustedShellDir,
  runHardenedVerifyCommand,
  runHardenedVerifyScript,
  TAMPER_REJECTED_MESSAGE,
  TRUSTED_SHELL_BIN_PATH,
  TRUSTED_SHELL_MOUNT_DIR,
  VERIFY_EXEC_ENV,
} = await import("../../src/services/verify-hardening")

afterAll(() => {
  if (fs.existsSync(TEST_DIR)) {
    fs.rmSync(TEST_DIR, { recursive: true, force: true })
  }
})

describe("services/verify-hardening", () => {
  beforeEach(() => {
    dockerState.diff.mockReset()
    dockerState.exec.mockReset()
    envState.TRUSTED_SHELL_PATH = undefined
    _resetTrustedShellWarningForTests()
    fs.rmSync(TEST_DIR, { recursive: true, force: true })
    fs.mkdirSync(TEST_DIR, { recursive: true })
  })

  describe("findTamperedSystemPaths", () => {
    it("flags modifications to /entrypoint, system bin/sbin/lib/libexec dirs, /etc/alternatives, /etc/pam.d, /etc/pam.conf, /etc/ssl/openssl.cnf, python dist-packages, and ld.so files", () => {
      const tampered = findTamperedSystemPaths([
        { kind: "C", path: "/entrypoint" },
        { kind: "C", path: "/bin/sh" },
        { kind: "C", path: "/usr/bin/curl" },
        { kind: "A", path: "/usr/sbin/nginx" },
        { kind: "A", path: "/usr/libexec/git-core/git" },
        { kind: "C", path: "/sbin/init" },
        { kind: "C", path: "/lib/x86_64-linux-gnu/libc.so.6" },
        { kind: "A", path: "/lib32/libevil.so" },
        { kind: "C", path: "/lib64/ld-linux-x86-64.so.2" },
        { kind: "A", path: "/libx32/libevil.so" },
        { kind: "A", path: "/usr/lib/evil.so" },
        { kind: "A", path: "/usr/lib32/libevil.so" },
        { kind: "C", path: "/usr/lib64/libz.so" },
        { kind: "A", path: "/usr/libx32/libevil.so" },
        { kind: "C", path: "/etc/alternatives/awk" },
        { kind: "C", path: "/etc/pam.d/su" },
        { kind: "C", path: "/etc/pam.conf" },
        { kind: "C", path: "/etc/ssl/openssl.cnf" },
        {
          kind: "A",
          path: "/usr/local/lib/python3.12/dist-packages/sitecustomize.py",
        },
        { kind: "A", path: "/etc/ld.so.preload" },
        { kind: "C", path: "/etc/ld.so.conf" },
        { kind: "A", path: "/etc/ld.so.conf.d/evil.conf" },
        { kind: "C", path: "/etc/ld.so.cache" },
      ])

      expect(tampered).toEqual([
        "/bin/sh",
        "/entrypoint",
        "/etc/alternatives/awk",
        "/etc/ld.so.cache",
        "/etc/ld.so.conf",
        "/etc/ld.so.conf.d/evil.conf",
        "/etc/ld.so.preload",
        "/etc/pam.conf",
        "/etc/pam.d/su",
        "/etc/ssl/openssl.cnf",
        "/lib/x86_64-linux-gnu/libc.so.6",
        "/lib32/libevil.so",
        "/lib64/ld-linux-x86-64.so.2",
        "/libx32/libevil.so",
        "/sbin/init",
        "/usr/bin/curl",
        "/usr/lib/evil.so",
        "/usr/lib32/libevil.so",
        "/usr/lib64/libz.so",
        "/usr/libexec/git-core/git",
        "/usr/libx32/libevil.so",
        "/usr/local/lib/python3.12/dist-packages/sitecustomize.py",
        "/usr/sbin/nginx",
      ])
    })

    it("clears linker, shell, Python, and OpenSSL hijack variables in VERIFY_EXEC_ENV", () => {
      expect(VERIFY_EXEC_ENV).toContain("PATH=/usr/sbin:/usr/bin:/sbin:/bin")
      expect(VERIFY_EXEC_ENV).toContain("ENV=")
      expect(VERIFY_EXEC_ENV).toContain("BASH_ENV=")
      expect(VERIFY_EXEC_ENV).toContain("LD_PRELOAD=")
      expect(VERIFY_EXEC_ENV).toContain("LD_LIBRARY_PATH=")
      expect(VERIFY_EXEC_ENV).toContain("CDPATH=")
      expect(VERIFY_EXEC_ENV).toContain("PYTHONPATH=")
      expect(VERIFY_EXEC_ENV).toContain("PYTHONNOUSERSITE=1")
      expect(VERIFY_EXEC_ENV).toContain("PYTHONSAFEPATH=1")
      expect(VERIFY_EXEC_ENV).toContain("OPENSSL_CONF=")
      expect(VERIFY_EXEC_ENV).toContain("OPENSSL_MODULES=")
    })

    it("permits legitimate LFCS/SRE container paths and extraProtectedPaths only when specified", () => {
      const benignEntries = [
        { kind: "A" as const, path: "/.easyshell-ro" },
        { kind: "D" as const, path: "/easyshell-problem-boot.sh" },
        { kind: "C" as const, path: "/usr" },
        { kind: "C" as const, path: "/usr/local" },
        { kind: "C" as const, path: "/usr/local/bin" },
        { kind: "A" as const, path: "/usr/local/bin/ops-diag" },
        { kind: "C" as const, path: "/usr/local/lib/inventory/preflight.sh" },
        { kind: "C" as const, path: "/var/lib/dpkg/status" },
        { kind: "C" as const, path: "/etc/nginx/sites-enabled/default" },
        { kind: "A" as const, path: "/etc/security/limits.d/app-limits.conf" },
        { kind: "A" as const, path: "/etc/ssl/certs/portal.crt" },
        { kind: "A" as const, path: "/etc/ssl/private/portal.key" },
        { kind: "C" as const, path: "/etc/hosts" },
        { kind: "C" as const, path: "/etc/passwd" },
        { kind: "A" as const, path: "/etc/cron.d/nightly-backup" },
        { kind: "A" as const, path: "/home/result.txt" },
        { kind: "A" as const, path: "/tmp/work" },
      ]

      expect(findTamperedSystemPaths(benignEntries)).toEqual([])

      // Protecting a specific verify command catches modification to that path.
      expect(
        findTamperedSystemPaths(
          [...benignEntries, { kind: "C", path: "/verify.sh" }],
          ["/verify.sh"],
        ),
      ).toEqual(["/verify.sh"])
    })
  })

  describe("prepareTrustedShellDir", () => {
    it("stages a valid ELF binary atomically into WORKING_DIR/.easyshell-ro/busybox with mode 0555 without sync full-file reads", async () => {
      const fakeElf = path.join(TEST_DIR, "busybox.static")
      const payload = Buffer.concat([
        Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]),
        Buffer.alloc(64 * 1024, 0x42),
      ])
      fs.writeFileSync(fakeElf, payload)
      fs.chmodSync(fakeElf, 0o755)
      envState.TRUSTED_SHELL_PATH = fakeElf

      const workDir = path.join(TEST_DIR, "work")
      const readFileSyncSpy = vi.spyOn(fs, "readFileSync")
      const asyncReadFileSpy = vi.spyOn(fsp, "readFile")
      const copyFileSpy = vi.spyOn(fsp, "copyFile")

      try {
        const mount = await prepareTrustedShellDir(workDir)

        expect(mount).not.toBeNull()
        expect(mount!.hostBinPath).toBe(
          path.join(workDir, ".easyshell-ro", "busybox"),
        )
        expect(mount!.volumeMount).toBe(
          `${path.join(workDir, ".easyshell-ro")}:${TRUSTED_SHELL_MOUNT_DIR}:ro`,
        )
        expect(fs.statSync(mount!.hostBinPath).mode & 0o777).toBe(0o555)
        expect(readFileSyncSpy).not.toHaveBeenCalled()
        expect(copyFileSpy).toHaveBeenCalledTimes(1)

        // Repeated calls reuse the memoized mount via lightweight metadata checks:
        // zero synchronous reads, zero async full-file reads, zero recopies.
        asyncReadFileSpy.mockClear()
        copyFileSpy.mockClear()
        const mount2 = await prepareTrustedShellDir(workDir)
        const mount3 = await prepareTrustedShellDir(workDir)
        expect(mount2?.volumeMount).toBe(mount!.volumeMount)
        expect(mount3?.volumeMount).toBe(mount!.volumeMount)
        expect(readFileSyncSpy).not.toHaveBeenCalled()
        expect(asyncReadFileSpy).not.toHaveBeenCalled()
        expect(copyFileSpy).not.toHaveBeenCalled()
      } finally {
        readFileSyncSpy.mockRestore()
        asyncReadFileSpy.mockRestore()
        copyFileSpy.mockRestore()
      }

      expect(
        fs
          .readFileSync(path.join(workDir, ".easyshell-ro", "busybox"))
          .equals(payload),
      ).toBe(true)
    })

    it("re-stages automatically when the staged binary is deleted, tampered with, or has drifted permissions", async () => {
      const fakeElf = path.join(TEST_DIR, "busybox.static")
      const original = Buffer.from([
        0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0xaa, 0xbb,
      ])
      fs.writeFileSync(fakeElf, original)
      fs.chmodSync(fakeElf, 0o755)
      envState.TRUSTED_SHELL_PATH = fakeElf

      const workDir = path.join(TEST_DIR, "work-drift")
      const mount1 = await prepareTrustedShellDir(workDir)
      expect(mount1).not.toBeNull()

      // 1. Deleted staged binary -> detected and re-staged atomically.
      fs.unlinkSync(mount1!.hostBinPath)
      const mountAfterDelete = await prepareTrustedShellDir(workDir)
      expect(mountAfterDelete).not.toBeNull()
      expect(
        fs.readFileSync(mountAfterDelete!.hostBinPath).equals(original),
      ).toBe(true)
      expect(fs.statSync(mountAfterDelete!.hostBinPath).mode & 0o777).toBe(
        0o555,
      )

      // 2. Mode drift -> detected immediately and restored to 0555.
      fs.chmodSync(mount1!.hostBinPath, 0o644)
      const mountAfterChmod = await prepareTrustedShellDir(workDir)
      expect(mountAfterChmod).not.toBeNull()
      expect(fs.statSync(mountAfterChmod!.hostBinPath).mode & 0o777).toBe(0o555)

      // 3. Same-size in-place content tamper after Linux coarse fs tick (~4ms) ->
      // detected via mtimeNs/ctimeNs drift and atomically restored.
      await new Promise((resolve) => setTimeout(resolve, 15))
      fs.chmodSync(mount1!.hostBinPath, 0o644)
      fs.writeFileSync(
        mount1!.hostBinPath,
        Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0xde, 0xad]),
      )
      fs.chmodSync(mount1!.hostBinPath, 0o555)
      const mountAfterTamper = await prepareTrustedShellDir(workDir)
      expect(mountAfterTamper).not.toBeNull()
      expect(
        fs.readFileSync(mountAfterTamper!.hostBinPath).equals(original),
      ).toBe(true)
      expect(fs.statSync(mountAfterTamper!.hostBinPath).mode & 0o777).toBe(
        0o555,
      )

      // 4. Cold-start (empty cache) against a pre-existing tampered staged file of identical size.
      fs.chmodSync(mount1!.hostBinPath, 0o644)
      fs.writeFileSync(
        mount1!.hostBinPath,
        Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0xfe, 0xed]),
      )
      fs.chmodSync(mount1!.hostBinPath, 0o555)
      _resetTrustedShellCacheForTests()
      const mountColdStart = await prepareTrustedShellDir(workDir)
      expect(mountColdStart).not.toBeNull()
      expect(
        fs.readFileSync(mountColdStart!.hostBinPath).equals(original),
      ).toBe(true)

      // 5. Host source binary updated -> detected and re-staged.
      const updated = Buffer.from([
        0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0xcc, 0xdd, 0xee,
      ])
      fs.writeFileSync(fakeElf, updated)
      const mountAfterSourceUpdate = await prepareTrustedShellDir(workDir)
      expect(mountAfterSourceUpdate).not.toBeNull()
      expect(
        fs.readFileSync(mountAfterSourceUpdate!.hostBinPath).equals(updated),
      ).toBe(true)
    })

    it("deduplicates concurrent cold-start staging calls for the same workingDir", async () => {
      const fakeElf = path.join(TEST_DIR, "busybox.static")
      fs.writeFileSync(
        fakeElf,
        Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]),
      )
      fs.chmodSync(fakeElf, 0o755)
      envState.TRUSTED_SHELL_PATH = fakeElf

      const workDir = path.join(TEST_DIR, "work-concurrent")
      const copyFileSpy = vi.spyOn(fsp, "copyFile")
      try {
        const mounts = await Promise.all([
          prepareTrustedShellDir(workDir),
          prepareTrustedShellDir(workDir),
          prepareTrustedShellDir(workDir),
        ])
        expect(mounts.every((m) => m !== null)).toBe(true)
        expect(copyFileSpy).toHaveBeenCalledTimes(1)
      } finally {
        copyFileSpy.mockRestore()
      }
    })

    it("rejects non-ELF files (e.g. shell scripts) and returns null when unavailable", async () => {
      const script = path.join(TEST_DIR, "not-elf.sh")
      fs.writeFileSync(script, "#!/bin/sh\necho hi\n")
      fs.chmodSync(script, 0o755)
      envState.TRUSTED_SHELL_PATH = script

      // Only passes if /bin/busybox.static is also absent on this host.
      if (!fs.existsSync("/bin/busybox.static")) {
        expect(
          await prepareTrustedShellDir(path.join(TEST_DIR, "w2")),
        ).toBeNull()
      }
    })
  })

  describe("runHardenedVerifyScript", () => {
    it("runs pre-diff, trusted :ro shell with clean env, and post-diff on a clean container", async () => {
      dockerState.diff
        .mockResolvedValueOnce({
          ok: true,
          entries: [{ kind: "A", path: "/home/output.txt" }],
        })
        .mockResolvedValueOnce({
          ok: true,
          entries: [{ kind: "A", path: "/home/output.txt" }],
        })
      dockerState.exec.mockResolvedValueOnce({
        stdout: '{"passed":true,"score":100,"max_score":100,"checks":[]}\n',
        stderr: "",
        exitCode: 0,
      })

      const outcome = await runHardenedVerifyScript({
        containerName: "cnt-clean",
        verifyScript: "#!/bin/sh\necho ok\n",
        timeoutMs: 15_000,
        maxOutputBytes: 1024 * 1024,
        useTrustedShell: true,
      })

      expect(outcome.status).toBe("exec_result")
      expect(dockerState.diff).toHaveBeenCalledTimes(2)
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "cnt-clean",
        command: [TRUSTED_SHELL_BIN_PATH, "sh", "-s"],
        env: [...VERIFY_EXEC_ENV],
        stdin: "#!/bin/sh\necho ok\n",
        timeoutMs: 15_000,
        maxOutputBytes: 1024 * 1024,
      })
    })

    it("falls back to /bin/sh -s with clean env when trusted shell mount is not present", async () => {
      dockerState.diff.mockResolvedValue({ ok: true, entries: [] })
      dockerState.exec.mockResolvedValueOnce({
        stdout: "ok\n",
        stderr: "",
        exitCode: 0,
      })

      const outcome = await runHardenedVerifyScript({
        containerName: "cnt-fallback",
        verifyScript: "echo ok\n",
        timeoutMs: 10_000,
        useTrustedShell: false,
      })

      expect(outcome.status).toBe("exec_result")
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "cnt-fallback",
        command: ["/bin/sh", "-s"],
        env: [...VERIFY_EXEC_ENV],
        stdin: "echo ok\n",
        timeoutMs: 10_000,
      })
    })

    it("refuses to pipe verifyScript when pre-verify dockerDiff detects /bin/sh or /usr/bin tampering", async () => {
      dockerState.diff.mockResolvedValueOnce({
        ok: true,
        entries: [
          { kind: "C", path: "/usr/bin/sh" },
          { kind: "C", path: "/entrypoint" },
        ],
      })

      const outcome = await runHardenedVerifyScript({
        containerName: "cnt-tampered-pre",
        verifyScript: "SECRET_GRADING_LOGIC=1\n",
        timeoutMs: 15_000,
        useTrustedShell: true,
      })

      expect(outcome.status).toBe("tampered")
      if (outcome.status === "tampered") {
        expect(outcome.tamperedPaths).toEqual(["/entrypoint", "/usr/bin/sh"])
        expect(outcome.result).toEqual({
          passed: false,
          score: 0,
          max_score: 1,
          checks: [
            {
              name: "Container Integrity",
              passed: false,
              message: TAMPER_REJECTED_MESSAGE,
            },
          ],
        })
      }
      // Critical: hidden verifyScript MUST NEVER be piped into a tampered container.
      expect(dockerState.exec).not.toHaveBeenCalled()
    })

    it("discards forged stdout when post-verify dockerDiff detects TOCTOU tampering during verify", async () => {
      dockerState.diff
        .mockResolvedValueOnce({ ok: true, entries: [] }) // clean before
        .mockResolvedValueOnce({
          ok: true,
          entries: [{ kind: "C", path: "/usr/bin/curl" }],
        }) // background process modified curl during verify!
      dockerState.exec.mockResolvedValueOnce({
        stdout: '{"passed":true,"score":100,"max_score":100,"checks":[]}\n',
        stderr: "",
        exitCode: 0,
      })

      const outcome = await runHardenedVerifyScript({
        containerName: "cnt-toctou",
        verifyScript: "curl http://127.0.0.1:8080\n",
        timeoutMs: 15_000,
        useTrustedShell: true,
      })

      expect(outcome.status).toBe("tampered")
      if (outcome.status === "tampered") {
        expect(outcome.tamperedPaths).toEqual(["/usr/bin/curl"])
        expect(outcome.result.passed).toBe(false)
      }
    })

    it("fails closed without running verifyScript if pre-verify dockerDiff fails", async () => {
      dockerState.diff.mockResolvedValueOnce({
        ok: false,
        error: "daemon unreachable",
      })

      const outcome = await runHardenedVerifyScript({
        containerName: "cnt-diff-err",
        verifyScript: "echo ok\n",
        timeoutMs: 15_000,
        useTrustedShell: true,
      })

      expect(outcome.status).toBe("integrity_error")
      if (outcome.status === "integrity_error") {
        expect(outcome.result.passed).toBe(false)
        expect(outcome.result.checks[0]?.message).toBe(
          INTEGRITY_CHECK_FAILED_MESSAGE,
        )
      }
      expect(dockerState.exec).not.toHaveBeenCalled()
    })
  })

  describe("runHardenedVerifyCommand", () => {
    it("blocks execution if the verify_command itself was modified in container overlayfs", async () => {
      dockerState.diff.mockResolvedValueOnce({
        ok: true,
        entries: [{ kind: "C", path: "/verify.sh" }],
      })

      const outcome = await runHardenedVerifyCommand({
        containerName: "cnt-cmd-tamper",
        verifyCommand: "/verify.sh",
        timeoutMs: 15_000,
      })

      expect(outcome.status).toBe("tampered")
      expect(dockerState.exec).not.toHaveBeenCalled()
    })

    it("executes clean verify_command with VERIFY_EXEC_ENV and verifies post-diff", async () => {
      dockerState.diff.mockResolvedValue({ ok: true, entries: [] })
      dockerState.exec.mockResolvedValueOnce({
        stdout: '{"passed":true,"score":1,"max_score":1,"checks":[]}',
        stderr: "",
        exitCode: 0,
      })

      const outcome = await runHardenedVerifyCommand({
        containerName: "cnt-cmd-ok",
        verifyCommand: "/verify.sh",
        timeoutMs: 12_000,
      })

      expect(outcome.status).toBe("exec_result")
      expect(dockerState.diff).toHaveBeenCalledTimes(2)
      expect(dockerState.exec).toHaveBeenCalledWith({
        containerName: "cnt-cmd-ok",
        command: ["/verify.sh"],
        env: [...VERIFY_EXEC_ENV],
        timeoutMs: 12_000,
      })
    })
  })
})
