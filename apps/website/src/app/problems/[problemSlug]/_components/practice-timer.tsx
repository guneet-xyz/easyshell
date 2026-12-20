"use client"

import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  Timer,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  PROBLEM_STATUS_EVENT,
  useProblemStatus,
  type ProblemStatusEventDetail,
} from "@/lib/client/problem-status-sync"
import { formatCountdown } from "@/lib/exams"
import type { ProblemSolveStatus } from "@/lib/series"
import { cn } from "@/lib/utils"

export type PracticeTimerMode = "stopwatch" | "countdown"

export interface PracticeTimerState {
  mode: PracticeTimerMode
  targetSeconds: number
  accumulatedMs: number
  startedAtMs: number | null
  hidden: boolean
  solvedPaused: boolean
}

export type PracticeTimerStatus =
  "idle" | "running" | "paused" | "solved" | "overtime"

export type PracticeTimerTone =
  "neutral" | "running" | "warning" | "overtime" | "solved"

export interface CountdownPreset {
  label: string
  seconds: number
}

export interface PracticeTimerSnapshot {
  isRunning: boolean
  elapsedMs: number
  elapsedSeconds: number
  remainingSeconds: number | null
  displaySeconds: number
  displayText: string
  pillText: string
  status: PracticeTimerStatus
  statusLabel: string
  tone: PracticeTimerTone
  isWarning: boolean
  isOvertime: boolean
}

export const PRACTICE_TIMER_STORAGE_PREFIX = "easyshell:practice-timer:"

export const COUNTDOWN_PRESETS: ReadonlyArray<CountdownPreset> = [
  { label: "5m", seconds: 5 * 60 },
  { label: "10m", seconds: 10 * 60 },
  { label: "15m", seconds: 15 * 60 },
  { label: "30m", seconds: 30 * 60 },
] as const

export const DEFAULT_COUNTDOWN_SECONDS = 15 * 60
const MIN_TARGET_SECONDS = 60
const MAX_TARGET_SECONDS = 24 * 60 * 60
const HIDDEN_TIME_MASK = "••:••"

export function getPracticeTimerStorageKey(problemSlug: string): string {
  return `${PRACTICE_TIMER_STORAGE_PREFIX}${problemSlug}`
}

export function createInitialPracticeTimerState(
  overrides?: Partial<PracticeTimerState>,
): PracticeTimerState {
  return {
    mode: "stopwatch",
    targetSeconds: DEFAULT_COUNTDOWN_SECONDS,
    accumulatedMs: 0,
    startedAtMs: null,
    hidden: false,
    solvedPaused: false,
    ...overrides,
  }
}

export function getElapsedMs(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): number {
  const base =
    Number.isFinite(state.accumulatedMs) && state.accumulatedMs > 0
      ? state.accumulatedMs
      : 0
  if (state.startedAtMs === null || !Number.isFinite(state.startedAtMs)) {
    return base
  }
  const delta = Number.isFinite(nowMs)
    ? Math.max(0, nowMs - state.startedAtMs)
    : 0
  return base + delta
}

export function getElapsedSeconds(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): number {
  return Math.floor(getElapsedMs(state, nowMs) / 1000)
}

export function getRemainingSeconds(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): number {
  const target =
    Number.isFinite(state.targetSeconds) && state.targetSeconds > 0
      ? Math.floor(state.targetSeconds)
      : 0
  return Math.max(0, target - getElapsedSeconds(state, nowMs))
}

export function getDisplaySeconds(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): number {
  return state.mode === "countdown"
    ? getRemainingSeconds(state, nowMs)
    : getElapsedSeconds(state, nowMs)
}

export function startPracticeTimer(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): PracticeTimerState {
  if (state.startedAtMs !== null) {
    return state
  }

  const shouldRestartCountdown =
    state.mode === "countdown" && getRemainingSeconds(state, nowMs) <= 0

  return {
    ...state,
    accumulatedMs: shouldRestartCountdown
      ? 0
      : Math.max(0, state.accumulatedMs),
    startedAtMs: nowMs,
    solvedPaused: false,
  }
}

export function pausePracticeTimer(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): PracticeTimerState {
  if (state.startedAtMs === null) {
    return state
  }

  return {
    ...state,
    accumulatedMs: getElapsedMs(state, nowMs),
    startedAtMs: null,
  }
}

export function togglePracticeTimer(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): PracticeTimerState {
  return state.startedAtMs !== null
    ? pausePracticeTimer(state, nowMs)
    : startPracticeTimer(state, nowMs)
}

export function resetPracticeTimer(
  state: PracticeTimerState,
): PracticeTimerState {
  return {
    ...state,
    accumulatedMs: 0,
    startedAtMs: null,
    solvedPaused: false,
  }
}

export function setPracticeTimerMode(
  state: PracticeTimerState,
  mode: PracticeTimerMode,
): PracticeTimerState {
  if (state.mode === mode) {
    return state
  }

  return {
    ...state,
    mode,
    accumulatedMs: 0,
    startedAtMs: null,
    solvedPaused: false,
  }
}

export function selectCountdownPreset(
  state: PracticeTimerState,
  presetSeconds: number,
): PracticeTimerState {
  const safeTarget =
    Number.isFinite(presetSeconds) &&
    presetSeconds >= MIN_TARGET_SECONDS &&
    presetSeconds <= MAX_TARGET_SECONDS
      ? Math.floor(presetSeconds)
      : DEFAULT_COUNTDOWN_SECONDS

  return {
    ...state,
    mode: "countdown",
    targetSeconds: safeTarget,
    accumulatedMs: 0,
    startedAtMs: null,
    solvedPaused: false,
  }
}

export function togglePracticeTimerHidden(
  state: PracticeTimerState,
): PracticeTimerState {
  return {
    ...state,
    hidden: !state.hidden,
  }
}

export function finishCountdownIfOvertime(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): PracticeTimerState {
  if (
    state.mode !== "countdown" ||
    state.startedAtMs === null ||
    getRemainingSeconds(state, nowMs) > 0
  ) {
    return state
  }

  return {
    ...state,
    accumulatedMs: Math.max(0, Math.floor(state.targetSeconds)) * 1000,
    startedAtMs: null,
    solvedPaused: false,
  }
}

export function pausePracticeTimerOnSolve(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): PracticeTimerState {
  if (state.startedAtMs === null) {
    return state
  }

  return {
    ...state,
    accumulatedMs: getElapsedMs(state, nowMs),
    startedAtMs: null,
    solvedPaused: true,
  }
}

export function shouldAutoPauseForStatusEvent(
  detail: Partial<ProblemStatusEventDetail> | null | undefined,
  problemSlug: string,
): boolean {
  if (!detail || typeof detail.problemSlug !== "string") {
    return false
  }
  const normalizedTarget = problemSlug.trim()
  if (normalizedTarget.length === 0) {
    return false
  }
  return (
    detail.problemSlug.trim() === normalizedTarget && detail.status === "solved"
  )
}

export function getPracticeTimerSnapshot(
  state: PracticeTimerState,
  nowMs: number = Date.now(),
): PracticeTimerSnapshot {
  const isRunning = state.startedAtMs !== null
  const elapsedMs = getElapsedMs(state, nowMs)
  const elapsedSeconds = Math.floor(elapsedMs / 1000)
  const targetSeconds =
    Number.isFinite(state.targetSeconds) && state.targetSeconds > 0
      ? Math.floor(state.targetSeconds)
      : 0
  const remainingSeconds =
    state.mode === "countdown"
      ? Math.max(0, targetSeconds - elapsedSeconds)
      : null
  const displaySeconds =
    state.mode === "countdown" ? (remainingSeconds ?? 0) : elapsedSeconds
  const displayText = formatCountdown(displaySeconds)
  const pillText = state.hidden ? HIDDEN_TIME_MASK : displayText

  const isOvertime =
    state.mode === "countdown" &&
    targetSeconds > 0 &&
    remainingSeconds === 0 &&
    !state.solvedPaused

  // Strict < 20% left check using integer multiplication to avoid float drift
  const isWarning =
    state.mode === "countdown" &&
    targetSeconds > 0 &&
    !isOvertime &&
    !state.solvedPaused &&
    (isRunning || elapsedMs > 0) &&
    remainingSeconds !== null &&
    remainingSeconds * 5 < targetSeconds

  let status: PracticeTimerStatus
  let statusLabel: string
  let tone: PracticeTimerTone

  if (state.solvedPaused && !isRunning) {
    status = "solved"
    statusLabel = "Solved"
    tone = "solved"
  } else if (isOvertime) {
    status = "overtime"
    statusLabel = "Time's up"
    tone = "overtime"
  } else if (isRunning) {
    status = "running"
    statusLabel = "Running"
    tone = isWarning ? "warning" : "running"
  } else if (elapsedMs > 0) {
    status = "paused"
    statusLabel = "Paused"
    tone = isWarning ? "warning" : "neutral"
  } else {
    status = "idle"
    statusLabel = "Idle"
    tone = "neutral"
  }

  return {
    isRunning,
    elapsedMs,
    elapsedSeconds,
    remainingSeconds,
    displaySeconds,
    displayText,
    pillText,
    status,
    statusLabel,
    tone,
    isWarning,
    isOvertime,
  }
}

export function serializePracticeTimerState(state: PracticeTimerState): string {
  return JSON.stringify(state)
}

export function parsePracticeTimerState(
  raw: string | null | undefined,
): PracticeTimerState {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return createInitialPracticeTimerState()
  }

  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return createInitialPracticeTimerState()
    }

    const record = parsed as Record<string, unknown>
    const mode: PracticeTimerMode =
      record.mode === "countdown" ? "countdown" : "stopwatch"
    const targetSeconds =
      typeof record.targetSeconds === "number" &&
      Number.isFinite(record.targetSeconds) &&
      record.targetSeconds >= MIN_TARGET_SECONDS &&
      record.targetSeconds <= MAX_TARGET_SECONDS
        ? Math.floor(record.targetSeconds)
        : DEFAULT_COUNTDOWN_SECONDS
    const accumulatedMs =
      typeof record.accumulatedMs === "number" &&
      Number.isFinite(record.accumulatedMs) &&
      record.accumulatedMs >= 0
        ? record.accumulatedMs
        : 0
    const startedAtMs =
      typeof record.startedAtMs === "number" &&
      Number.isFinite(record.startedAtMs) &&
      record.startedAtMs >= 0
        ? record.startedAtMs
        : null
    const hidden = typeof record.hidden === "boolean" ? record.hidden : false
    const solvedPaused =
      startedAtMs === null && typeof record.solvedPaused === "boolean"
        ? record.solvedPaused
        : false

    return {
      mode,
      targetSeconds,
      accumulatedMs,
      startedAtMs,
      hidden,
      solvedPaused,
    }
  } catch {
    return createInitialPracticeTimerState()
  }
}

export function loadPracticeTimerState(
  problemSlug: string,
  storage?: Pick<Storage, "getItem"> | null,
): PracticeTimerState {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? window.sessionStorage
        : null
  if (!targetStorage) {
    return createInitialPracticeTimerState()
  }

  try {
    return parsePracticeTimerState(
      targetStorage.getItem(getPracticeTimerStorageKey(problemSlug)),
    )
  } catch {
    return createInitialPracticeTimerState()
  }
}

export function savePracticeTimerState(
  problemSlug: string,
  state: PracticeTimerState,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== "undefined"
        ? window.sessionStorage
        : null
  if (!targetStorage) {
    return
  }

  try {
    targetStorage.setItem(
      getPracticeTimerStorageKey(problemSlug),
      serializePracticeTimerState(state),
    )
  } catch {
    // Ignore storage quota or private-browsing errors gracefully
  }
}

export const PILL_TONE_CLASSES: Readonly<Record<PracticeTimerTone, string>> = {
  neutral:
    "border-neutral-200/90 bg-white text-neutral-800 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-200 gruvbox:border-neutral-700 gruvbox:bg-neutral-950 gruvbox:text-neutral-100",
  running:
    "border-emerald-600/35 bg-emerald-50/90 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-200 gruvbox:border-emerald-500/45 gruvbox:bg-emerald-950/80 gruvbox:text-emerald-200",
  warning:
    "border-amber-600/40 bg-amber-50 text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/60 dark:text-amber-200 gruvbox:border-amber-500/50 gruvbox:bg-amber-950/80 gruvbox:text-amber-200",
  overtime:
    "border-rose-600/40 bg-rose-50 text-rose-800 dark:border-rose-500/45 dark:bg-rose-950/65 dark:text-rose-300 gruvbox:border-rose-500/50 gruvbox:bg-rose-950/80 gruvbox:text-rose-200",
  solved:
    "border-emerald-600/45 bg-emerald-50 text-emerald-800 dark:border-emerald-500/45 dark:bg-emerald-950/70 dark:text-emerald-200 gruvbox:border-emerald-400/50 gruvbox:bg-emerald-950/85 gruvbox:text-emerald-200",
}

export const STATUS_BADGE_TONE_CLASSES: Readonly<
  Record<PracticeTimerTone, string>
> = {
  neutral:
    "border-neutral-300/90 bg-neutral-100 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 gruvbox:border-neutral-700 gruvbox:bg-neutral-800 gruvbox:text-neutral-200",
  running:
    "border-emerald-600/35 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/70 dark:text-emerald-200 gruvbox:border-emerald-500/45 gruvbox:bg-emerald-950/85 gruvbox:text-emerald-200",
  warning:
    "border-amber-600/40 bg-amber-50 text-amber-900 dark:border-amber-500/45 dark:bg-amber-950/70 dark:text-amber-200 gruvbox:border-amber-500/50 gruvbox:bg-amber-950/85 gruvbox:text-amber-200",
  overtime:
    "border-rose-600/40 bg-rose-50 text-rose-800 dark:border-rose-500/45 dark:bg-rose-950/70 dark:text-rose-300 gruvbox:border-rose-500/50 gruvbox:bg-rose-950/85 gruvbox:text-rose-200",
  solved:
    "border-emerald-600/45 bg-emerald-100/80 text-emerald-900 dark:border-emerald-500/45 dark:bg-emerald-950/80 dark:text-emerald-200 gruvbox:border-emerald-400/50 gruvbox:bg-emerald-950/90 gruvbox:text-emerald-200",
}

export const READOUT_TONE_CLASSES: Readonly<Record<PracticeTimerTone, string>> =
  {
    neutral: "text-neutral-950 dark:text-neutral-50 gruvbox:text-neutral-100",
    running: "text-emerald-800 dark:text-emerald-300 gruvbox:text-emerald-300",
    warning: "text-amber-800 dark:text-amber-300 gruvbox:text-amber-300",
    overtime: "text-rose-800 dark:text-rose-300 gruvbox:text-rose-200",
    solved: "text-emerald-800 dark:text-emerald-300 gruvbox:text-emerald-300",
  }

export interface PracticeTimerEntry {
  slug: string | null
  timer: PracticeTimerState
}

export function createInitialPracticeTimerEntry(): PracticeTimerEntry {
  return {
    slug: null,
    timer: createInitialPracticeTimerState(),
  }
}

export function resolvePracticeTimerForSlug(
  entry: PracticeTimerEntry,
  problemSlug: string,
): PracticeTimerState {
  return entry.slug === problemSlug
    ? entry.timer
    : createInitialPracticeTimerState()
}

export function applyPracticeTimerUpdateForSlug(
  entry: PracticeTimerEntry,
  problemSlug: string,
  updater: (prev: PracticeTimerState) => PracticeTimerState,
): PracticeTimerEntry {
  const base = resolvePracticeTimerForSlug(entry, problemSlug)
  const nextTimer = updater(base)
  if (entry.slug === problemSlug && nextTimer === entry.timer) {
    return entry
  }
  return {
    slug: problemSlug,
    timer: nextTimer,
  }
}

export function hydratePracticeTimerEntry(
  problemSlug: string,
  nowMs: number = Date.now(),
  storage?: Pick<Storage, "getItem"> | null,
): PracticeTimerEntry {
  return {
    slug: problemSlug,
    timer: finishCountdownIfOvertime(
      loadPracticeTimerState(problemSlug, storage),
      nowMs,
    ),
  }
}

export function persistPracticeTimerEntryIfHydrated(
  entry: PracticeTimerEntry,
  problemSlug: string,
  storage?: Pick<Storage, "setItem"> | null,
): boolean {
  if (entry.slug !== problemSlug) {
    return false
  }
  savePracticeTimerState(problemSlug, entry.timer, storage)
  return true
}

export function getPracticeTimerPopoverSubtitle(
  state: PracticeTimerState,
  snapshot: PracticeTimerSnapshot,
): { text: string; tone: "neutral" | "solved" | "overtime" } | null {
  if (state.hidden) {
    if (snapshot.status === "solved") {
      return {
        text: "Clock hidden — auto-paused on solve",
        tone: "solved",
      }
    }
    if (snapshot.status === "overtime") {
      return {
        text: "Clock hidden — target reached",
        tone: "overtime",
      }
    }
    return {
      text: snapshot.isRunning
        ? "Clock hidden — still timing in background"
        : "Clock hidden",
      tone: "neutral",
    }
  }

  if (snapshot.status === "solved") {
    return {
      text: "Auto-paused on solve — press Start to practice again",
      tone: "solved",
    }
  }

  if (snapshot.status === "overtime") {
    return {
      text: "Target reached — keep practicing at your own pace",
      tone: "overtime",
    }
  }

  return null
}

const SUBTITLE_TONE_CLASSES: Readonly<
  Record<"neutral" | "solved" | "overtime", string>
> = {
  neutral: "text-neutral-600 dark:text-neutral-400 gruvbox:text-neutral-300",
  solved: "text-emerald-800 dark:text-emerald-300 gruvbox:text-emerald-300",
  overtime: "text-rose-800 dark:text-rose-300 gruvbox:text-rose-200",
}

export interface PracticeTimerProps {
  problemSlug: string
  initialProblemStatus?: ProblemSolveStatus | null
  userId?: string | null
}

export function PracticeTimer({
  problemSlug,
  initialProblemStatus = null,
  userId = null,
}: PracticeTimerProps) {
  const [entry, setEntry] = useState<PracticeTimerEntry>(() =>
    createInitialPracticeTimerEntry(),
  )
  const [nowMs, setNowMs] = useState<number>(0)

  const state = resolvePracticeTimerForSlug(entry, problemSlug)

  const updateTimer = useCallback(
    (updater: (prev: PracticeTimerState) => PracticeTimerState) => {
      setEntry((current) =>
        applyPracticeTimerUpdateForSlug(current, problemSlug, updater),
      )
    },
    [problemSlug],
  )

  const liveStatus = useProblemStatus(problemSlug, initialProblemStatus, userId)
  const prevSolvedRef = useRef<{ slug: string; solved: boolean }>({
    slug: problemSlug,
    solved: liveStatus === "solved",
  })

  // Hydrate per-problem state from sessionStorage on mount / problem change
  useEffect(() => {
    const now = Date.now()
    const hydrated = hydratePracticeTimerEntry(problemSlug, now)
    setNowMs(now)
    setEntry(hydrated)
  }, [problemSlug])

  // Persist updates back to sessionStorage strictly when entry is bound to problemSlug
  useEffect(() => {
    persistPracticeTimerEntryIfHydrated(entry, problemSlug)
  }, [problemSlug, entry])

  // Timestamp-anchored tick loop while running (zero background-tab drift)
  useEffect(() => {
    if (state.startedAtMs === null) {
      return
    }

    const syncTick = () => {
      const now = Date.now()
      setNowMs(now)
      if (state.mode === "countdown") {
        updateTimer((current) => finishCountdownIfOvertime(current, now))
      }
    }

    syncTick()
    const intervalId = window.setInterval(syncTick, 250)

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncTick()
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [state.startedAtMs, state.mode, updateTimer])

  // Auto-pause on first-time solve edge transition (!solved -> solved)
  useEffect(() => {
    const isSolved = liveStatus === "solved"
    const prev = prevSolvedRef.current
    if (prev.slug !== problemSlug) {
      prevSolvedRef.current = { slug: problemSlug, solved: isSolved }
      return
    }
    if (!prev.solved && isSolved) {
      const now = Date.now()
      setNowMs(now)
      updateTimer((current) => pausePracticeTimerOnSolve(current, now))
    }
    prevSolvedRef.current = { slug: problemSlug, solved: isSolved }
  }, [liveStatus, problemSlug, updateTimer])

  // Auto-pause on PROBLEM_STATUS_EVENT (re-practice passes & anonymous guest solves)
  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }
    const handleStatusEvent = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ProblemStatusEventDetail>>)
        .detail
      if (!shouldAutoPauseForStatusEvent(detail, problemSlug)) {
        return
      }
      const now = Date.now()
      setNowMs(now)
      updateTimer((current) => pausePracticeTimerOnSolve(current, now))
    }
    window.addEventListener(PROBLEM_STATUS_EVENT, handleStatusEvent)
    return () => {
      window.removeEventListener(PROBLEM_STATUS_EVENT, handleStatusEvent)
    }
  }, [problemSlug, updateTimer])

  const snapshot = getPracticeTimerSnapshot(state, nowMs)
  const subtitle = getPracticeTimerPopoverSubtitle(state, snapshot)
  const canReset =
    snapshot.isRunning || snapshot.elapsedMs > 0 || state.solvedPaused

  const modeLabel = state.mode === "countdown" ? "countdown" : "stopwatch"
  const triggerAriaLabel = state.hidden
    ? `Practice timer hidden (${modeLabel}, ${snapshot.statusLabel.toLowerCase()}) — open timer controls`
    : `Practice timer ${snapshot.displayText} (${modeLabel}, ${snapshot.statusLabel.toLowerCase()}) — open timer controls`

  function handleToggleRun() {
    const now = Date.now()
    setNowMs(now)
    updateTimer((current) => togglePracticeTimer(current, now))
  }

  function handleReset() {
    updateTimer((current) => resetPracticeTimer(current))
  }

  function handleSelectMode(nextMode: PracticeTimerMode) {
    updateTimer((current) => setPracticeTimerMode(current, nextMode))
  }

  function handleSelectPreset(seconds: number) {
    updateTimer((current) => selectCountdownPreset(current, seconds))
  }

  function handleToggleHidden() {
    updateTimer((current) => togglePracticeTimerHidden(current))
  }

  return (
    <Popover>
      <div
        data-testid="practice-timer"
        data-status={snapshot.status}
        data-mode={state.mode}
        className={cn(
          "inline-flex h-9 shrink-0 items-center rounded-lg border transition-colors",
          PILL_TONE_CLASSES[snapshot.tone],
        )}
      >
        <button
          type="button"
          data-testid="practice-timer-quick-toggle"
          onClick={handleToggleRun}
          aria-label={
            snapshot.isRunning ? "Pause practice timer" : "Start practice timer"
          }
          title={snapshot.isRunning ? "Pause timer" : "Start timer"}
          className="hidden h-full cursor-pointer items-center justify-center rounded-l-[calc(var(--radius-lg)-1px)] border-r border-current/15 px-2 transition-colors hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:inline-flex dark:hover:bg-white/10"
        >
          {snapshot.isRunning ? (
            <Pause className="size-3.5" aria-hidden="true" />
          ) : (
            <Play className="size-3.5 fill-current" aria-hidden="true" />
          )}
        </button>

        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="practice-timer-trigger"
            aria-label={triggerAriaLabel}
            className="inline-flex h-full cursor-pointer items-center gap-1 rounded-lg px-2 font-geist-mono text-xs font-semibold tabular-nums transition-colors hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:gap-1.5 sm:rounded-l-none sm:px-2.5 dark:hover:bg-white/10"
          >
            {snapshot.status === "solved" ? (
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            ) : state.hidden ? (
              <EyeOff className="size-3.5 shrink-0" aria-hidden="true" />
            ) : state.mode === "countdown" ? (
              <Timer className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span data-testid="practice-timer-pill-readout" aria-live="off">
              {snapshot.pillText}
            </span>
          </button>
        </PopoverTrigger>
      </div>

      <PopoverContent
        align="end"
        sideOffset={6}
        data-testid="practice-timer-popover"
        className="w-72 border-neutral-200/90 bg-popover p-3.5 text-popover-foreground shadow-lg dark:border-neutral-800 gruvbox:border-neutral-700"
      >
        <div className="flex flex-col gap-3">
          {/* Header & Status Pill */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-wide text-neutral-600 uppercase dark:text-neutral-400 gruvbox:text-neutral-300">
              Practice Timer
            </span>
            <span
              data-testid="practice-timer-status"
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-geist-mono text-[11px] font-semibold",
                STATUS_BADGE_TONE_CLASSES[snapshot.tone],
              )}
            >
              {snapshot.status === "solved" ? (
                <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
              ) : null}
              {snapshot.statusLabel}
            </span>
          </div>

          {/* Large Readout */}
          <div className="flex flex-col items-center rounded-lg border border-neutral-200/80 bg-neutral-50/90 px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-900/70 gruvbox:border-neutral-700 gruvbox:bg-neutral-950/80">
            <div
              data-testid="practice-timer-readout"
              aria-live="off"
              className={cn(
                "font-geist-mono text-2xl font-bold tracking-tight tabular-nums",
                READOUT_TONE_CLASSES[snapshot.tone],
              )}
            >
              {snapshot.pillText}
            </div>
            {subtitle ? (
              <p
                className={cn(
                  "mt-1 text-center text-[11px]",
                  SUBTITLE_TONE_CLASSES[subtitle.tone],
                )}
              >
                {subtitle.text}
              </p>
            ) : null}
          </div>

          {/* Start / Pause + Reset */}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              data-testid="practice-timer-toggle-btn"
              onClick={handleToggleRun}
              className="flex-1 gap-1.5"
            >
              {snapshot.isRunning ? (
                <>
                  <Pause className="size-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="size-3.5 fill-current" aria-hidden="true" />
                  <span>Start</span>
                </>
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="practice-timer-reset-btn"
              onClick={handleReset}
              disabled={!canReset}
              className="gap-1.5 border-neutral-300 dark:border-neutral-700 gruvbox:border-neutral-700"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Reset</span>
            </Button>
          </div>

          {/* Mode Switcher */}
          <div className="flex flex-col gap-2">
            <div
              role="group"
              aria-label="Practice timer mode"
              className="grid grid-cols-2 gap-1 rounded-lg border border-neutral-200/80 bg-neutral-100/80 p-1 dark:border-neutral-800 dark:bg-neutral-900/80 gruvbox:border-neutral-700 gruvbox:bg-neutral-950/90"
            >
              <button
                type="button"
                data-testid="practice-timer-mode-stopwatch"
                aria-pressed={state.mode === "stopwatch"}
                onClick={() => handleSelectMode("stopwatch")}
                className={cn(
                  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                  state.mode === "stopwatch"
                    ? "bg-background text-foreground shadow-xs ring-1 ring-border gruvbox:bg-secondary gruvbox:text-accent-foreground"
                    : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100 gruvbox:text-neutral-300",
                )}
              >
                <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Stopwatch</span>
              </button>
              <button
                type="button"
                data-testid="practice-timer-mode-countdown"
                aria-pressed={state.mode === "countdown"}
                onClick={() => handleSelectMode("countdown")}
                className={cn(
                  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                  state.mode === "countdown"
                    ? "bg-background text-foreground shadow-xs ring-1 ring-border gruvbox:bg-secondary gruvbox:text-accent-foreground"
                    : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100 gruvbox:text-neutral-300",
                )}
              >
                <Timer className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Countdown</span>
              </button>
            </div>

            {/* Countdown Exam-Pacing Presets */}
            {state.mode === "countdown" ? (
              <div
                role="group"
                aria-label="Countdown duration presets"
                className="grid grid-cols-4 gap-1.5"
              >
                {COUNTDOWN_PRESETS.map((preset) => {
                  const isActive = state.targetSeconds === preset.seconds
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      data-testid={`practice-timer-preset-${preset.label}`}
                      aria-pressed={isActive}
                      onClick={() => handleSelectPreset(preset.seconds)}
                      className={cn(
                        "cursor-pointer rounded-md border px-2 py-1 font-geist-mono text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                        isActive
                          ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-200 gruvbox:border-emerald-400/50 gruvbox:bg-emerald-950 gruvbox:text-emerald-200"
                          : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 gruvbox:border-neutral-700 gruvbox:bg-neutral-900 gruvbox:text-neutral-200 gruvbox:hover:bg-neutral-800",
                      )}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>

          {/* Hide Clock Toggle */}
          <button
            type="button"
            data-testid="practice-timer-hide-toggle"
            aria-pressed={state.hidden}
            onClick={handleToggleHidden}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-neutral-200/90 bg-neutral-50/80 px-2.5 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white gruvbox:border-neutral-700 gruvbox:bg-neutral-900 gruvbox:text-neutral-200 gruvbox:hover:bg-neutral-800"
          >
            {state.hidden ? (
              <>
                <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Show Clock</span>
              </>
            ) : (
              <>
                <EyeOff className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Hide Clock</span>
              </>
            )}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
