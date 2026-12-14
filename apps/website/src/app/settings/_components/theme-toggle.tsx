"use client"

import { Check, Moon, Palette, Sun } from "lucide-react"
import { useSyncExternalStore, type KeyboardEvent } from "react"

import { useTheme } from "@/lib/client"
import { APP_THEMES, THEME_OPTIONS, type AppTheme } from "@/lib/theme"
import { cn } from "@/lib/utils"

const emptySubscribe = () => () => {}

function ThemeOptionIcon({
  themeId,
  className,
}: {
  themeId: AppTheme
  className?: string
}) {
  if (themeId === "light") {
    return <Sun className={className} aria-hidden="true" />
  }
  if (themeId === "gruvbox") {
    return <Palette className={className} aria-hidden="true" />
  }
  return <Moon className={className} aria-hidden="true" />
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const count = APP_THEMES.length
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
      const nextTheme = APP_THEMES[nextIndex]
      if (nextTheme) {
        setTheme(nextTheme)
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
      aria-label="Color theme"
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
    >
      {THEME_OPTIONS.map((option, index) => {
        const isSelected = isHydrated && theme === option.id
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected || (!isHydrated && index === 0) ? 0 : -1}
            data-testid={`settings-theme-${option.id}`}
            onClick={() => setTheme(option.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              "group flex cursor-pointer flex-col gap-2.5 rounded-lg border p-3 text-left transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden",
              isSelected
                ? "border-emerald-500/70 bg-emerald-500/5 ring-1 ring-emerald-500/40"
                : "border-border bg-background/50 hover:border-neutral-400 dark:hover:border-neutral-600",
            )}
          >
            {/* Mini theme preview strip using true palette hex colors */}
            <div
              className="flex h-12 w-full flex-col justify-between overflow-hidden rounded-md border p-2 font-geist-mono text-[10px]"
              style={{
                backgroundColor: option.preview.surface,
                borderColor: option.preview.border,
              }}
              aria-hidden="true"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: option.preview.accent }}
                  />
                  <span
                    className="h-1.5 w-8 rounded-full opacity-75"
                    style={{ backgroundColor: option.preview.muted }}
                  />
                </span>
                <span
                  className="h-1.5 w-4 rounded-full opacity-45"
                  style={{ backgroundColor: option.preview.muted }}
                />
              </div>
              <div
                className="flex items-center gap-1 rounded px-1.5 py-0.5"
                style={{
                  backgroundColor: option.preview.panel,
                  color: option.preview.text,
                }}
              >
                <span style={{ color: option.preview.accent }}>$</span>
                <span className="truncate leading-none">ls -la</span>
              </div>
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <ThemeOptionIcon
                    themeId={option.id}
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <span>{option.label}</span>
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
