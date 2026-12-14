"use client"

import { Check, Type } from "lucide-react"
import { useSyncExternalStore, type KeyboardEvent } from "react"

import {
  DEFAULT_PTY_FONT_FAMILY,
  PTY_FONT_FAMILY_IDS,
  PTY_FONT_OPTIONS,
  readStoredPtyFontFamily,
  subscribePtyFontFamily,
  writeStoredPtyFontFamily,
  type PtyFontFamilyId,
} from "@/lib/client/pty-font"
import { cn } from "@/lib/utils"

const emptySubscribe = () => () => {}

function subscribeFontStore(onStoreChange: () => void): () => void {
  return subscribePtyFontFamily(() => onStoreChange())
}

function getFontSnapshot(): PtyFontFamilyId {
  return readStoredPtyFontFamily()
}

function getFontServerSnapshot(): PtyFontFamilyId {
  return DEFAULT_PTY_FONT_FAMILY
}

export function TerminalFontSelector() {
  const fontFamily = useSyncExternalStore(
    subscribeFontStore,
    getFontSnapshot,
    getFontServerSnapshot,
  )
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

  function handleSelect(nextFont: PtyFontFamilyId) {
    writeStoredPtyFontFamily(nextFont)
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const count = PTY_FONT_FAMILY_IDS.length
    let nextIndex: number | null = null
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count
    } else if (event.key === "Home") {
      nextIndex = 0
    } else if (event.key === "End") {
      nextIndex = count - 1
    }

    if (nextIndex !== null) {
      event.preventDefault()
      const nextFont = PTY_FONT_FAMILY_IDS[nextIndex]
      if (nextFont) {
        handleSelect(nextFont)
      }
      const group = event.currentTarget.parentElement
      const buttons = group?.querySelectorAll<HTMLButtonElement>(
        'button[role="radio"]',
      )
      buttons?.[nextIndex]?.focus()
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label="Terminal font"
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
    >
      {PTY_FONT_OPTIONS.map((option, index) => {
        const isSelected = isHydrated && fontFamily === option.id
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected || (!isHydrated && index === 0) ? 0 : -1}
            data-testid={`settings-terminal-font-${option.id}`}
            onClick={() => handleSelect(option.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              "group flex cursor-pointer flex-col gap-2.5 rounded-lg border p-3 text-left transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden",
              isSelected
                ? "border-emerald-500/70 bg-emerald-500/5 ring-1 ring-emerald-500/40"
                : "border-border bg-background/50 hover:border-neutral-400 dark:hover:border-neutral-600",
            )}
          >
            <div
              className="flex h-11 w-full items-center gap-1.5 overflow-hidden rounded-md border border-neutral-200 bg-[#fafafa] px-2.5 text-xs text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-200"
              style={{ fontFamily: option.previewFontFamily }}
              aria-hidden="true"
            >
              <span className="shrink-0 text-emerald-700 dark:text-emerald-400">
                $
              </span>
              <span className="truncate">
                grep -E &quot;0O|1lI&quot; app.log
              </span>
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <Type
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span
                    className="truncate"
                    style={{ fontFamily: option.previewFontFamily }}
                  >
                    {option.label}
                  </span>
                </div>
                <p className="mt-0.5 text-xs leading-snug whitespace-normal text-muted-foreground">
                  {option.description}
                </p>
              </div>
              <span
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                  isSelected
                    ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-neutral-950"
                    : "border-border",
                )}
                aria-hidden="true"
              >
                {isSelected ? <Check className="size-2.5 stroke-[3]" /> : null}
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}
