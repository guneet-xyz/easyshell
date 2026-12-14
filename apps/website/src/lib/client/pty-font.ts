export const PTY_FONT_SIZE_STORAGE_KEY = "easyshell:pty-font-size"
export const PTY_FONT_SIZE_CHANGE_EVENT = "easyshell:pty-font-size-change"
export const DEFAULT_PTY_FONT_SIZE = 14
export const MIN_PTY_FONT_SIZE = 11
export const MAX_PTY_FONT_SIZE = 22

export const PTY_FONT_FAMILY_STORAGE_KEY = "easyshell:pty-font-family"
export const PTY_FONT_FAMILY_CHANGE_EVENT = "easyshell:pty-font-family-change"

export const PTY_FONT_FAMILY_IDS = [
  "geist-mono",
  "jetbrains-mono",
  "fira-code",
  "ibm-plex-mono",
  "source-code-pro",
  "system-mono",
] as const

export type PtyFontFamilyId = (typeof PTY_FONT_FAMILY_IDS)[number]

export const DEFAULT_PTY_FONT_FAMILY: PtyFontFamilyId = "geist-mono"

const MONOSPACE_FALLBACK_LIST = [
  "ui-monospace",
  "SFMono-Regular",
  "Menlo",
  "Monaco",
  "Consolas",
  '"Liberation Mono"',
  "monospace",
] as const

const SYSTEM_MONOSPACE_TOKEN_KEYS = new Set(
  MONOSPACE_FALLBACK_LIST.map((token) =>
    token
      .trim()
      .replace(/^['"]|['"]$/g, "")
      .toLowerCase(),
  ),
)

export const SYSTEM_PTY_FONT_FAMILY = MONOSPACE_FALLBACK_LIST.join(", ")

export const FALLBACK_PTY_FONT_FAMILY = [
  '"Geist Mono"',
  ...MONOSPACE_FALLBACK_LIST,
].join(", ")

export interface PtyFontOption {
  readonly id: PtyFontFamilyId
  readonly label: string
  readonly shortLabel: string
  readonly description: string
  readonly cssVariable: string | null
  readonly fallbackName: string | null
  readonly previewFontFamily: string
  readonly isWebFont: boolean
}

export const PTY_FONT_OPTIONS: readonly PtyFontOption[] = [
  {
    id: "geist-mono",
    label: "Geist Mono",
    shortLabel: "Geist Mono",
    description: "Crisp modern geometric monospace (default)",
    cssVariable: "--font-geist-mono",
    fallbackName: '"Geist Mono"',
    previewFontFamily: `var(--font-geist-mono), "Geist Mono", ${SYSTEM_PTY_FONT_FAMILY}`,
    isWebFont: true,
  },
  {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    shortLabel: "JetBrains",
    description: "Tall x-height tuned for long terminal sessions",
    cssVariable: "--font-jetbrains-mono",
    fallbackName: '"JetBrains Mono"',
    previewFontFamily: `var(--font-jetbrains-mono), "JetBrains Mono", ${SYSTEM_PTY_FONT_FAMILY}`,
    isWebFont: true,
  },
  {
    id: "fira-code",
    label: "Fira Code",
    shortLabel: "Fira Code",
    description: "Clean developer monospace with distinct glyphs",
    cssVariable: "--font-fira-code",
    fallbackName: '"Fira Code"',
    previewFontFamily: `var(--font-fira-code), "Fira Code", ${SYSTEM_PTY_FONT_FAMILY}`,
    isWebFont: true,
  },
  {
    id: "ibm-plex-mono",
    label: "IBM Plex Mono",
    shortLabel: "IBM Plex",
    description: "Technical grotesk with clear 0/O and 1/l",
    cssVariable: "--font-ibm-plex-mono",
    fallbackName: '"IBM Plex Mono"',
    previewFontFamily: `var(--font-ibm-plex-mono), "IBM Plex Mono", ${SYSTEM_PTY_FONT_FAMILY}`,
    isWebFont: true,
  },
  {
    id: "source-code-pro",
    label: "Source Code Pro",
    shortLabel: "Source Code",
    description: "Balanced Adobe monospace for dense output",
    cssVariable: "--font-source-code-pro",
    fallbackName: '"Source Code Pro"',
    previewFontFamily: `var(--font-source-code-pro), "Source Code Pro", ${SYSTEM_PTY_FONT_FAMILY}`,
    isWebFont: true,
  },
  {
    id: "system-mono",
    label: "System Monospace",
    shortLabel: "System",
    description: "Native OS monospace font with zero webfont load",
    cssVariable: null,
    fallbackName: null,
    previewFontFamily: SYSTEM_PTY_FONT_FAMILY,
    isWebFont: false,
  },
] as const

const PTY_FONT_OPTION_MAP: ReadonlyMap<PtyFontFamilyId, PtyFontOption> =
  new Map(PTY_FONT_OPTIONS.map((option) => [option.id, option]))

const CSS_VAR_PATTERN = /\bvar\s*\(/i
const SAFE_UNQUOTED_FONT_TOKEN = /^[A-Za-z0-9_-]+$/
const FONT_LOAD_SAMPLE_TEXT = "BESbswy0O1lI"

type StorageReader = Pick<Storage, "getItem">
type StorageWriter = Pick<Storage, "setItem">
type EventDispatcher = Pick<Window, "dispatchEvent">
type EventSubscriber = Pick<Window, "addEventListener" | "removeEventListener">

export interface FontFaceSetLike {
  ready?: Promise<unknown>
  load?: (font: string, text?: string) => Promise<unknown>
}

export interface DocumentWithFonts {
  fonts?: FontFaceSetLike | null
}

export function isPtyFontFamilyId(value: unknown): value is PtyFontFamilyId {
  return (
    typeof value === "string" &&
    PTY_FONT_OPTION_MAP.has(value as PtyFontFamilyId)
  )
}

export function parsePtyFontFamily(
  raw: string | null | undefined,
): PtyFontFamilyId {
  if (typeof raw !== "string") return DEFAULT_PTY_FONT_FAMILY
  const trimmed = raw.trim()
  if (isPtyFontFamilyId(trimmed)) {
    return trimmed
  }
  return DEFAULT_PTY_FONT_FAMILY
}

export function getPtyFontOption(fontId?: string | null): PtyFontOption {
  const id = parsePtyFontFamily(fontId)
  return PTY_FONT_OPTION_MAP.get(id) ?? PTY_FONT_OPTIONS[0]!
}

export function getFallbackPtyFontFamily(fontId?: string | null): string {
  const option = getPtyFontOption(fontId)
  if (!option.fallbackName) {
    return SYSTEM_PTY_FONT_FAMILY
  }
  return [option.fallbackName, ...MONOSPACE_FALLBACK_LIST].join(", ")
}

export function readStoredPtyFontFamily(
  storage?: StorageReader | null,
): PtyFontFamilyId {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? window.localStorage
        : null
  if (!target) return DEFAULT_PTY_FONT_FAMILY

  try {
    return parsePtyFontFamily(target.getItem(PTY_FONT_FAMILY_STORAGE_KEY))
  } catch {
    return DEFAULT_PTY_FONT_FAMILY
  }
}

export function writeStoredPtyFontFamily(
  fontId: PtyFontFamilyId | string,
  storage?: StorageWriter | null,
  eventTarget?: EventDispatcher | null,
): PtyFontFamilyId {
  const normalized = parsePtyFontFamily(fontId)
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? window.localStorage
        : null

  if (targetStorage) {
    try {
      targetStorage.setItem(PTY_FONT_FAMILY_STORAGE_KEY, normalized)
    } catch {
      // Ignore storage failures in restricted browsing modes.
    }
  }

  const targetEvents =
    eventTarget !== undefined
      ? eventTarget
      : typeof window !== "undefined"
        ? window
        : null

  if (targetEvents && typeof CustomEvent !== "undefined") {
    try {
      targetEvents.dispatchEvent(
        new CustomEvent<PtyFontFamilyId>(PTY_FONT_FAMILY_CHANGE_EVENT, {
          detail: normalized,
        }),
      )
    } catch {
      // Ignore event dispatch failures in non-browser environments.
    }
  }

  return normalized
}

export function resetStoredPtyFontFamily(
  storage?: StorageWriter | null,
  eventTarget?: EventDispatcher | null,
): PtyFontFamilyId {
  return writeStoredPtyFontFamily(DEFAULT_PTY_FONT_FAMILY, storage, eventTarget)
}

export function subscribePtyFontFamily(
  onChange: (fontId: PtyFontFamilyId) => void,
  targetWindow?: EventSubscriber | null,
): () => void {
  const target =
    targetWindow !== undefined
      ? targetWindow
      : typeof window !== "undefined"
        ? window
        : null

  if (!target) return () => {}

  const handleCustomEvent = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail
    if (isPtyFontFamilyId(detail)) {
      onChange(detail)
    }
  }

  const handleStorageEvent = (event: Event) => {
    const storageEvent = event as StorageEvent
    if (storageEvent.key === null) {
      onChange(DEFAULT_PTY_FONT_FAMILY)
      return
    }
    if (storageEvent.key !== PTY_FONT_FAMILY_STORAGE_KEY) return
    onChange(parsePtyFontFamily(storageEvent.newValue))
  }

  target.addEventListener(PTY_FONT_FAMILY_CHANGE_EVENT, handleCustomEvent)
  target.addEventListener("storage", handleStorageEvent)

  return () => {
    target.removeEventListener(PTY_FONT_FAMILY_CHANGE_EVENT, handleCustomEvent)
    target.removeEventListener("storage", handleStorageEvent)
  }
}

export function clampPtyFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_PTY_FONT_SIZE
  return Math.min(
    MAX_PTY_FONT_SIZE,
    Math.max(MIN_PTY_FONT_SIZE, Math.round(size)),
  )
}

export function parsePtyFontSize(raw: string | null | undefined): number {
  if (!raw) return DEFAULT_PTY_FONT_SIZE
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed)) return DEFAULT_PTY_FONT_SIZE
  return clampPtyFontSize(parsed)
}

export function readStoredPtyFontSize(storage?: StorageReader | null): number {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? window.localStorage
        : null
  if (!target) return DEFAULT_PTY_FONT_SIZE

  try {
    return parsePtyFontSize(target.getItem(PTY_FONT_SIZE_STORAGE_KEY))
  } catch {
    return DEFAULT_PTY_FONT_SIZE
  }
}

export function writeStoredPtyFontSize(
  size: number,
  storage?: StorageWriter | null,
  eventTarget?: EventDispatcher | null,
): number {
  const clamped = clampPtyFontSize(size)
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? window.localStorage
        : null

  if (targetStorage) {
    try {
      targetStorage.setItem(PTY_FONT_SIZE_STORAGE_KEY, String(clamped))
    } catch {
      // Ignore storage failures in restricted browsing modes.
    }
  }

  const targetEvents =
    eventTarget !== undefined
      ? eventTarget
      : typeof window !== "undefined"
        ? window
        : null

  if (targetEvents && typeof CustomEvent !== "undefined") {
    try {
      targetEvents.dispatchEvent(
        new CustomEvent<number>(PTY_FONT_SIZE_CHANGE_EVENT, {
          detail: clamped,
        }),
      )
    } catch {
      // Ignore event dispatch failures in non-browser environments.
    }
  }

  return clamped
}

export function resetStoredPtyFontSize(
  storage?: StorageWriter | null,
  eventTarget?: EventDispatcher | null,
): number {
  return writeStoredPtyFontSize(DEFAULT_PTY_FONT_SIZE, storage, eventTarget)
}

export function subscribePtyFontSize(
  onChange: (size: number) => void,
  targetWindow?: EventSubscriber | null,
): () => void {
  const target =
    targetWindow !== undefined
      ? targetWindow
      : typeof window !== "undefined"
        ? window
        : null

  if (!target) return () => {}

  const handleCustomEvent = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail
    if (typeof detail === "number" && Number.isFinite(detail)) {
      onChange(clampPtyFontSize(detail))
    }
  }

  const handleStorageEvent = (event: Event) => {
    const storageEvent = event as StorageEvent
    if (storageEvent.key !== PTY_FONT_SIZE_STORAGE_KEY) return
    onChange(parsePtyFontSize(storageEvent.newValue))
  }

  target.addEventListener(PTY_FONT_SIZE_CHANGE_EVENT, handleCustomEvent)
  target.addEventListener("storage", handleStorageEvent)

  return () => {
    target.removeEventListener(PTY_FONT_SIZE_CHANGE_EVENT, handleCustomEvent)
    target.removeEventListener("storage", handleStorageEvent)
  }
}

function normalizeFontTokenKey(token: string): string {
  return token
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .toLowerCase()
}

function formatFontFaceFamilyToken(token: string): string {
  const trimmed = token.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed
  }
  if (SAFE_UNQUOTED_FONT_TOKEN.test(trimmed)) {
    return trimmed
  }
  return `"${trimmed.replace(/"/g, '\\"')}"`
}

/**
 * Ensures xterm.js always receives a concrete CSS font-family stack with zero
 * unresolved `var(--...)` references, since canvas glyph measurement cannot
 * resolve CSS custom properties.
 */
export function sanitizePtyFontFamily(
  raw: string | null | undefined,
  fallbackStack: string = FALLBACK_PTY_FONT_FAMILY,
): string {
  if (!raw) return fallbackStack

  const concreteTokens: string[] = []
  const seen = new Set<string>()

  for (const part of raw.split(",")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    if (CSS_VAR_PATTERN.test(trimmed)) continue
    const key = normalizeFontTokenKey(trimmed)
    if (!key || seen.has(key)) continue
    seen.add(key)
    concreteTokens.push(trimmed)
  }

  if (concreteTokens.length === 0) {
    return fallbackStack
  }

  for (const fallback of MONOSPACE_FALLBACK_LIST) {
    const key = normalizeFontTokenKey(fallback)
    if (!seen.has(key)) {
      seen.add(key)
      concreteTokens.push(fallback)
    }
  }

  return concreteTokens.join(", ")
}

export function resolvePtyFontFamily(options?: {
  fontId?: string | null
  rootElement?: Element | null
  fallbackElement?: Element | null
  getComputedStyleFn?: (
    el: Element,
  ) => Pick<CSSStyleDeclaration, "getPropertyValue">
}): string {
  const fontOption = getPtyFontOption(options?.fontId)
  const fallbackStack = getFallbackPtyFontFamily(fontOption.id)

  if (!fontOption.cssVariable) {
    return SYSTEM_PTY_FONT_FAMILY
  }

  const getStyle =
    options?.getComputedStyleFn ??
    (typeof window !== "undefined" &&
    typeof window.getComputedStyle === "function"
      ? (el: Element) => window.getComputedStyle(el)
      : null)

  if (!getStyle) return fallbackStack

  const candidates: Array<Element | null | undefined> =
    options?.rootElement !== undefined
      ? [options.rootElement, options.fallbackElement]
      : typeof document !== "undefined"
        ? [document.documentElement, document.body]
        : []

  for (const element of candidates) {
    if (!element) continue
    try {
      const computed = getStyle(element)
      const raw = computed.getPropertyValue(fontOption.cssVariable).trim()
      if (raw && !CSS_VAR_PATTERN.test(raw)) {
        return sanitizePtyFontFamily(raw, fallbackStack)
      }
      if (raw) {
        const sanitized = sanitizePtyFontFamily(raw, fallbackStack)
        if (sanitized !== fallbackStack) {
          return sanitized
        }
      }
    } catch {
      // Ignore computed style errors and try the next fallback.
    }
  }

  return fallbackStack
}

/**
 * Extracts the primary webfont token from a resolved font-family stack for
 * `document.fonts.load(...)`. Returns `null` when the stack starts with a
 * native/system monospace font so no webfont fetch is awaited.
 */
export function extractPrimaryPtyFontToken(
  fontFamily: string | null | undefined,
): string | null {
  if (!fontFamily) return null

  for (const part of fontFamily.split(",")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    if (CSS_VAR_PATTERN.test(trimmed)) continue
    const key = normalizeFontTokenKey(trimmed)
    if (!key) continue
    if (SYSTEM_MONOSPACE_TOKEN_KEYS.has(key)) {
      return null
    }
    return formatFontFaceFamilyToken(trimmed)
  }

  return null
}

export async function waitForFontsReady(
  doc?: DocumentWithFonts | null,
  timeoutMs = 1500,
): Promise<void> {
  const targetDoc =
    doc !== undefined ? doc : typeof document !== "undefined" ? document : null
  const ready = targetDoc?.fonts?.ready
  if (!ready) return

  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    await Promise.race([
      ready.then(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
  } catch {
    // Non-fatal: proceed with current font metrics.
  } finally {
    if (timer !== null) {
      clearTimeout(timer)
    }
  }
}

/**
 * Explicitly loads normal (400) and bold (700) faces for the resolved terminal
 * webfont before xterm.js measures character cell geometry, preventing clipped
 * glyphs and misaligned prompts/TUIs on first render or live font switch.
 */
export async function waitForPtyFontLoaded(
  fontFamily: string,
  options?: {
    fontSize?: number
    doc?: DocumentWithFonts | null
    timeoutMs?: number
  },
): Promise<void> {
  const primaryToken = extractPrimaryPtyFontToken(fontFamily)
  if (!primaryToken) return

  const targetDoc =
    options?.doc !== undefined
      ? options.doc
      : typeof document !== "undefined"
        ? document
        : null
  const fonts = targetDoc?.fonts
  if (!fonts) return

  const size = clampPtyFontSize(options?.fontSize ?? DEFAULT_PTY_FONT_SIZE)
  const timeoutMs = options?.timeoutMs ?? 1500
  const loadTasks: Array<Promise<unknown>> = []

  if (typeof fonts.load === "function") {
    for (const weight of ["400", "700"] as const) {
      try {
        const result = fonts.load(
          `${weight} ${size}px ${primaryToken}`,
          FONT_LOAD_SAMPLE_TEXT,
        )
        if (result && typeof result.then === "function") {
          loadTasks.push(result.catch(() => undefined))
        }
      } catch {
        // Non-fatal: ignore synchronous FontFaceSet.load errors.
      }
    }
  }

  if (fonts.ready && typeof fonts.ready.then === "function") {
    loadTasks.push(fonts.ready.catch(() => undefined))
  }

  if (loadTasks.length === 0) return

  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    await Promise.race([
      Promise.all(loadTasks).then(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
  } catch {
    // Non-fatal: proceed with current font metrics.
  } finally {
    if (timer !== null) {
      clearTimeout(timer)
    }
  }
}
