import { describe, expect, it, vi } from "vitest"

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

vi.mock("../../src/env", () => ({
  env: {
    DOCKER_REGISTRY: undefined,
    RUNNER_ALLOW_BRIDGE_NETWORK: false,
  },
}))

const { isSafeVerifyCommand } = await import("../../src/docker/cli")
const { parseLiveVerifyOutput } = await import("../../src/services/live-verify")

describe("services/live-verify", () => {
  it("parses valid structured LiveVerifyResult JSON from stdout", () => {
    const payload = {
      passed: true,
      score: 100,
      max_score: 100,
      checks: [
        { name: "nginx running", passed: true, weight: 50 },
        {
          name: "port 80 responds",
          passed: true,
          message: "HTTP 200 OK",
          weight: 50,
        },
      ],
    }

    const parsed = parseLiveVerifyOutput({
      stdout: JSON.stringify(payload) + "\n",
      stderr: "",
      exitCode: 0,
    })

    expect(parsed).toEqual(payload)
  })

  it("parses trailing JSON object when verifier prints preamble log lines", () => {
    const payload = {
      passed: false,
      score: 1,
      max_score: 2,
      checks: [
        { name: "file exists", passed: true },
        { name: "permissions 0600", passed: false, message: "got 0644" },
      ],
    }

    const parsed = parseLiveVerifyOutput({
      stdout: `Running checks...\n${JSON.stringify(payload)}\n`,
      stderr: "",
      exitCode: 1,
    })

    expect(parsed).toEqual(payload)
  })

  it("falls back to a single passed check when non-JSON verifier exits 0", () => {
    const parsed = parseLiveVerifyOutput({
      stdout: "All good!\n",
      stderr: "",
      exitCode: 0,
    })

    expect(parsed).toEqual({
      passed: true,
      score: 1,
      max_score: 1,
      checks: [{ name: "Verification", passed: true, message: "All good!" }],
    })
  })

  it("falls back to a single failed check with stderr when non-JSON verifier exits non-zero", () => {
    const parsed = parseLiveVerifyOutput({
      stdout: "",
      stderr: "nginx is not running\n",
      exitCode: 1,
    })

    expect(parsed).toEqual({
      passed: false,
      score: 0,
      max_score: 1,
      checks: [
        {
          name: "Verification",
          passed: false,
          message: "nginx is not running",
        },
      ],
    })
  })

  it("includes exit code message when non-JSON verifier fails silently", () => {
    const parsed = parseLiveVerifyOutput({
      stdout: "",
      stderr: "",
      exitCode: 127,
    })

    expect(parsed).toEqual({
      passed: false,
      score: 0,
      max_score: 1,
      checks: [
        {
          name: "Verification",
          passed: false,
          message: "Verifier exited with code 127",
        },
      ],
    })
  })
})

describe("docker/cli isSafeVerifyCommand", () => {
  it("allows clean absolute paths and rejects traversal or shell metacharacters", () => {
    expect(isSafeVerifyCommand("/verify.sh")).toBe(true)
    expect(isSafeVerifyCommand("/usr/local/bin/check-lab_1.py")).toBe(true)
    expect(isSafeVerifyCommand("verify.sh")).toBe(false)
    expect(isSafeVerifyCommand("/../etc/passwd")).toBe(false)
    expect(isSafeVerifyCommand("/verify.sh; rm -rf /")).toBe(false)
    expect(isSafeVerifyCommand("/verify.sh --flag")).toBe(false)
    expect(isSafeVerifyCommand("")).toBe(false)
  })
})
