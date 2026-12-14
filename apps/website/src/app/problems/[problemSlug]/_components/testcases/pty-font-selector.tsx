"use client"

import { Check, ChevronDown, RotateCcw, Type } from "lucide-react"
import { useRef, useState, type KeyboardEvent } from "react"

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  DEFAULT_PTY_FONT_FAMILY,
  getPtyFontOption,
  PTY_FONT_OPTIONS,
  type PtyFontFamilyId,
} from "@/lib/client/pty-font"
import { cn } from "@/lib/utils"

export function PtyFontSelector({
  value,
  onChange,
  onRestoreFocus,
}: {
  value: PtyFontFamilyId
  onChange: (fontId: PtyFontFamilyId) => void
  onRestoreFocus?: () => void
}) {
  const [open, setOpen] = useState(false)
  const popoverContentRef = useRef<HTMLDivElement>(null)
  const shouldRestoreTerminalFocusRef = useRef(false)
  const activeOption = getPtyFontOption(value)
  const isDefault = activeOption.id === DEFAULT_PTY_FONT_FAMILY

  function handleSelect(fontId: PtyFontFamilyId) {
    shouldRestoreTerminalFocusRef.current = true
    onChange(fontId)
    setOpen(false)
  }

  function handleOptionKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const count = PTY_FONT_OPTIONS.length
    let nextIndex: number | null = null

    if (event.key === "ArrowDown") {
      nextIndex = (index + 1) % count
    } else if (event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count
    } else if (event.key === "Home") {
      nextIndex = 0
    } else if (event.key === "End") {
      nextIndex = count - 1
    }

    if (nextIndex !== null) {
      event.preventDefault()
      const listbox = event.currentTarget.closest('[role="listbox"]')
      const options = listbox?.querySelectorAll<HTMLButtonElement>(
        'button[role="option"]',
      )
      options?.[nextIndex]?.focus()
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="pty-font-selector-trigger"
          aria-label={`Terminal font: ${activeOption.label}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          title={`Terminal font: ${activeOption.label}`}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2 text-[11px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-1 focus-visible:ring-emerald-500/60 focus-visible:outline-hidden dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Type
            className={cn(
              "h-3.5 w-3.5 shrink-0",
              isDefault
                ? "text-neutral-500 dark:text-neutral-400"
                : "text-emerald-700 dark:text-emerald-400",
            )}
            aria-hidden="true"
          />
          <span className="hidden max-w-[6.25rem] truncate md:inline">
            {activeOption.shortLabel}
          </span>
          <ChevronDown
            className={cn(
              "h-3 w-3 shrink-0 text-neutral-500 transition-transform dark:text-neutral-400",
              open && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>

      <PopoverContent
        ref={popoverContentRef}
        align="end"
        sideOffset={6}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const container = popoverContentRef.current
          const targetOption =
            container?.querySelector<HTMLButtonElement>(
              'button[role="option"][aria-selected="true"]',
            ) ??
            container?.querySelector<HTMLButtonElement>('button[role="option"]')
          targetOption?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (shouldRestoreTerminalFocusRef.current) {
            event.preventDefault()
            shouldRestoreTerminalFocusRef.current = false
            onRestoreFocus?.()
          }
        }}
        className="w-72 p-1.5"
      >
        <div className="mb-1 flex items-center justify-between px-2 py-1">
          <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Terminal Font
          </span>
          {!isDefault ? (
            <button
              type="button"
              data-testid="pty-font-family-reset"
              onClick={() => handleSelect(DEFAULT_PTY_FONT_FAMILY)}
              className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          ) : null}
        </div>

        <div
          role="listbox"
          aria-label="Terminal font family"
          className="flex flex-col gap-0.5"
        >
          {PTY_FONT_OPTIONS.map((option, index) => {
            const isSelected = option.id === activeOption.id
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-testid={`pty-font-option-${option.id}`}
                onClick={() => handleSelect(option.id)}
                onKeyDown={(e) => handleOptionKeyDown(e, index)}
                className={cn(
                  "group flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                  isSelected
                    ? "bg-emerald-500/12 text-foreground ring-1 ring-emerald-500/35"
                    : "text-popover-foreground hover:bg-accent hover:text-accent-foreground",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div
                    className="truncate text-xs font-medium"
                    style={{ fontFamily: option.previewFontFamily }}
                  >
                    {option.label}
                  </div>
                  <div
                    className={cn(
                      "truncate text-[11px]",
                      isSelected
                        ? "text-foreground/80"
                        : "text-muted-foreground group-hover:text-accent-foreground/80",
                    )}
                  >
                    {option.description}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "rounded border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px]",
                      isSelected
                        ? "text-foreground/80"
                        : "text-muted-foreground group-hover:text-accent-foreground/80",
                    )}
                    style={{ fontFamily: option.previewFontFamily }}
                    aria-hidden="true"
                  >
                    0O 1l
                  </span>
                  <span
                    className={cn(
                      "flex size-4 items-center justify-center rounded-full",
                      isSelected
                        ? "bg-emerald-700 text-white dark:bg-emerald-500 dark:text-neutral-950"
                        : "text-transparent",
                    )}
                    aria-hidden="true"
                  >
                    <Check className="size-2.5 stroke-[3]" />
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
