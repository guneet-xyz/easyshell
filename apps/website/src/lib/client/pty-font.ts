export const PTY_FONT_SIZE_STORAGE_KEY = "easyshell:pty-font-size"
export const PTY_FONT_SIZE_CHANGE_EVENT = "easyshell:pty-font-size-change"
export const DEFAULT_PTY_FONT_SIZE = 14
export const MIN_PTY_FONT_SIZE = 11
export const MAX_PTY_FONT_SIZE = 22

const MONOSPACE_FALLBACK_LIST = [
  "ui-monospace",
  "SFMono-Regular",
  "Menlo",
  "Monaco",
  "Consolas",
  '"Liberation Mono"',
  "monospace",
] as const

export const FALLBACK_PTY_FONT_FAMILY = [
  '"Geist Mono"',
  ...MONOSPACE_FALLBACK_LIST,
].join(", ")

const CSS_VAR_PATTERN = /\bvar\s*\(/i

type StorageReader = Pick<Storage, "getItem">
type StorageWriter = Pick<Storage, "setItem">
type EventDispatcher = Pick<Window, "dispatchEvent">
type EventSubscriber = Pick<Window, "addEventListener" | "removeEventListener">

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

/**
 * Ensures xterm.js always receives a concrete CSS font-family stack with zero
 * unresolved `var(--...)` references, since canvas glyph measurement cannot
 * resolve CSS custom properties.
 */
export function sanitizePtyFontFamily(raw: string | null | undefined): string {
  if (!raw) return FALLBACK_PTY_FONT_FAMILY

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
    return FALLBACK_PTY_FONT_FAMILY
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
  rootElement?: Element | null
  fallbackElement?: Element | null
  getComputedStyleFn?: (
    el: Element,
  ) => Pick<CSSStyleDeclaration, "getPropertyValue">
}): string {
  const getStyle =
    options?.getComputedStyleFn ??
    (typeof window !== "undefined" &&
    typeof window.getComputedStyle === "function"
      ? (el: Element) => window.getComputedStyle(el)
      : null)

  if (!getStyle) return FALLBACK_PTY_FONT_FAMILY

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
      const raw = computed.getPropertyValue("--font-geist-mono").trim()
      if (raw && !CSS_VAR_PATTERN.test(raw)) {
        return sanitizePtyFontFamily(raw)
      }
      if (raw) {
        const sanitized = sanitizePtyFontFamily(raw)
        if (sanitized !== FALLBACK_PTY_FONT_FAMILY) {
          return sanitized
        }
      }
    } catch {
      // Ignore computed style errors and try the next fallback.
    }
  }

  return FALLBACK_PTY_FONT_FAMILY
}

export async function waitForFontsReady(
  doc?: Pick<Document, "fonts"> | null,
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
