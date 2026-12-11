"use client"

import { Moon, Sun } from "lucide-react"
import { useSyncExternalStore } from "react"

import { Button } from "@/components/ui/button"
import { useTheme } from "@/lib/client"

const emptySubscribe = () => () => {}

export function ThemeToggle({ text = false }: { text?: boolean }) {
  const { theme, setTheme } = useTheme()
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

  const toggleLabel = isHydrated
    ? theme === "light"
      ? "Switch to dark mode"
      : "Switch to light mode"
    : "Toggle theme"

  function handleToggle() {
    setTheme(theme === "light" ? "dark" : "light")
  }

  if (text) {
    return (
      <Button
        type="button"
        variant="outline"
        aria-label={toggleLabel}
        className="h-10 w-full gap-2 rounded-md border-neutral-200/80 dark:border-neutral-800"
        onClick={handleToggle}
      >
        <Sun className="size-4 dark:hidden" aria-hidden="true" />
        <Moon className="hidden size-4 dark:block" aria-hidden="true" />
        <span className="dark:hidden">Light Mode</span>
        <span className="hidden dark:inline">Dark Mode</span>
      </Button>
    )
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={toggleLabel}
      title={toggleLabel}
      className="relative size-8 rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
      onClick={handleToggle}
    >
      <Sun
        className="size-4 scale-100 rotate-0 transition-transform duration-200 dark:scale-0 dark:-rotate-90"
        aria-hidden="true"
      />
      <Moon
        className="absolute size-4 scale-0 rotate-90 transition-transform duration-200 dark:scale-100 dark:rotate-0"
        aria-hidden="true"
      />
    </Button>
  )
}
