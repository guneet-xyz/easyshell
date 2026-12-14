"use client"

import * as DialogPrimitive from "@radix-ui/react-dialog"
import {
  Award,
  BookOpen,
  Compass,
  CornerDownLeft,
  Layers,
  Search,
  Terminal,
  X,
} from "lucide-react"
import { useRouter } from "next/navigation"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import {
  flattenQuickJumpGroups,
  searchQuickJumpItems,
  shouldOpenQuickJumpOnKeydown,
  type QuickJumpCategory,
  type QuickJumpItem,
} from "@/lib/quick-jump"
import { cn } from "@/lib/utils"

interface QuickJumpContextValue {
  open: boolean
  openPalette: () => void
  closePalette: () => void
  isMac: boolean
}

const QuickJumpContext = createContext<QuickJumpContextValue | null>(null)

function subscribeNoop(): () => void {
  return () => {}
}

function getIsMacSnapshot(): boolean {
  if (typeof navigator === "undefined") return false
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
}

function getIsMacServerSnapshot(): boolean {
  return false
}

function difficultyBadgeClass(difficulty: "easy" | "medium" | "hard"): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    case "medium":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
    case "hard":
      return "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
  }
}

function CategoryIcon({
  category,
  className,
}: {
  category: QuickJumpCategory
  className?: string
}) {
  switch (category) {
    case "problem":
      return <Terminal className={className} aria-hidden="true" />
    case "series":
      return <Layers className={className} aria-hidden="true" />
    case "track":
      return <Award className={className} aria-hidden="true" />
    case "guide":
      return <BookOpen className={className} aria-hidden="true" />
    case "page":
    default:
      return <Compass className={className} aria-hidden="true" />
  }
}

export function QuickJumpProvider({
  items,
  children,
}: {
  items: ReadonlyArray<QuickJumpItem>
  children: React.ReactNode
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map())

  const isMac = useSyncExternalStore(
    subscribeNoop,
    getIsMacSnapshot,
    getIsMacServerSnapshot,
  )

  const openPalette = useCallback(() => {
    setQuery("")
    setActiveIndex(0)
    setOpen(true)
  }, [])

  const closePalette = useCallback(() => {
    setOpen(false)
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        shouldOpenQuickJumpOnKeydown(
          event,
          document.activeElement as HTMLElement | null,
          open,
        )
      ) {
        event.preventDefault()
        if (open) {
          setOpen(false)
        } else {
          setQuery("")
          setActiveIndex(0)
          setOpen(true)
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [open])

  const groups = useMemo(
    () => searchQuickJumpItems(items, query),
    [items, query],
  )
  const flatItems = useMemo(() => flattenQuickJumpGroups(groups), [groups])

  const clampedActiveIndex =
    flatItems.length === 0
      ? -1
      : Math.max(0, Math.min(activeIndex, flatItems.length - 1))

  const activeItem =
    clampedActiveIndex >= 0 ? (flatItems[clampedActiveIndex] ?? null) : null

  useEffect(() => {
    if (!open || !activeItem) return
    const el = optionRefs.current.get(activeItem.id)
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" })
    }
  }, [open, activeItem])

  const handleSelect = useCallback(
    (item: QuickJumpItem) => {
      setOpen(false)
      setQuery("")
      router.push(item.href)
    },
    [router],
  )

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      if (flatItems.length === 0) return
      setActiveIndex((prev) => (prev + 1) % flatItems.length)
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      if (flatItems.length === 0) return
      setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length)
      return
    }
    if (event.key === "Enter") {
      if (activeItem) {
        event.preventDefault()
        handleSelect(activeItem)
      }
    }
  }

  const contextValue = useMemo<QuickJumpContextValue>(
    () => ({ open, openPalette, closePalette, isMac }),
    [open, openPalette, closePalette, isMac],
  )

  let runningIndex = 0

  return (
    <QuickJumpContext.Provider value={contextValue}>
      {children}
      <DialogPrimitive.Root
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) {
            setQuery("")
            setActiveIndex(0)
          }
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              inputRef.current?.focus()
            }}
            className="fixed top-[10%] left-1/2 z-50 flex w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl duration-150 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:top-[15%] dark:border-neutral-800 dark:bg-neutral-950"
          >
            <DialogPrimitive.Title className="sr-only">
              Quick Jump Search
            </DialogPrimitive.Title>

            {/* Search Input Header */}
            <div className="flex items-center gap-2.5 border-b border-neutral-200/80 px-4 py-3 dark:border-neutral-800">
              <Search
                className="size-4 shrink-0 text-neutral-400"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={true}
                aria-controls="quick-jump-listbox"
                aria-activedescendant={
                  activeItem ? `quick-jump-opt-${activeItem.id}` : undefined
                }
                aria-label="Search problems, series, tracks, guides, and pages"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActiveIndex(0)
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="Jump to problem (#ID, title, tag), series, track, or page..."
                className="h-7 min-w-0 flex-1 bg-transparent text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none dark:text-neutral-100 dark:placeholder:text-neutral-500"
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => {
                    setQuery("")
                    setActiveIndex(0)
                    inputRef.current?.focus()
                  }}
                  className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
              <DialogPrimitive.Close
                aria-label="Close quick jump"
                className="hidden cursor-pointer items-center rounded border border-neutral-200 bg-neutral-100/80 px-1.5 py-0.5 font-geist-mono text-[10px] font-medium text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none sm:inline-flex dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
              >
                ESC
              </DialogPrimitive.Close>
            </div>

            {/* Results List */}
            <div
              id="quick-jump-listbox"
              role="listbox"
              aria-label="Quick Jump results"
              className="max-h-[min(60vh,420px)] overflow-y-auto p-2"
            >
              {groups.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {groups.map((group) => (
                    <div
                      key={group.category}
                      role="group"
                      aria-label={group.label}
                    >
                      <div className="px-2.5 py-1 font-geist-mono text-[10px] font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                        {group.label}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {group.items.map((item) => {
                          const itemIndex = runningIndex++
                          const isActive = itemIndex === clampedActiveIndex

                          return (
                            <button
                              key={item.id}
                              id={`quick-jump-opt-${item.id}`}
                              ref={(el) => {
                                if (el) {
                                  optionRefs.current.set(item.id, el)
                                } else {
                                  optionRefs.current.delete(item.id)
                                }
                              }}
                              type="button"
                              role="option"
                              tabIndex={-1}
                              aria-selected={isActive}
                              onMouseDown={(e) => e.preventDefault()}
                              onMouseEnter={() => setActiveIndex(itemIndex)}
                              onClick={() => handleSelect(item)}
                              className={cn(
                                "flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors focus:outline-none",
                                isActive
                                  ? "bg-emerald-500/12 text-neutral-950 dark:bg-emerald-500/18 dark:text-white"
                                  : "text-neutral-700 hover:bg-neutral-100/80 dark:text-neutral-300 dark:hover:bg-neutral-900",
                              )}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <div
                                  className={cn(
                                    "flex size-7 shrink-0 items-center justify-center rounded-lg border",
                                    isActive
                                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                      : "border-neutral-200/80 bg-neutral-50 text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400",
                                  )}
                                >
                                  <CategoryIcon
                                    category={item.category}
                                    className="size-3.5"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    {item.problemId !== undefined ? (
                                      <span
                                        className={cn(
                                          "shrink-0 font-geist-mono text-xs",
                                          isActive
                                            ? "text-neutral-600 dark:text-neutral-300"
                                            : "text-neutral-500 dark:text-neutral-400",
                                        )}
                                      >
                                        #{item.problemId}
                                      </span>
                                    ) : null}
                                    <span className="truncate text-sm font-medium">
                                      {item.title}
                                    </span>
                                  </div>
                                  {item.subtitle ? (
                                    <p
                                      className={cn(
                                        "truncate text-xs",
                                        isActive
                                          ? "text-neutral-600 dark:text-neutral-200"
                                          : "text-neutral-500 dark:text-neutral-400",
                                      )}
                                    >
                                      {item.subtitle}
                                    </p>
                                  ) : null}
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                {item.difficulty ? (
                                  <span
                                    className={cn(
                                      "rounded-md border px-1.5 py-0.5 font-geist-mono text-[10px] font-medium capitalize",
                                      difficultyBadgeClass(item.difficulty),
                                    )}
                                  >
                                    {item.difficulty}
                                  </span>
                                ) : item.badge ? (
                                  <span className="hidden rounded-md border border-neutral-200/80 bg-neutral-50 px-1.5 py-0.5 font-geist-mono text-[10px] text-neutral-500 sm:inline-flex dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
                                    {item.badge}
                                  </span>
                                ) : null}
                                {isActive ? (
                                  <CornerDownLeft
                                    className="size-3.5 text-emerald-600 dark:text-emerald-400"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                  <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                    No results for &ldquo;{query.trim()}&rdquo;
                  </p>
                  <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                    Try a problem number (e.g. #42), command tag (grep, tar,
                    nginx), or page name.
                  </p>
                </div>
              )}
            </div>

            {/* Footer Hints */}
            <div className="flex items-center justify-between border-t border-neutral-200/80 bg-neutral-50/70 px-4 py-2 font-geist-mono text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-400">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-neutral-300 bg-white px-1 py-0.5 text-[10px] dark:border-neutral-700 dark:bg-neutral-950">
                    &uarr;&darr;
                  </kbd>
                  <span>Navigate</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded border border-neutral-300 bg-white px-1 py-0.5 text-[10px] dark:border-neutral-700 dark:bg-neutral-950">
                    &crarr;
                  </kbd>
                  <span>Open</span>
                </span>
              </div>
              <span className="hidden sm:inline">
                {isMac ? "⌘K" : "Ctrl+K"} anywhere
              </span>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </QuickJumpContext.Provider>
  )
}

export function QuickJumpTrigger({
  variant = "desktop",
}: {
  variant?: "desktop" | "mobile"
}) {
  const ctx = useContext(QuickJumpContext)
  if (!ctx) return null

  const shortcutLabel = ctx.isMac ? "⌘K" : "Ctrl K"

  if (variant === "mobile") {
    return (
      <button
        type="button"
        onClick={ctx.openPalette}
        aria-label="Quick Jump search"
        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md border border-neutral-200/80 bg-transparent text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
      >
        <Search className="size-4" aria-hidden="true" />
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={ctx.openPalette}
      aria-label={`Quick Jump search (${shortcutLabel})`}
      title={`Quick Jump search (${shortcutLabel})`}
      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center gap-0 rounded-md border border-neutral-200/80 bg-neutral-50/70 px-0 text-xs font-medium text-neutral-600 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:outline-none lg:w-auto lg:gap-2 lg:px-2.5 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-white"
    >
      <Search className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="hidden xl:inline">Search</span>
      <kbd className="hidden rounded border border-neutral-200/90 bg-white px-1.5 py-0.5 font-geist-mono text-[10px] leading-none text-neutral-500 lg:inline dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-400">
        {shortcutLabel}
      </kbd>
    </button>
  )
}
