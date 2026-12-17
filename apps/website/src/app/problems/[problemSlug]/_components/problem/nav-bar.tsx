"use client"

import * as DialogPrimitive from "@radix-ui/react-dialog"
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleDot,
  Layers,
  List,
  Search,
  X,
} from "lucide-react"
import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"

import { FirstTryBadge } from "@/components/first-try-badge"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { EasyTooltip } from "@/components/ui/tooltip"
import {
  useProblemFirstTryOverrides,
  useProblemStatusOverrides,
} from "@/lib/client/problem-status-sync"
import {
  applyDrawerStatusesBySlug,
  filterDrawerGroups,
  shouldShowDrawerSearch,
  summarizeDrawerGroupProgress,
  summarizeDrawerProgress,
  type ProblemDrawerItem,
  type ProblemDrawerStatusFilter,
  type ProblemNavContext,
  type ProblemNavDrawerData,
} from "@/lib/problem-navigation"
import type { Difficulty, ProblemSolveStatus } from "@/lib/series"
import { cn } from "@/lib/utils"

function ContextIcon({ kind }: { kind: ProblemNavContext["kind"] }) {
  switch (kind) {
    case "series":
      return (
        <Layers
          className="size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400"
          aria-hidden="true"
        />
      )
    case "track":
      return (
        <Award
          className="size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400"
          aria-hidden="true"
        />
      )
    case "catalog":
    default:
      return (
        <List
          className="size-3.5 shrink-0 text-neutral-600 dark:text-neutral-300"
          aria-hidden="true"
        />
      )
  }
}

function difficultyPillClass(difficulty: Difficulty): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300"
    case "medium":
      return "border-amber-600/30 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-300"
    case "hard":
      return "border-rose-600/30 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/60 dark:text-rose-300 gruvbox:text-rose-200"
  }
}

function DrawerStatusIcon({ status }: { status: ProblemSolveStatus | null }) {
  if (status === "solved") {
    return (
      <span className="inline-flex shrink-0 items-center" title="Solved">
        <CheckCircle2
          className="size-4 text-emerald-700 dark:text-emerald-400"
          aria-hidden="true"
        />
        <span className="sr-only">Solved</span>
      </span>
    )
  }

  if (status === "attempted") {
    return (
      <span className="inline-flex shrink-0 items-center" title="Attempted">
        <CircleDot
          className="size-4 text-amber-700 dark:text-amber-400"
          aria-hidden="true"
        />
        <span className="sr-only">Attempted</span>
      </span>
    )
  }

  return (
    <span className="inline-flex shrink-0 items-center" title="Unsolved">
      <Circle
        className="size-4 text-neutral-500 dark:text-neutral-400"
        aria-hidden="true"
      />
      <span className="sr-only">Unsolved</span>
    </span>
  )
}

function DrawerProblemRow({
  item,
  isCurrent,
  linkRef,
  onSelect,
}: {
  item: ProblemDrawerItem
  isCurrent: boolean
  linkRef?: React.Ref<HTMLAnchorElement>
  onSelect: () => void
}) {
  return (
    <li>
      <Link
        ref={linkRef}
        href={item.href}
        prefetch={false}
        onClick={onSelect}
        aria-current={isCurrent ? "page" : undefined}
        data-current={isCurrent ? "true" : undefined}
        data-status={item.status ?? "unsolved"}
        className={cn(
          "group flex items-center gap-2.5 px-4 py-2.5 transition-colors focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none focus-visible:ring-inset dark:focus-visible:ring-emerald-400/70",
          isCurrent
            ? "border-l-2 border-l-emerald-600 bg-emerald-50/85 pl-3.5 dark:border-l-emerald-400 dark:bg-emerald-950/45 gruvbox:border-l-emerald-400 gruvbox:bg-emerald-950/65"
            : "hover:bg-neutral-100/90 dark:hover:bg-neutral-900 gruvbox:hover:bg-neutral-800/80",
        )}
      >
        <DrawerStatusIcon status={item.status} />

        <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className="shrink-0 font-geist-mono text-xs text-neutral-600 tabular-nums dark:text-neutral-400 gruvbox:text-neutral-300">
            #{item.id}
          </span>
          <span
            className={cn(
              "truncate text-sm font-medium transition-colors",
              isCurrent
                ? "text-emerald-950 dark:text-emerald-100 gruvbox:text-emerald-200"
                : "text-neutral-900 group-hover:text-emerald-700 dark:text-neutral-100 dark:group-hover:text-emerald-300",
            )}
          >
            {item.title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {item.status === "solved" && item.firstTry ? (
            <FirstTryBadge size="xs" />
          ) : null}
          {isCurrent ? (
            <span className="inline-flex items-center rounded-full border border-emerald-600/35 bg-emerald-100/90 px-1.5 py-0.5 font-geist-mono text-[10px] font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-900/70 dark:text-emerald-200 gruvbox:border-emerald-400/40 gruvbox:bg-emerald-900 gruvbox:text-emerald-200">
              Current
            </span>
          ) : null}
          <span
            className={cn(
              "inline-flex items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
              difficultyPillClass(item.difficulty),
            )}
          >
            {item.difficulty}
          </span>
        </div>
      </Link>
    </li>
  )
}

export function ProblemNavDrawerPanel({
  drawer,
  navigation,
  showProgress,
  progress,
  statusFilter,
  searchQuery,
  onStatusFilterChange,
  onSearchQueryChange,
  onClose,
  activeRowRef,
  useDialogPrimitives = true,
}: {
  drawer: ProblemNavDrawerData
  navigation: Pick<ProblemNavContext, "position" | "total">
  showProgress: boolean
  progress: ReturnType<typeof summarizeDrawerProgress> | null
  statusFilter: ProblemDrawerStatusFilter
  searchQuery: string
  onStatusFilterChange: (next: ProblemDrawerStatusFilter) => void
  onSearchQueryChange: (next: string) => void
  onClose: () => void
  activeRowRef?: React.Ref<HTMLAnchorElement>
  useDialogPrimitives?: boolean
}) {
  const showSearch = shouldShowDrawerSearch(drawer.total)
  const filteredGroups = useMemo(
    () =>
      filterDrawerGroups(drawer.groups, {
        status: statusFilter,
        search: searchQuery,
      }),
    [drawer.groups, statusFilter, searchQuery],
  )

  const filterOptions: ReadonlyArray<{
    value: ProblemDrawerStatusFilter
    label: string
    count: number | null
  }> = [
    {
      value: "all",
      label: "All",
      count: progress ? progress.total : null,
    },
    {
      value: "unsolved",
      label: "Unsolved",
      count: showProgress && progress ? progress.unsolved : null,
    },
    {
      value: "solved",
      label: "Solved",
      count: showProgress && progress ? progress.solved : null,
    },
  ]

  let assignedActiveRef = false

  const closeButton = (
    <button
      type="button"
      aria-label="Close problem list"
      onClick={useDialogPrimitives ? undefined : onClose}
      className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white dark:focus-visible:ring-emerald-400/70"
    >
      <X className="size-4" aria-hidden="true" />
    </button>
  )

  return (
    <>
      {/* Drawer Header */}
      <div className="shrink-0 border-b border-neutral-200 px-4 pt-4 pb-3 dark:border-neutral-800 gruvbox:border-neutral-700">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <ContextIcon kind={drawer.kind} />
              {useDialogPrimitives ? (
                <DialogTitle className="truncate text-base leading-tight font-semibold text-neutral-950 dark:text-neutral-50">
                  {drawer.label}
                </DialogTitle>
              ) : (
                <h2 className="truncate text-base leading-tight font-semibold text-neutral-950 dark:text-neutral-50">
                  {drawer.label}
                </h2>
              )}
            </div>
            {useDialogPrimitives ? (
              <DialogDescription className="sr-only">
                Select a problem in {drawer.label} and view your solved
                progress.
              </DialogDescription>
            ) : null}
            <Link
              href={drawer.overviewHref}
              prefetch={false}
              onClick={onClose}
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 underline-offset-4 transition-colors hover:text-emerald-800 hover:underline focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              <span>{drawer.overviewLabel}</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>

          {useDialogPrimitives ? (
            <DialogClose asChild>{closeButton}</DialogClose>
          ) : (
            closeButton
          )}
        </div>

        {/* Overall Progress Bar */}
        {showProgress && progress ? (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-neutral-800 dark:text-neutral-200">
                <span className="font-geist-mono font-semibold tabular-nums">
                  {progress.solved}
                </span>{" "}
                of{" "}
                <span className="font-geist-mono font-semibold tabular-nums">
                  {progress.total}
                </span>{" "}
                solved
                {progress.unsolved > 0 ? (
                  <span className="text-neutral-600 dark:text-neutral-400">
                    {" "}
                    · {progress.unsolved} left
                  </span>
                ) : null}
              </span>
              <span className="font-geist-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                {progress.percentage}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={progress.percentage}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${drawer.label} progress: ${progress.solved} of ${progress.total} solved (${progress.percentage}%)`}
              className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800 gruvbox:bg-neutral-700"
            >
              <div
                className="h-full rounded-full bg-emerald-700 transition-[width] duration-300 dark:bg-emerald-400"
                style={{ width: `${progress.percentage}%` }}
              />
            </div>
          </div>
        ) : (
          <p className="mt-2.5 font-geist-mono text-xs text-neutral-600 tabular-nums dark:text-neutral-300">
            {drawer.total} {drawer.total === 1 ? "problem" : "problems"} ·
            Currently on #{drawer.currentProblemId} ({navigation.position} of{" "}
            {navigation.total})
          </p>
        )}

        {/* Filter Pills & Quick Search */}
        <div className="mt-3 flex flex-col gap-2">
          <div
            role="group"
            aria-label="Filter problems by status"
            className="flex flex-wrap items-center gap-1.5"
          >
            {filterOptions.map((option) => {
              const active = statusFilter === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onStatusFilterChange(option.value)}
                  className={cn(
                    "inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:focus-visible:ring-emerald-400/70",
                    active
                      ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-200 gruvbox:border-emerald-400/50 gruvbox:bg-emerald-950 gruvbox:text-emerald-300"
                      : "border-neutral-300 bg-neutral-50 text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white",
                  )}
                >
                  <span>{option.label}</span>
                  {option.count !== null ? (
                    <span
                      className={cn(
                        "font-geist-mono text-[11px] tabular-nums",
                        active
                          ? "text-white/90 dark:text-emerald-200"
                          : "text-neutral-600 dark:text-neutral-400",
                      )}
                    >
                      {option.count}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>

          {showSearch ? (
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-neutral-500 dark:text-neutral-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder="Search by #number or title..."
                aria-label="Search problems"
                className="h-8 w-full rounded-md border border-neutral-300 bg-neutral-50 py-1 pr-8 pl-8 text-xs text-neutral-900 placeholder:text-neutral-500 focus-visible:border-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-600/40 focus-visible:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder:text-neutral-400 dark:focus-visible:border-emerald-400 dark:focus-visible:ring-emerald-400/40 gruvbox:bg-neutral-950"
              />
              {searchQuery.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => onSearchQueryChange("")}
                  className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-neutral-500 hover:bg-neutral-200/80 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Scrollable Problem List */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {filteredGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              No matching problems
            </p>
            <p className="max-w-xs text-xs text-neutral-600 dark:text-neutral-400">
              {!showProgress && statusFilter === "solved"
                ? "Sign in or solve a problem in this session to track solved progress."
                : "Try switching the status filter or clearing your search query."}
            </p>
            {statusFilter !== "all" || searchQuery.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onStatusFilterChange("all")
                  onSearchQueryChange("")
                }}
                className="mt-1 inline-flex h-7 cursor-pointer items-center rounded-md border border-neutral-300 bg-neutral-50 px-3 text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                Reset filters
              </button>
            ) : null}
          </div>
        ) : drawer.kind === "catalog" ? (
          <ul className="divide-y divide-neutral-200/80 dark:divide-neutral-800/80 gruvbox:divide-neutral-800">
            {filteredGroups.flatMap((group) =>
              group.items.map((item) => {
                const isCurrent = item.slug === drawer.currentSlug
                const shouldAttachRef = isCurrent && !assignedActiveRef
                if (shouldAttachRef) assignedActiveRef = true
                return (
                  <DrawerProblemRow
                    key={`${group.id}:${item.slug}`}
                    item={item}
                    isCurrent={isCurrent}
                    linkRef={shouldAttachRef ? activeRowRef : undefined}
                    onSelect={onClose}
                  />
                )
              }),
            )}
          </ul>
        ) : (
          <div>
            {filteredGroups.map((group) => {
              const groupProgress = summarizeDrawerGroupProgress(group)
              const groupDone =
                showProgress &&
                groupProgress.total > 0 &&
                groupProgress.solved === groupProgress.total
              const headingId = `drawer-group-${group.id}`
              return (
                <section key={group.id} aria-labelledby={headingId}>
                  <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y border-neutral-200/90 bg-neutral-100/95 px-4 py-2 backdrop-blur-xs dark:border-neutral-800 dark:bg-neutral-900/95 gruvbox:border-neutral-700 gruvbox:bg-neutral-800/95">
                    <div className="flex min-w-0 items-center gap-2">
                      <h3
                        id={headingId}
                        className="truncate text-xs font-semibold text-neutral-800 dark:text-neutral-200"
                      >
                        {group.title}
                      </h3>
                      {group.weight !== undefined ? (
                        <span className="shrink-0 rounded-full border border-emerald-600/30 bg-emerald-50 px-1.5 py-0.5 font-geist-mono text-[10px] leading-none font-semibold text-emerald-800 tabular-nums dark:border-emerald-500/30 dark:bg-emerald-950/70 dark:text-emerald-300">
                          {group.weight}%
                        </span>
                      ) : null}
                    </div>
                    <span
                      className={cn(
                        "shrink-0 font-geist-mono text-[11px] font-medium tabular-nums",
                        groupDone
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-neutral-600 dark:text-neutral-300",
                      )}
                    >
                      {showProgress
                        ? `${groupProgress.solved}/${groupProgress.total}`
                        : `${groupProgress.total}`}
                    </span>
                  </div>
                  <ul className="divide-y divide-neutral-200/80 dark:divide-neutral-800/80 gruvbox:divide-neutral-800">
                    {group.items.map((item) => {
                      const isCurrent = item.slug === drawer.currentSlug
                      const shouldAttachRef = isCurrent && !assignedActiveRef
                      if (shouldAttachRef) assignedActiveRef = true
                      return (
                        <DrawerProblemRow
                          key={`${group.id}:${item.slug}`}
                          item={item}
                          isCurrent={isCurrent}
                          linkRef={shouldAttachRef ? activeRowRef : undefined}
                          onSelect={onClose}
                        />
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}

export function ProblemNavBar({
  navigation,
  drawer = null,
  isAuthenticated = false,
  userId = null,
}: {
  navigation: ProblemNavContext | null
  drawer?: ProblemNavDrawerData | null
  isAuthenticated?: boolean
  userId?: string | null
}) {
  const [open, setOpen] = useState(false)
  const [statusFilter, setStatusFilter] =
    useState<ProblemDrawerStatusFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")
  const activeRowRef = useRef<HTMLAnchorElement | null>(null)

  const statusOverrides = useProblemStatusOverrides(
    isAuthenticated ? userId : null,
  )
  const firstTryOverrides = useProblemFirstTryOverrides(
    isAuthenticated ? userId : null,
  )

  const effectiveDrawer = useMemo(
    () =>
      drawer
        ? isAuthenticated
          ? applyDrawerStatusesBySlug(
              drawer,
              statusOverrides,
              firstTryOverrides,
            )
          : drawer
        : null,
    [drawer, firstTryOverrides, isAuthenticated, statusOverrides],
  )

  const progress = useMemo(
    () => (effectiveDrawer ? summarizeDrawerProgress(effectiveDrawer) : null),
    [effectiveDrawer],
  )

  const showProgress = Boolean(effectiveDrawer && progress && isAuthenticated)

  useEffect(() => {
    if (!open) return
    const rafId = window.requestAnimationFrame(() => {
      activeRowRef.current?.scrollIntoView?.({ block: "center" })
    })
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [open])

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (!nextOpen) {
      setStatusFilter("all")
      setSearchQuery("")
    }
  }

  if (!navigation) return null

  const triggerTooltip =
    showProgress && progress
      ? `Browse ${navigation.label} (${progress.solved}/${progress.total} solved)`
      : `Browse ${navigation.label} problem list`

  return (
    <nav
      aria-label="Problem navigation"
      className="@container mx-2 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-neutral-200/90 bg-white/95 px-2 py-1.5 text-xs shadow-2xs dark:border-neutral-800 dark:bg-neutral-950/90 gruvbox:border-neutral-700 gruvbox:bg-neutral-950"
    >
      {effectiveDrawer ? (
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <EasyTooltip dontInterceptClick tip={triggerTooltip}>
            <DialogTrigger asChild>
              <button
                type="button"
                data-testid="problem-nav-drawer-trigger"
                aria-label={triggerTooltip}
                className="group inline-flex h-7 min-w-0 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md px-2 text-neutral-800 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:text-neutral-100 dark:hover:bg-neutral-800/90 dark:hover:text-white dark:focus-visible:ring-emerald-400/70"
              >
                <ContextIcon kind={navigation.kind} />
                <span className="truncate font-medium">{navigation.label}</span>

                {showProgress && progress ? (
                  <>
                    <span
                      data-testid="problem-nav-progress-badge"
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 font-geist-mono text-[11px] leading-none font-medium tabular-nums",
                        progress.solved > 0
                          ? "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300"
                          : "border-neutral-300/90 bg-neutral-100 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300",
                      )}
                    >
                      {progress.solved}/{progress.total}
                      <span className="hidden @[420px]:ml-1 @[420px]:inline">
                        solved
                      </span>
                      <span className="sr-only @[420px]:hidden"> solved</span>
                    </span>
                    <span
                      aria-hidden="true"
                      data-testid="problem-nav-mini-progress"
                      className="hidden h-1.5 w-10 shrink-0 overflow-hidden rounded-full bg-neutral-200 @[480px]:inline-flex dark:bg-neutral-800 gruvbox:bg-neutral-700"
                    >
                      <span
                        className="h-full rounded-full bg-emerald-700 transition-[width] duration-300 dark:bg-emerald-400"
                        style={{ width: `${progress.percentage}%` }}
                      />
                    </span>
                  </>
                ) : (
                  <span
                    data-testid="problem-nav-position-badge"
                    className="shrink-0 font-geist-mono text-[11px] text-neutral-600 tabular-nums dark:text-neutral-300"
                  >
                    {navigation.kind === "catalog"
                      ? `#${effectiveDrawer.currentProblemId} · ${navigation.position}/${navigation.total}`
                      : `${navigation.position}/${navigation.total}`}
                  </span>
                )}

                <ChevronDown
                  className={cn(
                    "size-3.5 shrink-0 text-neutral-500 transition-transform duration-150 dark:text-neutral-400",
                    open && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </button>
            </DialogTrigger>
          </EasyTooltip>

          <DialogPortal>
            <DialogOverlay className="bg-black/50 backdrop-blur-[1px]" />
            <DialogPrimitive.Content
              data-testid="problem-nav-drawer"
              className="fixed inset-y-0 left-0 z-50 flex h-dvh w-full max-w-[min(92vw,26rem)] flex-col border-r border-neutral-200 bg-white text-neutral-950 shadow-2xl duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:animate-in data-[state=open]:slide-in-from-left dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100 gruvbox:border-neutral-700 gruvbox:bg-neutral-900"
            >
              <ProblemNavDrawerPanel
                drawer={effectiveDrawer}
                navigation={navigation}
                showProgress={showProgress}
                progress={progress}
                statusFilter={statusFilter}
                searchQuery={searchQuery}
                onStatusFilterChange={setStatusFilter}
                onSearchQueryChange={setSearchQuery}
                onClose={() => handleOpenChange(false)}
                activeRowRef={activeRowRef}
                useDialogPrimitives
              />
            </DialogPrimitive.Content>
          </DialogPortal>
        </Dialog>
      ) : (
        <Link
          href={navigation.href}
          prefetch={true}
          className="group inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <ArrowLeft
            className="size-3 shrink-0 text-neutral-500 transition-transform group-hover:-translate-x-0.5 dark:text-neutral-400"
            aria-hidden="true"
          />
          <ContextIcon kind={navigation.kind} />
          <span className="truncate font-medium">{navigation.label}</span>
          <span className="shrink-0 font-geist-mono text-[11px] text-neutral-600 tabular-nums dark:text-neutral-300">
            {navigation.position}/{navigation.total}
          </span>
        </Link>
      )}

      <div className="flex shrink-0 items-center gap-1">
        {navigation.previous ? (
          <EasyTooltip
            dontInterceptClick
            tip={`Previous: #${navigation.previous.id} ${navigation.previous.title}`}
          >
            <Link
              href={navigation.previous.href}
              prefetch={true}
              aria-label={`Previous problem: #${navigation.previous.id} ${navigation.previous.title}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-neutral-200/90 bg-neutral-50/80 px-2 font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-200 dark:hover:border-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-white dark:focus-visible:ring-emerald-400/70 gruvbox:border-neutral-700"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              <span>Prev</span>
            </Link>
          </EasyTooltip>
        ) : (
          <EasyTooltip tip={`First problem in ${navigation.label}`}>
            <span
              aria-disabled="true"
              className="inline-flex h-7 cursor-not-allowed items-center gap-1 rounded-md border border-neutral-200/70 bg-neutral-50/40 px-2 font-medium text-neutral-500 opacity-60 select-none dark:border-neutral-800/70 dark:bg-neutral-900/40 dark:text-neutral-400"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              <span>Prev</span>
            </span>
          </EasyTooltip>
        )}

        {navigation.next ? (
          <EasyTooltip
            dontInterceptClick
            tip={`Next: #${navigation.next.id} ${navigation.next.title}`}
          >
            <Link
              href={navigation.next.href}
              prefetch={true}
              aria-label={`Next problem: #${navigation.next.id} ${navigation.next.title}`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-neutral-200/90 bg-neutral-50/80 px-2 font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-emerald-600/70 focus-visible:outline-none dark:border-neutral-800 dark:bg-neutral-900/80 dark:text-neutral-200 dark:hover:border-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-white dark:focus-visible:ring-emerald-400/70 gruvbox:border-neutral-700"
            >
              <span>Next</span>
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Link>
          </EasyTooltip>
        ) : (
          <EasyTooltip tip={`Last problem in ${navigation.label}`}>
            <span
              aria-disabled="true"
              className="inline-flex h-7 cursor-not-allowed items-center gap-1 rounded-md border border-neutral-200/70 bg-neutral-50/40 px-2 font-medium text-neutral-500 opacity-60 select-none dark:border-neutral-800/70 dark:bg-neutral-900/40 dark:text-neutral-400"
            >
              <span>Next</span>
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </span>
          </EasyTooltip>
        )}
      </div>
    </nav>
  )
}
