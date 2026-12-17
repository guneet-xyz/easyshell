// ==========================================
// LIVE CROSS-LANGUAGE END-TO-END INTEGRATION TEST (TypeScript <-> Go vm-agent).
//
// Builds the real Go `apps/entrypoint` binary into `/tmp/opencode/`, spawns
// `entrypoint -mode vm-agent -vm-agent-listen unix://<tmp> -verify-shell /bin/sh -verify-shell-args -s`,
// and exercises `VmAgentClient` end-to-end across:
//   - `health`
//   - `pty` + live `resize` verified via `stty size`
//   - `exec` with stdin, stderr, exit code, timeout, and output truncation
//   - `verify` with hidden stdin script + hardened `VERIFY_EXEC_ENV` verification
//   - `snapshot` with regular files, subdirectories, and symlink skipping
//   - Firecracker `CONNECT <port>\n` / `OK <host_port>\n` vsock proxy handshake
//
// Skips gracefully ONLY if `go` is absent from PATH.
// ==========================================

import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import fs from "node:fs"
import net from "node:net"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { LiveVerifyResultSchema } from "@easyshell/problems/schema"

import { VmAgentClient } from "../../../src/runtime/firecracker/vm-agent-client"

function hasGoToolchain(): boolean {
  try {
    execFileSync("go", ["version"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

const describeWithGo = hasGoToolchain() ? describe : describe.skip

describeWithGo("firecracker/vm-agent live Go <-> TypeScript E2E", () => {
  let tmpDir = ""
  let sockPath = ""
  let proxySockPath = ""
  let agentProc: ChildProcess | null = null
  let vsockProxy: net.Server | null = null
  let client: VmAgentClient

  beforeAll(async () => {
    fs.mkdirSync("/tmp/opencode", { recursive: true })
    tmpDir = fs.mkdtempSync("/tmp/opencode/easyshell-vm-agent-e2e-")
    const binPath = path.join(tmpDir, "entrypoint")
    sockPath = path.join(tmpDir, "vm-agent.sock")
    proxySockPath = path.join(tmpDir, "v.sock")

    const entrypointDir = path.resolve(
      import.meta.dirname,
      "../../../../entrypoint",
    )

    execFileSync("go", ["build", "-o", binPath, "."], {
      cwd: entrypointDir,
      stdio: "pipe",
      timeout: 60_000,
    })

    // Inject hostile env vars into the agent's environment to prove `verify`
    // strips them via `VERIFY_EXEC_ENV` (#601 parity).
    agentProc = spawn(
      binPath,
      [
        "-mode",
        "vm-agent",
        "-vm-agent-listen",
        `unix://${sockPath}`,
        "-verify-shell",
        "/bin/sh",
        "-verify-shell-args",
        "-s",
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          BASH_ENV: "/tmp/evil-bash-env",
          ENV: "/tmp/evil-env",
          CDPATH: "/tmp/evil-cdpath",
          PYTHONPATH: "/tmp/evil-pythonpath",
          EASYSHELL_SECRET_LEAK_TEST: "must-not-appear",
        },
      },
    )

    // Wait for Go vm-agent to bind the Unix socket.
    const deadline = Date.now() + 10_000
    while (!fs.existsSync(sockPath)) {
      if (Date.now() > deadline) {
        throw new Error("Go vm-agent did not bind unix socket within 10s")
      }
      await new Promise((r) => setTimeout(r, 25))
    }

    // Start a Firecracker-compatible host `v.sock` proxy that enforces
    // `CONNECT 10789\n` -> `OK <host_port>\n` and pipes raw bytes to Go vm-agent.
    vsockProxy = net.createServer((hostConn) => {
      let handshakeBuf = ""
      let bridged = false
      hostConn.on("data", (chunk: Buffer) => {
        if (bridged) return
        handshakeBuf += chunk.toString("ascii")
        const nl = handshakeBuf.indexOf("\n")
        if (nl === -1) return
        const line = handshakeBuf.slice(0, nl).trim()
        if (line !== "CONNECT 10789") {
          hostConn.write("ERR unsupported port\n")
          hostConn.destroy()
          return
        }
        bridged = true
        const trailing = Buffer.from(handshakeBuf.slice(nl + 1), "binary")
        const upstream = net.createConnection({ path: sockPath }, () => {
          hostConn.write("OK 54321\n")
          if (trailing.length > 0) upstream.write(trailing)
          hostConn.pipe(upstream)
          upstream.pipe(hostConn)
        })
        upstream.on("error", () => hostConn.destroy())
        hostConn.on("error", () => upstream.destroy())
      })
    })
    await new Promise<void>((resolve) =>
      vsockProxy!.listen(proxySockPath, resolve),
    )

    client = new VmAgentClient({ kind: "unix", socketPath: sockPath })
  }, 60_000)

  afterAll(async () => {
    if (vsockProxy) {
      await new Promise<void>((resolve) => vsockProxy!.close(() => resolve()))
    }
    if (agentProc && agentProc.exitCode === null) {
      const exited = new Promise<void>((resolve) => {
        agentProc!.once("exit", () => resolve())
      })
      agentProc.kill("SIGTERM")
      await Promise.race([exited, new Promise((r) => setTimeout(r, 3_000))])
      if (agentProc.exitCode === null) {
        agentProc.kill("SIGKILL")
      }
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it("checks health over direct unix socket AND over Firecracker vsock CONNECT/OK proxy", async () => {
    const directHealth = await client.health()
    expect(directHealth.ok).toBe(true)
    expect(typeof directHealth.ready).toBe("boolean")
    // When running on a systemd-booted CI host (e.g. ubuntu-latest), vm-agent
    // honestly reports the host's live `systemctl is-system-running` state
    // (which may still be "starting" right after runner boot).
    if (directHealth.systemdState === undefined) {
      expect(directHealth.ready).toBe(true)
    } else {
      expect(directHealth.ready).toBe(
        directHealth.systemdState === "running" ||
          directHealth.systemdState === "degraded",
      )
    }
    expect(directHealth.pid).toBeGreaterThan(0)
    expect(directHealth.agentVersion.length).toBeGreaterThan(0)

    const vsockClient = new VmAgentClient({
      kind: "vsock",
      socketPath: proxySockPath,
      port: 10789,
    })
    const vsockHealth = await vsockClient.health()
    expect(vsockHealth.ok).toBe(true)
    expect(vsockHealth.pid).toBe(directHealth.pid)
    expect(vsockHealth.agentVersion).toBe(directHealth.agentVersion)
  })

  it("executes commands with stdin, separate stdout/stderr, non-zero exit code, timeout, and output cap", async () => {
    const echoRes = await client.exec(
      {
        command: "/bin/sh",
        args: ["-c", "cat; echo err-line >&2"],
        cwd: tmpDir,
      },
      "hello-from-ts-stdin\n",
    )
    expect(echoRes.exitCode).toBe(0)
    expect(echoRes.stdout).toBe("hello-from-ts-stdin\n")
    expect(echoRes.stderr).toBe("err-line\n")
    expect(echoRes.timedOut).toBe(false)
    expect(echoRes.truncated).toBe(false)

    const failRes = await client.exec({
      command: "/bin/sh",
      args: ["-c", "exit 42"],
      cwd: tmpDir,
    })
    expect(failRes.exitCode).toBe(42)

    const timeoutRes = await client.exec({
      command: "/bin/sh",
      args: ["-c", "sleep 5"],
      cwd: tmpDir,
      timeoutMs: 150,
    })
    expect(timeoutRes.timedOut).toBe(true)
    expect(timeoutRes.exitCode).not.toBe(0)

    const truncRes = await client.exec({
      command: "/bin/sh",
      args: [
        "-c",
        "dd if=/dev/zero bs=1024 count=64 2>/dev/null | tr '\\0' 'A'",
      ],
      cwd: tmpDir,
      maxOutputBytes: 1024,
    })
    expect(truncRes.truncated).toBe(true)
    expect(truncRes.stdout.length).toBeLessThanOrEqual(1024)
  })

  it("runs hidden verify script strictly over stdin with hardened clean VERIFY_EXEC_ENV", async () => {
    const verifyScript = [
      'if [ "$PATH" != "/usr/sbin:/usr/bin:/sbin:/bin" ]; then echo "bad path: $PATH" >&2; exit 2; fi',
      'if [ -n "${BASH_ENV:-}" ] || [ -n "${ENV:-}" ] || [ -n "${CDPATH:-}" ] || [ -n "${PYTHONPATH:-}" ] || [ -n "${EASYSHELL_SECRET_LEAK_TEST:-}" ]; then echo "env leaked" >&2; exit 3; fi',
      'if [ "$PYTHONNOUSERSITE" != "1" ] || [ "$PYTHONSAFEPATH" != "1" ]; then echo "python flags missing" >&2; exit 4; fi',
      'printf \'{"passed":true,"score":2,"max_score":2,"checks":[{"name":"env-hardened","passed":true},{"name":"stdin-only","passed":true}]}\\n\'',
    ].join("\n")

    const res = await client.verify(verifyScript, {
      cwd: tmpDir,
      timeoutMs: 5_000,
    })
    expect(res.exitCode).toBe(0)
    expect(res.timedOut).toBe(false)
    expect(res.stderr).toBe("")

    const parsed = LiveVerifyResultSchema.parse(JSON.parse(res.stdout.trim()))
    expect(parsed.passed).toBe(true)
    expect(parsed.score).toBe(2)
    expect(parsed.checks).toHaveLength(2)
  })

  it("snapshots a directory skipping symlinks and capturing regular files accurately", async () => {
    const snapRoot = path.join(tmpDir, "snap-home")
    fs.mkdirSync(path.join(snapRoot, "nested"), { recursive: true })
    fs.writeFileSync(path.join(snapRoot, "hello.txt"), "world\n")
    fs.writeFileSync(path.join(snapRoot, "nested", "data.txt"), "42")
    fs.symlinkSync("/etc/passwd", path.join(snapRoot, "escape-link"))

    const resp = await client.snapshot({ path: snapRoot })
    const parsed = JSON.parse(resp.snapshot) as Record<string, string>
    expect(parsed).toEqual({
      "hello.txt": "world\n",
      "nested/data.txt": "42",
    })
    expect(resp.fileCount).toBe(2)
    expect(resp.rawBytes).toBe(8)
  })

  it("attaches a live PTY, applies TIOCSWINSZ resize verified via stty size, and exits cleanly", async () => {
    const pty = await client.attachPty({
      shell: "/bin/sh",
      cols: 80,
      rows: 24,
      cwd: tmpDir,
    })

    let collectedOutput = ""
    let exitCode: number | null = null

    let closeFired = false
    const done = new Promise<void>((resolve) => {
      let lineBuf = ""
      pty.stream.on("data", (chunk: Buffer) => {
        lineBuf += chunk.toString("utf8")
        let nl = lineBuf.indexOf("\n")
        while (nl !== -1) {
          const line = lineBuf.slice(0, nl).trim()
          lineBuf = lineBuf.slice(nl + 1)
          if (line) {
            const msg = JSON.parse(line) as {
              type: string
              data?: string
              code?: number
            }
            if (msg.type === "output" && msg.data) {
              collectedOutput += msg.data
            } else if (msg.type === "exit") {
              exitCode = msg.code ?? -1
            }
          }
          nl = lineBuf.indexOf("\n")
        }
      })
      pty.stream.on("close", () => {
        closeFired = true
        resolve()
      })
    })

    // Resize PTY live and verify the shell sees the updated dimensions via `stty size`.
    expect(pty.resize(132, 42)).toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(pty.writeInput("stty size; echo PTY_OK_999; exit 0\n")).toBe(true)

    await done
    expect(closeFired).toBe(true)
    expect(collectedOutput).toContain("42 132")
    expect(collectedOutput).toContain("PTY_OK_999")
    expect(exitCode).toBe(0)

    expect(() => pty.close()).not.toThrow()
    expect(() => pty.close()).not.toThrow()
  })
})
