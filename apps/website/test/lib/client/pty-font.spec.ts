import { beforeEach, describe, expect, it, vi } from "vitest"

const { envState } = vi.hoisted(() => ({
  envState: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

const {
  clampPtyFontSize,
  DEFAULT_PTY_FONT_FAMILY,
  DEFAULT_PTY_FONT_SIZE,
  extractPrimaryPtyFontToken,
  FALLBACK_PTY_FONT_FAMILY,
  getFallbackPtyFontFamily,
  getPtyFontOption,
  isPtyFontFamilyId,
  MAX_PTY_FONT_SIZE,
  MIN_PTY_FONT_SIZE,
  parsePtyFontFamily,
  parsePtyFontSize,
  PTY_FONT_FAMILY_CHANGE_EVENT,
  PTY_FONT_FAMILY_IDS,
  PTY_FONT_FAMILY_STORAGE_KEY,
  PTY_FONT_OPTIONS,
  PTY_FONT_SIZE_CHANGE_EVENT,
  PTY_FONT_SIZE_STORAGE_KEY,
  readStoredPtyFontFamily,
  readStoredPtyFontSize,
  resetStoredPtyFontFamily,
  resetStoredPtyFontSize,
  resolvePtyFontFamily,
  sanitizePtyFontFamily,
  subscribePtyFontFamily,
  subscribePtyFontSize,
  SYSTEM_PTY_FONT_FAMILY,
  waitForFontsReady,
  waitForPtyFontLoaded,
  writeStoredPtyFontFamily,
  writeStoredPtyFontSize,
} = await import("@/lib/client/pty-font")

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

beforeEach(() => {
  vi.clearAllMocks()
})

describe("PTY curated font family registry", () => {
  it("registers all 6 curated monospace fonts with complete metadata", () => {
    expect(PTY_FONT_FAMILY_IDS).toEqual([
      "geist-mono",
      "jetbrains-mono",
      "fira-code",
      "ibm-plex-mono",
      "source-code-pro",
      "system-mono",
    ])
    expect(DEFAULT_PTY_FONT_FAMILY).toBe("geist-mono")
    expect(PTY_FONT_OPTIONS.map((opt) => opt.id)).toEqual([
      ...PTY_FONT_FAMILY_IDS,
    ])

    for (const option of PTY_FONT_OPTIONS) {
      expect(option.label.length).toBeGreaterThan(0)
      expect(option.shortLabel.length).toBeGreaterThan(0)
      expect(option.description.length).toBeGreaterThan(0)
      expect(option.previewFontFamily).toContain("monospace")

      if (option.id === "system-mono") {
        expect(option.isWebFont).toBe(false)
        expect(option.cssVariable).toBeNull()
        expect(option.fallbackName).toBeNull()
        expect(option.previewFontFamily).toBe(SYSTEM_PTY_FONT_FAMILY)
      } else {
        expect(option.isWebFont).toBe(true)
        expect(option.cssVariable).toMatch(/^--font-/)
        expect(option.fallbackName).toBeTruthy()
        expect(option.previewFontFamily).toContain(`var(${option.cssVariable})`)
      }
    }
  })

  it("validates and parses font family IDs safely with fallback to default", () => {
    for (const id of PTY_FONT_FAMILY_IDS) {
      expect(isPtyFontFamilyId(id)).toBe(true)
      expect(parsePtyFontFamily(id)).toBe(id)
      expect(parsePtyFontFamily(`  ${id}  `)).toBe(id)
      expect(getPtyFontOption(id).id).toBe(id)
    }

    expect(isPtyFontFamilyId("")).toBe(false)
    expect(isPtyFontFamilyId("comic-sans")).toBe(false)
    expect(isPtyFontFamilyId("__proto__")).toBe(false)
    expect(isPtyFontFamilyId(null)).toBe(false)
    expect(isPtyFontFamilyId(undefined)).toBe(false)
    expect(isPtyFontFamilyId(123)).toBe(false)

    expect(parsePtyFontFamily(null)).toBe(DEFAULT_PTY_FONT_FAMILY)
    expect(parsePtyFontFamily(undefined)).toBe(DEFAULT_PTY_FONT_FAMILY)
    expect(parsePtyFontFamily("")).toBe(DEFAULT_PTY_FONT_FAMILY)
    expect(parsePtyFontFamily("   ")).toBe(DEFAULT_PTY_FONT_FAMILY)
    expect(parsePtyFontFamily("comic-sans")).toBe(DEFAULT_PTY_FONT_FAMILY)
    expect(parsePtyFontFamily('{"corrupted":true}')).toBe(
      DEFAULT_PTY_FONT_FAMILY,
    )
    expect(getPtyFontOption("unknown-font").id).toBe(DEFAULT_PTY_FONT_FAMILY)
  })
})

describe("PTY font family persistence and cross-tab sync", () => {
  it("reads, writes, and resets persisted font family under easyshell:pty-font-family", () => {
    expect(PTY_FONT_FAMILY_STORAGE_KEY).toBe("easyshell:pty-font-family")
    expect(PTY_FONT_FAMILY_CHANGE_EVENT).toBe(
      "easyshell:pty-font-family-change",
    )

    const storage = new MemoryStorage()
    const events = new FakeEventTarget()

    expect(readStoredPtyFontFamily(storage)).toBe("geist-mono")

    for (const id of PTY_FONT_FAMILY_IDS) {
      const written = writeStoredPtyFontFamily(id, storage, events)
      expect(written).toBe(id)
      expect(storage.getItem(PTY_FONT_FAMILY_STORAGE_KEY)).toBe(id)
      expect(readStoredPtyFontFamily(storage)).toBe(id)
    }

    // Invalid/corrupted values are normalized to default on read and write
    storage.setItem(PTY_FONT_FAMILY_STORAGE_KEY, "corrupted-value")
    expect(readStoredPtyFontFamily(storage)).toBe("geist-mono")

    expect(writeStoredPtyFontFamily("not-a-font", storage, events)).toBe(
      "geist-mono",
    )
    expect(storage.getItem(PTY_FONT_FAMILY_STORAGE_KEY)).toBe("geist-mono")

    writeStoredPtyFontFamily("fira-code", storage, events)
    expect(resetStoredPtyFontFamily(storage, events)).toBe("geist-mono")
    expect(storage.getItem(PTY_FONT_FAMILY_STORAGE_KEY)).toBe("geist-mono")
  })

  it("handles missing or throwing localStorage without throwing", () => {
    expect(readStoredPtyFontFamily(null)).toBe("geist-mono")

    const throwingStorage: Pick<Storage, "getItem" | "setItem"> = {
      getItem() {
        throw new Error("SecurityError: storage blocked")
      },
      setItem() {
        throw new Error("QuotaExceededError: storage blocked")
      },
    }

    expect(readStoredPtyFontFamily(throwingStorage)).toBe("geist-mono")
    expect(
      writeStoredPtyFontFamily("jetbrains-mono", throwingStorage, null),
    ).toBe("jetbrains-mono")
  })

  it("syncs font family across same-window custom events and cross-tab storage events", () => {
    const storage = new MemoryStorage()
    const events = new FakeEventTarget()
    const received: string[] = []

    const unsubscribe = subscribePtyFontFamily(
      (fontId) => received.push(fontId),
      events,
    )

    // Same-window write dispatches custom event
    writeStoredPtyFontFamily("jetbrains-mono", storage, events)
    expect(received).toEqual(["jetbrains-mono"])

    // Same-window reset dispatches default
    resetStoredPtyFontFamily(storage, events)
    expect(received).toEqual(["jetbrains-mono", "geist-mono"])

    // Cross-tab storage event updates mounted terminals
    const storageEvent = Object.assign(new Event("storage"), {
      key: PTY_FONT_FAMILY_STORAGE_KEY,
      newValue: "ibm-plex-mono",
    })
    events.dispatchEvent(storageEvent)
    expect(received).toEqual(["jetbrains-mono", "geist-mono", "ibm-plex-mono"])

    // Corrupted cross-tab value falls back safely to default
    const corruptedEvent = Object.assign(new Event("storage"), {
      key: PTY_FONT_FAMILY_STORAGE_KEY,
      newValue: "invalid-font",
    })
    events.dispatchEvent(corruptedEvent)
    expect(received).toEqual([
      "jetbrains-mono",
      "geist-mono",
      "ibm-plex-mono",
      "geist-mono",
    ])

    // Removing the key in another tab resets to default
    const removedEvent = Object.assign(new Event("storage"), {
      key: PTY_FONT_FAMILY_STORAGE_KEY,
      newValue: null,
    })
    events.dispatchEvent(removedEvent)
    expect(received).toEqual([
      "jetbrains-mono",
      "geist-mono",
      "ibm-plex-mono",
      "geist-mono",
      "geist-mono",
    ])

    // localStorage.clear() in another tab (key === null) resets to default
    writeStoredPtyFontFamily("source-code-pro", storage, events)
    const clearedAllEvent = Object.assign(new Event("storage"), {
      key: null,
      newValue: null,
    })
    events.dispatchEvent(clearedAllEvent)
    expect(received.slice(-2)).toEqual(["source-code-pro", "geist-mono"])

    // Unrelated storage key and invalid custom event detail are ignored
    const countBefore = received.length
    events.dispatchEvent(
      Object.assign(new Event("storage"), {
        key: "unrelated-key",
        newValue: "fira-code",
      }),
    )
    events.dispatchEvent(
      new CustomEvent(PTY_FONT_FAMILY_CHANGE_EVENT, { detail: "bad-font" }),
    )
    expect(received).toHaveLength(countBefore)

    // Unsubscribe stops receiving updates
    unsubscribe()
    writeStoredPtyFontFamily("system-mono", storage, events)
    expect(received).toHaveLength(countBefore)
  })
})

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

  it("resolves computed CSS variables for every curated webfont and returns System Monospace directly", () => {
    const fakeRoot = {} as Element
    const computedMap: Record<string, string> = {
      "--font-geist-mono":
        '"__GeistMono_a1b2c3", "__GeistMono_Fallback_a1b2c3"',
      "--font-jetbrains-mono":
        '"__JetBrains_Mono_112233", "__JetBrains_Mono_Fallback_112233"',
      "--font-fira-code": '"__Fira_Code_445566", "__Fira_Code_Fallback_445566"',
      "--font-ibm-plex-mono":
        '"__IBM_Plex_Mono_778899", "__IBM_Plex_Mono_Fallback_778899"',
      "--font-source-code-pro":
        '"__Source_Code_Pro_aabbcc", "__Source_Code_Pro_Fallback_aabbcc"',
    }

    const getStyleSpy = vi.fn(() => ({
      getPropertyValue: (prop: string) => computedMap[prop] ?? "",
    }))

    // Default resolves Geist Mono
    const defaultResolved = resolvePtyFontFamily({
      rootElement: fakeRoot,
      getComputedStyleFn: getStyleSpy,
    })
    expect(defaultResolved).not.toMatch(/var\s*\(/i)
    expect(defaultResolved.startsWith(computedMap["--font-geist-mono"]!)).toBe(
      true,
    )
    expect(defaultResolved).toContain("ui-monospace")
    expect(defaultResolved).toContain("monospace")

    // Every webfont option resolves its corresponding CSS variable
    for (const option of PTY_FONT_OPTIONS) {
      if (!option.cssVariable) continue
      const resolved = resolvePtyFontFamily({
        fontId: option.id,
        rootElement: fakeRoot,
        getComputedStyleFn: getStyleSpy,
      })
      expect(resolved).not.toMatch(/var\s*\(/i)
      expect(resolved.startsWith(computedMap[option.cssVariable]!)).toBe(true)
      expect(resolved).toContain("monospace")
    }

    // System monospace returns pure native stack without touching getComputedStyle
    getStyleSpy.mockClear()
    const systemResolved = resolvePtyFontFamily({
      fontId: "system-mono",
      rootElement: fakeRoot,
      getComputedStyleFn: getStyleSpy,
    })
    expect(systemResolved).toBe(SYSTEM_PTY_FONT_FAMILY)
    expect(systemResolved).not.toMatch(/var\s*\(/i)
    expect(getStyleSpy).not.toHaveBeenCalled()
  })

  it("falls back to each font's concrete stack when computed style is empty, raw var(--...), or throws", () => {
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
      fontId: "jetbrains-mono",
      rootElement: fakeRoot,
      getComputedStyleFn: () => ({
        getPropertyValue: () => "   ",
      }),
    })
    expect(fromEmpty).toBe(getFallbackPtyFontFamily("jetbrains-mono"))
    expect(fromEmpty.startsWith('"JetBrains Mono"')).toBe(true)

    const fromThrowingStyle = resolvePtyFontFamily({
      fontId: "fira-code",
      rootElement: fakeRoot,
      getComputedStyleFn: () => {
        throw new Error("getComputedStyle failed")
      },
    })
    expect(fromThrowingStyle).toBe(getFallbackPtyFontFamily("fira-code"))
    expect(fromThrowingStyle.startsWith('"Fira Code"')).toBe(true)

    const fromUnknownFont = resolvePtyFontFamily({
      fontId: "unknown-font",
      rootElement: fakeRoot,
      getComputedStyleFn: () => ({
        getPropertyValue: () => "",
      }),
    })
    expect(fromUnknownFont).toBe(FALLBACK_PTY_FONT_FAMILY)
  })
})

describe("PTY webfont load waiting", () => {
  it("extracts primary webfont token and skips native system monospace stacks", () => {
    expect(
      extractPrimaryPtyFontToken(
        '"__JetBrains_Mono_1234", ui-monospace, monospace',
      ),
    ).toBe('"__JetBrains_Mono_1234"')
    expect(
      extractPrimaryPtyFontToken("JetBrains Mono, ui-monospace, monospace"),
    ).toBe('"JetBrains Mono"')
    expect(extractPrimaryPtyFontToken("__Fira_Code_999, monospace")).toBe(
      "__Fira_Code_999",
    )
    expect(extractPrimaryPtyFontToken(SYSTEM_PTY_FONT_FAMILY)).toBeNull()
    expect(extractPrimaryPtyFontToken("monospace")).toBeNull()
    expect(extractPrimaryPtyFontToken("")).toBeNull()
    expect(extractPrimaryPtyFontToken(null)).toBeNull()
  })

  it("loads normal (400) and bold (700) faces via document.fonts.load and awaits ready", async () => {
    const loadSpy = vi.fn().mockResolvedValue([])
    const readySpy = vi.fn()
    const fakeDoc = {
      fonts: {
        load: loadSpy,
        ready: Promise.resolve().then(() => {
          readySpy()
        }),
      },
    }

    await waitForPtyFontLoaded(
      '"__JetBrains_Mono_1234", ui-monospace, monospace',
      {
        fontSize: 16,
        doc: fakeDoc,
      },
    )

    expect(loadSpy).toHaveBeenCalledTimes(2)
    expect(loadSpy).toHaveBeenNthCalledWith(
      1,
      '400 16px "__JetBrains_Mono_1234"',
      "BESbswy0O1lI",
    )
    expect(loadSpy).toHaveBeenNthCalledWith(
      2,
      '700 16px "__JetBrains_Mono_1234"',
      "BESbswy0O1lI",
    )
    expect(readySpy).toHaveBeenCalledTimes(1)
  })

  it("skips document.fonts.load for System Monospace", async () => {
    const loadSpy = vi.fn().mockResolvedValue([])
    await waitForPtyFontLoaded(SYSTEM_PTY_FONT_FAMILY, {
      fontSize: 14,
      doc: { fonts: { load: loadSpy, ready: Promise.resolve() } },
    })
    expect(loadSpy).not.toHaveBeenCalled()
  })

  it("handles missing document.fonts API, rejected loads, synchronous throws, and timeouts safely", async () => {
    await expect(
      waitForPtyFontLoaded('"__Fira_Code_1", monospace', { doc: null }),
    ).resolves.toBeUndefined()
    await expect(
      waitForPtyFontLoaded('"__Fira_Code_1", monospace', { doc: {} }),
    ).resolves.toBeUndefined()
    await expect(
      waitForPtyFontLoaded('"__Fira_Code_1", monospace', {
        doc: { fonts: {} },
      }),
    ).resolves.toBeUndefined()

    // Rejected load promise
    const rejectingLoad = vi
      .fn()
      .mockRejectedValue(new Error("network font load failed"))
    await expect(
      waitForPtyFontLoaded('"__Fira_Code_1", monospace', {
        doc: {
          fonts: {
            load: rejectingLoad,
            ready: Promise.reject(new Error("fonts.ready rejected")),
          },
        },
      }),
    ).resolves.toBeUndefined()
    expect(rejectingLoad).toHaveBeenCalledTimes(2)

    // Synchronous throw from fonts.load
    const throwingLoad = vi.fn(() => {
      throw new Error("SyntaxError: invalid font descriptor")
    })
    await expect(
      waitForPtyFontLoaded('"__Fira_Code_1", monospace', {
        doc: { fonts: { load: throwingLoad } },
      }),
    ).resolves.toBeUndefined()
    expect(throwingLoad).toHaveBeenCalledTimes(2)

    // Hung fonts.load resolves safely once timeout elapses
    const neverResolving = new Promise<void>(() => {})
    const start = Date.now()
    await expect(
      waitForPtyFontLoaded('"__IBM_Plex_Mono_1", monospace', {
        doc: { fonts: { load: () => neverResolving } },
        timeoutMs: 25,
      }),
    ).resolves.toBeUndefined()
    expect(Date.now() - start).toBeLessThan(1000)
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
    }

    await waitForFontsReady(fakeDoc)
    expect(readySpy).toHaveBeenCalledTimes(1)
  })
})
