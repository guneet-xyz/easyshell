import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { loadWithRetry } from "@/lib/client/load-with-retry"

const offline = () => new TypeError("Failed to fetch")
const serverError = () =>
  Object.assign(new Error("Submission not found"), { digest: "123" })

describe("loadWithRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("carries on after dropped connections, waiting longer each time", async () => {
    const calls: number[] = []
    const start = Date.now()
    const load = vi.fn(async () => {
      calls.push(Date.now() - start)
      if (calls.length <= 6) throw offline()
      return "result"
    })

    const loaded = loadWithRetry(load, () => false)
    await vi.advanceTimersByTimeAsync(60_000)

    await expect(loaded).resolves.toBe("result")
    expect(calls).toEqual([0, 1_000, 3_000, 7_000, 15_000, 25_000, 35_000])
  })

  it("gives up when the server keeps returning an error", async () => {
    const load = vi.fn().mockRejectedValue(serverError())

    const loaded = expect(loadWithRetry(load, () => false)).rejects.toThrow(
      "Submission not found",
    )
    await vi.advanceTimersByTimeAsync(120_000)

    await loaded
    expect(load).toHaveBeenCalledTimes(5)
  })

  it("gives up on an updated website once the old one has been gone for 15 seconds", async () => {
    const calls: number[] = []
    const start = Date.now()
    const onOutdated = vi.fn()
    const load = vi.fn(async () => {
      calls.push(Date.now() - start)
      throw new UnrecognizedActionError("old")
    })

    const loaded = expect(
      loadWithRetry(load, () => false, onOutdated),
    ).rejects.toThrow("old")
    await vi.advanceTimersByTimeAsync(60_000)

    await loaded
    expect(calls).toEqual(Array.from({ length: 16 }, (_, i) => i * 1_000))
    expect(onOutdated).toHaveBeenCalled()
  })

  it("counts again when the old website still answers, even with an error", async () => {
    let calls = 0
    const load = vi.fn(async () => {
      calls++
      throw calls === 11 ? serverError() : new UnrecognizedActionError("old")
    })

    const loaded = expect(loadWithRetry(load, () => false)).rejects.toThrow(
      "old",
    )
    await vi.advanceTimersByTimeAsync(60_000)

    await loaded
    expect(calls).toBe(11 + 16)
  })

  it("stops waiting for an update once the page has moved on", async () => {
    let cancelled = false
    const load = vi.fn().mockRejectedValue(new UnrecognizedActionError("old"))

    const loaded = expect(loadWithRetry(load, () => cancelled)).rejects.toThrow(
      "old",
    )
    await vi.advanceTimersByTimeAsync(4_500)
    cancelled = true
    await vi.advanceTimersByTimeAsync(60_000)

    await loaded
    expect(load).toHaveBeenCalledTimes(5)
  })

  it("sends nothing more once the page has moved on", async () => {
    let cancelled = false
    const load = vi.fn().mockRejectedValue(offline())

    const loaded = expect(loadWithRetry(load, () => cancelled)).rejects.toThrow(
      "Failed to fetch",
    )
    await vi.advanceTimersByTimeAsync(500)
    cancelled = true
    await vi.advanceTimersByTimeAsync(60_000)

    await loaded
    expect(load).toHaveBeenCalledTimes(1)
  })
})
