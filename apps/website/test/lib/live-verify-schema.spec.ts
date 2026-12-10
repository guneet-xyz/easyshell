import { describe, expect, it } from "vitest"

import {
  DEFAULT_GRADING_MODE,
  DEFAULT_TERMINAL_MODE,
  DEFAULT_VERIFY_COMMAND,
  LiveVerifyResultSchema,
  ProblemConfigSchema,
  ProblemInfoSchema,
  resolveVerifyCommand,
} from "@easyshell/problems/schema"

describe("problem schema extensions (terminal_mode, grading_mode, verify_command)", () => {
  const baseProblem = {
    id: 901,
    slug: "fix-nginx-lab",
    title: "Fix Nginx Lab",
    description: "Repair the broken nginx configuration.",
    difficulty: "medium" as const,
    testcases: [{ id: 1, public: true }],
  }

  it("applies backward-compatible defaults for existing problem configs", () => {
    const parsedConfig = ProblemConfigSchema.parse(baseProblem)
    expect(parsedConfig.terminal_mode).toBe(DEFAULT_TERMINAL_MODE)
    expect(parsedConfig.terminal_mode).toBe("line")
    expect(parsedConfig.grading_mode).toBe(DEFAULT_GRADING_MODE)
    expect(parsedConfig.grading_mode).toBe("script")
    expect(parsedConfig.verify_command).toBeUndefined()
    expect(resolveVerifyCommand(parsedConfig.verify_command)).toBe(
      DEFAULT_VERIFY_COMMAND,
    )

    const parsedInfo = ProblemInfoSchema.parse(baseProblem)
    expect(parsedInfo.terminal_mode).toBe("line")
    expect(parsedInfo.grading_mode).toBe("script")
    expect(parsedInfo.verify_command).toBeUndefined()
  })

  it("accepts explicit pty + live_verify configuration", () => {
    const parsed = ProblemConfigSchema.parse({
      ...baseProblem,
      runtime: "linux-systemd",
      terminal_mode: "pty",
      grading_mode: "live_verify",
      verify_command: "/usr/local/bin/verify-nginx.sh",
    })

    expect(parsed.terminal_mode).toBe("pty")
    expect(parsed.grading_mode).toBe("live_verify")
    expect(parsed.verify_command).toBe("/usr/local/bin/verify-nginx.sh")
    expect(resolveVerifyCommand(parsed.verify_command)).toBe(
      "/usr/local/bin/verify-nginx.sh",
    )

    const parsedInfo = ProblemInfoSchema.parse(parsed)
    expect(parsedInfo.terminal_mode).toBe("pty")
    expect(parsedInfo.grading_mode).toBe("live_verify")
    expect(parsedInfo.verify_command).toBe("/usr/local/bin/verify-nginx.sh")
  })

  it("rejects unknown terminal_mode or grading_mode values", () => {
    expect(
      ProblemConfigSchema.safeParse({
        ...baseProblem,
        terminal_mode: "ssh",
      }).success,
    ).toBe(false)

    expect(
      ProblemConfigSchema.safeParse({
        ...baseProblem,
        grading_mode: "manual",
      }).success,
    ).toBe(false)
  })
})

describe("LiveVerifyResultSchema", () => {
  it("parses valid structured verification results", () => {
    const valid = LiveVerifyResultSchema.parse({
      passed: false,
      score: 1,
      max_score: 2,
      checks: [
        { name: "Service enabled", passed: true, weight: 1 },
        {
          name: "Health endpoint",
          passed: false,
          message: "Expected HTTP 200, got 502",
          weight: 1,
        },
      ],
    })

    expect(valid.passed).toBe(false)
    expect(valid.checks).toHaveLength(2)
    expect(valid.checks[1]?.message).toBe("Expected HTTP 200, got 502")
  })

  it("rejects malformed verification results", () => {
    expect(
      LiveVerifyResultSchema.safeParse({
        passed: true,
        score: -1,
        max_score: 2,
        checks: [],
      }).success,
    ).toBe(false)

    expect(
      LiveVerifyResultSchema.safeParse({
        passed: true,
        score: 1,
        max_score: 1,
        checks: [{ name: "", passed: true }],
      }).success,
    ).toBe(false)
  })
})
