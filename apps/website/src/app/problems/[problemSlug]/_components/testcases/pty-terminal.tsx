"use client"

import "@xterm/xterm/css/xterm.css"

import { CheckCircle2, Power, RefreshCw, RotateCcw } from "lucide-react"
import moment from "moment"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type { GradingMode, LiveVerifyResult } from "@easyshell/problems/schema"

import { Button } from "@/components/ui/button"
import { EasyTooltip } from "@/components/ui/tooltip"
import { evaluateLiveSession } from "@/lib/server/actions/evaluate-live-session"
import { getTerminalPtyTicket } from "@/lib/server/actions/get-terminal-pty-ticket"
import { cn } from "@/lib/utils"

import { LiveVerifyResults } from "../submissions/live-verify-results"

type ConnectionStatus =
  "connecting" | "connected" | "disconnected" | "exited" | "error"

type PtyServerMessage =
  | { type: "output"; data: string }
  | { type: "exit"; code?: number }
  | { type: "error"; message?: string }

export function PtyTerminal({
  problemSlug,
  testcase,
  session,
  gradingMode = "script",
  restarting,
  closing,
  handleRestartTerminal,
  handleCloseTerminal,
}: {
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
  handleRestartTerminal: () => void
  handleCloseTerminal: () => void
}) {
  const router = useRouter()
  const containerRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<ConnectionStatus>("connecting")
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [reconnectSeq, setReconnectSeq] = useState(0)

  const [evaluating, setEvaluating] = useState(false)
  const [evaluation, setEvaluation] = useState<{
    submissionId: number
    result: LiveVerifyResult
  } | null>(null)

  const sessionId = session.id

  const handleReconnect = useCallback(() => {
    setErrorMessage(null)
    setStatus("connecting")
    setReconnectSeq((n) => n + 1)
  }, [])

  const handleEvaluate = useCallback(async () => {
    if (evaluating) return
    setEvaluating(true)
    try {
      const resp = await evaluateLiveSession({ sessionId })
      if (resp.status === "error") {
        toast.error("Evaluation failed", { description: resp.message })
        return
      }
      setEvaluation({
        submissionId: resp.submissionId,
        result: resp.result,
      })
      if (resp.result.passed) {
        toast.success("All environment checks passed!")
      } else {
        toast.warning(
          `Passed ${resp.result.score} / ${resp.result.max_score} points`,
        )
      }
      router.refresh()
    } catch {
      toast.error("Evaluation failed", {
        description: "Could not reach the verification service.",
      })
    } finally {
      setEvaluating(false)
    }
  }, [evaluating, router, sessionId])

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
          fontSize: 14,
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

        disposeTerminal = () => {
          term.dispose()
        }

        const sendResize = () => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: "resize",
                cols: term.cols,
                rows: term.rows,
              }),
            )
          }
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
          term.writeln(
            "\r\n\x1b[31m[Unable to authenticate terminal session]\x1b[0m",
          )
          dataSub.dispose()
          return
        }

        const socket = new WebSocket(ticketResp.wsUrl)
        ws = socket

        socket.addEventListener("open", () => {
          if (disposed) return
          setStatus("connected")
          setErrorMessage(null)
          fitAddon.fit()
          sendResize()
          term.focus()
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
            }
          } catch {
            term.write(raw)
          }
        })

        socket.addEventListener("error", () => {
          if (disposed) return
          setStatus("error")
          setErrorMessage("WebSocket connection error.")
        })

        socket.addEventListener("close", () => {
          if (disposed) return
          setStatus((prev) =>
            prev === "exited" || prev === "error" ? prev : "disconnected",
          )
        })
      } catch (err: unknown) {
        if (disposed) return
        setStatus("error")
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to initialize terminal",
        )
      }
    })()

    return () => {
      disposed = true
      resizeObserver?.disconnect()
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close(1000, "unmount")
      } else if (ws && ws.readyState === WebSocket.CONNECTING) {
        ws.close()
      }
      disposeTerminal?.()
    }
  }, [sessionId, reconnectSeq])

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

  const canReconnect =
    status === "disconnected" || status === "exited" || status === "error"

  return (
    <div className="flex h-full min-w-0 flex-col gap-3">
      <div className="relative flex min-h-80 min-w-0 grow flex-col overflow-hidden rounded-md border-4 border-neutral-400 bg-black dark:border-neutral-800">
        <div
          ref={containerRef}
          data-testid="pty-terminal-canvas"
          className="h-full min-h-72 w-full grow p-1.5"
        />

        {canReconnect ? (
          <div className="flex items-center justify-between gap-3 border-t border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300">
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
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200/80 bg-emerald-50/40 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Complete the task in this live container, then run environment
              checks.
            </p>
            <Button
              data-testid="evaluate-environment-btn"
              size="sm"
              disabled={evaluating || restarting || closing}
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
              submissionId={evaluation.submissionId}
              problemSlug={problemSlug}
            />
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <div className="flex h-10 min-w-0 grow items-center justify-between rounded-md border bg-neutral-100 px-4 text-xs dark:bg-neutral-800">
          <div className="flex min-w-0 flex-col">
            <p className="truncate font-semibold">
              {problemSlug}-{testcase}-session-{session.id}
            </p>
            <p className="text-neutral-400">
              PTY · created {moment(session.createdAt).fromNow()}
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

        <EasyTooltip tip="Restart Terminal">
          <button
            type="button"
            aria-label="Restart terminal"
            disabled={restarting || closing}
            onClick={handleRestartTerminal}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md border bg-neutral-100 text-neutral-500 transition-colors hover:border-neutral-300 hover:bg-neutral-200 hover:text-neutral-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-neutral-800 dark:hover:border-neutral-600 dark:hover:bg-neutral-700 dark:hover:text-neutral-100"
          >
            {restarting ? (
              <ImSpinner3 className="h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="h-4 w-4" />
            )}
          </button>
        </EasyTooltip>

        <EasyTooltip tip="Close Terminal">
          <button
            type="button"
            aria-label="Close terminal"
            disabled={closing || restarting}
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
