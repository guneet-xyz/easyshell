import { beforeEach, describe, expect, it, vi } from "vitest"

const { envState } = vi.hoisted(() => ({
  envState: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

const {
  ANSI_COLOR_KEYS,
  APP_THEMES,
  DEFAULT_THEME,
  getNextTheme,
  getThemeOption,
  GRUVBOX_PTY_TERMINAL_THEME,
  isAppTheme,
  LIGHT_PTY_TERMINAL_THEME,
  PTY_TERMINAL_THEMES,
  resolveAppTheme,
  resolvePtyTerminalTheme,
  resolveSonnerTheme,
  STANDARD_PTY_TERMINAL_THEME,
  THEME_OPTIONS,
} = await import("@/lib/theme")

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i

function relativeLuminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = Math.max(relativeLuminance(hexA), relativeLuminance(hexB))
  const l2 = Math.min(relativeLuminance(hexA), relativeLuminance(hexB))
  return (l1 + 0.05) / (l2 + 0.05)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("theme registry and options", () => {
  it("registers light, dark, and gruvbox with complete metadata and valid hex swatches", () => {
    expect(APP_THEMES).toEqual(["light", "dark", "gruvbox"])
    expect(DEFAULT_THEME).toBe("dark")
    expect(THEME_OPTIONS.map((opt) => opt.id)).toEqual([...APP_THEMES])

    for (const option of THEME_OPTIONS) {
      expect(option.label.length).toBeGreaterThan(0)
      expect(option.description.length).toBeGreaterThan(0)
      expect(option.swatches).toHaveLength(3)
      for (const swatch of option.swatches) {
        expect(swatch).toMatch(HEX_COLOR_RE)
      }
      for (const color of Object.values(option.preview)) {
        expect(color).toMatch(HEX_COLOR_RE)
      }
    }

    expect(getThemeOption("light").isDark).toBe(false)
    expect(getThemeOption("dark").isDark).toBe(true)
    expect(getThemeOption("gruvbox").isDark).toBe(true)
  })

  it("validates AppTheme values strictly and rejects unsupported values", () => {
    expect(isAppTheme("light")).toBe(true)
    expect(isAppTheme("dark")).toBe(true)
    expect(isAppTheme("gruvbox")).toBe(true)

    expect(isAppTheme("system")).toBe(false)
    expect(isAppTheme("gruvbox-light")).toBe(false)
    expect(isAppTheme("")).toBe(false)
    expect(isAppTheme(null)).toBe(false)
    expect(isAppTheme(undefined)).toBe(false)
    expect(isAppTheme(42)).toBe(false)
    expect(isAppTheme({})).toBe(false)
  })
})

describe("resolveAppTheme", () => {
  it("returns explicit valid themes directly", () => {
    expect(resolveAppTheme("light")).toBe("light")
    expect(resolveAppTheme("dark")).toBe("dark")
    expect(resolveAppTheme("gruvbox")).toBe("gruvbox")
    expect(resolveAppTheme("gruvbox", "light")).toBe("gruvbox")
  })

  it("resolves system or missing theme via resolvedTheme when available", () => {
    expect(resolveAppTheme("system", "light")).toBe("light")
    expect(resolveAppTheme("system", "dark")).toBe("dark")
    expect(resolveAppTheme("system", "gruvbox")).toBe("gruvbox")
    expect(resolveAppTheme(undefined, "light")).toBe("light")
    expect(resolveAppTheme(null, "gruvbox")).toBe("gruvbox")
  })

  it("falls back to DEFAULT_THEME for invalid, unknown, or unresolved values", () => {
    expect(resolveAppTheme("system", undefined)).toBe(DEFAULT_THEME)
    expect(resolveAppTheme("system", "invalid")).toBe(DEFAULT_THEME)
    expect(resolveAppTheme("solarized")).toBe(DEFAULT_THEME)
    expect(resolveAppTheme("solarized", "light")).toBe(DEFAULT_THEME)
    expect(resolveAppTheme("", "")).toBe(DEFAULT_THEME)
    expect(resolveAppTheme(undefined, undefined)).toBe(DEFAULT_THEME)
  })
})

describe("theme helpers", () => {
  it("cycles through themes in order and falls back safely on invalid input", () => {
    expect(getNextTheme("light")).toBe("dark")
    expect(getNextTheme("dark")).toBe("gruvbox")
    expect(getNextTheme("gruvbox")).toBe("light")
    expect(getNextTheme("system", "light")).toBe("dark")
    expect(getNextTheme("unknown")).toBe("gruvbox")
  })

  it("returns matching theme options and falls back to Dark for unknown values", () => {
    expect(getThemeOption("gruvbox").label).toBe("Gruvbox")
    expect(getThemeOption("light").label).toBe("Light")
    expect(getThemeOption("system", "light").id).toBe("light")
    expect(getThemeOption("not-a-theme").id).toBe(DEFAULT_THEME)
  })

  it("maps app themes onto Sonner light/dark theme prop", () => {
    expect(resolveSonnerTheme("light")).toBe("light")
    expect(resolveSonnerTheme("dark")).toBe("dark")
    expect(resolveSonnerTheme("gruvbox")).toBe("dark")
    expect(resolveSonnerTheme("system", "light")).toBe("light")
    expect(resolveSonnerTheme("system", "gruvbox")).toBe("dark")
    expect(resolveSonnerTheme("unknown")).toBe("dark")
  })
})

describe("resolvePtyTerminalTheme", () => {
  it("defines a complete 16-color ANSI palette and surface tokens for every registered theme", () => {
    expect(ANSI_COLOR_KEYS).toHaveLength(16)

    for (const themeId of APP_THEMES) {
      const palette = PTY_TERMINAL_THEMES[themeId]
      expect(palette.background).toMatch(HEX_COLOR_RE)
      expect(palette.foreground).toMatch(HEX_COLOR_RE)
      expect(palette.cursor).toMatch(HEX_COLOR_RE)
      expect(palette.cursorAccent).toMatch(HEX_COLOR_RE)
      expect(palette.selectionBackground).toMatch(HEX_COLOR_RE)
      expect(palette.selectionForeground).toMatch(HEX_COLOR_RE)
      expect(palette.selectionInactiveBackground).toMatch(HEX_COLOR_RE)

      for (const key of ANSI_COLOR_KEYS) {
        expect(palette[key]).toMatch(HEX_COLOR_RE)
      }
    }
  })

  it("returns authentic Gruvbox Dark 16-color ANSI palette when gruvbox is active", () => {
    const gruvbox = resolvePtyTerminalTheme("gruvbox")
    expect(gruvbox).toEqual(GRUVBOX_PTY_TERMINAL_THEME)
    expect(gruvbox.background).toBe("#1d2021")
    expect(gruvbox.foreground).toBe("#ebdbb2")
    expect(gruvbox.cursor).toBe("#fabd2f")
    expect(gruvbox.brightGreen).toBe("#b8bb26")
    expect(gruvbox.brightYellow).toBe("#fabd2f")
    expect(gruvbox.brightRed).toBe("#fb4934")
    expect(gruvbox.brightBlue).toBe("#83a598")
    expect(gruvbox.brightCyan).toBe("#8ec07c")
    expect(gruvbox.brightMagenta).toBe("#d3869b")
  })

  // Deliberate behavior upgrade (Issue #555): Light mode now uses its own
  // dedicated WCAG-tuned LIGHT_PTY_TERMINAL_THEME rather than sharing Dark's
  // black STANDARD_PTY_TERMINAL_THEME canvas.
  it("returns dedicated Light 16-color ANSI palette with WCAG AA >= 4.5:1 contrast when light is active", () => {
    const light = resolvePtyTerminalTheme("light")
    expect(light).toEqual(LIGHT_PTY_TERMINAL_THEME)
    expect(light.background).toBe("#fafafa")
    expect(light.background).not.toBe(STANDARD_PTY_TERMINAL_THEME.background)
    expect(light.background).not.toBe(GRUVBOX_PTY_TERMINAL_THEME.background)
    expect(relativeLuminance(light.background)).toBeGreaterThan(0.9)
    expect(relativeLuminance(light.foreground)).toBeLessThan(0.05)

    // Verify WCAG AA (>= 4.5:1) for foreground, cursor, selection, and all 16 ANSI slots
    expect(
      contrastRatio(light.foreground, light.background),
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(light.cursor, light.background),
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(light.selectionForeground, light.selectionBackground),
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(
        light.selectionForeground,
        light.selectionInactiveBackground,
      ),
    ).toBeGreaterThanOrEqual(4.5)

    for (const key of ANSI_COLOR_KEYS) {
      expect(
        contrastRatio(light[key], light.background),
        `LIGHT_PTY_TERMINAL_THEME.${key} (${light[key]}) on ${light.background}`,
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("resolves light, dark, gruvbox, and fallback themes to their expected terminal palettes", () => {
    expect(resolvePtyTerminalTheme("light")).toEqual(LIGHT_PTY_TERMINAL_THEME)
    expect(resolvePtyTerminalTheme("system", "light")).toEqual(
      LIGHT_PTY_TERMINAL_THEME,
    )
    expect(resolvePtyTerminalTheme("dark")).toEqual(STANDARD_PTY_TERMINAL_THEME)
    expect(resolvePtyTerminalTheme("system", "gruvbox")).toEqual(
      GRUVBOX_PTY_TERMINAL_THEME,
    )
    expect(resolvePtyTerminalTheme("system", "dark")).toEqual(
      STANDARD_PTY_TERMINAL_THEME,
    )
    expect(resolvePtyTerminalTheme("unknown-theme")).toEqual(
      STANDARD_PTY_TERMINAL_THEME,
    )
    expect(resolvePtyTerminalTheme(undefined, undefined)).toEqual(
      STANDARD_PTY_TERMINAL_THEME,
    )
  })

  it("returns a fresh copy so callers cannot mutate shared palette constants", () => {
    const first = resolvePtyTerminalTheme("gruvbox")
    first.background = "#123456"
    first.brightGreen = "#abcdef"

    const second = resolvePtyTerminalTheme("gruvbox")
    expect(second.background).toBe("#1d2021")
    expect(second.brightGreen).toBe("#b8bb26")

    const firstLight = resolvePtyTerminalTheme("light")
    firstLight.background = "#000000"
    expect(resolvePtyTerminalTheme("light").background).toBe("#fafafa")
  })
})
