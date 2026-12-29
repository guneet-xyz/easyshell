"use client"

import "@xterm/xterm/css/xterm.css"

import type { FitAddon } from "@xterm/addon-fit"
import type { ITheme, Terminal } from "@xterm/xterm"
import { CheckCircle2, Power, RefreshCw, RotateCcw } from "lucide-react"
import moment from "moment"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type {
  GradingMode,
  LiveVerifyResult,
  ProblemRuntime,
} from "@easyshell/problems/schema"

import { ReportBugButton } from "@/components/report-bug-button"
import { Button } from "@/components/ui/button"
import { EasyTooltip } from "@/components/ui/tooltip"
import { useTheme } from "@/lib/client"
import { celebrateSubmissionIfEligible } from "@/lib/client/celebration"
import {
  recordDiagnosticError,
  setDiagnosticContext,
} from "@/lib/client/diagnostics"
import { describeLiveCheckError } from "@/lib/client/live-check-error"
import { notifyProblemStatusChange } from "@/lib/client/problem-status-sync"
import {
  clampPtyFontSize,
  DEFAULT_PTY_FONT_FAMILY,
  DEFAULT_PTY_FONT_SIZE,
  MAX_PTY_FONT_SIZE,
  MIN_PTY_FONT_SIZE,
  readStoredPtyFontFamily,
  readStoredPtyFontSize,
  resetStoredPtyFontSize,
  resolvePtyFontFamily,
  subscribePtyFontFamily,
  subscribePtyFontSize,
  waitForPtyFontLoaded,
  writeStoredPtyFontFamily,
  writeStoredPtyFontSize,
  type PtyFontFamilyId,
} from "@/lib/client/pty-font"
import { refreshPage } from "@/lib/client/refresh-page"
import { trackEvent } from "@/lib/client/telemetry"
import { resolveBrowserPtyWsUrl } from "@/lib/pty-ws-url"
import { evaluateLiveSession } from "@/lib/server/actions/evaluate-live-session"
import { getTerminalPtyTicket } from "@/lib/server/actions/get-terminal-pty-ticket"
import { getTerminalSession } from "@/lib/server/actions/get-terminal-session"
import { killTerminalSession } from "@/lib/server/actions/kill-terminal-session"
import { resolvePtyTerminalTheme } from "@/lib/theme"
import { cn } from "@/lib/utils"

import { LiveVerifyResults } from "../submissions/live-verify-results"
import { PtyFontSelector } from "./pty-font-selector"

type ConnectionStatus =
  "connecting" | "connected" | "disconnected" | "exited" | "error"

type PtyServerMessage =
  | { type: "output"; data: string }
  | { type: "exit"; code?: number }
  | { type: "error"; message?: string }

type ReplacedTerminalSession = Extract<
  Awaited<ReturnType<typeof getTerminalSession>>,
  { id: number }
>

const RESIZE_DEBOUNCE_MS = 100

function subscribeNoop(): () => void {
  return () => {}
}

function getIsMacSnapshot(): boolean {
  if (typeof navigator === "undefined") return false
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
}

function getIsMacServerSnapshot(): boolean {
  return false
}

export function PtyTerminal({
  problemId,
  problemSlug,
  testcase,
  session,
  runtime = "alpine-shell",
  gradingMode = "script",
  restarting,
  closing,
  onSessionReplaced,
  onCapacityReached,
  onEvaluated,
  examQuestionId,
  hideSubmissionLink = false,
  disableCelebration = false,
  handleCloseTerminal,
}: {
  problemId: number
  problemSlug: string
  testcase: number
  session: {
    id: number
    createdAt: Date
    expiresAt: Date
  }
  runtime?: ProblemRuntime
  gradingMode?: GradingMode
  restarting: boolean
  closing: boolean
  onSessionReplaced?: (nextSession: ReplacedTerminalSession) => void
  onCapacityReached?: (message: string) => void
  onEvaluated?: (payload: {
    submissionId: number
    result: LiveVerifyResult
  }) => void | Promise<void>
  /** Set if the terminal is for a question of a running exam. */
  examQuestionId?: number
  hideSubmissionLink?: boolean
  disableCelebration?: boolean
  handleCloseTerminal: () => void
}) {
  const { theme } = useTheme()
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const fitRaf1Ref = useRef<number | null>(null)
  const fitRaf2Ref = useRef<number | null>(null)
  const resizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSentSizeRef = useRef<{ cols: number; rows: number } | null>(null)
  const celebrationCleanupRef = useRef<(() => void) | null>(null)
  const terminalThemeRef = useRef<ITheme>(resolvePtyTerminalTheme(theme))

  const [localSession, setLocalSession] = useState<{
    id: number
    createdAt: Date
    expiresAt: Date
  } | null>(null)
  const activeSession = localSession ?? session
  const sessionId = activeSession.id

  const [status, setStatus] = useState<ConnectionStatus>("connecting")
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [reconnectSeq, setReconnectSeq] = useState(0)
  const [resetting, setResetting] = useState(false)

  // Always start with defaults for SSR parity, then lazily hydrate persisted
  // font preferences in useEffect so there are zero hydration warnings.
  const [fontSize, setFontSize] = useState<number>(DEFAULT_PTY_FONT_SIZE)
  const fontSizeRef = useRef<number>(DEFAULT_PTY_FONT_SIZE)
  const [fontFamily, setFontFamily] = useState<PtyFontFamilyId>(
    DEFAULT_PTY_FONT_FAMILY,
  )
  const fontFamilyRef = useRef<PtyFontFamilyId>(DEFAULT_PTY_FONT_FAMILY)

  const isMac = useSyncExternalStore(
    subscribeNoop,
    getIsMacSnapshot,
    getIsMacServerSnapshot,
  )

  const [evaluating, setEvaluating] = useState(false)
  const [evaluation, setEvaluation] = useState<{
    submissionId: number
    result: LiveVerifyResult
  } | null>(null)
  const trackedLaunchSessionRef = useRef<number | null>(null)

  useEffect(() => {
    setDiagnosticContext({
      problemSlug,
      terminalSessionId: sessionId,
    })
  }, [problemSlug, sessionId])

  useEffect(() => {
    return () => {
      celebrationCleanupRef.current?.()
      celebrationCleanupRef.current = null
    }
  }, [])

  // Hydrate stored font preferences lazily on client and sync across tabs / instances.
  useEffect(() => {
    const storedSize = readStoredPtyFontSize()
    fontSizeRef.current = storedSize
    setFontSize(storedSize)

    const storedFamily = readStoredPtyFontFamily()
    fontFamilyRef.current = storedFamily
    setFontFamily(storedFamily)

    const unsubscribeSize = subscribePtyFontSize((nextSize) => {
      fontSizeRef.current = nextSize
      setFontSize(nextSize)
    })
    const unsubscribeFamily = subscribePtyFontFamily((nextFamily) => {
      fontFamilyRef.current = nextFamily
      setFontFamily(nextFamily)
    })

    return () => {
      unsubscribeSize()
      unsubscribeFamily()
    }
  }, [])

  const cancelPendingFit = useCallback(() => {
    if (fitRaf1Ref.current !== null) {
      window.cancelAnimationFrame(fitRaf1Ref.current)
      fitRaf1Ref.current = null
    }
    if (fitRaf2Ref.current !== null) {
      window.cancelAnimationFrame(fitRaf2Ref.current)
      fitRaf2Ref.current = null
    }
  }, [])

  const cancelPendingSocketResize = useCallback(() => {
    if (resizeTimerRef.current !== null) {
      clearTimeout(resizeTimerRef.current)
      resizeTimerRef.current = null
    }
  }, [])

  const sendResizeOverSocket = useCallback(
    (term: Terminal | null, socket: WebSocket | null, force = false) => {
      if (!term || !socket || socket.readyState !== WebSocket.OPEN) return
      const last = lastSentSizeRef.current
      if (
        !force &&
        last &&
        last.cols === term.cols &&
        last.rows === term.rows
      ) {
        return
      }
      lastSentSizeRef.current = { cols: term.cols, rows: term.rows }
      socket.send(
        JSON.stringify({
          type: "resize",
          cols: term.cols,
          rows: term.rows,
        }),
      )
    },
    [],
  )

  const scheduleDebouncedSocketResize = useCallback(
    (term: Terminal | null, socket: WebSocket | null) => {
      cancelPendingSocketResize()
      resizeTimerRef.current = setTimeout(() => {
        resizeTimerRef.current = null
        sendResizeOverSocket(term, socket)
      }, RESIZE_DEBOUNCE_MS)
    },
    [cancelPendingSocketResize, sendResizeOverSocket],
  )

  const scheduleFitAndRefresh = useCallback(
    (options?: { immediateSocket?: boolean; forceSocket?: boolean }) => {
      cancelPendingFit()
      fitRaf1Ref.current = window.requestAnimationFrame(() => {
        fitRaf1Ref.current = null
        fitRaf2Ref.current = window.requestAnimationFrame(() => {
          fitRaf2Ref.current = null
          const container = containerRef.current
          const term = termRef.current
          const fitAddon = fitAddonRef.current
          if (!container || !term || !fitAddon) return
          if (container.clientWidth === 0 || container.clientHeight === 0) {
            return
          }
          try {
            fitAddon.fit()
            if (term.rows > 0) {
              term.refresh(0, Math.max(0, term.rows - 1))
            }
            if (options?.immediateSocket) {
              cancelPendingSocketResize()
              sendResizeOverSocket(term, wsRef.current, options.forceSocket)
            } else {
              scheduleDebouncedSocketResize(term, wsRef.current)
            }
          } catch {
            // Container may be hidden during tab transitions.
          }
        })
      })
    },
    [
      cancelPendingFit,
      cancelPendingSocketResize,
      scheduleDebouncedSocketResize,
      sendResizeOverSocket,
    ],
  )

  const restoreTerminalFocus = useCallback(() => {
    window.requestAnimationFrame(() => {
      termRef.current?.focus()
    })
  }, [])

  const handleDecreaseFontSize = useCallback(() => {
    const next = clampPtyFontSize(fontSizeRef.current - 1)
    fontSizeRef.current = next
    setFontSize(next)
    writeStoredPtyFontSize(next)
    restoreTerminalFocus()
  }, [restoreTerminalFocus])

  const handleIncreaseFontSize = useCallback(() => {
    const next = clampPtyFontSize(fontSizeRef.current + 1)
    fontSizeRef.current = next
    setFontSize(next)
    writeStoredPtyFontSize(next)
    restoreTerminalFocus()
  }, [restoreTerminalFocus])

  const handleResetFontSize = useCallback(() => {
    fontSizeRef.current = DEFAULT_PTY_FONT_SIZE
    setFontSize(DEFAULT_PTY_FONT_SIZE)
    resetStoredPtyFontSize()
    restoreTerminalFocus()
  }, [restoreTerminalFocus])

  const handleSelectFontFamily = useCallback((nextFamily: PtyFontFamilyId) => {
    fontFamilyRef.current = nextFamily
    setFontFamily(nextFamily)
    writeStoredPtyFontFamily(nextFamily)
  }, [])

  useEffect(() => {
    fontSizeRef.current = fontSize
    const term = termRef.current
    if (!term) return
    if (term.options.fontSize !== fontSize) {
      term.options.fontSize = fontSize
    }
    scheduleFitAndRefresh()
  }, [fontSize, scheduleFitAndRefresh])

  // Dynamically switch xterm.js fontFamily without recreating the Terminal
  // instance or dropping the live PTY WebSocket. Waits for webfont load so
  // canvas character cell metrics never glitch or clip full-screen TUI apps.
  useEffect(() => {
    fontFamilyRef.current = fontFamily
    const term = termRef.current
    if (!term) return

    let cancelled = false
    const resolvedFontFamily = resolvePtyFontFamily({ fontId: fontFamily })

    void (async () => {
      await waitForPtyFontLoaded(resolvedFontFamily, {
        fontSize: fontSizeRef.current,
        doc: document,
      })
      if (cancelled) return
      const activeTerm = termRef.current
      if (!activeTerm || activeTerm !== term) return
      if (activeTerm.options.fontFamily !== resolvedFontFamily) {
        activeTerm.options.fontFamily = resolvedFontFamily
        try {
          activeTerm.clearTextureAtlas?.()
        } catch {
          // Non-fatal if renderer texture atlas is unavailable.
        }
        scheduleFitAndRefresh({ immediateSocket: true })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [fontFamily, scheduleFitAndRefresh])

  // Dynamically sync xterm.js 16-color ANSI palette on theme change without
  // recreating the Terminal instance or dropping the live PTY WebSocket.
  useEffect(() => {
    const nextTheme = resolvePtyTerminalTheme(theme)
    terminalThemeRef.current = nextTheme
    const term = termRef.current
    if (!term) return
    term.options.theme = nextTheme
    if (term.rows > 0) {
      term.refresh(0, Math.max(0, term.rows - 1))
    }
  }, [theme])

  const handleReconnect = useCallback(() => {
    setErrorMessage(null)
    setStatus("connecting")
    setReconnectSeq((n) => n + 1)
  }, [])

  const handleResetSandbox = useCallback(async () => {
    if (resetting || restarting || closing) return
    setResetting(true)
    setErrorMessage(null)
    setEvaluation(null)
    setStatus("connecting")

    trackEvent("terminal.reset", {
      problemSlug,
      properties: { sessionId, testcase },
    })

    const currentSocket = wsRef.current
    if (
      currentSocket &&
      (currentSocket.readyState === WebSocket.OPEN ||
        currentSocket.readyState === WebSocket.CONNECTING)
    ) {
      currentSocket.close(1000, "reset")
    }
    termRef.current?.reset()
    const resetTarget =
      runtime === "k8s-cluster"
        ? "Kubernetes VM"
        : runtime === "linux-systemd"
          ? "Linux VM"
          : runtime === "docker-dind"
            ? "sandbox"
            : "container"
    termRef.current?.writeln(
      `\x1b[90m[Resetting sandbox ${resetTarget}...]\x1b[0m`,
    )

    try {
      await killTerminalSession({ sessionId })
      const nextSession = await getTerminalSession({
        problemId,
        testcaseId: testcase,
      })

      if (!nextSession) {
        const message = "Could not start a new sandbox session."
        setStatus("error")
        setErrorMessage(message)
        recordDiagnosticError("terminal", `Reset sandbox failed: ${message}`)
        trackEvent("terminal.error", {
          problemSlug,
          properties: { sessionId, reason: "reset_no_session" },
        })
        toast.error("Reset failed", { description: message })
        return
      }

      if ("error" in nextSession) {
        if (nextSession.error === "capacity_reached") {
          recordDiagnosticError(
            "terminal",
            `Reset sandbox at capacity: ${nextSession.message}`,
          )
          trackEvent("terminal.error", {
            problemSlug,
            properties: { sessionId, reason: "capacity_reached" },
          })
          if (onCapacityReached) {
            onCapacityReached(nextSession.message)
          } else {
            setStatus("error")
            setErrorMessage(nextSession.message)
          }
          return
        }
        if (nextSession.error === "runtime_unavailable") {
          setStatus("error")
          setErrorMessage(nextSession.message)
          recordDiagnosticError(
            "terminal",
            `Reset sandbox runner unavailable (${nextSession.runtime ?? "unknown"}): ${nextSession.message}`,
          )
          trackEvent("terminal.error", {
            problemSlug,
            properties: {
              sessionId,
              reason: "runtime_unavailable",
              runtime: nextSession.runtime ?? "unknown",
            },
          })
          toast.error(nextSession.title, {
            description: nextSession.message,
          })
          return
        }
        setStatus("error")
        setErrorMessage(nextSession.message)
        recordDiagnosticError(
          "terminal",
          `Reset sandbox rate limited: ${nextSession.message}`,
        )
        toast.error("Rate limit reached", {
          description: nextSession.message,
        })
        return
      }

      if (onSessionReplaced) {
        setLocalSession(null)
        onSessionReplaced(nextSession)
      } else {
        setLocalSession(nextSession)
      }
      setReconnectSeq((n) => n + 1)
      toast.success("Sandbox reset", {
        description: `Started a fresh ${resetTarget}.`,
      })
    } catch {
      const message = "Could not reset the sandbox. Please try again."
      setStatus("error")
      setErrorMessage(message)
      recordDiagnosticError("terminal", `Reset sandbox threw error: ${message}`)
      trackEvent("terminal.error", {
        problemSlug,
        properties: { sessionId, reason: "reset_exception" },
      })
      toast.error("Reset failed", { description: message })
    } finally {
      setResetting(false)
    }
  }, [
    closing,
    onCapacityReached,
    onSessionReplaced,
    problemId,
    problemSlug,
    restarting,
    resetting,
    runtime,
    sessionId,
    testcase,
  ])

  const handleEvaluate = useCallback(async () => {
    if (evaluating) return
    setEvaluating(true)
    try {
      const resp = await evaluateLiveSession({ sessionId, examQuestionId })
      if (resp.status === "error") {
        recordDiagnosticError(
          "evaluation",
          `Live evaluation failed: ${resp.message}`,
        )
        trackEvent("submission.evaluate", {
          problemSlug,
          properties: { sessionId, ok: false, errorType: resp.type },
        })
        if (resp.type === "rate_limited") {
          toast.error("Slow down", { description: resp.message })
        } else if (resp.type === "evaluation_in_progress") {
          toast.warning("Evaluation already running", {
            description: resp.message,
          })
        } else {
          const { title, description } = describeLiveCheckError(resp)
          toast.error(title, { description })
        }
        return
      }
      setEvaluation({
        submissionId: resp.submissionId,
        result: resp.result,
      })
      setDiagnosticContext({
        problemSlug,
        terminalSessionId: sessionId,
        lastSubmissionId: resp.submissionId,
      })
      trackEvent("submission.evaluate", {
        problemSlug,
        properties: {
          sessionId,
          ok: true,
          passed: resp.result.passed,
          score: resp.result.score,
          maxScore: resp.result.max_score,
        },
      })

      if (resp.result.passed) {
        const cleanup = celebrateSubmissionIfEligible({
          submissionId: resp.submissionId,
          passed: resp.result.passed,
          disableCelebration: disableCelebration || hideSubmissionLink,
        })
        if (cleanup) {
          celebrationCleanupRef.current?.()
          celebrationCleanupRef.current = cleanup
        }
      }

      if (onEvaluated) {
        await onEvaluated({
          submissionId: resp.submissionId,
          result: resp.result,
        })
      } else {
        notifyProblemStatusChange(
          problemSlug,
          resp.result.passed ? "solved" : "attempted",
          { firstTry: Boolean(resp.firstTry) },
        )
        if (resp.result.passed) {
          toast.success(
            resp.firstTry
              ? "All environment checks passed — First Try!"
              : "All environment checks passed!",
          )
        } else {
          toast.warning(
            `Passed ${resp.result.score} / ${resp.result.max_score} points`,
          )
        }
        void refreshPage()
      }
    } catch {
      recordDiagnosticError(
        "evaluation",
        "Live evaluation request threw an exception",
      )
      trackEvent("submission.evaluate", {
        problemSlug,
        properties: { sessionId, ok: false, errorType: "network_error" },
      })
      const { title, description } = describeLiveCheckError()
      toast.error(title, { description })
    } finally {
      setEvaluating(false)
    }
  }, [
    disableCelebration,
    evaluating,
    examQuestionId,
    hideSubmissionLink,
    onEvaluated,
    problemSlug,
    sessionId,
  ])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let disposed = false
    let ws: WebSocket | null = null
    let resizeObserver: ResizeObserver | null = null
    let disposeTerminal: (() => void) | null = null

    lastSentSizeRef.current = null

    void (async () => {
      try {
        const [{ Terminal }, { FitAddon }] = await Promise.all([
          import("@xterm/xterm"),
          import("@xterm/addon-fit"),
        ])
        if (disposed) return

        const initialFontFamilyId = fontFamilyRef.current
        const resolvedFontFamily = resolvePtyFontFamily({
          fontId: initialFontFamilyId,
        })

        // Wait for the selected web font before measuring xterm canvas glyph
        // cells so the initial fit computes exact cols/rows without drift.
        await waitForPtyFontLoaded(resolvedFontFamily, {
          fontSize: fontSizeRef.current,
          doc: document,
        })
        if (disposed) return

        const term = new Terminal({
          cursorBlink: true,
          convertEol: false,
          fontFamily: resolvedFontFamily,
          fontSize: fontSizeRef.current,
          lineHeight: 1.2,
          scrollback: 5000,
          theme: { ...terminalThemeRef.current },
        })
        const fitAddon = new FitAddon()
        term.loadAddon(fitAddon)
        term.open(container)

        term.attachCustomKeyEventHandler((event) => {
          if (event.type !== "keydown") return true
          if (
            event.ctrlKey &&
            event.shiftKey &&
            !event.altKey &&
            !event.metaKey
          ) {
            const key = event.key.toLowerCase()
            if (key === "c") {
              const selection = term.getSelection()
              if (selection && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(selection).catch(() => {})
              }
              return false
            }
            if (key === "v") {
              return false
            }
          }
          return true
        })

        termRef.current = term
        fitAddonRef.current = fitAddon
        disposeTerminal = () => {
          if (termRef.current === term) termRef.current = null
          if (fitAddonRef.current === fitAddon) fitAddonRef.current = null
          term.dispose()
        }

        // Ensure any font size, font family, or theme change that arrived
        // during async init is applied cleanly.
        if (term.options.fontSize !== fontSizeRef.current) {
          term.options.fontSize = fontSizeRef.current
        }
        if (fontFamilyRef.current !== initialFontFamilyId) {
          const latestFontFamilyId = fontFamilyRef.current
          const latestFontFamily = resolvePtyFontFamily({
            fontId: latestFontFamilyId,
          })
          await waitForPtyFontLoaded(latestFontFamily, {
            fontSize: fontSizeRef.current,
            doc: document,
          })
          if (disposed || termRef.current !== term) return
          if (
            fontFamilyRef.current === latestFontFamilyId &&
            term.options.fontFamily !== latestFontFamily
          ) {
            term.options.fontFamily = latestFontFamily
            try {
              term.clearTextureAtlas?.()
            } catch {
              // Non-fatal if renderer texture atlas is unavailable.
            }
          }
        }
        term.options.theme = { ...terminalThemeRef.current }
        scheduleFitAndRefresh()
        term.focus()

        const dataSub = term.onData((data) => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "input", data }))
          }
        })

        resizeObserver = new ResizeObserver(() => {
          scheduleFitAndRefresh()
        })
        resizeObserver.observe(container)

        setStatus("connecting")
        setErrorMessage(null)

        const ticketResp = await getTerminalPtyTicket({ sessionId })
        if (disposed) {
          dataSub.dispose()
          return
        }
        if (!ticketResp) {
          setStatus("error")
          setErrorMessage(
            "Runner disconnected — click Reset Sandbox to launch a fresh terminal.",
          )
          recordDiagnosticError(
            "terminal",
            `PTY ticket fetch failed for session #${sessionId}`,
          )
          trackEvent("terminal.error", {
            problemSlug,
            properties: { sessionId, reason: "ticket_failed" },
          })
          term.writeln(
            "\r\n\x1b[31m[Unable to authenticate terminal session]\x1b[0m",
          )
          dataSub.dispose()
          return
        }

        const wsUrl = resolveBrowserPtyWsUrl(ticketResp.wsUrl, window.location)
        const socket = new WebSocket(wsUrl)
        ws = socket
        wsRef.current = socket

        socket.addEventListener("open", () => {
          if (disposed) return
          lastSentSizeRef.current = null
          setStatus("connected")
          setErrorMessage(null)
          scheduleFitAndRefresh({ immediateSocket: true, forceSocket: true })
          term.focus()
          if (trackedLaunchSessionRef.current !== sessionId) {
            trackedLaunchSessionRef.current = sessionId
            trackEvent("terminal.launch", {
              problemSlug,
              properties: { sessionId, mode: "pty" },
            })
          }
        })

        socket.addEventListener("message", (event) => {
          if (disposed) return
          const raw = typeof event.data === "string" ? event.data : ""
          if (!raw) return
          try {
            const msg = JSON.parse(raw) as PtyServerMessage
            if (msg.type === "output" && typeof msg.data === "string") {
              term.write(msg.data)
            } else if (msg.type === "exit") {
              const exitCode =
                typeof msg.code === "number" ? msg.code : undefined
              term.writeln(
                `\r\n\x1b[33m[Shell exited${exitCode !== undefined ? ` with code ${exitCode}` : ""}]\x1b[0m`,
              )
              setStatus("exited")
            } else if (msg.type === "error") {
              const detail = msg.message ?? "Terminal error"
              term.writeln(`\r\n\x1b[31m[${detail}]\x1b[0m`)
              setErrorMessage(detail)
              recordDiagnosticError("terminal", `PTY server error: ${detail}`)
              trackEvent("terminal.error", {
                problemSlug,
                properties: { sessionId, reason: "server_error" },
              })
            }
          } catch {
            term.write(raw)
          }
        })

        socket.addEventListener("error", () => {
          if (disposed) return
          setStatus("error")
          setErrorMessage(
            (prev) =>
              prev ??
              "Runner disconnected — click Reset Sandbox to launch a fresh terminal.",
          )
          recordDiagnosticError(
            "terminal",
            `PTY WebSocket error (session #${sessionId})`,
          )
          trackEvent("terminal.error", {
            problemSlug,
            properties: { sessionId, reason: "ws_error" },
          })
        })

        socket.addEventListener("close", () => {
          if (disposed) return
          setStatus((prev) =>
            prev === "exited" || prev === "error" ? prev : "disconnected",
          )
        })
      } catch (err: unknown) {
        if (disposed) return
        const msg =
          err instanceof Error ? err.message : "Failed to initialize terminal"
        setStatus("error")
        setErrorMessage(msg)
        recordDiagnosticError("terminal", `PTY initialization failed: ${msg}`)
        trackEvent("terminal.error", {
          problemSlug,
          properties: { sessionId, reason: "init_failed" },
        })
      }
    })()

    return () => {
      disposed = true
      cancelPendingFit()
      cancelPendingSocketResize()
      lastSentSizeRef.current = null
      resizeObserver?.disconnect()
      if (wsRef.current === ws) wsRef.current = null
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close(1000, "unmount")
      } else if (ws && ws.readyState === WebSocket.CONNECTING) {
        ws.close()
      }
      disposeTerminal?.()
    }
  }, [
    cancelPendingFit,
    cancelPendingSocketResize,
    problemSlug,
    reconnectSeq,
    scheduleFitAndRefresh,
    sessionId,
  ])

  const statusMeta = {
    connecting: {
      label: "connecting",
      dotClass: "bg-amber-400 animate-pulse",
      pillClass:
        "border-amber-200 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
    connected: {
      label: "connected",
      dotClass: "bg-emerald-500",
      pillClass:
        "border-emerald-200 bg-emerald-100 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    disconnected: {
      label: "disconnected",
      dotClass: "bg-red-500",
      pillClass:
        "border-red-200 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300",
    },
    exited: {
      label: "exited",
      dotClass: "bg-amber-500",
      pillClass:
        "border-amber-200 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
    error: {
      label: "error",
      dotClass: "bg-red-500",
      pillClass:
        "border-red-200 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300",
    },
  }[status]

  const busy = resetting || restarting || closing
  const canReconnect =
    !resetting &&
    (status === "disconnected" || status === "exited" || status === "error")
  const rawSessionIdentifier = `${problemSlug}-${testcase}-session-${activeSession.id}`

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[#fafafa] shadow-xs dark:border-neutral-800 dark:bg-black">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-neutral-200 bg-neutral-100/90 px-2.5 py-1.5 text-xs text-neutral-600 dark:border-neutral-800/90 dark:bg-neutral-950 dark:text-neutral-400">
          <div className="hidden min-w-0 items-center gap-2 select-none sm:inline-flex">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="hidden xl:inline">Copy / Paste</span>
              <kbd className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-geist-mono text-[11px] text-neutral-700 dark:border-neutral-700/80 dark:bg-neutral-900 dark:text-neutral-300">
                {isMac ? "⌘C / ⌘V" : "Ctrl+Shift+C / V"}
              </kbd>
            </span>

            <span
              aria-hidden="true"
              className="hidden h-3 w-px shrink-0 bg-neutral-300 lg:inline-block dark:bg-neutral-700/80"
            />

            <span
              data-testid="pty-cancel-shortcut-hint"
              title="Press Ctrl+C to cancel an open multi-line (> ) prompt or stop a running command"
              className="hidden items-center gap-1.5 whitespace-nowrap lg:inline-flex"
            >
              <span>Cancel</span>
              <kbd className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 font-geist-mono text-[11px] text-neutral-700 dark:border-neutral-700/80 dark:bg-neutral-900 dark:text-neutral-300">
                Ctrl+C
              </kbd>
            </span>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <PtyFontSelector
              value={fontFamily}
              onChange={handleSelectFontFamily}
              onRestoreFocus={restoreTerminalFocus}
            />

            <div
              className="flex items-center overflow-hidden rounded-md border border-neutral-300 bg-white dark:border-neutral-800 dark:bg-neutral-900"
              role="group"
              aria-label="Terminal font size"
            >
              <button
                type="button"
                data-testid="pty-font-decrease"
                aria-label="Decrease terminal font size"
                disabled={fontSize <= MIN_PTY_FONT_SIZE}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleDecreaseFontSize}
                className="cursor-pointer px-2 py-0.5 font-geist-mono text-[11px] text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 disabled:cursor-not-allowed disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                A-
              </button>
              <button
                type="button"
                data-testid="pty-font-reset"
                aria-label={`Reset font size to ${DEFAULT_PTY_FONT_SIZE}px`}
                title={`Reset font size to ${DEFAULT_PTY_FONT_SIZE}px`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleResetFontSize}
                className={cn(
                  "cursor-pointer border-x border-neutral-200 px-1.5 py-0.5 font-geist-mono text-[11px] transition-colors select-none hover:bg-neutral-100 hover:text-neutral-950 dark:border-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-white",
                  fontSize === DEFAULT_PTY_FONT_SIZE
                    ? "text-neutral-600 dark:text-neutral-400"
                    : "text-emerald-700 dark:text-emerald-400",
                )}
              >
                {fontSize}px
              </button>
              <button
                type="button"
                data-testid="pty-font-increase"
                aria-label="Increase terminal font size"
                disabled={fontSize >= MAX_PTY_FONT_SIZE}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleIncreaseFontSize}
                className="cursor-pointer px-2 py-0.5 font-geist-mono text-[11px] text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 disabled:cursor-not-allowed disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
              >
                A+
              </button>
            </div>

            <Button
              type="button"
              data-testid="reset-sandbox-btn"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void handleResetSandbox()}
              className="h-7 gap-1.5 border border-neutral-300 bg-white px-2.5 text-xs whitespace-nowrap text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 dark:border-neutral-700/80 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              {resetting ? (
                <>
                  <ImSpinner3 className="h-3.5 w-3.5 animate-spin" />
                  <span>Resetting...</span>
                </>
              ) : (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Sandbox</span>
                </>
              )}
            </Button>

            <ReportBugButton
              variant="terminal"
              problemSlug={problemSlug}
              terminalSessionId={sessionId}
              lastSubmissionId={evaluation?.submissionId ?? null}
            />
          </div>
        </div>

        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden p-1.5"
          onClick={() => termRef.current?.focus()}
        >
          <div
            ref={containerRef}
            data-testid="pty-terminal-canvas"
            className="min-h-0 w-full flex-1 overflow-hidden"
          />
        </div>

        {canReconnect ? (
          <div
            data-testid="pty-disconnect-bar"
            className="flex shrink-0 items-center justify-between gap-3 border-t border-neutral-200 bg-neutral-100 px-3 py-2 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300"
          >
            <span className="truncate">
              {errorMessage ??
                (status === "exited"
                  ? "Shell process exited."
                  : "Runner disconnected — click Reset Sandbox to launch a fresh terminal.")}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void handleResetSandbox()}
                className="h-7 shrink-0 gap-1.5 border border-neutral-300 bg-white text-xs text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Sandbox
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleReconnect}
                className="h-7 shrink-0 gap-1.5 border border-neutral-300 bg-white text-xs text-neutral-900 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reconnect
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {gradingMode === "live_verify" ? (
        <div className="flex shrink-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Ready to grade? Click Submit &amp; Evaluate to run live checks and
              record a submission.
            </p>
            <Button
              data-testid="evaluate-environment-btn"
              size="sm"
              disabled={evaluating || busy}
              onClick={() => void handleEvaluate()}
              className="gap-1.5 bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
            >
              {evaluating ? (
                <>
                  <ImSpinner3 className="h-3.5 w-3.5 animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Submit &amp; Evaluate</span>
                </>
              )}
            </Button>
          </div>
          {evaluation ? (
            <LiveVerifyResults
              result={evaluation.result}
              submissionId={
                hideSubmissionLink ? undefined : evaluation.submissionId
              }
              problemSlug={hideSubmissionLink ? undefined : problemSlug}
              className="max-h-48 overflow-y-auto"
            />
          ) : null}
        </div>
      ) : null}

      <div className="flex shrink-0 items-center gap-2">
        <div className="flex h-9 min-w-0 grow items-center justify-between gap-2 rounded-lg border border-border bg-card/60 px-3 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span
              title={rawSessionIdentifier}
              className="truncate font-geist-mono font-medium text-foreground"
            >
              Session #{activeSession.id}
            </span>
            <span className="hidden truncate text-muted-foreground sm:inline">
              · PTY · {moment(activeSession.createdAt).fromNow()}
            </span>
          </div>
          <div
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
              statusMeta.pillClass,
            )}
          >
            <span
              className={cn("size-1.5 rounded-full", statusMeta.dotClass)}
            />
            <span>{statusMeta.label}</span>
          </div>
        </div>

        <EasyTooltip tip="Close Terminal">
          <button
            type="button"
            aria-label="Close terminal"
            disabled={busy}
            onClick={handleCloseTerminal}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-card/60 text-muted-foreground transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-400"
          >
            {closing ? (
              <ImSpinner3 className="h-4 w-4 animate-spin" />
            ) : (
              <Power className="h-4 w-4" />
            )}
          </button>
        </EasyTooltip>
      </div>
    </div>
  )
}
