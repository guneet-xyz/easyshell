import { describe, expect, it } from "vitest"

import { describeLiveCheckError } from "@/lib/client/live-check-error"

describe("describeLiveCheckError()", () => {
  const error = (type: "runner_unreachable" | "not_found" | "exam_ended") =>
    describeLiveCheckError({ status: "error", type, message: "runner x" })

  it("says that a failure on our side isn't the learner's fault", () => {
    for (const { description } of [
      error("runner_unreachable"),
      describeLiveCheckError(),
    ]) {
      expect(description).toContain("This wasn't your fault")
      expect(description).toContain("Please try again")
      expect(description).not.toContain("runner x")
    }
  })

  it("says to start a new terminal if the old one is gone", () => {
    expect(error("not_found").description).toContain("Start a new terminal")
  })

  it("keeps the reason an exam answer was refused", () => {
    expect(error("exam_ended").description).toBe("runner x")
  })
})
