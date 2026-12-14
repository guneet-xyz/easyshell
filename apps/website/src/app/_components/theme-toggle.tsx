"use client"

import { Check, Moon, Palette, Sun } from "lucide-react"
import { useState, useSyncExternalStore, type KeyboardEvent } from "react"

import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useTheme } from "@/lib/client"
import {
  APP_THEMES,
  getThemeOption,
  THEME_OPTIONS,
  type AppTheme,
} from "@/lib/theme"
import { cn } from "@/lib/utils"

const emptySubscribe = () => () => {}

function ThemeIcon({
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

export function ThemeToggle({ text = false }: { text?: boolean }) {
  const { theme, setTheme } = useTheme()
  const [open, setOpen] = useState(false)
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

  const currentOption = getThemeOption(theme)
  const triggerLabel = isHydrated
    ? `Theme: ${currentOption.label} (change theme)`
    : "Change theme"

  function handleSelect(nextTheme: AppTheme) {
    setTheme(nextTheme)
    setOpen(false)
  }

  function handleRadioKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const count = APP_THEMES.length
    let nextIndex: number | null = null
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % count
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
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

  if (text) {
    return (
      <div
        role="radiogroup"
        aria-label="Color theme"
        className="grid w-full grid-cols-3 gap-1 rounded-lg border border-neutral-200/80 bg-neutral-100/80 p-1 dark:border-neutral-800 dark:bg-neutral-900/80 gruvbox:bg-neutral-950/90"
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
              data-testid={`drawer-theme-${option.id}`}
              onClick={() => setTheme(option.id)}
              onKeyDown={(e) => handleRadioKeyDown(e, index)}
              className={cn(
                "flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                isSelected
                  ? "bg-background text-foreground shadow-xs ring-1 ring-border gruvbox:bg-secondary gruvbox:text-accent-foreground"
                  : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white",
              )}
            >
              <ThemeIcon themeId={option.id} className="size-3.5 shrink-0" />
              <span>{option.label}</span>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="navbar-theme-trigger"
          aria-label={triggerLabel}
          title={triggerLabel}
          className="relative size-8 rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Sun className="size-4 dark:hidden" aria-hidden="true" />
          <Moon
            className="hidden size-4 dark:block gruvbox:hidden"
            aria-hidden="true"
          />
          <Palette
            className="hidden size-4 text-amber-400 gruvbox:block"
            aria-hidden="true"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 min-w-64 p-1.5">
        <div className="px-2 py-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Theme
        </div>
        <div
          role="radiogroup"
          aria-label="Color theme"
          className="flex flex-col gap-0.5"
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
                data-testid={`navbar-theme-option-${option.id}`}
                onClick={() => handleSelect(option.id)}
                onKeyDown={(e) => handleRadioKeyDown(e, index)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                  isSelected
                    ? "bg-accent text-accent-foreground"
                    : "text-popover-foreground hover:bg-accent/60",
                )}
              >
                <ThemeIcon
                  themeId={option.id}
                  className={cn(
                    "size-4 shrink-0",
                    option.id === "gruvbox"
                      ? "text-amber-500 dark:text-amber-400"
                      : isSelected
                        ? "text-accent-foreground"
                        : "text-muted-foreground",
                  )}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="leading-tight font-medium">
                    {option.label}
                  </span>
                  <span
                    className={cn(
                      "text-[11px] leading-snug whitespace-normal",
                      isSelected
                        ? "text-accent-foreground/80"
                        : "text-muted-foreground",
                    )}
                  >
                    {option.description}
                  </span>
                </span>
                <span
                  className="flex shrink-0 items-center -space-x-1"
                  aria-hidden="true"
                >
                  {option.swatches.map((color, swatchIdx) => (
                    <span
                      key={swatchIdx}
                      className="size-2.5 rounded-full border border-neutral-400/50"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <Check
                  className={cn(
                    "size-3.5 shrink-0 text-emerald-700 transition-opacity dark:text-emerald-500",
                    isSelected ? "opacity-100" : "opacity-0",
                  )}
                  aria-hidden="true"
                />
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
