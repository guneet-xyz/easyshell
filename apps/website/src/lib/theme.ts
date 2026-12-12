import type { ITheme } from "@xterm/xterm"

export const APP_THEMES = ["light", "dark", "gruvbox"] as const

export type AppTheme = (typeof APP_THEMES)[number]

export const DEFAULT_THEME: AppTheme = "dark"

export interface ThemePreviewColors {
  readonly surface: string
  readonly panel: string
  readonly border: string
  readonly text: string
  readonly muted: string
  readonly accent: string
}

export interface ThemeOption {
  readonly id: AppTheme
  readonly label: string
  readonly description: string
  readonly isDark: boolean
  readonly swatches: readonly [string, string, string]
  readonly preview: ThemePreviewColors
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    id: "light",
    label: "Light",
    description: "Clean bright workspace",
    isDark: false,
    swatches: ["#ffffff", "#e5e5e5", "#10b981"],
    preview: {
      surface: "#ffffff",
      panel: "#f5f5f5",
      border: "#d4d4d4",
      text: "#171717",
      muted: "#737373",
      accent: "#059669",
    },
  },
  {
    id: "dark",
    label: "Dark",
    description: "High-contrast dark mode",
    isDark: true,
    swatches: ["#0a0a0a", "#262626", "#22c55e"],
    preview: {
      surface: "#171717",
      panel: "#0a0a0a",
      border: "#262626",
      text: "#f5f5f5",
      muted: "#a3a3a3",
      accent: "#22c55e",
    },
  },
  {
    id: "gruvbox",
    label: "Gruvbox",
    description: "Warm retro Gruvbox Dark",
    isDark: true,
    swatches: ["#282828", "#ebdbb2", "#fabd2f"],
    preview: {
      surface: "#282828",
      panel: "#1d2021",
      border: "#504945",
      text: "#ebdbb2",
      muted: "#a89984",
      accent: "#b8bb26",
    },
  },
] as const

export const ANSI_COLOR_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const

export type AnsiColorKey = (typeof ANSI_COLOR_KEYS)[number]

export type CompletePtyTerminalTheme = ITheme &
  Required<
    Pick<
      ITheme,
      | "background"
      | "foreground"
      | "cursor"
      | "cursorAccent"
      | "selectionBackground"
      | "selectionForeground"
      | "selectionInactiveBackground"
      | AnsiColorKey
    >
  >

/**
 * Standard high-contrast terminal palette used for Light and Dark themes.
 * Explicitly specifies all 16 ANSI colors so switching away from Gruvbox
 * deterministically restores every xterm.js color slot.
 */
export const STANDARD_PTY_TERMINAL_THEME: Readonly<CompletePtyTerminalTheme> = {
  background: "#000000",
  foreground: "#f5f5f5",
  cursor: "#22c55e",
  cursorAccent: "#000000",
  selectionBackground: "#264f78",
  selectionForeground: "#ffffff",
  selectionInactiveBackground: "#1e3a5f",
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#ffffff",
}

/**
 * Authentic 16-color ANSI Gruvbox Dark palette (bg0_h canvas + fg1 text).
 */
export const GRUVBOX_PTY_TERMINAL_THEME: Readonly<CompletePtyTerminalTheme> = {
  background: "#1d2021",
  foreground: "#ebdbb2",
  cursor: "#fabd2f",
  cursorAccent: "#1d2021",
  selectionBackground: "#504945",
  selectionForeground: "#fbf1c7",
  selectionInactiveBackground: "#3c3836",
  black: "#282828",
  red: "#cc241d",
  green: "#98971a",
  yellow: "#d79921",
  blue: "#458588",
  magenta: "#b16286",
  cyan: "#689d6a",
  white: "#a89984",
  brightBlack: "#928374",
  brightRed: "#fb4934",
  brightGreen: "#b8bb26",
  brightYellow: "#fabd2f",
  brightBlue: "#83a598",
  brightMagenta: "#d3869b",
  brightCyan: "#8ec07c",
  brightWhite: "#ebdbb2",
}

export const PTY_TERMINAL_THEMES: Readonly<
  Record<AppTheme, Readonly<CompletePtyTerminalTheme>>
> = {
  light: STANDARD_PTY_TERMINAL_THEME,
  dark: STANDARD_PTY_TERMINAL_THEME,
  gruvbox: GRUVBOX_PTY_TERMINAL_THEME,
}

export function isAppTheme(value: unknown): value is AppTheme {
  return (
    typeof value === "string" &&
    (APP_THEMES as ReadonlyArray<string>).includes(value)
  )
}

/**
 * Resolves raw `next-themes` (`theme`, `resolvedTheme`) values into a concrete
 * `AppTheme`, gracefully handling `"system"`, missing, or unknown values.
 */
export function resolveAppTheme(
  theme?: string | null,
  resolvedTheme?: string | null,
): AppTheme {
  if (isAppTheme(theme)) {
    return theme
  }
  if (
    (theme === undefined || theme === null || theme === "system") &&
    isAppTheme(resolvedTheme)
  ) {
    return resolvedTheme
  }
  return DEFAULT_THEME
}

export function getThemeOption(
  theme?: string | null,
  resolvedTheme?: string | null,
): ThemeOption {
  const resolved = resolveAppTheme(theme, resolvedTheme)
  return (
    THEME_OPTIONS.find((option) => option.id === resolved) ?? THEME_OPTIONS[1]!
  )
}

export function getNextTheme(
  theme?: string | null,
  resolvedTheme?: string | null,
): AppTheme {
  const current = resolveAppTheme(theme, resolvedTheme)
  const index = APP_THEMES.indexOf(current)
  return APP_THEMES[(index + 1) % APP_THEMES.length] ?? DEFAULT_THEME
}

/**
 * Maps an `AppTheme` onto Sonner's supported `"light" | "dark"` theme prop so
 * Gruvbox toasts inherit dark-mode semantics alongside CSS theme variables.
 */
export function resolveSonnerTheme(
  theme?: string | null,
  resolvedTheme?: string | null,
): "light" | "dark" {
  return resolveAppTheme(theme, resolvedTheme) === "light" ? "light" : "dark"
}

/**
 * Returns a fresh xterm.js `ITheme` object for the active app theme.
 * Returning a shallow copy ensures xterm.js internals cannot mutate shared constants.
 */
export function resolvePtyTerminalTheme(
  theme?: string | null,
  resolvedTheme?: string | null,
): CompletePtyTerminalTheme {
  const resolved = resolveAppTheme(theme, resolvedTheme)
  return { ...PTY_TERMINAL_THEMES[resolved] }
}
