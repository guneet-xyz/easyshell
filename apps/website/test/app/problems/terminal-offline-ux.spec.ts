import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  classifyTerminalSessionError,
  DEFAULT_RUNTIME_UNAVAILABLE_MESSAGE,
  DEFAULT_RUNTIME_UNAVAILABLE_TITLE,
  RUNTIME_UNAVAILABLE_ERROR,
  VM_RUNNER_OFFLINE_MESSAGE,
  VM_RUNNER_OFFLINE_TITLE,
} from "@/lib/terminal-capacity"

describe("specialized linux-systemd offline & PTY disconnect UX", () => {
  it("classifies coordinator SERVICE_UNAVAILABLE NO_MATCHING_RUNTIME for linux-systemd into the friendly VM runner offline copy", () => {
    const err = Object.assign(
      new Error(
        'NO_MATCHING_RUNTIME:linux-systemd: No active runner available for runtime "linux-systemd"',
      ),
      { data: { code: "SERVICE_UNAVAILABLE", httpStatus: 503 } },
    )

    expect(classifyTerminalSessionError(err)).toEqual({
      error: RUNTIME_UNAVAILABLE_ERROR,
      runtime: "linux-systemd",
      title: VM_RUNNER_OFFLINE_TITLE,
      message: VM_RUNNER_OFFLINE_MESSAGE,
    })
    expect(VM_RUNNER_OFFLINE_TITLE).toBe("VM lab runner is currently offline")
    expect(VM_RUNNER_OFFLINE_MESSAGE).toContain("KVM runner")
    expect(VM_RUNNER_OFFLINE_MESSAGE).toContain(
      "All container labs remain available",
    )
  })

  it("classifies other runtimes cleanly without mislabeling them as VM labs", () => {
    const err = Object.assign(
      new Error(
        'NO_MATCHING_RUNTIME:docker-dind: No active runner available for runtime "docker-dind"',
      ),
      { data: { code: "SERVICE_UNAVAILABLE", httpStatus: 503 } },
    )

    expect(classifyTerminalSessionError(err)).toEqual({
      error: RUNTIME_UNAVAILABLE_ERROR,
      runtime: "docker-dind",
      title: DEFAULT_RUNTIME_UNAVAILABLE_TITLE,
      message: DEFAULT_RUNTIME_UNAVAILABLE_MESSAGE,
    })
  })

  it("wires runtime_unavailable title + Try Again in terminal.tsx and Reset Sandbox disconnect guidance in pty-terminal.tsx", () => {
    const testcasesDir = path.resolve(
      import.meta.dirname,
      "../../../src/app/problems/[problemSlug]/_components/testcases",
    )
    const terminalSource = fs.readFileSync(
      path.join(testcasesDir, "terminal.tsx"),
      "utf8",
    )
    const ptySource = fs.readFileSync(
      path.join(testcasesDir, "pty-terminal.tsx"),
      "utf8",
    )

    expect(terminalSource).toContain('session.error === "runtime_unavailable"')
    expect(terminalSource).toContain(
      'title={state.title ?? "Could not open terminal"}',
    )
    expect(terminalSource).toContain('actionLabel="Try Again"')

    expect(ptySource).toContain(
      "Runner disconnected — click Reset Sandbox to launch a fresh terminal.",
    )
    expect(ptySource).toContain('data-testid="pty-disconnect-bar"')
    expect(ptySource).toContain('nextSession.error === "runtime_unavailable"')
  })
})
