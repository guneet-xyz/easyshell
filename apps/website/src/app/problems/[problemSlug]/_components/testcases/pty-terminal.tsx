"use client"

import "@xterm/xterm/css/xterm.css"

import type { FitAddon } from "@xterm/addon-fit"
import type { Terminal } from "@xterm/xterm"
import { CheckCircle2, Power, RefreshCw, RotateCcw } from "lucide-react"
import moment from "moment"
import { useRouter } from "next/navigation"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type { GradingMode, LiveVerifyResult } from "@easyshell/problems/schema"

import { ReportBugDialog } from "@/components/report-bug-dialog"
import { Button } from "@/components/ui/button"
import { EasyTooltip } from "@/components/ui/tooltip"
import {
  clearDiagnosticContext,
  pushDiagnosticBreadcrumb,
  setDiagnosticContext,
} from "@/lib/client/diagnostics"
import { trackEvent } from "@/lib/client/telemetry"
import { resolveBrowserPtyWsUrl } from "@/lib/pty-ws-url"
import { evaluateLiveSession } from "@/lib/server/actions/evaluate-live-session"
import { getTerminalPtyTicket } from "@/lib/server/actions/get-terminal-pty-ticket"
import { getTerminalSession } from "@/lib/server/actions/get-terminal-session"
import { killTerminalSession } from "@/lib/server/actions/kill-terminal-session"
import { cn } from "@/lib/utils"

import { LiveVerifyResults } from "../submissions/live-verify-results"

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

const PTY_FONT_SIZE_STORAGE_KEY = "easyshell:pty-font-size"
const DEFAULT_PTY_FONT_SIZE = 14
const MIN_PTY_FONT_SIZE = 11
const MAX_PTY_FONT_SIZE = 22

function clampFontSize(size: number): number {
  return Math.min(
    MAX_PTY_FONT_SIZE,
    Math.max(MIN_PTY_FONT_SIZE, Math.round(size)),
  )
}

function readStoredFontSize(): number {
  if (typeof window === "undefined") return DEFAULT_PTY_FONT_SIZE
  try {
    const raw = window.localStorage.getItem(PTY_FONT_SIZE_STORAGE_KEY)
    if (!raw) return DEFAULT_PTY_FONT_SIZE
    const parsed = Number.parseInt(raw, 10)
    if (!Number.isFinite(parsed)) return DEFAULT_PTY_FONT_SIZE
    return clampFontSize(parsed)
  } catch {
    return DEFAULT_PTY_FONT_SIZE
  }
}

function writeStoredFontSize(size: number): void {
  try {
    window.localStorage.setItem(PTY_FONT_SIZE_STORAGE_KEY, String(size))
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
}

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
  gradingMode = "script",
  restarting,
  closing,
  onSessionReplaced,
  onEvaluated,
  hideSubmissionLink = false,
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
  gradingMode?: GradingMode
  restarting: boolean
  closing: boolean
  onSessionReplaced?: (nextSession: ReplacedTerminalSession) => void
  onEvaluated?: (payload: {
    submissionId: number
    result: LiveVerifyResult
  }) => void | Promise<void>
  hideSubmissionLink?: boolean
  handleCloseTerminal: () => void
}) {
  const router = useRouter()
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const wsRef = useRef<WebSocket | null>(null)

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

  const [fontSize, setFontSize] = useState<number>(readStoredFontSize)
  const fontSizeRef = useRef<number>(fontSize)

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
      terminalStatus: status,
    })
  }, [problemSlug, sessionId, status])

  useEffect(() => {
    return () => {
      clearDiagnosticContext([
        "problemSlug",
        "terminalSessionId",
        "terminalStatus",
        "lastEvaluation",
      ])
    }
  }, [])

  const sendResizeOverSocket = useCallback(
    (term: Terminal | null, socket: WebSocket | null) => {
      if (term && socket && socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: "resize",
            cols: term.cols,
            rows: term.rows,
          }),
        )
      }
    },
    [],
  )

  const handleDecreaseFontSize = useCallback(() => {
    setFontSize((prev) => {
      const next = clampFontSize(prev - 1)
      writeStoredFontSize(next)
      return next
    })
  }, [])

  const handleIncreaseFontSize = useCallback(() => {
    setFontSize((prev) => {
      const next = clampFontSize(prev + 1)
      writeStoredFontSize(next)
      return next
    })
  }, [])

  useEffect(() => {
    fontSizeRef.current = fontSize
    const term = termRef.current
    const fitAddon = fitAddonRef.current
    if (!term || !fitAddon) return
    term.options.fontSize = fontSize
    try {
      fitAddon.fit()
      sendResizeOverSocket(term, wsRef.current)
    } catch {
      // Container may be hidden during tab transitions.
    }
  }, [fontSize, sendResizeOverSocket])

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

    pushDiagnosticBreadcrumb({
      category: "terminal",
      message: `Reset sandbox requested for session #${sessionId}`,
      data: { problemSlug, sessionId, testcase },
    })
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
    termRef.current?.writeln("\x1b[90m[Resetting sandbox container...]\x1b[0m")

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
        pushDiagnosticBreadcrumb({
          category: "terminal",
          message: `Reset sandbox failed: ${message}`,
          data: { problemSlug, sessionId },
        })
        trackEvent("terminal.error", {
          problemSlug,
          properties: { sessionId, reason: "reset_no_session" },
        })
        toast.error("Reset failed", { description: message })
        return
      }

      if ("error" in nextSession) {
        setStatus("error")
        setErrorMessage(nextSession.message)
        pushDiagnosticBreadcrumb({
          category: "terminal",
          message: `Reset sandbox rate limited: ${nextSession.message}`,
          data: { problemSlug, sessionId },
        })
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
        description: "Started a fresh container.",
      })
    } catch {
      const message = "Could not reset the sandbox. Please try again."
      setStatus("error")
      setErrorMessage(message)
      pushDiagnosticBreadcrumb({
        category: "terminal",
        message: `Reset sandbox threw error: ${message}`,
        data: { problemSlug, sessionId },
      })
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
    onSessionReplaced,
    problemId,
    problemSlug,
    restarting,
    resetting,
    sessionId,
    testcase,
  ])

  const handleEvaluate = useCallback(async () => {
    if (evaluating) return
    setEvaluating(true)
    try {
      const resp = await evaluateLiveSession({ sessionId })
      if (resp.status === "error") {
        pushDiagnosticBreadcrumb({
          category: "evaluation",
          message: `Live evaluation failed: ${resp.message}`,
          data: { problemSlug, sessionId, errorType: resp.type },
        })
        trackEvent("submission.evaluate", {
          problemSlug,
          properties: { sessionId, ok: false, errorType: resp.type },
        })
        toast.error("Evaluation failed", { description: resp.message })
        return
      }
      setEvaluation({
        submissionId: resp.submissionId,
        result: resp.result,
      })
      setDiagnosticContext({
        lastEvaluation: {
          passed: resp.result.passed,
          score: resp.result.score,
          maxScore: resp.result.max_score,
          submissionId: resp.submissionId,
        },
      })
      pushDiagnosticBreadcrumb({
        category: "evaluation",
        message: `Live evaluation ${resp.result.passed ? "passed" : "failed"} (${resp.result.score}/${resp.result.max_score})`,
        data: {
          problemSlug,
          sessionId,
          submissionId: resp.submissionId,
          passed: resp.result.passed,
        },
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
      if (onEvaluated) {
        await onEvaluated({
          submissionId: resp.submissionId,
          result: resp.result,
        })
      } else {
        if (resp.result.passed) {
          toast.success("All environment checks passed!")
        } else {
          toast.warning(
            `Passed ${resp.result.score} / ${resp.result.max_score} points`,
          )
        }
        router.refresh()
      }
    } catch {
      pushDiagnosticBreadcrumb({
        category: "evaluation",
        message: "Live evaluation request threw an exception",
        data: { problemSlug, sessionId },
      })
      trackEvent("submission.evaluate", {
        problemSlug,
        properties: { sessionId, ok: false, errorType: "network_error" },
      })
      toast.error("Evaluation failed", {
        description: "Could not reach the verification service.",
      })
    } finally {
      setEvaluating(false)
    }
  }, [evaluating, onEvaluated, problemSlug, router, sessionId])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let disposed = false
    let ws: WebSocket | null = null
    let resizeObserver: ResizeObserver | null = null
    let disposeTerminal: (() => void) | null = null

    void (async () => {
      try {
        const [{ Terminal }, { FitAddon }] = await Promise.all([
          import("@xterm/xterm"),
          import("@xterm/addon-fit"),
        ])
        if (disposed) return

        const term = new Terminal({
          cursorBlink: true,
          convertEol: false,
          fontFamily:
            'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
          fontSize: fontSizeRef.current,
          lineHeight: 1.2,
          scrollback: 5000,
          theme: {
            background: "#000000",
            foreground: "#f5f5f5",
            cursor: "#22c55e",
            selectionBackground: "#264f78",
          },
        })
        const fitAddon = new FitAddon()
        term.loadAddon(fitAddon)
        term.open(container)
        fitAddon.fit()
        term.focus()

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

        const sendResize = () => {
          sendResizeOverSocket(term, ws)
        }

        const dataSub = term.onData((data) => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "input", data }))
          }
        })

        resizeObserver = new ResizeObserver(() => {
          try {
            fitAddon.fit()
            sendResize()
          } catch {
            // Container may be hidden during tab transitions.
          }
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
          setErrorMessage("Could not obtain a PTY terminal ticket.")
          pushDiagnosticBreadcrumb({
            category: "terminal",
            message: `PTY ticket fetch failed for session #${sessionId}`,
            data: { problemSlug, sessionId },
          })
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
          setStatus("connected")
          setErrorMessage(null)
          fitAddon.fit()
          sendResize()
          term.focus()
          pushDiagnosticBreadcrumb({
            category: "terminal",
            message: `PTY WebSocket connected (session #${sessionId})`,
            data: { problemSlug, sessionId },
          })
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
              pushDiagnosticBreadcrumb({
                category: "terminal",
                message: `PTY shell exited${exitCode !== undefined ? ` (code ${exitCode})` : ""}`,
                data: { problemSlug, sessionId, exitCode: exitCode ?? null },
              })
              setStatus("exited")
            } else if (msg.type === "error") {
              const detail = msg.message ?? "Terminal error"
              term.writeln(`\r\n\x1b[31m[${detail}]\x1b[0m`)
              setErrorMessage(detail)
              pushDiagnosticBreadcrumb({
                category: "terminal",
                message: `PTY server error: ${detail}`,
                data: { problemSlug, sessionId },
              })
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
          setErrorMessage("WebSocket connection error.")
          pushDiagnosticBreadcrumb({
            category: "terminal",
            message: `PTY WebSocket error (session #${sessionId})`,
            data: { problemSlug, sessionId },
          })
          trackEvent("terminal.error", {
            problemSlug,
            properties: { sessionId, reason: "ws_error" },
          })
        })

        socket.addEventListener("close", (closeEvent) => {
          if (disposed) return
          pushDiagnosticBreadcrumb({
            category: "terminal",
            message: `PTY WebSocket closed (code ${closeEvent.code}${closeEvent.reason ? `: ${closeEvent.reason}` : ""})`,
            data: {
              problemSlug,
              sessionId,
              code: closeEvent.code,
              wasClean: closeEvent.wasClean,
            },
          })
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
        pushDiagnosticBreadcrumb({
          category: "terminal",
          message: `PTY initialization failed: ${msg}`,
          data: { problemSlug, sessionId },
        })
        trackEvent("terminal.error", {
          problemSlug,
          properties: { sessionId, reason: "init_failed" },
        })
      }
    })()

    return () => {
      disposed = true
      resizeObserver?.disconnect()
      if (wsRef.current === ws) wsRef.current = null
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close(1000, "unmount")
      } else if (ws && ws.readyState === WebSocket.CONNECTING) {
        ws.close()
      }
      disposeTerminal?.()
    }
  }, [problemSlug, sessionId, reconnectSeq, sendResizeOverSocket])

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

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3">
      <div className="relative flex min-h-80 min-w-0 flex-1 flex-col overflow-hidden rounded-md border-4 border-neutral-400 bg-black dark:border-neutral-800">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-400">
          <span className="truncate select-none">
            Copy / Paste:{" "}
            <kbd className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 font-geist-mono text-[11px] text-neutral-300">
              {isMac ? "⌘C / ⌘V" : "Ctrl+Shift+C / V"}
            </kbd>
          </span>

          <div className="flex items-center gap-2">
            <div
              className="flex items-center overflow-hidden rounded border border-neutral-800 bg-neutral-900"
              role="group"
              aria-label="Terminal font size"
            >
              <button
                type="button"
                data-testid="pty-font-decrease"
                aria-label="Decrease terminal font size"
                disabled={fontSize <= MIN_PTY_FONT_SIZE}
                onClick={handleDecreaseFontSize}
                className="cursor-pointer px-2 py-0.5 font-geist-mono text-[11px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                A-
              </button>
              <span className="border-x border-neutral-800 px-1.5 py-0.5 font-geist-mono text-[11px] text-neutral-400 select-none">
                {fontSize}px
              </span>
              <button
                type="button"
                data-testid="pty-font-increase"
                aria-label="Increase terminal font size"
                disabled={fontSize >= MAX_PTY_FONT_SIZE}
                onClick={handleIncreaseFontSize}
                className="cursor-pointer px-2 py-0.5 font-geist-mono text-[11px] text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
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
              className="h-7 gap-1.5 border border-neutral-700 bg-neutral-900 px-2.5 text-xs text-neutral-200 hover:bg-neutral-800 hover:text-white"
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

            <ReportBugDialog
              variant="toolbar"
              defaultCategory="terminal"
              problemSlug={problemSlug}
              terminalSessionId={sessionId}
            />
          </div>
        </div>

        <div
          className="min-h-0 flex-1 overflow-hidden p-1.5"
          onClick={() => termRef.current?.focus()}
        >
          <div
            ref={containerRef}
            data-testid="pty-terminal-canvas"
            className="h-full w-full overflow-hidden"
          />
        </div>

        {canReconnect ? (
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300">
            <span className="truncate">
              {errorMessage ??
                (status === "exited"
                  ? "Shell process exited."
                  : "Terminal connection closed.")}
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleReconnect}
              className="h-7 shrink-0 gap-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reconnect
            </Button>
          </div>
        ) : null}
      </div>

      {gradingMode === "live_verify" ? (
        <div className="flex shrink-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200/80 bg-emerald-50/40 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Complete the task in this live container, then run environment
              checks.
            </p>
            <Button
              data-testid="evaluate-environment-btn"
              size="sm"
              disabled={evaluating || busy}
              onClick={() => void handleEvaluate()}
              className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {evaluating ? (
                <>
                  <ImSpinner3 className="h-3.5 w-3.5 animate-spin" />
                  <span>Evaluating...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Evaluate Environment</span>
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
            />
          ) : null}
        </div>
      ) : null}

      <div className="flex shrink-0 items-center gap-2">
        <div className="flex h-10 min-w-0 grow items-center justify-between rounded-md border bg-neutral-100 px-4 text-xs dark:bg-neutral-800">
          <div className="flex min-w-0 flex-col">
            <p className="truncate font-semibold">
              {problemSlug}-{testcase}-session-{activeSession.id}
            </p>
            <p className="text-neutral-400">
              PTY · created {moment(activeSession.createdAt).fromNow()}
            </p>
          </div>
          <div
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-0.5 text-xs font-medium",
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
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md border bg-neutral-100 text-neutral-500 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-neutral-800 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-400"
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
