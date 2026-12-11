"use client"

import { useState } from "react"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { trackEvent } from "@/lib/client/telemetry"
import { recordHintReveal } from "@/lib/server/actions/record-hint-reveal"

export function HintsAccordion({
  problemId,
  problemSlug,
  hints,
  initialRevealedHints,
  isAuthenticated,
}: {
  problemId: number
  problemSlug: string
  hints: Array<{
    hint: number
    node: React.ReactNode
  }>
  initialRevealedHints: Array<number>
  isAuthenticated: boolean
}) {
  const [revealed, setRevealed] = useState<Set<number>>(
    () => new Set(initialRevealedHints),
  )

  function handleValueChange(value: string) {
    if (!value) return
    const hintIndex = Number.parseInt(value, 10)
    if (!Number.isInteger(hintIndex) || hintIndex < 1) return
    if (revealed.has(hintIndex)) return

    setRevealed((prev) => {
      const next = new Set(prev)
      next.add(hintIndex)
      return next
    })

    trackEvent("hint.reveal", {
      problemSlug,
      properties: { hintIndex },
    })

    if (isAuthenticated) {
      void recordHintReveal({ problemId, hintIndex }).catch(() => {
        // Non-fatal: do not block hint viewing if tracking fails.
      })
    }
  }

  return (
    <Accordion
      type="single"
      collapsible
      className="space-y-4"
      onValueChange={handleValueChange}
    >
      {hints.map(({ hint, node }) => (
        <AccordionItem
          value={`${hint}`}
          key={hint}
          className="border-top-0 rounded-lg border bg-neutral-100 shadow-sm dark:bg-neutral-900"
        >
          <AccordionTrigger className="text-md rounded-lg border bg-white px-4 py-2 font-semibold shadow-sm hover:bg-neutral-50 dark:bg-black">
            <span className="flex items-center gap-2">
              <span>{`Hint #${hint}`}</span>
              {revealed.has(hint) ? (
                <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-normal text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                  Viewed
                </span>
              ) : null}
            </span>
          </AccordionTrigger>
          <AccordionContent className="px-4 py-2">{node}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
