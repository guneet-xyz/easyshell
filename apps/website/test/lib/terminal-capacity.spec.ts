import { describe, expect, it } from "vitest"

const {
  CAPACITY_MAX_AUTO_RETRIES,
  CAPACITY_REACHED_ERROR,
  CAPACITY_RETRY_BACKOFF_SECONDS,
  DEFAULT_CAPACITY_REACHED_MESSAGE,
  DEFAULT_RUNTIME_UNAVAILABLE_MESSAGE,
  DEFAULT_RUNTIME_UNAVAILABLE_TITLE,
  K8S_RUNNER_OFFLINE_MESSAGE,
  K8S_RUNNER_OFFLINE_TITLE,
  RUNTIME_UNAVAILABLE_ERROR,
  VM_RUNNER_OFFLINE_MESSAGE,
  VM_RUNNER_OFFLINE_TITLE,
  classifyTerminalSessionError,
  createCapacityRetryState,
  extractNoMatchingRuntime,
  getCapacityRetryDelaySeconds,
  isAutoRetryExhausted,
  isNoMatchingRuntimeError,
  isTerminalCapacityError,
  recordCapacityRetryFailed,
  startManualCapacityRetry,
  tickCapacityRetryState,
  toggleCapacityRetryPaused,
} = await import("@/lib/terminal-capacity")

describe("isTerminalCapacityError & classifyTerminalSessionError", () => {
  it("classifies tRPC client TOO_MANY_REQUESTS / HTTP 429 errors as capacity_reached", () => {
    const trpcClientErr = Object.assign(
      new Error(
        'all session-capable runners are at capacity for runtime "alpine-shell"',
      ),
      { data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 } },
    )
    expect(isTerminalCapacityError(trpcClientErr)).toBe(true)
    expect(classifyTerminalSessionError(trpcClientErr)).toEqual({
      error: CAPACITY_REACHED_ERROR,
      message: DEFAULT_CAPACITY_REACHED_MESSAGE,
    })

    const shapeErr = {
      shape: { data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 } },
      message: "busy",
    }
    expect(isTerminalCapacityError(shapeErr)).toBe(true)
  })

  it("classifies NO_CAPACITY, capacity_reached, and runner capacity messages (including wrapped causes)", () => {
    expect(isTerminalCapacityError({ code: "NO_CAPACITY" })).toBe(true)
    expect(isTerminalCapacityError({ error: "capacity_reached" })).toBe(true)
    expect(
      isTerminalCapacityError(
        new Error("runner create failed: runner at session capacity"),
      ),
    ).toBe(true)

    const wrapped = new Error("outer wrapper", {
      cause: Object.assign(new Error("runner full"), {
        data: { code: "TOO_MANY_REQUESTS" },
      }),
    })
    expect(isTerminalCapacityError(wrapped)).toBe(true)
  })

  it("classifies NO_MATCHING_RUNTIME errors with friendly VM runner offline copy for linux-systemd", () => {
    const systemdErr = Object.assign(
      new Error(
        'NO_MATCHING_RUNTIME:linux-systemd: No active runner available for runtime "linux-systemd"',
      ),
      { data: { code: "SERVICE_UNAVAILABLE", httpStatus: 503 } },
    )
    expect(isTerminalCapacityError(systemdErr)).toBe(false)
    expect(isNoMatchingRuntimeError(systemdErr)).toBe(true)
    expect(extractNoMatchingRuntime(systemdErr)).toEqual({
      matched: true,
      runtime: "linux-systemd",
    })
    expect(classifyTerminalSessionError(systemdErr)).toEqual({
      error: RUNTIME_UNAVAILABLE_ERROR,
      runtime: "linux-systemd",
      title: VM_RUNNER_OFFLINE_TITLE,
      message: VM_RUNNER_OFFLINE_MESSAGE,
    })

    // Also matches wrapped causes and plain coordinator messages
    const wrapped = new Error("outer error", {
      cause: new Error(
        'No active runner available for runtime "linux-systemd"',
      ),
    })
    expect(classifyTerminalSessionError(wrapped)).toEqual({
      error: RUNTIME_UNAVAILABLE_ERROR,
      runtime: "linux-systemd",
      title: "VM lab runner is currently offline",
      message:
        "This Systemd VM lab needs a KVM runner that is currently offline. All container labs remain available, or try again shortly.",
    })
  })

  it("classifies NO_MATCHING_RUNTIME errors for k8s-cluster with friendly Kubernetes VM runner offline copy", () => {
    const k8sErr = new Error(
      'no session-capable runner available for runtime "k8s-cluster"',
    )
    expect(isTerminalCapacityError(k8sErr)).toBe(false)
    expect(isNoMatchingRuntimeError(k8sErr)).toBe(true)
    expect(classifyTerminalSessionError(k8sErr)).toEqual({
      error: RUNTIME_UNAVAILABLE_ERROR,
      runtime: "k8s-cluster",
      title: K8S_RUNNER_OFFLINE_TITLE,
      message: K8S_RUNNER_OFFLINE_MESSAGE,
    })
    expect(K8S_RUNNER_OFFLINE_TITLE).toBe(
      "Kubernetes VM lab runner is currently offline",
    )
    expect(K8S_RUNNER_OFFLINE_MESSAGE).toContain("CKAD Kubernetes lab")
  })

  it("classifies NO_MATCHING_RUNTIME errors for non-VM runtimes with generic runner-offline copy", () => {
    const dindErr = new Error(
      'no session-capable runner available for runtime "docker-dind"',
    )
    expect(isTerminalCapacityError(dindErr)).toBe(false)
    expect(isNoMatchingRuntimeError(dindErr)).toBe(true)
    expect(classifyTerminalSessionError(dindErr)).toEqual({
      error: RUNTIME_UNAVAILABLE_ERROR,
      runtime: "docker-dind",
      title: DEFAULT_RUNTIME_UNAVAILABLE_TITLE,
      message: DEFAULT_RUNTIME_UNAVAILABLE_MESSAGE,
    })
  })

  it("passes through unrelated errors without misclassifying them", () => {
    const unrelatedErrors: unknown[] = [
      null,
      undefined,
      "",
      42,
      {},
      new Error("ECONNREFUSED"),
      new Error("docker run failed: image not found"),
      Object.assign(new Error("internal error"), {
        data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
      }),
      Object.assign(new Error("unauthorized"), {
        data: { code: "UNAUTHORIZED", httpStatus: 401 },
      }),
      { error: "rate_limited", message: "Too many sessions recently" },
    ]

    for (const err of unrelatedErrors) {
      expect(isTerminalCapacityError(err)).toBe(false)
      expect(isNoMatchingRuntimeError(err)).toBe(false)
      expect(classifyTerminalSessionError(err)).toBeNull()
    }
  })

  it("handles cyclic error causes safely without infinite loops", () => {
    const cyclic: { message: string; cause?: unknown } = {
      message: "generic failure",
    }
    cyclic.cause = cyclic
    expect(isTerminalCapacityError(cyclic)).toBe(false)
  })
})

describe("capacity auto-retry backoff schedule & state machine", () => {
  it("uses exponential 10s -> 15s -> 25s backoff schedule capped at 3 auto-retries", () => {
    expect(CAPACITY_RETRY_BACKOFF_SECONDS).toEqual([10, 15, 25])
    expect(CAPACITY_MAX_AUTO_RETRIES).toBe(3)
    expect(getCapacityRetryDelaySeconds(0)).toBe(10)
    expect(getCapacityRetryDelaySeconds(1)).toBe(15)
    expect(getCapacityRetryDelaySeconds(2)).toBe(25)
    expect(getCapacityRetryDelaySeconds(3)).toBeNull()
    expect(getCapacityRetryDelaySeconds(-1)).toBeNull()
    expect(getCapacityRetryDelaySeconds(1.5)).toBeNull()
  })

  it("ticks down cleanly, triggers auto-retry at 0, and advances through the backoff cap", () => {
    let state = createCapacityRetryState([2, 3])
    expect(state).toEqual({
      autoRetriesUsed: 0,
      maxAutoRetries: 2,
      secondsRemaining: 2,
      paused: false,
      retrying: false,
    })

    // First tick: 2 -> 1
    let step = tickCapacityRetryState(state)
    expect(step.shouldRetryNow).toBe(false)
    expect(step.nextState.secondsRemaining).toBe(1)
    state = step.nextState

    // Second tick: 1 -> 0 & trigger retry
    step = tickCapacityRetryState(state)
    expect(step.shouldRetryNow).toBe(true)
    expect(step.nextState.retrying).toBe(true)
    expect(step.nextState.secondsRemaining).toBe(0)
    state = step.nextState

    // Ticking while already retrying is a no-op
    expect(tickCapacityRetryState(state)).toEqual({
      nextState: state,
      shouldRetryNow: false,
    })

    // First auto-retry fails -> moves to 3s delay
    state = recordCapacityRetryFailed(state, "auto", [2, 3])
    expect(state).toEqual({
      autoRetriesUsed: 1,
      maxAutoRetries: 2,
      secondsRemaining: 3,
      paused: false,
      retrying: false,
    })
    expect(isAutoRetryExhausted(state)).toBe(false)

    // Second auto-retry fails -> auto-retries exhausted (secondsRemaining = null)
    state = recordCapacityRetryFailed(
      { ...state, retrying: true, secondsRemaining: 0 },
      "auto",
      [2, 3],
    )
    expect(state).toEqual({
      autoRetriesUsed: 2,
      maxAutoRetries: 2,
      secondsRemaining: null,
      paused: false,
      retrying: false,
    })
    expect(isAutoRetryExhausted(state)).toBe(true)

    // Further ticks do nothing once exhausted
    expect(tickCapacityRetryState(state)).toEqual({
      nextState: state,
      shouldRetryNow: false,
    })
  })

  it("supports pausing/resuming auto-retry and manual Try now without consuming auto-retry slots", () => {
    let state = createCapacityRetryState([10, 15, 25])
    state = tickCapacityRetryState(state).nextState // 9s
    state = toggleCapacityRetryPaused(state)
    expect(state.paused).toBe(true)

    // Ticking while paused does not decrement
    const pausedTick = tickCapacityRetryState(state)
    expect(pausedTick.shouldRetryNow).toBe(false)
    expect(pausedTick.nextState.secondsRemaining).toBe(9)

    // Manual Try now while paused sets retrying=true
    state = startManualCapacityRetry(state)
    expect(state.retrying).toBe(true)

    // Manual retry failing does NOT increment autoRetriesUsed and resets current step's countdown
    state = recordCapacityRetryFailed(state, "manual", [10, 15, 25])
    expect(state.autoRetriesUsed).toBe(0)
    expect(state.secondsRemaining).toBe(10)
    expect(state.paused).toBe(true)
    expect(state.retrying).toBe(false)

    // Resuming restores active countdown
    state = toggleCapacityRetryPaused(state)
    expect(state.paused).toBe(false)
    const resumedTick = tickCapacityRetryState(state)
    expect(resumedTick.nextState.secondsRemaining).toBe(9)
  })

  it("does not allow pausing once auto-retries are exhausted", () => {
    const exhausted = {
      autoRetriesUsed: 3,
      maxAutoRetries: 3,
      secondsRemaining: null,
      paused: false,
      retrying: false,
    }
    expect(toggleCapacityRetryPaused(exhausted).paused).toBe(false)
  })
})
