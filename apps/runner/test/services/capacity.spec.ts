// ==========================================
// Unit tests for the in-memory capacity service.
//
// `services/capacity.ts` carries module-level mutable state
// (`submissionUsed`, `sessionUsed`, per-runtime maps, and slot-key guards).
// To get a clean slate per test we `vi.resetModules()` in beforeEach and
// dynamically re-import the SUT, so each test sees fresh zeroed counters.
// ==========================================

import { beforeEach, describe, expect, it, vi } from "vitest"

const envState = vi.hoisted(() => ({
  RUNNER_TOKEN:
    "test-token-64hex00000000000000000000000000000000000000000000000000000",
  RUNNER_PORT: 4200,
  RUNNER_NAME: "test-runner",
  RUNNER_PUBLIC_URL: "http://localhost:4200",
  RUNNER_ID: "test-runner-id",
  COORDINATOR_URL: "http://localhost:4100",
  WORKING_DIR: "/tmp/easyshell-test",
  RUNNER_DB_PATH: ":memory:",
  SUBMISSION_MAX_CONCURRENCY: 4,
  SESSION_MAX_CONCURRENCY: 64,
  RUNNER_RUNTIME_SESSION_CAPS: {} as Record<string, number>,
  RUNNER_RUNTIME_SUBMISSION_CAPS: {} as Record<string, number>,
  LOG_LEVEL: "silent",
  NODE_ENV: "test",
  RUNNER_LABELS: {},
  DOCKER_REGISTRY: undefined,
}))

vi.mock("../../src/env", () => ({
  env: envState,
}))

vi.mock("@easyshell/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({})),
  }),
}))

type CapacityModule = typeof import("../../src/services/capacity")

describe("services/capacity", () => {
  let cap: CapacityModule

  beforeEach(async () => {
    envState.SUBMISSION_MAX_CONCURRENCY = 4
    envState.SESSION_MAX_CONCURRENCY = 64
    envState.RUNNER_RUNTIME_SESSION_CAPS = {}
    envState.RUNNER_RUNTIME_SUBMISSION_CAPS = {}
    // Reset module state so each test sees fresh zero counters.
    vi.resetModules()
    cap = await import("../../src/services/capacity")
  })

  it("getCapacity starts with both counters at zero and surfaces env max values", () => {
    expect(cap.getCapacity()).toEqual({
      session_used: 0,
      session_max: 64,
      submission_used: 0,
      submission_max: 4,
    })
  })

  describe("submission counters", () => {
    it("incrementSubmission increases submission_used by 1 per call", () => {
      cap.incrementSubmission()
      expect(cap.getCapacity().submission_used).toBe(1)
      cap.incrementSubmission()
      cap.incrementSubmission()
      expect(cap.getCapacity().submission_used).toBe(3)
    })

    it("decrementSubmission reduces submission_used", () => {
      cap.incrementSubmission()
      cap.incrementSubmission()
      cap.decrementSubmission()
      expect(cap.getCapacity().submission_used).toBe(1)
    })

    it("decrementSubmission floors at 0 when already at 0", () => {
      cap.decrementSubmission()
      cap.decrementSubmission()
      expect(cap.getCapacity().submission_used).toBe(0)
    })

    it("session counters are unaffected by submission mutations", () => {
      cap.incrementSubmission()
      cap.incrementSubmission()
      expect(cap.getCapacity().session_used).toBe(0)
    })

    it("tryReserveSession reserves slots atomically up to SESSION_MAX_CONCURRENCY", () => {
      for (let i = 0; i < 64; i++) {
        expect(cap.tryReserveSession()).toBe(true)
      }
      expect(cap.getCapacity().session_used).toBe(64)
      expect(cap.tryReserveSession()).toBe(false)
      expect(cap.getCapacity().session_used).toBe(64)

      cap.decrementSession()
      expect(cap.getCapacity().session_used).toBe(63)
      expect(cap.tryReserveSession()).toBe(true)
      expect(cap.getCapacity().session_used).toBe(64)
      expect(cap.tryReserveSession()).toBe(false)
    })
  })

  describe("session counters", () => {
    it("incrementSession increases session_used by 1 per call", () => {
      cap.incrementSession()
      expect(cap.getCapacity().session_used).toBe(1)
      cap.incrementSession()
      cap.incrementSession()
      expect(cap.getCapacity().session_used).toBe(3)
    })

    it("decrementSession reduces session_used", () => {
      cap.incrementSession()
      cap.incrementSession()
      cap.decrementSession()
      expect(cap.getCapacity().session_used).toBe(1)
    })

    it("decrementSession floors at 0 when already at 0", () => {
      cap.decrementSession()
      cap.decrementSession()
      expect(cap.getCapacity().session_used).toBe(0)
    })

    it("submission counters are unaffected by session mutations", () => {
      cap.incrementSession()
      cap.incrementSession()
      expect(cap.getCapacity().submission_used).toBe(0)
    })
  })

  describe("per-runtime session concurrency caps & isolation", () => {
    it("rejects 7th k8s-cluster session while linux-systemd and alpine-shell still succeed up to global cap", () => {
      envState.SESSION_MAX_CONCURRENCY = 12
      envState.RUNNER_RUNTIME_SESSION_CAPS = { "k8s-cluster": 6 }

      for (let i = 1; i <= 6; i++) {
        expect(cap.tryReserveSession("k8s-cluster", `k8s-${i}`)).toBe(true)
      }
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(6)
      expect(cap.getRuntimeSessionCap("k8s-cluster")).toBe(6)
      expect(cap.getCapacity().session_used).toBe(6)

      // 7th k8s-cluster session is rejected by per-runtime cap.
      expect(cap.tryReserveSession("k8s-cluster", "k8s-7")).toBe(false)
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(6)
      expect(cap.getCapacity().session_used).toBe(6)

      // Other runtimes are completely unblocked up to global cap (12).
      for (let i = 1; i <= 4; i++) {
        expect(cap.tryReserveSession("linux-systemd", `sys-${i}`)).toBe(true)
      }
      expect(cap.tryReserveSession("alpine-shell", "alp-1")).toBe(true)
      expect(cap.tryReserveSession(undefined, "alp-2")).toBe(true)
      expect(cap.getCapacity().session_used).toBe(12)
      expect(cap.getRuntimeSessionUsed("linux-systemd")).toBe(4)
      expect(cap.getRuntimeSessionUsed("alpine-shell")).toBe(2)

      // Global cap (12) now rejects all runtimes.
      expect(cap.tryReserveSession("alpine-shell", "alp-3")).toBe(false)
      expect(cap.tryReserveSession("linux-systemd", "sys-5")).toBe(false)

      // Releasing one k8s-cluster slot frees BOTH global and k8s-cluster counters.
      cap.decrementSession("k8s-cluster", "k8s-1")
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(5)
      expect(cap.getCapacity().session_used).toBe(11)
      expect(cap.tryReserveSession("k8s-cluster", "k8s-7")).toBe(true)
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(6)
      expect(cap.getCapacity().session_used).toBe(12)
    })

    it("is idempotently double-release safe with slotKey even when sibling sessions remain active", () => {
      envState.SESSION_MAX_CONCURRENCY = 12
      envState.RUNNER_RUNTIME_SESSION_CAPS = { "k8s-cluster": 6 }

      expect(cap.tryReserveSession("k8s-cluster", "k8s-1")).toBe(true)
      expect(cap.tryReserveSession("k8s-cluster", "k8s-2")).toBe(true)
      expect(cap.tryReserveSession("alpine-shell", "alp-1")).toBe(true)

      // Double-release k8s-1: must decrement ONLY once, leaving k8s-2 and alp-1 untouched.
      cap.decrementSession("k8s-cluster", "k8s-1")
      cap.decrementSession("k8s-cluster", "k8s-1")
      cap.decrementSession("k8s-cluster", "k8s-1")

      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(1)
      expect(cap.getRuntimeSessionUsed("alpine-shell")).toBe(1)
      expect(cap.getCapacity().session_used).toBe(2)

      // Unknown slotKey release is a no-op.
      cap.decrementSession("k8s-cluster", "never-reserved")
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(1)
      expect(cap.getCapacity().session_used).toBe(2)
    })

    it("never drifts across runtimes on unkeyed double-release", () => {
      expect(cap.tryReserveSession("k8s-cluster")).toBe(true)
      expect(cap.tryReserveSession("alpine-shell")).toBe(true)

      // Release alpine-shell twice without slotKey: 2nd call must NOT touch k8s-cluster or global!
      cap.decrementSession("alpine-shell")
      cap.decrementSession("alpine-shell")

      expect(cap.getRuntimeSessionUsed("alpine-shell")).toBe(0)
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(1)
      expect(cap.getCapacity().session_used).toBe(1)
    })

    it("supports idempotent incrementSession with slotKey during recovery", () => {
      cap.incrementSession("k8s-cluster", "recovered-k8s-1")
      cap.incrementSession("k8s-cluster", "recovered-k8s-1")
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(1)
      expect(cap.getCapacity().session_used).toBe(1)

      cap.decrementSession("k8s-cluster", "recovered-k8s-1")
      expect(cap.getRuntimeSessionUsed("k8s-cluster")).toBe(0)
      expect(cap.getCapacity().session_used).toBe(0)
    })
  })

  describe("per-runtime submission concurrency caps & isolation", () => {
    it("enforces per-runtime submission cap without blocking other runtimes", () => {
      envState.SUBMISSION_MAX_CONCURRENCY = 4
      envState.RUNNER_RUNTIME_SUBMISSION_CAPS = { "k8s-cluster": 1 }

      expect(cap.tryReserveSubmission("k8s-cluster", "sub-k8s-1")).toBe(true)
      expect(cap.tryReserveSubmission("k8s-cluster", "sub-k8s-2")).toBe(false)
      expect(cap.getRuntimeSubmissionUsed("k8s-cluster")).toBe(1)
      expect(cap.getRuntimeSubmissionCap("k8s-cluster")).toBe(1)

      // alpine-shell still gets remaining 3 global slots.
      expect(cap.tryReserveSubmission("alpine-shell", "sub-a-1")).toBe(true)
      expect(cap.tryReserveSubmission("alpine-shell", "sub-a-2")).toBe(true)
      expect(cap.tryReserveSubmission("alpine-shell", "sub-a-3")).toBe(true)
      expect(cap.tryReserveSubmission("alpine-shell", "sub-a-4")).toBe(false)
      expect(cap.getCapacity().submission_used).toBe(4)

      // Double-release is idempotent.
      cap.decrementSubmission("k8s-cluster", "sub-k8s-1")
      cap.decrementSubmission("k8s-cluster", "sub-k8s-1")
      expect(cap.getRuntimeSubmissionUsed("k8s-cluster")).toBe(0)
      expect(cap.getCapacity().submission_used).toBe(3)
      expect(cap.tryReserveSubmission("k8s-cluster", "sub-k8s-2")).toBe(true)
    })

    it("surfaces per-runtime usage and configured caps via getRuntimeCapacity", () => {
      envState.RUNNER_RUNTIME_SESSION_CAPS = { "k8s-cluster": 6 }
      envState.RUNNER_RUNTIME_SUBMISSION_CAPS = { "linux-systemd": 2 }
      cap.tryReserveSession("k8s-cluster", "s1")
      cap.tryReserveSubmission("alpine-shell", "j1")

      expect(cap.getRuntimeCapacity()).toEqual({
        sessions: {
          "k8s-cluster": { used: 1, max: 6 },
        },
        submissions: {
          "alpine-shell": { used: 1 },
          "linux-systemd": { used: 0, max: 2 },
        },
      })
    })
  })

  it("returns the env-configured maxes regardless of usage", () => {
    cap.incrementSubmission()
    cap.incrementSession()
    const snapshot = cap.getCapacity()
    expect(snapshot.submission_max).toBe(4)
    expect(snapshot.session_max).toBe(64)
  })

  describe("draining state", () => {
    it("starts not draining and rejects new session and submission reservations when setDraining(true)", () => {
      expect(cap.isDraining()).toBe(false)
      expect(cap.tryReserveSession("alpine-shell", "sess-1")).toBe(true)
      expect(cap.tryReserveSubmission("alpine-shell", "sub-1")).toBe(true)
      expect(cap.getCapacity().session_used).toBe(1)
      expect(cap.getCapacity().submission_used).toBe(1)

      cap.setDraining(true)
      expect(cap.isDraining()).toBe(true)

      // Both new reservations AND retries while draining immediately return false.
      expect(cap.tryReserveSession("alpine-shell", "sess-2")).toBe(false)
      expect(cap.tryReserveSubmission("alpine-shell", "sub-2")).toBe(false)
      expect(cap.tryReserveSession("k8s-cluster", "sess-3")).toBe(false)
      expect(cap.tryReserveSubmission("k8s-cluster", "sub-3")).toBe(false)
      expect(cap.getCapacity().session_used).toBe(1)
      expect(cap.getCapacity().submission_used).toBe(1)

      // Existing in-flight work can still finish and decrement slots to 0 cleanly.
      cap.decrementSubmission("alpine-shell", "sub-1")
      cap.decrementSession("alpine-shell", "sess-1")
      expect(cap.getCapacity().submission_used).toBe(0)
      expect(cap.getCapacity().session_used).toBe(0)

      // Clearing draining restores reservations.
      cap.setDraining(false)
      expect(cap.isDraining()).toBe(false)
      expect(cap.tryReserveSession("alpine-shell", "sess-4")).toBe(true)
      expect(cap.tryReserveSubmission("alpine-shell", "sub-4")).toBe(true)
    })
  })
})
