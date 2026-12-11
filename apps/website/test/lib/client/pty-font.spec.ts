import { describe, expect, it, vi } from "vitest"

import {
  clampPtyFontSize,
  DEFAULT_PTY_FONT_SIZE,
  FALLBACK_PTY_FONT_FAMILY,
  MAX_PTY_FONT_SIZE,
  MIN_PTY_FONT_SIZE,
  parsePtyFontSize,
  PTY_FONT_SIZE_CHANGE_EVENT,
  PTY_FONT_SIZE_STORAGE_KEY,
  readStoredPtyFontSize,
  resetStoredPtyFontSize,
  resolvePtyFontFamily,
  sanitizePtyFontFamily,
  subscribePtyFontSize,
  waitForFontsReady,
  writeStoredPtyFontSize,
} from "@/lib/client/pty-font"

class MemoryStorage implements Pick<Storage, "getItem" | "setItem"> {
  private readonly store = new Map<string, string>()

  getItem(key: string): string | null {
    return this.store.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
}

class FakeEventTarget implements Pick<
  Window,
  "addEventListener" | "removeEventListener" | "dispatchEvent"
> {
  private readonly listeners = new Map<string, Set<EventListener>>()

  addEventListener(type: string, listener: EventListener): void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener)
  }

  dispatchEvent(event: Event): boolean {
    const set = this.listeners.get(event.type)
    if (!set) return true
    for (const listener of set) {
      listener(event)
    }
    return true
  }
}

describe("PTY font size clamping and storage", () => {
  it("clamps sizes to the 11-22px range and falls back to 14px for non-finite values", () => {
    expect(MIN_PTY_FONT_SIZE).toBe(11)
    expect(MAX_PTY_FONT_SIZE).toBe(22)
    expect(DEFAULT_PTY_FONT_SIZE).toBe(14)

    expect(clampPtyFontSize(5)).toBe(11)
    expect(clampPtyFontSize(11)).toBe(11)
    expect(clampPtyFontSize(16)).toBe(16)
    expect(clampPtyFontSize(16.6)).toBe(17)
    expect(clampPtyFontSize(22)).toBe(22)
    expect(clampPtyFontSize(40)).toBe(22)
    expect(clampPtyFontSize(Number.NaN)).toBe(14)
    expect(clampPtyFontSize(Number.POSITIVE_INFINITY)).toBe(14)
  })

  it("parses and clamps raw font size strings safely", () => {
    expect(parsePtyFontSize(null)).toBe(14)
    expect(parsePtyFontSize("")).toBe(14)
    expect(parsePtyFontSize("abc")).toBe(14)
    expect(parsePtyFontSize("8")).toBe(11)
    expect(parsePtyFontSize("18")).toBe(18)
    expect(parsePtyFontSize("99")).toBe(22)
  })

  it("reads, writes, and resets persisted font size cleanly", () => {
    const storage = new MemoryStorage()
    const events = new FakeEventTarget()

    expect(readStoredPtyFontSize(storage)).toBe(14)

    const written = writeStoredPtyFontSize(19, storage, events)
    expect(written).toBe(19)
    expect(storage.getItem(PTY_FONT_SIZE_STORAGE_KEY)).toBe("19")
    expect(readStoredPtyFontSize(storage)).toBe(19)

    // Clamps out-of-range values before persisting
    expect(writeStoredPtyFontSize(50, storage, events)).toBe(22)
    expect(storage.getItem(PTY_FONT_SIZE_STORAGE_KEY)).toBe("22")

    // One-click reset returns to default 14px
    const reset = resetStoredPtyFontSize(storage, events)
    expect(reset).toBe(14)
    expect(storage.getItem(PTY_FONT_SIZE_STORAGE_KEY)).toBe("14")
    expect(readStoredPtyFontSize(storage)).toBe(14)
  })

  it("handles missing or throwing storage without errors", () => {
    expect(readStoredPtyFontSize(null)).toBe(14)

    const throwingStorage: Pick<Storage, "getItem" | "setItem"> = {
      getItem() {
        throw new Error("blocked")
      },
      setItem() {
        throw new Error("blocked")
      },
    }

    expect(readStoredPtyFontSize(throwingStorage)).toBe(14)
    expect(writeStoredPtyFontSize(17, throwingStorage, null)).toBe(17)
  })

  it("syncs font size across same-window custom events and cross-tab storage events", () => {
    const storage = new MemoryStorage()
    const events = new FakeEventTarget()
    const received: number[] = []

    const unsubscribe = subscribePtyFontSize(
      (size) => received.push(size),
      events,
    )

    // Same-window write dispatches custom event
    writeStoredPtyFontSize(18, storage, events)
    expect(received).toEqual([18])

    // Same-window reset dispatches default 14px
    resetStoredPtyFontSize(storage, events)
    expect(received).toEqual([18, 14])

    // Cross-tab storage event updates mounted terminals
    const storageEvent = Object.assign(new Event("storage"), {
      key: PTY_FONT_SIZE_STORAGE_KEY,
      newValue: "20",
    })
    events.dispatchEvent(storageEvent)
    expect(received).toEqual([18, 14, 20])

    // Clearing localStorage in another tab resets to default 14px
    const clearedEvent = Object.assign(new Event("storage"), {
      key: PTY_FONT_SIZE_STORAGE_KEY,
      newValue: null,
    })
    events.dispatchEvent(clearedEvent)
    expect(received).toEqual([18, 14, 20, 14])

    // Unrelated storage key is ignored
    const otherKeyEvent = Object.assign(new Event("storage"), {
      key: "some-other-key",
      newValue: "21",
    })
    events.dispatchEvent(otherKeyEvent)
    expect(received).toEqual([18, 14, 20, 14])

    // Unsubscribe stops receiving updates
    unsubscribe()
    writeStoredPtyFontSize(16, storage, events)
    expect(received).toEqual([18, 14, 20, 14])
    expect(PTY_FONT_SIZE_CHANGE_EVENT).toBe("easyshell:pty-font-size-change")
  })
})

describe("PTY concrete computed fontFamily resolution", () => {
  it("never returns unresolved CSS var(--...) tokens", () => {
    expect(sanitizePtyFontFamily("var(--font-geist-mono)")).toBe(
      FALLBACK_PTY_FONT_FAMILY,
    )
    expect(
      sanitizePtyFontFamily("var(--font-geist-mono), var(--other-mono)"),
    ).toBe(FALLBACK_PTY_FONT_FAMILY)
    expect(sanitizePtyFontFamily("")).toBe(FALLBACK_PTY_FONT_FAMILY)
    expect(sanitizePtyFontFamily(null)).toBe(FALLBACK_PTY_FONT_FAMILY)

    const mixed = sanitizePtyFontFamily(
      'var(--font-geist-mono), "__GeistMono_abc123", monospace',
    )
    expect(mixed).not.toMatch(/var\s*\(/i)
    expect(mixed).toContain('"__GeistMono_abc123"')
    expect(mixed).toContain("monospace")
  })

  it("resolves computed --font-geist-mono from the root element and appends monospace fallbacks", () => {
    const fakeRoot = {} as Element
    const resolved = resolvePtyFontFamily({
      rootElement: fakeRoot,
      getComputedStyleFn: () => ({
        getPropertyValue: (prop: string) =>
          prop === "--font-geist-mono"
            ? '"__GeistMono_a1b2c3", "__GeistMono_Fallback_a1b2c3"'
            : "",
      }),
    })

    expect(resolved).not.toMatch(/var\s*\(/i)
    expect(
      resolved.startsWith(
        '"__GeistMono_a1b2c3", "__GeistMono_Fallback_a1b2c3"',
      ),
    ).toBe(true)
    expect(resolved).toContain("ui-monospace")
    expect(resolved).toContain("monospace")
  })

  it("falls back to concrete stack when computed style returns raw var(--...) or empty", () => {
    const fakeRoot = {} as Element

    const fromRawVar = resolvePtyFontFamily({
      rootElement: fakeRoot,
      getComputedStyleFn: () => ({
        getPropertyValue: () => "var(--font-geist-mono)",
      }),
    })
    expect(fromRawVar).toBe(FALLBACK_PTY_FONT_FAMILY)
    expect(fromRawVar).not.toMatch(/var\s*\(/i)

    const fromEmpty = resolvePtyFontFamily({
      rootElement: fakeRoot,
      getComputedStyleFn: () => ({
        getPropertyValue: () => "   ",
      }),
    })
    expect(fromEmpty).toBe(FALLBACK_PTY_FONT_FAMILY)
  })

  it("awaits document.fonts.ready safely and resolves even when unavailable", async () => {
    await expect(waitForFontsReady(null)).resolves.toBeUndefined()

    const readySpy = vi.fn()
    const fakeDoc = {
      fonts: {
        ready: Promise.resolve().then(() => {
          readySpy()
        }),
      },
    } as unknown as Pick<Document, "fonts">

    await waitForFontsReady(fakeDoc)
    expect(readySpy).toHaveBeenCalledTimes(1)
  })
})
