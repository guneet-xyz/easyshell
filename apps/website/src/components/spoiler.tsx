"use client"

import { Eye, EyeOff } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"

import { cn } from "@/lib/utils"

export function formatSpoilerLabel(label: string, count?: number): string {
  if (typeof count === "number" && Number.isFinite(count) && count >= 0) {
    return `${label} (${Math.floor(count)})`
  }
  return label
}

export function getHideAriaLabel(label: string, hideLabel: string): string {
  const trimmed = label.trim()
  if (/^show\s+/i.test(trimmed)) {
    return `${hideLabel} ${trimmed.replace(/^show\s+/i, "")}`
  }
  return hideLabel
}

export function toggleSpoilerState(revealed: boolean): boolean {
  return !revealed
}

export interface SpoilerProps {
  className?: string
  label?: string
  hideLabel?: string
  count?: number
  defaultRevealed?: boolean
  revealed?: boolean
  onRevealedChange?: (revealed: boolean) => void
  allowHide?: boolean
  children?: React.ReactNode
}

export function Spoiler({
  className,
  label = "Show spoiler",
  hideLabel = "Hide",
  count,
  defaultRevealed = false,
  revealed: controlledRevealed,
  onRevealedChange,
  allowHide = true,
  children,
}: SpoilerProps) {
  const [uncontrolledRevealed, setUncontrolledRevealed] =
    useState(defaultRevealed)
  const contentId = useId()
  const toggleButtonRef = useRef<HTMLButtonElement | null>(null)
  const shouldRestoreFocusRef = useRef(false)

  const isControlled = controlledRevealed !== undefined
  const isRevealed = isControlled ? controlledRevealed : uncontrolledRevealed

  useEffect(() => {
    if (!shouldRestoreFocusRef.current) return
    shouldRestoreFocusRef.current = false
    toggleButtonRef.current?.focus()
  }, [isRevealed])

  const handleToggle = () => {
    const next = toggleSpoilerState(isRevealed)
    shouldRestoreFocusRef.current = true
    if (!isControlled) {
      setUncontrolledRevealed(next)
    }
    onRevealedChange?.(next)
  }

  const revealText = formatSpoilerLabel(label, count)
  const hideAriaLabel = getHideAriaLabel(label, hideLabel)

  return (
    <div className={cn("flex min-h-8 items-center", className)}>
      {isRevealed ? (
        <div
          id={contentId}
          className="flex w-full flex-wrap items-center justify-between gap-2 duration-150 animate-in fade-in-0"
        >
          <div className="flex flex-wrap items-center gap-2">{children}</div>
          {allowHide ? (
            <button
              ref={toggleButtonRef}
              type="button"
              aria-expanded={true}
              aria-controls={contentId}
              aria-label={hideAriaLabel}
              onClick={handleToggle}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200/80 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
            >
              <EyeOff className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{hideLabel}</span>
            </button>
          ) : null}
        </div>
      ) : (
        <button
          ref={toggleButtonRef}
          type="button"
          aria-expanded={false}
          onClick={handleToggle}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1 text-xs font-medium text-neutral-800 shadow-xs transition-colors hover:border-neutral-400 hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:border-neutral-600 dark:hover:bg-neutral-700"
        >
          <Eye className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{revealText}</span>
        </button>
      )}
    </div>
  )
}
