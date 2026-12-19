export type HintRevealState = {
  revealedHints: ReadonlySet<number>
  openHint: string
  pendingHint: number | null
}

export type HintToggleAction =
  | "collapse"
  | "open-revealed"
  | "prompt-confirm"
  | "blocked-prerequisite"
  | "noop"

export type HintToggleResult =
  | {
      state: HintRevealState
      action: "collapse" | "noop"
      hintIndex: null
      requiredHint: null
    }
  | {
      state: HintRevealState
      action: "open-revealed" | "prompt-confirm"
      hintIndex: number
      requiredHint: null
    }
  | {
      state: HintRevealState
      action: "blocked-prerequisite"
      hintIndex: number
      requiredHint: number
    }

export type EditorialConfirmState = {
  isSolved: boolean
  hasConfirmed: boolean
  dialogOpen: boolean
}

export type EditorialOpenAction = "open-direct" | "prompt-confirm"

export type EditorialOpenResult = {
  state: EditorialConfirmState
  action: EditorialOpenAction
}

export const EDITORIAL_CONFIRMED_STORAGE_PREFIX =
  "easyshell:editorial-confirmed:"
export const EDITORIAL_CONFIRMED_CHANGE_EVENT =
  "easyshell:editorial-confirmed-change"

const POSITIVE_INT_PATTERN = /^[1-9]\d*$/

export function parseHintIndex(value: string): number | null {
  const trimmed = value.trim()
  if (!POSITIVE_INT_PATTERN.test(trimmed)) return null
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null
}

export function createHintRevealState(
  initialRevealedHints: readonly number[],
): HintRevealState {
  const valid = new Set<number>()
  for (const hint of initialRevealedHints) {
    if (Number.isSafeInteger(hint) && hint >= 1) {
      valid.add(hint)
    }
  }
  return {
    revealedHints: valid,
    openHint: "",
    pendingHint: null,
  }
}

export function mergeServerRevealedHints(
  state: HintRevealState,
  serverRevealedHints: readonly number[],
): HintRevealState {
  let changed = false
  const next = new Set(state.revealedHints)
  for (const hint of serverRevealedHints) {
    if (Number.isSafeInteger(hint) && hint >= 1 && !next.has(hint)) {
      next.add(hint)
      changed = true
    }
  }
  if (!changed) return state
  return {
    ...state,
    revealedHints: next,
  }
}

export function getHintPrerequisite(
  hintIndex: number,
  revealedHints: ReadonlySet<number>,
  options?: { isSolved?: boolean },
): number | null {
  if (options?.isSolved) return null
  if (!Number.isSafeInteger(hintIndex) || hintIndex <= 1) return null
  if (revealedHints.has(hintIndex)) return null

  for (let i = 1; i < hintIndex; i += 1) {
    if (!revealedHints.has(i)) {
      return i
    }
  }

  return null
}

export function requestHintToggle(
  state: HintRevealState,
  nextValue: string,
  options?: { isSolved?: boolean },
): HintToggleResult {
  if (nextValue === "") {
    return {
      state: {
        ...state,
        openHint: "",
        pendingHint: null,
      },
      action: "collapse",
      hintIndex: null,
      requiredHint: null,
    }
  }

  const hintIndex = parseHintIndex(nextValue)
  if (hintIndex === null) {
    return {
      state,
      action: "noop",
      hintIndex: null,
      requiredHint: null,
    }
  }

  if (options?.isSolved || state.revealedHints.has(hintIndex)) {
    return {
      state: {
        ...state,
        openHint: String(hintIndex),
        pendingHint: null,
      },
      action: "open-revealed",
      hintIndex,
      requiredHint: null,
    }
  }

  const requiredHint = getHintPrerequisite(
    hintIndex,
    state.revealedHints,
    options,
  )
  if (requiredHint !== null) {
    return {
      state,
      action: "blocked-prerequisite",
      hintIndex,
      requiredHint,
    }
  }

  // Unrevealed hint: keep the accordion closed (or on its existing open item)
  // and open the explicit confirmation prompt first.
  return {
    state: {
      ...state,
      pendingHint: hintIndex,
    },
    action: "prompt-confirm",
    hintIndex,
    requiredHint: null,
  }
}

export function cancelHintReveal(state: HintRevealState): HintRevealState {
  if (state.pendingHint === null) return state
  return {
    ...state,
    pendingHint: null,
  }
}

export function confirmHintReveal(state: HintRevealState): {
  state: HintRevealState
  revealedHintIndex: number | null
} {
  const hintIndex = state.pendingHint
  if (hintIndex === null) {
    return { state, revealedHintIndex: null }
  }

  const nextRevealed = new Set(state.revealedHints)
  nextRevealed.add(hintIndex)

  return {
    state: {
      revealedHints: nextRevealed,
      openHint: String(hintIndex),
      pendingHint: null,
    },
    revealedHintIndex: hintIndex,
  }
}

export async function executeHintRevealSideEffects({
  problemId,
  problemSlug,
  hintIndex,
  isAuthenticated,
  recordHintRevealFn,
  trackEventFn,
}: {
  problemId: number
  problemSlug: string
  hintIndex: number
  isAuthenticated: boolean
  recordHintRevealFn: (input: {
    problemId: number
    hintIndex: number
  }) => Promise<{ recorded: boolean }>
  trackEventFn: (
    eventName: "hint.reveal",
    options: {
      problemSlug: string
      properties: { hintIndex: number }
    },
  ) => void
}): Promise<{ tracked: boolean; recorded: boolean }> {
  if (
    !Number.isSafeInteger(problemId) ||
    problemId < 1 ||
    !Number.isSafeInteger(hintIndex) ||
    hintIndex < 1 ||
    !problemSlug.trim()
  ) {
    return { tracked: false, recorded: false }
  }

  let tracked = false
  try {
    trackEventFn("hint.reveal", {
      problemSlug,
      properties: { hintIndex },
    })
    tracked = true
  } catch {
    // Non-fatal: telemetry must not block hint viewing.
  }

  if (!isAuthenticated) {
    return { tracked, recorded: false }
  }

  try {
    const result = await recordHintRevealFn({ problemId, hintIndex })
    return { tracked, recorded: Boolean(result?.recorded) }
  } catch {
    // Non-fatal: do not block hint viewing if tracking fails.
    return { tracked, recorded: false }
  }
}

export function getEditorialStorageKey(slug: string): string {
  return `${EDITORIAL_CONFIRMED_STORAGE_PREFIX}${slug.trim()}`
}

export function shouldConfirmEditorial({
  isSolved,
  hasConfirmed,
}: {
  isSolved: boolean
  hasConfirmed: boolean
}): boolean {
  return !isSolved && !hasConfirmed
}

export function createEditorialConfirmState({
  isSolved,
  hasConfirmed = false,
}: {
  isSolved: boolean
  hasConfirmed?: boolean
}): EditorialConfirmState {
  return {
    isSolved,
    hasConfirmed,
    dialogOpen: false,
  }
}

export function requestEditorialOpen(
  state: EditorialConfirmState,
): EditorialOpenResult {
  if (
    !shouldConfirmEditorial({
      isSolved: state.isSolved,
      hasConfirmed: state.hasConfirmed,
    })
  ) {
    return {
      state: {
        ...state,
        dialogOpen: false,
      },
      action: "open-direct",
    }
  }

  return {
    state: {
      ...state,
      dialogOpen: true,
    },
    action: "prompt-confirm",
  }
}

export function cancelEditorialOpen(
  state: EditorialConfirmState,
): EditorialConfirmState {
  if (!state.dialogOpen) return state
  return {
    ...state,
    dialogOpen: false,
  }
}

export function confirmEditorialOpen(
  state: EditorialConfirmState,
): EditorialConfirmState {
  return {
    ...state,
    hasConfirmed: true,
    dialogOpen: false,
  }
}

function getDefaultEditorialStorage(): Pick<
  Storage,
  "getItem" | "setItem"
> | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    try {
      return window.sessionStorage
    } catch {
      return null
    }
  }
}

export function readEditorialConfirmed(
  slug: string,
  storage?: Pick<Storage, "getItem"> | null,
): boolean {
  const trimmed = slug.trim()
  if (!trimmed) return false
  const target = storage === undefined ? getDefaultEditorialStorage() : storage
  if (!target) return false
  try {
    return target.getItem(getEditorialStorageKey(trimmed)) === "1"
  } catch {
    return false
  }
}

export function writeEditorialConfirmed(
  slug: string,
  storage?: Pick<Storage, "setItem"> | null,
  eventTarget?: Pick<Window, "dispatchEvent"> | null,
): boolean {
  const trimmed = slug.trim()
  if (!trimmed) return false
  const target = storage === undefined ? getDefaultEditorialStorage() : storage
  let persisted = false
  if (target) {
    try {
      target.setItem(getEditorialStorageKey(trimmed), "1")
      persisted = true
    } catch {
      persisted = false
    }
  }

  const emitter =
    eventTarget === undefined
      ? typeof window !== "undefined"
        ? window
        : null
      : eventTarget

  if (emitter && typeof CustomEvent !== "undefined") {
    try {
      emitter.dispatchEvent(
        new CustomEvent<string>(EDITORIAL_CONFIRMED_CHANGE_EVENT, {
          detail: trimmed,
        }),
      )
    } catch {
      // Non-fatal: event dispatch failure should not interrupt navigation.
    }
  }

  return persisted
}

export function subscribeEditorialConfirmed(
  slug: string,
  onConfirmed: () => void,
  eventTarget?: Pick<Window, "addEventListener" | "removeEventListener"> | null,
): () => void {
  const trimmed = slug.trim()
  if (!trimmed) return () => {}

  const target =
    eventTarget === undefined
      ? typeof window !== "undefined"
        ? window
        : null
      : eventTarget

  if (!target) return () => {}

  const handler: EventListener = (event) => {
    const customEvent = event as CustomEvent<string>
    if (customEvent.detail === trimmed) {
      onConfirmed()
    }
  }

  target.addEventListener(EDITORIAL_CONFIRMED_CHANGE_EVENT, handler)
  return () => {
    target.removeEventListener(EDITORIAL_CONFIRMED_CHANGE_EVENT, handler)
  }
}

export function formatHintsViewedSummary(
  viewedCount: number,
  totalCount: number,
): string {
  const safeViewed =
    Number.isFinite(viewedCount) && viewedCount > 0
      ? Math.floor(viewedCount)
      : 0
  const safeTotal =
    Number.isFinite(totalCount) && totalCount > 0 ? Math.floor(totalCount) : 0

  if (safeViewed === 0) {
    return "No hints used yet"
  }

  if (safeTotal > 0) {
    return safeTotal === 1
      ? `${safeViewed} of 1 hint viewed`
      : `${safeViewed} of ${safeTotal} hints viewed`
  }

  return safeViewed === 1 ? "1 hint viewed" : `${safeViewed} hints viewed`
}

export function formatHintsUsedBadge(hintsUsed: number): string {
  const safe =
    Number.isFinite(hintsUsed) && hintsUsed > 0 ? Math.floor(hintsUsed) : 0
  if (safe === 0) return "No hints used"
  if (safe === 1) return "1 hint used"
  return `${safe} hints used`
}
