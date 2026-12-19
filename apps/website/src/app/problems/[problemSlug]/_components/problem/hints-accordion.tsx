"use client"

import { LockOpen } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import {
  PiEyeDuotone,
  PiLightbulbDuotone,
  PiLockSimpleDuotone,
  PiWarningCircleDuotone,
} from "react-icons/pi"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useProblemStatus } from "@/lib/client/problem-status-sync"
import {
  cancelHintReveal,
  confirmHintReveal,
  createHintRevealState,
  executeHintRevealSideEffects,
  formatHintsViewedSummary,
  getHintPrerequisite,
  mergeServerRevealedHints,
  requestHintToggle,
  type HintRevealState,
} from "@/lib/client/spoiler-confirm"
import { trackEvent } from "@/lib/client/telemetry"
import { recordHintReveal } from "@/lib/server/actions/record-hint-reveal"
import { cn } from "@/lib/utils"

export function HintsAccordion({
  problemId,
  problemSlug,
  hints,
  initialRevealedHints,
  isAuthenticated,
  userId,
  isSolved = false,
  isDailyChallenge = false,
}: {
  problemId: number
  problemSlug: string
  hints: Array<{
    hint: number
    node: React.ReactNode
  }>
  initialRevealedHints: Array<number>
  isAuthenticated: boolean
  userId?: string | null
  isSolved?: boolean
  isDailyChallenge?: boolean
}) {
  const [state, setState] = useState<HintRevealState>(() =>
    createHintRevealState(initialRevealedHints),
  )
  const triggerRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map())
  const lastPendingHintRef = useRef<number | null>(null)
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)

  const liveStatus = useProblemStatus(
    problemSlug,
    isSolved ? "solved" : null,
    userId,
  )
  const effectiveIsSolved = isSolved || liveStatus === "solved"

  const effectiveState = useMemo(
    () => mergeServerRevealedHints(state, initialRevealedHints),
    [state, initialRevealedHints],
  )

  function handleValueChange(value: string) {
    const result = requestHintToggle(effectiveState, value, {
      isSolved: effectiveIsSolved,
    })
    if (result.action === "noop" || result.action === "blocked-prerequisite") {
      return
    }
    if (result.action === "prompt-confirm") {
      lastPendingHintRef.current = result.hintIndex
    }
    setState(result.state)
  }

  function handleCancelReveal() {
    setState((prev) => cancelHintReveal(prev))
  }

  function handleConfirmReveal() {
    const { state: nextState, revealedHintIndex } =
      confirmHintReveal(effectiveState)
    setState(nextState)

    if (revealedHintIndex !== null && !effectiveIsSolved) {
      void executeHintRevealSideEffects({
        problemId,
        problemSlug,
        hintIndex: revealedHintIndex,
        isAuthenticated,
        recordHintRevealFn: recordHintReveal,
        trackEventFn: trackEvent,
      })
    }
  }

  const viewedCount = effectiveState.revealedHints.size
  const allHintsViewed =
    hints.length > 0 &&
    hints.every(({ hint }) => effectiveState.revealedHints.has(hint))
  const pendingHint = effectiveIsSolved ? null : effectiveState.pendingHint

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-400 gruvbox:text-neutral-300">
        {effectiveIsSolved ? (
          <span
            data-testid="hints-unlocked-pill"
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300"
          >
            <LockOpen className="size-3.5 shrink-0" aria-hidden="true" />
            <span>All hints unlocked</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-medium">
            {viewedCount > 0 ? (
              <PiLightbulbDuotone
                className="size-4 shrink-0 text-amber-500"
                aria-hidden="true"
              />
            ) : (
              <PiLockSimpleDuotone
                className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
                aria-hidden="true"
              />
            )}
            <span>{formatHintsViewedSummary(viewedCount, hints.length)}</span>
          </span>
        )}
        <span className="text-neutral-600 dark:text-neutral-400 gruvbox:text-neutral-300">
          {effectiveIsSolved
            ? "Solved — click any hint to view"
            : allHintsViewed
              ? "Viewed hints toggle with one click"
              : "Reveal hints in order — confirmation required"}
        </span>
      </div>

      <Accordion
        type="single"
        collapsible
        className="space-y-3"
        value={effectiveState.openHint}
        onValueChange={handleValueChange}
      >
        {hints.map(({ hint, node }) => {
          const isRevealed = effectiveState.revealedHints.has(hint)
          const isUnlocked = effectiveIsSolved || isRevealed
          const requiredHint = getHintPrerequisite(
            hint,
            effectiveState.revealedHints,
            { isSolved: effectiveIsSolved },
          )
          const isPrerequisiteLocked = !isUnlocked && requiredHint !== null
          return (
            <AccordionItem
              value={`${hint}`}
              key={hint}
              disabled={isPrerequisiteLocked}
              className={cn(
                "border-top-0 rounded-lg border shadow-sm",
                isPrerequisiteLocked
                  ? "border-neutral-200/80 bg-neutral-100/70 shadow-none dark:border-neutral-800/80 dark:bg-neutral-900/60 gruvbox:border-neutral-700/80"
                  : "border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 gruvbox:border-neutral-700",
              )}
            >
              <AccordionTrigger
                ref={(el) => {
                  triggerRefs.current.set(hint, el)
                }}
                disabled={isPrerequisiteLocked}
                aria-haspopup={
                  isUnlocked || isPrerequisiteLocked ? undefined : "dialog"
                }
                className={cn(
                  "text-md rounded-lg border px-4 py-2.5 font-semibold transition-colors hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none",
                  isPrerequisiteLocked
                    ? "cursor-not-allowed border-dashed border-neutral-300/90 bg-neutral-50 text-neutral-600 shadow-none hover:bg-neutral-50 dark:border-neutral-700/80 dark:bg-neutral-900/80 dark:text-neutral-400 dark:hover:bg-neutral-900/80 gruvbox:border-neutral-700 gruvbox:bg-neutral-900/90 gruvbox:text-neutral-300 [&>svg]:opacity-40"
                    : "border-neutral-200/80 bg-white shadow-sm hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:hover:bg-neutral-900 gruvbox:border-neutral-700/80",
                )}
              >
                <span className="flex flex-wrap items-center gap-2">
                  {isRevealed ? (
                    <PiLightbulbDuotone
                      className="size-4 shrink-0 text-amber-500"
                      aria-hidden="true"
                    />
                  ) : effectiveIsSolved ? (
                    <LockOpen
                      className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <PiLockSimpleDuotone
                      className="size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
                      aria-hidden="true"
                    />
                  )}
                  <span>{`Hint #${hint}`}</span>
                  {isRevealed ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      Viewed
                    </span>
                  ) : effectiveIsSolved ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                      Unlocked
                    </span>
                  ) : isPrerequisiteLocked ? (
                    <span className="rounded-full border border-neutral-300/90 bg-neutral-200/70 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 gruvbox:border-neutral-700 gruvbox:bg-neutral-800 gruvbox:text-neutral-200">
                      {`Unlock Hint #${requiredHint} first`}
                    </span>
                  ) : (
                    <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      Locked
                    </span>
                  )}
                </span>
              </AccordionTrigger>
              <AccordionContent className="px-4 py-3">
                {isUnlocked ? node : null}
              </AccordionContent>
            </AccordionItem>
          )
        })}
      </Accordion>

      <Dialog
        open={pendingHint !== null}
        onOpenChange={(open) => {
          if (!open) handleCancelReveal()
        }}
      >
        <DialogContent
          className="sm:max-w-md"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            cancelButtonRef.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            const targetHint = lastPendingHintRef.current
            if (targetHint !== null) {
              const trigger = triggerRefs.current.get(targetHint)
              if (trigger) {
                event.preventDefault()
                trigger.focus()
              }
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-left">
              <PiWarningCircleDuotone
                className="size-5 shrink-0 text-amber-500"
                aria-hidden="true"
              />
              <span>
                {pendingHint !== null
                  ? `Reveal Hint #${pendingHint}?`
                  : "Reveal Hint?"}
              </span>
            </DialogTitle>
            <DialogDescription className="pt-1 text-left">
              {`Hint #${pendingHint ?? ""} contains spoilers designed to nudge you toward the solution.`}
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            {isAuthenticated
              ? isDailyChallenge
                ? "Revealing this hint is recorded in your problem progress and today's Daily Challenge hint-usage summary and share card."
                : "Revealing this hint is recorded in your problem and Daily Challenge hint-usage status."
              : "Once revealed, this hint stays unlocked for this session. When signed in, revealing a hint is recorded in your problem and Daily Challenge hint-usage status."}
          </div>

          <DialogFooter className="gap-2">
            <Button
              ref={cancelButtonRef}
              type="button"
              variant="outline"
              onClick={handleCancelReveal}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="gap-1.5 bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500"
              onClick={handleConfirmReveal}
            >
              <PiEyeDuotone className="size-4" aria-hidden="true" />
              <span>
                {pendingHint !== null
                  ? `Reveal Hint #${pendingHint}`
                  : "Reveal Hint"}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
