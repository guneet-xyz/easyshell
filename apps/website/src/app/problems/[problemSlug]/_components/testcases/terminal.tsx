"use client"

import {
  BookOpen,
  Clock,
  Pause,
  Play,
  RefreshCw,
  Terminal as TerminalIcon,
  X,
} from "lucide-react"
import moment from "moment"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import type {
  GradingMode,
  LiveVerifyResult,
  TerminalMode,
} from "@easyshell/problems/schema"

import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"
import { recordDiagnosticError } from "@/lib/client/diagnostics"
import { trackEvent } from "@/lib/client/telemetry"
import {
  getActiveTerminalSessions,
  type ActiveTerminalSessionSummary,
} from "@/lib/server/actions/get-active-terminal-sessions"
import { getTerminalSession } from "@/lib/server/actions/get-terminal-session"
import { killTerminalSession } from "@/lib/server/actions/kill-terminal-session"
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
  | { status: "error"; message: string }

export function TestcaseTerminal({
  problemId,
  problemSlug,
  testcase,
  gradingMode = "live_verify",
  isAuthenticated,
  isAnonymous,
  onAnonymousSessionStarted,
  onEvaluated,
  hideSubmissionLink = false,
  disableCelebration = false,
}: {
  problemId: number
  problemSlug: string
  testcase: number
  terminalMode?: TerminalMode
  gradingMode?: GradingMode
  isAuthenticated: boolean
  isAnonymous: boolean
  onAnonymousSessionStarted?: () => void
  onEvaluated?: (payload: {
    submissionId: number
    result: LiveVerifyResult
  }) => void | Promise<void>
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
        restarting={false}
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
        title="Could not open terminal"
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

  return (
    <PtyTerminal
      key={`${problemId}:${testcase}`}
      problemId={problemId}
      problemSlug={problemSlug}
      testcase={testcase}
      session={state.session}
      gradingMode={gradingMode}
      restarting={false}
      closing={closing}
      onSessionReplaced={(nextSession) => updateSession(() => nextSession)}
      onCapacityReached={handleCapacityReachedFromPty}
      onEvaluated={onEvaluated}
      hideSubmissionLink={hideSubmissionLink}
      disableCelebration={disableCelebration}
      handleCloseTerminal={() => void handleCloseTerminal(state.session.id)}
    />
  )
}

function LaunchLiveTerminal({
  problemSlug,
  testcase,
  launching,
  onLaunch,
}: {
  problemSlug: string
  testcase: number
  launching: boolean
  onLaunch: () => void
}) {
  const pathname = usePathname()
  const loginHref = pathname ? `/login?callback=${pathname}` : "/login"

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
            Try it in a live Linux sandbox
          </p>
          <p className="max-w-md font-sans text-sm text-neutral-600 dark:text-neutral-400">
            Launch an isolated container for this testcase and run shell
            commands right in your browser — no sign-up required.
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
