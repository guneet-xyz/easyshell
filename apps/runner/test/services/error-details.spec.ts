import { describe, expect, it } from "vitest"

import { describeError } from "../../src/services/error-details"

describe("services/error-details", () => {
  it("describes a failed command without its message or output", () => {
    const err = Object.assign(new Error("Command failed: cat secret.txt"), {
      code: 1,
      signal: null,
      stderr: "secret",
    })
    expect(describeError(err)).toEqual({
      error_type: "Error",
      exit_code: 1,
      error_length: 30,
      stderr_length: 6,
      error_at: [
        expect.stringContaining("error-details.spec.ts"),
        expect.any(String),
        expect.any(String),
      ],
    })
  })

  it("leaves out stack lines that come from the message", () => {
    const err = new Error("bad input\n    at secret (secret.js:1:1)")
    expect(JSON.stringify(describeError(err))).not.toContain("secret")

    const changed = new Error("bad input")
    changed.stack = "Error: bad input secret\n    at file.js:1:1"
    expect(describeError(changed)).not.toHaveProperty("error_at")
  })

  it("describes thrown values that aren't errors by their type only", () => {
    expect(describeError("secret")).toEqual({ error_type: "string" })
  })

  it("stops when an error is its own cause", () => {
    const err = new Error("loop")
    err.cause = err
    expect(JSON.stringify(describeError(err)).match(/cause/g)).toHaveLength(5)
  })
})
