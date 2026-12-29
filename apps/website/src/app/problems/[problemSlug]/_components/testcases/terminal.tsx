"use client"

import {
  BookOpen,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  Power,
  RefreshCw,
  Terminal as TerminalIcon,
  X,
} from "lucide-react"
import moment from "moment"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { BsGearWideConnected } from "react-icons/bs"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type {
  GradingMode,
  LiveVerifyResult,
  ProblemRuntime,
  TerminalMode,
} from "@easyshell/problems/schema"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Slider } from "@/components/ui/slider"
import { EasyTooltip } from "@/components/ui/tooltip"
import { authClient } from "@/lib/auth-client"
import { celebrateSubmissionIfEligible } from "@/lib/client/celebration"
import {
  recordDiagnosticError,
  setDiagnosticContext,
} from "@/lib/client/diagnostics"
import { describeLiveCheckError } from "@/lib/client/live-check-error"
import { notifyProblemStatusChange } from "@/lib/client/problem-status-sync"
import { refreshPage } from "@/lib/client/refresh-page"
import { trackEvent } from "@/lib/client/telemetry"
import { evaluateLiveSession } from "@/lib/server/actions/evaluate-live-session"
import {
  getActiveTerminalSessions,
  type ActiveTerminalSessionSummary,
} from "@/lib/server/actions/get-active-terminal-sessions"
import { getTerminalSession } from "@/lib/server/actions/get-terminal-session"
import { isSessionAlive } from "@/lib/server/actions/is-session-alive"
import { killTerminalSession } from "@/lib/server/actions/kill-terminal-session"
import { killTerminalSessions } from "@/lib/server/actions/kill-terminal-sessions"
import { submitTerminalSessionCommand } from "@/lib/server/actions/submit-terminal-session-command"
import {
  createCapacityRetryState,
  isAutoRetryExhausted,
  recordCapacityRetryFailed,
  startManualCapacityRetry,
  tickCapacityRetryState,
  toggleCapacityRetryPaused,
  type CapacityRetryState,
} from "@/lib/terminal-capacity"
import { cn } from "@/lib/utils"

import { LiveVerifyResults } from "../submissions/live-verify-results"
import { PtyTerminal } from "./pty-terminal"

type TerminalSession = Extract<
  Awaited<ReturnType<typeof getTerminalSession>>,
  { id: number }
>

type TerminalState =
  | { status: "loading" }
  | { status: "ready"; session: TerminalSession }
  | { status: "closed" }
  | { status: "limit_reached" }
  | {
      status: "capacity_reached"
      message: string
      retry: CapacityRetryState
    }
  | { status: "error"; title?: string; message: string }

export interface TerminalLaunchCopy {
  heading: string
  description: string
  resetBanner: string
  resetToast: string
}

export function getTerminalLaunchCopy(
  runtime: ProblemRuntime = "alpine-shell",
): TerminalLaunchCopy {
  switch (runtime) {
    case "k8s-cluster":
      return {
        heading: "Try it in a live Kubernetes sandbox",
        description:
          "Launch an isolated k3s Kubernetes VM for this lab and run kubectl or shell commands right in your browser — no sign-up required.",
        resetBanner: "[Resetting sandbox Kubernetes VM...]",
        resetToast: "Started a fresh Kubernetes VM.",
      }
    case "linux-systemd":
      return {
        heading: "Try it in a live Linux VM",
        description:
          "Launch an isolated Linux VM with real systemd for this lab and run commands right in your browser — no sign-up required.",
        resetBanner: "[Resetting sandbox Linux VM...]",
        resetToast: "Started a fresh Linux VM.",
      }
    case "docker-dind":
      return {
        heading: "Try it in a live Docker sandbox",
        description:
          "Launch an isolated Docker sandbox for this lab and run commands right in your browser — no sign-up required.",
        resetBanner: "[Resetting sandbox environment...]",
        resetToast: "Started a fresh sandbox.",
      }
    case "linux-container":
    case "alpine-shell":
    default:
      return {
        heading: "Try it in a live Linux sandbox",
        description:
          "Launch an isolated Linux container for this testcase and run shell commands right in your browser — no sign-up required.",
        resetBanner: "[Resetting sandbox container...]",
        resetToast: "Started a fresh container.",
      }
  }
}

export function getTerminalTabLabel(
  gradingMode: GradingMode = "script",
): string {
  return gradingMode === "live_verify" ? "Terminal" : "Terminal & Tests"
}

export function TestcaseTerminal({
  problemId,
  problemSlug,
  testcase,
  runtime = "alpine-shell",
  terminalMode = "pty",
  gradingMode = "script",
  isAuthenticated,
  isAnonymous,
  onAnonymousSessionStarted,
  onEvaluated,
  examQuestionId,
  hideSubmissionLink = false,
  disableCelebration = false,
}: {
  problemId: number
  problemSlug: string
  testcase: number
  runtime?: ProblemRuntime
  terminalMode?: TerminalMode
  gradingMode?: GradingMode
  isAuthenticated: boolean
  isAnonymous: boolean
  onAnonymousSessionStarted?: () => void
  onEvaluated?: (payload: {
    submissionId: number
    result: LiveVerifyResult
  }) => void | Promise<void>
  /** Set if the terminal is for a question of a running exam. */
  examQuestionId?: number
  hideSubmissionLink?: boolean
  disableCelebration?: boolean
}) {
  const targetKey = `${problemId}:${testcase}`
  const maxActiveSessions = isAnonymous ? 1 : 5
  const [entry, setEntry] = useState<{ key: string; state: TerminalState }>({
    key: targetKey,
    state: { status: "loading" },
  })
  const [launching, setLaunching] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [closing, setClosing] = useState(false)
  const requestIdRef = useRef(0)
  const capacityRetryInFlightRef = useRef(false)

  const state: TerminalState =
    entry.key === targetKey ? entry.state : { status: "loading" }

  const fetchSessionState = useCallback(
    async (options?: { isCapacityRetry?: boolean }): Promise<TerminalState> => {
      try {
        const session = await getTerminalSession({
          problemId,
          testcaseId: testcase,
        })
        if (!session) {
          toast.error("Could not open a terminal", {
            description: isAnonymous
              ? "Guest sessions can have 1 open terminal at a time. Close it or sign in for up to 5."
              : "You can have up to 5 open terminals. Close one and try again.",
          })
          return { status: "limit_reached" }
        }
        if ("error" in session) {
          if (session.error === "capacity_reached") {
            if (!options?.isCapacityRetry) {
              recordDiagnosticError(
                "terminal",
                `Terminal sandboxes at capacity: ${session.message}`,
              )
              trackEvent("terminal.error", {
                problemSlug,
                properties: { testcase, reason: "capacity_reached" },
              })
            }
            return {
              status: "capacity_reached",
              message: session.message,
              retry: createCapacityRetryState(),
            }
          }
          if (session.error === "runtime_unavailable") {
            recordDiagnosticError(
              "terminal",
              `Terminal runner unavailable (${session.runtime ?? "unknown"}): ${session.message}`,
            )
            trackEvent("terminal.error", {
              problemSlug,
              properties: {
                testcase,
                reason: "runtime_unavailable",
                runtime: session.runtime ?? "unknown",
              },
            })
            return {
              status: "error",
              title: session.title,
              message: session.message,
            }
          }
          recordDiagnosticError(
            "terminal",
            `Terminal session rate limited: ${session.message}`,
          )
          trackEvent("terminal.error", {
            problemSlug,
            properties: { testcase, reason: "rate_limited" },
          })
          toast.error("Rate limit reached", {
            description: session.message,
          })
          return { status: "error", message: session.message }
        }
        return { status: "ready", session }
      } catch {
        const message =
          "The terminal service is unavailable. Try again shortly."
        recordDiagnosticError(
          "terminal",
          `Terminal session creation failed: ${message}`,
        )
        trackEvent("terminal.error", {
          problemSlug,
          properties: { testcase, reason: "service_unavailable" },
        })
        toast.error("Could not open a terminal", {
          description: message,
        })
        return { status: "error", message }
      }
    },
    [problemId, problemSlug, testcase, isAnonymous],
  )

  const reloadSession = useCallback(async () => {
    capacityRetryInFlightRef.current = false
    const requestId = ++requestIdRef.current
    setEntry({ key: targetKey, state: { status: "loading" } })
    const nextState = await fetchSessionState()
    if (requestIdRef.current !== requestId) return
    setEntry({ key: targetKey, state: nextState })
  }, [fetchSessionState, targetKey])

  const runCapacityRetry = useCallback(
    async (kind: "auto" | "manual") => {
      if (capacityRetryInFlightRef.current) return
      capacityRetryInFlightRef.current = true
      const requestId = ++requestIdRef.current

      if (kind === "manual") {
        setEntry((prev) => {
          if (
            prev.key !== targetKey ||
            prev.state.status !== "capacity_reached"
          ) {
            return prev
          }
          return {
            key: prev.key,
            state: {
              ...prev.state,
              retry: startManualCapacityRetry(prev.state.retry),
            },
          }
        })
      }

      try {
        const nextState = await fetchSessionState({ isCapacityRetry: true })
        if (requestIdRef.current !== requestId) return
        setEntry((prev) => {
          if (prev.key !== targetKey) return prev
          if (nextState.status === "capacity_reached") {
            const baseRetry =
              prev.state.status === "capacity_reached"
                ? prev.state.retry
                : createCapacityRetryState()
            return {
              key: prev.key,
              state: {
                status: "capacity_reached",
                message: nextState.message,
                retry: recordCapacityRetryFailed(baseRetry, kind),
              },
            }
          }
          return { key: prev.key, state: nextState }
        })
      } finally {
        if (requestIdRef.current === requestId) {
          capacityRetryInFlightRef.current = false
        }
      }
    },
    [fetchSessionState, targetKey],
  )

  const handleToggleCapacityPause = useCallback(() => {
    setEntry((prev) => {
      if (prev.key !== targetKey || prev.state.status !== "capacity_reached") {
        return prev
      }
      return {
        key: prev.key,
        state: {
          ...prev.state,
          retry: toggleCapacityRetryPaused(prev.state.retry),
        },
      }
    })
  }, [targetKey])

  const handleCapacityReachedFromPty = useCallback(
    (message: string) => {
      capacityRetryInFlightRef.current = false
      requestIdRef.current += 1
      setEntry({
        key: targetKey,
        state: {
          status: "capacity_reached",
          message,
          retry: createCapacityRetryState(),
        },
      })
    },
    [targetKey],
  )

  useEffect(() => {
    if (!isAuthenticated) return
    capacityRetryInFlightRef.current = false
    const requestId = ++requestIdRef.current
    void (async () => {
      const nextState = await fetchSessionState()
      if (requestIdRef.current !== requestId) return
      setEntry({ key: targetKey, state: nextState })
    })()
    return () => {
      requestIdRef.current += 1
      capacityRetryInFlightRef.current = false
    }
  }, [isAuthenticated, fetchSessionState, targetKey])

  const capacityRetry = state.status === "capacity_reached" ? state.retry : null

  useEffect(() => {
    if (
      !isAuthenticated ||
      !capacityRetry ||
      capacityRetry.paused ||
      capacityRetry.retrying ||
      capacityRetry.secondsRemaining === null
    ) {
      return
    }
    const { nextState, shouldRetryNow } = tickCapacityRetryState(capacityRetry)
    const timer = setTimeout(() => {
      setEntry((prev) => {
        if (
          prev.key !== targetKey ||
          prev.state.status !== "capacity_reached" ||
          prev.state.retry.paused ||
          prev.state.retry.retrying
        ) {
          return prev
        }
        return {
          key: prev.key,
          state: { ...prev.state, retry: nextState },
        }
      })
      if (shouldRetryNow) {
        void runCapacityRetry("auto")
      }
    }, 1000)

    return () => {
      clearTimeout(timer)
    }
  }, [isAuthenticated, capacityRetry, targetKey, runCapacityRetry])

  const handleLaunchGuestTerminal = useCallback(async () => {
    if (launching) return
    setLaunching(true)
    try {
      const res = await authClient.signIn.anonymous()
      if (res?.error) {
        toast.error("Could not launch terminal", {
          description:
            res.error.message ?? "Please try again or sign in to continue.",
        })
        return
      }
      setEntry({ key: targetKey, state: { status: "loading" } })
      onAnonymousSessionStarted?.()
    } catch {
      toast.error("Could not launch terminal", {
        description: "Something went wrong. Please try again.",
      })
    } finally {
      setLaunching(false)
    }
  }, [launching, onAnonymousSessionStarted, targetKey])

  const handleRestartTerminal = useCallback(async () => {
    setRestarting(true)
    try {
      await killTerminalSessions({ problemId, testcaseId: testcase })
      await reloadSession()
    } finally {
      setRestarting(false)
    }
  }, [problemId, testcase, reloadSession])

  const handleCloseTerminal = useCallback(
    async (sessionId: number) => {
      setClosing(true)
      try {
        const result = await killTerminalSession({ sessionId })
        if (result) {
          toast.success("Terminal closed")
          setEntry({ key: targetKey, state: { status: "closed" } })
        } else {
          toast.error("Could not close terminal")
        }
      } catch {
        toast.error("Could not close terminal")
      } finally {
        setClosing(false)
      }
    },
    [targetKey],
  )

  const updateSession = useCallback(
    (updater: (prev: TerminalSession) => TerminalSession) => {
      setEntry((prev) => {
        if (prev.key !== targetKey || prev.state.status !== "ready") return prev
        return {
          key: prev.key,
          state: { status: "ready", session: updater(prev.state.session) },
        }
      })
    },
    [targetKey],
  )

  if (!isAuthenticated) {
    return (
      <LaunchLiveTerminal
        problemSlug={problemSlug}
        testcase={testcase}
        runtime={runtime}
        launching={launching}
        onLaunch={() => void handleLaunchGuestTerminal()}
      />
    )
  }

  if (state.status === "loading") {
    return (
      <LoadingTestcaseTerminal
        problemSlug={problemSlug}
        testcase={testcase}
        restarting={restarting}
      />
    )
  }

  if (state.status === "closed") {
    return (
      <TerminalPlaceholder
        problemSlug={problemSlug}
        testcase={testcase}
        title="Terminal session closed"
        description="Start a new terminal session for this testcase whenever you're ready."
        actionLabel="Start Terminal"
        onAction={() => void reloadSession()}
      />
    )
  }

  if (state.status === "error") {
    return (
      <TerminalPlaceholder
        problemSlug={problemSlug}
        testcase={testcase}
        title={state.title ?? "Could not open terminal"}
        description={state.message}
        actionLabel="Try Again"
        onAction={() => void reloadSession()}
      />
    )
  }

  if (state.status === "capacity_reached") {
    return (
      <TerminalCapacityReached
        problemSlug={problemSlug}
        testcase={testcase}
        retry={state.retry}
        isExamMode={hideSubmissionLink}
        onTryNow={() => void runCapacityRetry("manual")}
        onTogglePause={handleToggleCapacityPause}
      />
    )
  }

  if (state.status === "limit_reached") {
    return (
      <TerminalLimitReached
        problemSlug={problemSlug}
        testcase={testcase}
        isAnonymous={isAnonymous}
        maxActiveSessions={maxActiveSessions}
        onRetry={() => void reloadSession()}
      />
    )
  }

  if (terminalMode === "pty") {
    return (
      <PtyTerminal
        key={`${problemId}:${testcase}`}
        problemId={problemId}
        problemSlug={problemSlug}
        testcase={testcase}
        session={state.session}
        runtime={runtime}
        gradingMode={gradingMode}
        restarting={restarting}
        closing={closing}
        onSessionReplaced={(nextSession) => updateSession(() => nextSession)}
        onCapacityReached={handleCapacityReachedFromPty}
        onEvaluated={onEvaluated}
        examQuestionId={examQuestionId}
        hideSubmissionLink={hideSubmissionLink}
        disableCelebration={disableCelebration}
        handleCloseTerminal={() => void handleCloseTerminal(state.session.id)}
      />
    )
  }

  return (
    <LoadedTestcaseTerminal
      key={state.session.id}
      problemId={problemId}
      problemSlug={problemSlug}
      testcase={testcase}
      gradingMode={gradingMode}
      maxActiveSessions={maxActiveSessions}
      session={state.session}
      updateSession={updateSession}
      restarting={restarting}
      closing={closing}
      onEvaluated={onEvaluated}
      examQuestionId={examQuestionId}
      hideSubmissionLink={hideSubmissionLink}
      disableCelebration={disableCelebration}
      handleRestartTerminal={handleRestartTerminal}
      handleCloseTerminal={() => void handleCloseTerminal(state.session.id)}
      onCurrentSessionClosed={() =>
        setEntry({ key: targetKey, state: { status: "closed" } })
      }
    />
  )
}

function LaunchLiveTerminal({
  problemSlug,
  testcase,
  runtime = "alpine-shell",
  launching,
  onLaunch,
}: {
  problemSlug: string
  testcase: number
  runtime?: ProblemRuntime
  launching: boolean
  onLaunch: () => void
}) {
  const pathname = usePathname()
  const loginHref = pathname ? `/login?callback=${pathname}` : "/login"
  const launchCopy = getTerminalLaunchCopy(runtime)

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[#fafafa] font-geist-mono shadow-xs dark:border-neutral-800 dark:bg-black">
      <div className="relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-8 text-center">
        <p className="absolute top-0 left-1/2 -translate-x-1/2 rounded-b-md border-x border-b border-neutral-200 bg-neutral-100 px-3 py-0.5 text-center text-xs font-medium text-neutral-600 select-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          {problemSlug}-{testcase}
        </p>
        <div className="my-auto flex w-full flex-col items-center gap-3 pt-4">
          <div className="flex size-11 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-emerald-400">
            <TerminalIcon className="size-5" />
          </div>
          <p className="font-sans text-lg font-semibold text-neutral-900 dark:text-white">
            {launchCopy.heading}
          </p>
          <p className="max-w-md font-sans text-sm text-neutral-600 dark:text-neutral-400">
            {launchCopy.description}
          </p>
          <Button
            onClick={onLaunch}
            disabled={launching}
            className="mt-2 gap-2 font-sans"
          >
            {launching ? (
              <>
                <ImSpinner3 className="size-4 animate-spin" />
                <span>Launching...</span>
              </>
            ) : (
              <>
                <TerminalIcon className="size-4" />
                <span>Launch Live Terminal</span>
              </>
            )}
          </Button>
          <p className="mt-1 font-sans text-xs text-neutral-600 dark:text-neutral-500">
            Have an account?{" "}
            <Link
              href={loginHref}
              prefetch={true}
              className="text-neutral-800 underline underline-offset-2 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
            >
              Sign in
            </Link>{" "}
            to save progress and streaks.
          </p>
        </div>
      </div>
    </div>
  )
}

function LoadingTestcaseTerminal({
  problemSlug,
  testcase,
  restarting,
}: {
  problemSlug: string
  testcase: number
  restarting: boolean
}) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[#fafafa] font-geist-mono shadow-xs dark:border-neutral-800 dark:bg-black">
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#fafafa] px-2 py-1 dark:bg-black">
        <p className="absolute top-0 left-1/2 -translate-x-1/2 rounded-b-md border-x border-b border-neutral-200 bg-neutral-100 px-3 py-0.5 text-center text-xs font-medium text-neutral-600 opacity-100 transition-opacity select-none hover:opacity-0 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          {problemSlug}-{testcase}
        </p>
        <div
          className={cn(
            "absolute top-1/2 left-1/2 z-20 flex h-full w-full -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-2 bg-[#fafafa] dark:bg-black",
          )}
        >
          {restarting ? (
            <div className="flex items-center gap-2 text-sm text-neutral-900 dark:text-white">
              <ImSpinner3 className="animate-spin" />
              <span>Restarting...</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
              <ImSpinner3 className="animate-spin" />
              <span>Starting sandbox...</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function TerminalPlaceholder({
  problemSlug,
  testcase,
  title,
  description,
  actionLabel,
  onAction,
}: {
  problemSlug: string
  testcase: number
  title: string
  description: string
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[#fafafa] font-geist-mono shadow-xs dark:border-neutral-800 dark:bg-black">
      <div className="relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-8 text-center">
        <p className="absolute top-0 left-1/2 -translate-x-1/2 rounded-b-md border-x border-b border-neutral-200 bg-neutral-100 px-3 py-0.5 text-center text-xs font-medium text-neutral-600 select-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          {problemSlug}-{testcase}
        </p>
        <div className="my-auto flex w-full flex-col items-center gap-3 pt-4">
          <p className="font-sans text-lg font-semibold text-neutral-900 dark:text-white">
            {title}
          </p>
          <p className="max-w-md font-sans text-sm text-neutral-600 dark:text-neutral-400">
            {description}
          </p>
          <Button onClick={onAction} className="mt-2 font-sans">
            {actionLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

function TerminalCapacityReached({
  problemSlug,
  testcase,
  retry,
  isExamMode,
  onTryNow,
  onTogglePause,
}: {
  problemSlug: string
  testcase: number
  retry: CapacityRetryState
  isExamMode: boolean
  onTryNow: () => void
  onTogglePause: () => void
}) {
  const autoExhausted = isAutoRetryExhausted(retry)
  const nextAttemptNumber = Math.min(
    retry.autoRetriesUsed + 1,
    retry.maxAutoRetries,
  )

  const liveAnnouncement = retry.retrying
    ? "Checking for an open sandbox."
    : autoExhausted
      ? `Automatic checks stopped after ${retry.maxAutoRetries} attempts. Select Try now whenever you are ready.`
      : retry.paused
        ? "Auto-retry paused."
        : `All live sandboxes are currently busy. Automatic retry ${nextAttemptNumber} of ${retry.maxAutoRetries} is scheduled.`

  return (
    <div
      role="region"
      aria-label="Sandbox capacity status"
      data-testid="terminal-capacity-reached"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[#fafafa] font-geist-mono shadow-xs dark:border-neutral-800 dark:bg-black"
    >
      <div className="relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-8 text-center">
        <p className="absolute top-0 left-1/2 -translate-x-1/2 rounded-b-md border-x border-b border-neutral-200 bg-neutral-100 px-3 py-0.5 text-center text-xs font-medium text-neutral-600 select-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          {problemSlug}-{testcase}
        </p>

        <div className="my-auto flex w-full flex-col items-center gap-4 pt-3">
          <div className="flex size-11 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-700/80 dark:bg-amber-950/70 dark:text-amber-300">
            <Clock className="size-5" aria-hidden="true" />
          </div>

          <div className="space-y-1.5 font-sans">
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
              All live sandboxes are currently busy
            </h2>
            <p className="max-w-md text-sm text-neutral-600 dark:text-neutral-300">
              We&apos;re seeing high demand right now. Sessions free up
              automatically as other learners finish — nothing is broken.
            </p>
          </div>

          {/* Screen-reader milestone announcement without per-second tick spam */}
          <p
            className="sr-only"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {liveAnnouncement}
          </p>

          <div
            data-testid="capacity-retry-status"
            className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 font-sans text-xs font-medium text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-200"
          >
            {retry.retrying ? (
              <>
                <ImSpinner3
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
                <span>Checking for an open sandbox...</span>
              </>
            ) : autoExhausted ? (
              <span>
                Auto-retry stopped after {retry.maxAutoRetries} attempts — try
                again anytime.
              </span>
            ) : retry.paused ? (
              <>
                <Pause className="size-3.5" aria-hidden="true" />
                <span>
                  Auto-retry paused (
                  <span className="font-geist-mono tabular-nums">
                    {retry.secondsRemaining}s
                  </span>{" "}
                  remaining)
                </span>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="size-2 animate-pulse rounded-full bg-amber-500 dark:bg-amber-400"
                />
                <span>
                  Retrying in{" "}
                  <span className="font-geist-mono font-semibold tabular-nums">
                    {retry.secondsRemaining}s
                  </span>{" "}
                  · attempt {nextAttemptNumber} of {retry.maxAutoRetries}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 font-sans">
            <Button
              type="button"
              data-testid="capacity-try-now-btn"
              disabled={retry.retrying}
              onClick={onTryNow}
              className="gap-1.5 bg-neutral-900 font-semibold text-white hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[#fafafa] dark:bg-white dark:text-black dark:hover:bg-neutral-200 dark:focus-visible:ring-amber-300 dark:focus-visible:ring-offset-black"
            >
              {retry.retrying ? (
                <>
                  <ImSpinner3
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Checking...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  <span>Try now</span>
                </>
              )}
            </Button>

            {!autoExhausted ? (
              <Button
                type="button"
                variant="outline"
                data-testid="capacity-pause-toggle-btn"
                aria-pressed={retry.paused}
                disabled={retry.retrying}
                onClick={onTogglePause}
                className="gap-1.5 border-neutral-300 bg-white text-neutral-800 hover:border-neutral-400 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[#fafafa] dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:border-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-white dark:focus-visible:ring-amber-300 dark:focus-visible:ring-offset-black"
              >
                {retry.paused ? (
                  <>
                    <Play className="size-3.5" aria-hidden="true" />
                    <span>Resume auto-retry</span>
                  </>
                ) : (
                  <>
                    <Pause className="size-3.5" aria-hidden="true" />
                    <span>Pause auto-retry</span>
                  </>
                )}
              </Button>
            ) : null}
          </div>

          <div className="mt-1 flex w-full max-w-md items-start gap-2.5 rounded-md border border-neutral-200 bg-white px-3.5 py-2.5 text-left font-sans text-xs leading-relaxed text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
            <BookOpen
              className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
              aria-hidden="true"
            />
            {isExamMode ? (
              <p>
                While you wait, review the task requirements on the left, plan
                your commands, or switch to another task — your exam progress
                stays saved.
              </p>
            ) : (
              <p>
                While you wait, read through the problem statement and hints on
                the left, or browse our{" "}
                <Link
                  href="/wiki"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-amber-800 underline decoration-amber-700/50 underline-offset-2 hover:text-amber-900 focus-visible:rounded-xs focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:outline-hidden dark:text-amber-300 dark:decoration-amber-300/60 dark:hover:text-amber-200 dark:focus-visible:ring-amber-300"
                >
                  Study Guides
                  <span className="sr-only"> (opens in a new tab)</span>
                </Link>{" "}
                to brush up on commands.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function TerminalLimitReached({
  problemSlug,
  testcase,
  isAnonymous,
  maxActiveSessions,
  onRetry,
}: {
  problemSlug: string
  testcase: number
  isAnonymous: boolean
  maxActiveSessions: number
  onRetry: () => void
}) {
  const [sessions, setSessions] = useState<ActiveTerminalSessionSummary[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [closingId, setClosingId] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const list = await getActiveTerminalSessions()
        if (!cancelled) {
          setSessions(list ?? [])
        }
      } catch {
        if (!cancelled) {
          toast.error("Failed to load active terminal sessions")
        }
      } finally {
        if (!cancelled) {
          setLoadingList(false)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [])

  async function handleCloseSession(sessionId: number) {
    setClosingId(sessionId)
    try {
      const result = await killTerminalSession({ sessionId })
      if (result?.deleted) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId))
        toast.success("Terminal closed")
      } else {
        toast.error("Could not close terminal")
      }
    } catch {
      toast.error("Could not close terminal")
    } finally {
      setClosingId(null)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[#fafafa] font-geist-mono shadow-xs dark:border-neutral-800 dark:bg-black">
      <div className="relative flex min-h-0 flex-1 flex-col items-center overflow-hidden px-6 py-8">
        <p className="absolute top-0 left-1/2 -translate-x-1/2 rounded-b-md border-x border-b border-neutral-200 bg-neutral-100 px-3 py-0.5 text-center text-xs font-medium text-neutral-600 select-none dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
          {problemSlug}-{testcase}
        </p>
        <div className="my-auto flex max-h-full w-full flex-col items-center gap-4 pt-4">
          <div className="shrink-0 text-center font-sans">
            <p className="text-lg font-semibold text-neutral-900 dark:text-white">
              Active terminal limit reached
            </p>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              {isAnonymous
                ? "Guest sessions can have 1 open terminal at a time. Close your active session below, or sign in for up to 5 concurrent terminals."
                : `You can have up to ${maxActiveSessions} open terminals at once. Close an active session below, then open a new terminal.`}
            </p>
          </div>

          <div className="flex min-h-0 w-full max-w-md flex-1 flex-col gap-2 overflow-y-auto font-sans">
            {loadingList ? (
              <div className="flex items-center justify-center gap-2 py-4 text-sm text-neutral-600 dark:text-neutral-400">
                <ImSpinner3 className="animate-spin" />
                <span>Loading active terminals...</span>
              </div>
            ) : sessions.length === 0 ? (
              <p className="py-2 text-center text-sm text-neutral-600 dark:text-neutral-400">
                No active terminals found. You can open a terminal now.
              </p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex shrink-0 items-center justify-between gap-3 rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {s.problemTitle} · Test Case {s.testcaseId}
                    </p>
                    <p className="truncate font-geist-mono text-xs text-neutral-600 dark:text-neutral-400">
                      {s.problemSlug}-{s.testcaseId}-session-{s.id} · started{" "}
                      {moment(s.createdAt).fromNow()}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={closingId === s.id}
                    onClick={() => void handleCloseSession(s.id)}
                    className="shrink-0 gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    {closingId === s.id ? "Closing..." : "Close"}
                  </Button>
                </div>
              ))
            )}
          </div>

          <Button onClick={onRetry} className="shrink-0 font-sans">
            Open Terminal
          </Button>
        </div>
      </div>
    </div>
  )
}

function LoadedTestcaseTerminal({
  problemSlug,
  testcase,
  gradingMode = "script",
  maxActiveSessions,
  session,
  updateSession,
  restarting,
  closing,
  onEvaluated,
  examQuestionId,
  hideSubmissionLink = false,
  disableCelebration = false,
  handleRestartTerminal,
  handleCloseTerminal,
  onCurrentSessionClosed,
}: {
  problemId: number
  problemSlug: string
  testcase: number
  gradingMode?: GradingMode
  maxActiveSessions: number
  session: TerminalSession
  updateSession: (updater: (prev: TerminalSession) => TerminalSession) => void
  restarting: boolean
  closing: boolean
  onEvaluated?: (payload: {
    submissionId: number
    result: LiveVerifyResult
  }) => void | Promise<void>
  /** Set if the terminal is for a question of a running exam. */
  examQuestionId?: number
  hideSubmissionLink?: boolean
  disableCelebration?: boolean
  handleRestartTerminal: () => void
  handleCloseTerminal: () => void
  onCurrentSessionClosed: () => void
}) {
  const celebrationCleanupRef = useRef<(() => void) | null>(null)
  const [running, setRunning] = useState(false)
  const [evaluating, setEvaluating] = useState(false)
  const [evaluation, setEvaluation] = useState<{
    submissionId: number
    result: LiveVerifyResult
  } | null>(null)
  const [promptHistory, setPromptHistory] = useState<string[]>([
    ...session.logs.map((log) => log.stdin),
    "",
  ])
  const [promptHistoryIndex, setPromptHistoryIndex] = useState<number>(
    session.logs.length,
  )
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [activeSessions, setActiveSessions] = useState<
    ActiveTerminalSessionSummary[]
  >([])
  const [loadingActiveSessions, setLoadingActiveSessions] = useState(false)
  const [closingSessionId, setClosingSessionId] = useState<number | null>(null)
  const [onlineStatus, setOnlineStatus] = useState<{
    isOnline: boolean
    lastChecked: Date
  }>({ isOnline: true, lastChecked: new Date() })

  const inputRef = useRef<HTMLInputElement>(null)
  const terminalRef = useRef<HTMLDivElement>(null)

  const [options, setOptions] = useState<{
    fontSize: number
    showTimes: boolean
  }>({
    fontSize: 1,
    showTimes: true,
  })

  async function handleSubmit() {
    const command = promptHistory[promptHistoryIndex]
    if (!command) return
    setRunning(true)
    const submissionResponse = await submitTerminalSessionCommand({
      sessionId: session.id,
      command,
    })
    if (submissionResponse.status === "success") {
      const log = submissionResponse.log
      const nextHistory = [...session.logs.map((l) => l.stdin), log.stdin, ""]
      updateSession((prev) => ({
        ...prev,
        logs: [...prev.logs, log],
      }))
      setPromptHistory(nextHistory)
      setPromptHistoryIndex(nextHistory.length - 1)
    } else if (submissionResponse.type === "rate_limited") {
      toast.error("Slow down", {
        description: submissionResponse.message,
      })
    } else {
      setOnlineStatus({
        isOnline: false,
        lastChecked: new Date(),
      })
      if (submissionResponse.type === "took_too_long") {
        toast.error("Aborted", {
          description: submissionResponse.message,
        })
      } else if (submissionResponse.type === "session_not_running")
        toast.error("Failed", {
          description: submissionResponse.message,
        })
      else if (submissionResponse.type === "session_error")
        toast.error("Failed", {
          description: submissionResponse.message,
        })
      else if (submissionResponse.type === "critical_server_error")
        toast.error("Critical Error", {
          description: submissionResponse.message,
        })
    }
    setRunning(false)
  }

  function handlePromptUpArrow() {
    if (promptHistoryIndex > 0) {
      setPromptHistoryIndex((prev) => prev - 1)
    }
  }

  function handlePromptDownArrow() {
    if (promptHistoryIndex < promptHistory.length - 1) {
      setPromptHistoryIndex((prev) => prev + 1)
    }
  }

  useEffect(() => {
    if (!running) {
      inputRef.current?.focus()
    }
  }, [running])

  useEffect(() => {
    terminalRef.current?.scrollTo({
      top: terminalRef.current.scrollHeight,
      behavior: "smooth",
    })
  }, [session.logs.length])

  const sessionId = session.id

  useEffect(() => {
    setDiagnosticContext({
      problemSlug,
      terminalSessionId: sessionId,
    })
  }, [problemSlug, sessionId])

  useEffect(() => {
    let cancelled = false

    const interval = setInterval(() => {
      void (async () => {
        try {
          const alive = await isSessionAlive(sessionId)
          if (!cancelled) {
            setOnlineStatus({
              isOnline: alive,
              lastChecked: new Date(),
            })
          }
        } catch {
          if (!cancelled) {
            setOnlineStatus({
              isOnline: false,
              lastChecked: new Date(),
            })
          }
        }
      })()
    }, 60_000)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [sessionId])

  const settingsRequestIdRef = useRef(0)

  function handleSettingsOpenChange(open: boolean) {
    setSettingsOpen(open)
    if (!open) {
      settingsRequestIdRef.current += 1
      return
    }
    const requestId = ++settingsRequestIdRef.current
    setLoadingActiveSessions(true)
    void (async () => {
      try {
        const list = await getActiveTerminalSessions()
        if (settingsRequestIdRef.current === requestId) {
          setActiveSessions(list ?? [])
        }
      } catch {
        if (settingsRequestIdRef.current === requestId) {
          toast.error("Failed to load active terminal sessions")
        }
      } finally {
        if (settingsRequestIdRef.current === requestId) {
          setLoadingActiveSessions(false)
        }
      }
    })()
  }

  async function handleKillListedSession(targetSessionId: number) {
    setClosingSessionId(targetSessionId)
    try {
      const result = await killTerminalSession({ sessionId: targetSessionId })
      if (result?.deleted) {
        setActiveSessions((prev) =>
          prev.filter((s) => s.id !== targetSessionId),
        )
        toast.success("Terminal closed")
        if (targetSessionId === session.id) {
          setSettingsOpen(false)
          onCurrentSessionClosed()
        }
      } else {
        toast.error("Could not close terminal")
      }
    } catch {
      toast.error("Could not close terminal")
    } finally {
      setClosingSessionId(null)
    }
  }

  useEffect(() => {
    return () => {
      celebrationCleanupRef.current?.()
      celebrationCleanupRef.current = null
    }
  }, [])

  async function handleEvaluateEnvironment() {
    if (evaluating) return
    setEvaluating(true)
    try {
      const resp = await evaluateLiveSession({
        sessionId: session.id,
        examQuestionId,
      })
      if (resp.status === "error") {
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
        terminalSessionId: session.id,
        lastSubmissionId: resp.submissionId,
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
      const { title, description } = describeLiveCheckError()
      toast.error(title, { description })
    } finally {
      setEvaluating(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-[#fafafa] font-geist-mono shadow-xs dark:border-neutral-800 dark:bg-black">
        <div
          className="flex min-h-0 flex-1 flex-col overflow-x-auto overflow-y-auto bg-[#fafafa] px-2 py-1 dark:bg-black"
          ref={terminalRef}
          style={{
            fontSize: `${options.fontSize}rem`,
          }}
        >
          {session.logs.map((log) => (
            <div
              key={log.id}
              className="mt-2 border-t border-neutral-200 dark:border-neutral-700"
            >
              <div
                className={cn(
                  "flex justify-between text-sm text-neutral-500 dark:text-neutral-600",
                  {
                    hidden: !options.showTimes,
                  },
                )}
              >
                <div>
                  took{" "}
                  {moment(log.finishedAt).diff(log.startedAt, "milliseconds")}
                  ms
                </div>
                <div>{moment(log.startedAt).format("HH:mm:ss")}</div>
              </div>
              <p className="mt-1 whitespace-pre text-neutral-900 dark:text-white">{`${log.stdin}`}</p>
              {log.stdout.length > 0 && (
                <p className="whitespace-pre text-neutral-700 dark:text-neutral-400">
                  {log.stdout}
                </p>
              )}
              {log.stderr.length > 0 && (
                <p className="whitespace-pre text-red-700 dark:text-red-600">
                  {log.stderr}
                </p>
              )}
            </div>
          ))}
        </div>
        <div className="flex shrink-0 border-t border-neutral-200 dark:rounded-md dark:border-t-2 dark:border-neutral-700">
          <div className="flex grow bg-white text-neutral-900 dark:bg-neutral-600 dark:text-white">
            <input
              ref={inputRef}
              value={promptHistory[promptHistoryIndex] ?? ""}
              placeholder="Enter command"
              onChange={(e) => {
                setPromptHistory((prev) => {
                  const newPromptHistory = [...prev]
                  newPromptHistory[promptHistoryIndex] = e.target.value
                  return newPromptHistory
                })
              }}
              disabled={running}
              className={cn(
                "grow bg-white px-2 py-1 text-neutral-900 outline-hidden dark:bg-neutral-900 dark:text-white",
                {
                  "text-neutral-500 dark:text-neutral-400": running,
                },
              )}
              autoFocus
              onKeyDown={async (e) => {
                if (e.key === "Enter") {
                  await handleSubmit()
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault()
                  handlePromptUpArrow()
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault()
                  handlePromptDownArrow()
                }
              }}
            />
          </div>
          <button
            onClick={handleSubmit}
            disabled={running}
            className="w-20 cursor-pointer border-l border-neutral-200 bg-neutral-900 px-2 font-clash-display text-white transition-colors select-none hover:bg-neutral-800 dark:border-l-0 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
          >
            {running ? (
              <ImSpinner3 className="m-auto animate-spin" />
            ) : (
              "submit"
            )}
          </button>
        </div>
      </div>
      {gradingMode === "live_verify" ? (
        <div className="flex shrink-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200/80 bg-emerald-50/40 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Ready to grade? Click Submit &amp; Evaluate to run live checks and
              record a submission.
            </p>
            <Button
              data-testid="evaluate-environment-btn"
              size="sm"
              disabled={evaluating || restarting || closing}
              onClick={() => void handleEvaluateEnvironment()}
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
              title={`${problemSlug}-${testcase}-session-${session.id}`}
              className="truncate font-geist-mono font-medium text-foreground"
            >
              Session #{session.id}
            </span>
            <span className="hidden truncate text-muted-foreground sm:inline">
              · {moment(session.createdAt).fromNow()}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden text-muted-foreground md:inline">
              checked {moment(onlineStatus.lastChecked).fromNow()}
            </span>
            <div
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                onlineStatus.isOnline
                  ? "border-emerald-200 bg-emerald-100 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "border-red-200 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  onlineStatus.isOnline ? "bg-emerald-500" : "bg-red-500",
                )}
              />
              <span>{onlineStatus.isOnline ? "online" : "offline"}</span>
            </div>
          </div>
        </div>
        <EasyTooltip tip="Close Terminal">
          <button
            type="button"
            aria-label="Close terminal"
            disabled={closing || restarting}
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
        <Dialog open={settingsOpen} onOpenChange={handleSettingsOpenChange}>
          <EasyTooltip dontInterceptClick tip="Terminal Settings">
            <DialogTrigger asChild>
              <button
                type="button"
                aria-label="Terminal settings"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-card/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <BsGearWideConnected className="size-4" />
              </button>
            </DialogTrigger>
          </EasyTooltip>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Terminal Settings</DialogTitle>
              <DialogDescription>
                Customize your terminal experience and manage active sessions.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-4 *:rounded-md *:p-4 *:shadow-sm">
              <Card className="space-y-2">
                <label htmlFor="font-size" className="font-semibold">
                  Font Size
                </label>
                <Slider
                  name="font-size"
                  value={options.fontSize}
                  max={2}
                  step={0.1}
                  onValueChange={(val) => {
                    setOptions((prev) => ({
                      ...prev,
                      fontSize: val,
                    }))
                  }}
                />
              </Card>
              <Card className="flex items-center gap-2">
                <Checkbox
                  checked={options.showTimes}
                  onClick={() => {
                    setOptions((prev) => ({
                      ...prev,
                      showTimes: !prev.showTimes,
                    }))
                  }}
                />
                <p>Show Times</p>
              </Card>
              <Card className="flex flex-col gap-2">
                <Button
                  className="w-full bg-green-800 text-neutral-200 hover:bg-green-700"
                  onClick={handleRestartTerminal}
                  disabled={restarting || closing}
                >
                  {restarting ? "Restarting ..." : "Restart Terminal"}
                </Button>
                <Button
                  variant="destructive"
                  className="w-full"
                  onClick={() => {
                    setSettingsOpen(false)
                    handleCloseTerminal()
                  }}
                  disabled={closing || restarting}
                >
                  {closing ? "Closing ..." : "Close Terminal"}
                </Button>
              </Card>
              <Card className="space-y-2">
                <p className="font-semibold">
                  Active Terminals ({activeSessions.length}/{maxActiveSessions})
                </p>
                {loadingActiveSessions ? (
                  <p className="text-sm text-neutral-500">Loading...</p>
                ) : activeSessions.length === 0 ? (
                  <p className="text-sm text-neutral-500">
                    No active terminal sessions.
                  </p>
                ) : (
                  <div className="flex max-h-48 flex-col gap-2 overflow-y-auto">
                    {activeSessions.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">
                            {s.problemTitle} · TC {s.testcaseId}
                            {s.id === session.id ? " (current)" : ""}
                          </p>
                          <p className="truncate text-xs text-neutral-500">
                            created {moment(s.createdAt).fromNow()}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={closingSessionId === s.id}
                          onClick={() => void handleKillListedSession(s.id)}
                          className="h-7 shrink-0 px-2 text-xs"
                        >
                          {closingSessionId === s.id ? "Closing..." : "Close"}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  )
}
