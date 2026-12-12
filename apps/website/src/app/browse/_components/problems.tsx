"use client"

import { useMemo, useState } from "react"
import {
  PiCaretDown,
  PiCaretUp,
  PiFunnelDuotone,
  PiMagnifyingGlass,
  PiMinus,
} from "react-icons/pi"

import { BadgeButton } from "@/components/badge-button"
import { BadgeCheckbox } from "@/components/badge-checkbox"
import { DesktopContainer, MobileContainer } from "@/components/media"
import { Problems } from "@/components/problems"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  DEFAULT_VISIBLE_TAG_LIMIT,
  getTagCounts,
  getVisibleTags,
  matchesProblemTagFilter,
} from "@/lib/browse-filters"
import type { getPublicProblemInfo } from "@/lib/server/problems"
import { cn } from "@/lib/utils"

const difficulties = ["easy", "medium", "hard"] as const

export function ProblemList({
  problems,
  tags,
}: {
  problems: Array<
    Awaited<ReturnType<typeof getPublicProblemInfo>> & {
      status?: "attempted" | "solved"
    }
  >
  tags: Array<string>
}) {
  const [filter, setFilter] = useState<{
    search: string
    difficulty: { easy: boolean; medium: boolean; hard: boolean }
    tags: Set<string>
  }>({
    search: "",
    difficulty: { easy: true, medium: true, hard: true },
    tags: new Set<string>(),
  })

  const [tagsExpanded, setTagsExpanded] = useState(false)

  const [options, setOptions] = useState<{ showTags: boolean }>({
    showTags: false,
  })

  const [sortOptions, setSortOptions] = useState<{
    id: "asc" | "desc"
    difficulty?: "asc" | "desc"
  }>({
    id: "asc",
    difficulty: undefined,
  })

  const tagCounts = useMemo(() => {
    const computed = getTagCounts(problems)
    const seen = new Set(computed.map((entry) => entry.tag))
    const missing = tags
      .filter((tag) => !seen.has(tag))
      .sort((a, b) => a.localeCompare(b))
      .map((tag) => ({ tag, count: 0 }))
    return [...computed, ...missing]
  }, [problems, tags])

  const visibleTags = useMemo(
    () =>
      getVisibleTags(
        tagCounts,
        filter.tags,
        tagsExpanded,
        DEFAULT_VISIBLE_TAG_LIMIT,
      ),
    [tagCounts, filter.tags, tagsExpanded],
  )

  const hasHiddenTags = tagCounts.length > DEFAULT_VISIBLE_TAG_LIMIT

  const activeFilterCount =
    filter.tags.size +
    (filter.search.trim().length > 0 ? 1 : 0) +
    difficulties.filter((d) => !filter.difficulty[d]).length

  const filteredProblems = useMemo(() => {
    return problems
      .filter(
        (problem) =>
          (problem.slug
            .toLowerCase()
            .replaceAll("-", "")
            .includes(
              filter.search
                .toLowerCase()
                .replaceAll("-", "")
                .replaceAll(" ", ""),
            ) ||
            problem.title
              .toLowerCase()
              .replaceAll("-", "")
              .replaceAll(" ", "")
              .includes(
                filter.search
                  .toLowerCase()
                  .replaceAll("-", "")
                  .replaceAll(" ", ""),
              )) &&
          filter.difficulty[problem.difficulty] &&
          matchesProblemTagFilter(problem.tags, filter.tags),
      )
      .sort((a, b) => {
        if (sortOptions.difficulty === "asc" && a.difficulty !== b.difficulty) {
          return (
            difficulties.indexOf(a.difficulty) -
            difficulties.indexOf(b.difficulty)
          )
        } else if (
          sortOptions.difficulty === "desc" &&
          a.difficulty !== b.difficulty
        ) {
          return (
            difficulties.indexOf(b.difficulty) -
            difficulties.indexOf(a.difficulty)
          )
        }
        return sortOptions.id === "asc" ? a.id - b.id : b.id - a.id
      })
  }, [filter, problems, sortOptions])

  const toggleTag = (tag: string) => {
    setFilter((prev) => {
      const nextTags = new Set(prev.tags)
      if (nextTags.has(tag)) {
        nextTags.delete(tag)
      } else {
        nextTags.add(tag)
      }
      return { ...prev, tags: nextTags }
    })
  }

  const filtersComponent = (
    <div className="flex w-64 flex-col gap-4">
      <div className="text-center text-xl font-bold text-neutral-500">
        FILTERS
      </div>
      <Card className="px-4 py-2">
        <div className="text-center text-sm font-semibold text-neutral-400">
          OPTIONS
        </div>
        <div className="my-2 flex flex-col items-center justify-center gap-4">
          <div className="relative w-full">
            <Input
              className="h-8 text-neutral-500 placeholder:text-neutral-400 dark:bg-black"
              placeholder="Search"
              value={filter.search}
              onChange={(e) => {
                setFilter((prev) => ({ ...prev, search: e.target.value }))
              }}
            />
            <PiMagnifyingGlass className="absolute top-1/2 right-2 -translate-y-1/2 text-neutral-400" />
          </div>
          <BadgeCheckbox
            value={options.showTags}
            onValueChange={(val) => {
              setOptions((prev) => ({
                ...prev,
                showTags: val,
              }))
            }}
            className="bg-neutral-800 text-white hover:bg-neutral-700 dark:hover:bg-neutral-900"
          >
            Show Tags
          </BadgeCheckbox>
        </div>
      </Card>
      <Card className="px-4 py-2">
        <div className="text-center text-sm font-semibold text-neutral-400">
          SORT BY
        </div>
        <div className="my-2 flex items-center justify-center gap-2">
          <BadgeButton
            className="flex grow gap-2"
            onClick={() => {
              setSortOptions((prev) => ({
                ...prev,
                id: prev.id === "asc" ? "desc" : "asc",
              }))
            }}
          >
            {sortOptions.id === "asc" ? (
              <PiCaretDown />
            ) : sortOptions.id === "desc" ? (
              <PiCaretUp />
            ) : (
              <PiMinus />
            )}
            <div className="grow text-center">ID</div>
          </BadgeButton>
          <BadgeButton
            className="flex grow gap-2"
            onClick={() => {
              setSortOptions((prev) => ({
                ...prev,
                difficulty:
                  prev.difficulty === "asc"
                    ? "desc"
                    : prev.difficulty === "desc"
                      ? undefined
                      : "asc",
              }))
            }}
          >
            {sortOptions.difficulty === "asc" ? (
              <PiCaretDown />
            ) : sortOptions.difficulty === "desc" ? (
              <PiCaretUp />
            ) : (
              <PiMinus />
            )}
            <div className="grow text-center">Difficulty</div>
          </BadgeButton>
        </div>
      </Card>
      <Card className="px-4 py-2">
        <div className="text-center text-sm font-semibold text-neutral-400">
          DIFFICULTY
        </div>
        <div className="my-2 flex flex-col items-center gap-2">
          {difficulties.map((d) => (
            <BadgeCheckbox
              key={d}
              value={filter.difficulty[d]}
              onValueChange={(val) => {
                setFilter((prev) => ({
                  ...prev,
                  difficulty: { ...prev.difficulty, [d]: val },
                }))
              }}
              className={cn({
                "bg-emerald-100 text-emerald-600 hover:bg-emerald-200 dark:bg-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-900":
                  d === "easy",
                "bg-orange-100 text-orange-600 hover:bg-orange-200 dark:bg-orange-800 dark:text-orange-400 dark:hover:bg-orange-900":
                  d === "medium",
                "bg-rose-100 text-rose-600 hover:bg-rose-200 dark:bg-rose-800 dark:text-rose-400 dark:hover:bg-rose-900":
                  d === "hard",
              })}
            >
              {d}
            </BadgeCheckbox>
          ))}
        </div>
      </Card>
      <Card className="px-4 py-3">
        <div className="relative flex items-center justify-center">
          <div className="text-center text-sm font-semibold text-neutral-400">
            TAGS
          </div>
          {filter.tags.size > 0 && (
            <button
              type="button"
              className="absolute right-0 cursor-pointer text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-100"
              onClick={() => {
                setFilter((prev) => ({
                  ...prev,
                  tags: new Set<string>(),
                }))
              }}
            >
              Clear ({filter.tags.size})
            </button>
          )}
        </div>
        <div className="my-2.5 flex flex-wrap gap-1.5">
          {visibleTags.map(({ tag, count }) => {
            const isSelected = filter.tags.has(tag)
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleTag(tag)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:outline-none",
                  isSelected
                    ? "border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-800 dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
                    : "border-neutral-300 bg-neutral-100 text-neutral-700 hover:border-neutral-400 hover:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-neutral-600 dark:hover:bg-neutral-800",
                )}
              >
                <span>{tag}</span>
                <span
                  className={cn(
                    "text-[10px] tabular-nums",
                    isSelected
                      ? "text-neutral-300 dark:text-neutral-600"
                      : "text-neutral-400 dark:text-neutral-500",
                  )}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>
        {hasHiddenTags && (
          <button
            type="button"
            className="mt-1 flex w-full cursor-pointer items-center justify-center gap-1 rounded-md py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            onClick={() => setTagsExpanded((prev) => !prev)}
          >
            {tagsExpanded ? (
              <>
                <PiCaretUp className="size-3.5" />
                <span>Show fewer tags</span>
              </>
            ) : (
              <>
                <PiCaretDown className="size-3.5" />
                <span>Show all {tagCounts.length} tags</span>
              </>
            )}
          </button>
        )}
      </Card>
    </div>
  )

  return (
    <>
      <div className="flex items-center justify-between">
        <div className="flex flex-col">
          <div className="mt-4 font-clash-display text-2xl font-semibold">
            Problems
          </div>
          <div className="mb-4 font-clash-display text-sm text-neutral-500 md:text-base">
            Browse all problems and filter by tags.
          </div>
        </div>
        <MobileContainer className="w-fit">
          <Dialog>
            <DialogTrigger asChild>
              <Button
                className="relative px-2 py-2"
                variant="outline"
                aria-label="Open problem filters"
              >
                <PiFunnelDuotone className="size-6" />
                {activeFilterCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-neutral-900 text-[10px] font-semibold text-white dark:bg-neutral-100 dark:text-neutral-900">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] w-fit overflow-y-auto">
              <DialogTitle className="sr-only">Problem Filters</DialogTitle>
              {filtersComponent}
            </DialogContent>
          </Dialog>
        </MobileContainer>
      </div>
      <div className="flex gap-4">
        <Problems problems={filteredProblems} showTags={options.showTags} />
        <DesktopContainer className="w-fit">
          {filtersComponent}
        </DesktopContainer>
      </div>
    </>
  )
}

export function ProblemListSkeleton() {
  return (
    <div className="flex gap-4">
      <div className="flex h-fit w-full flex-col divide-y divide-neutral-400 overflow-hidden rounded-xl border border-neutral-400 dark:divide-neutral-800 dark:border-neutral-800">
        <div className="flex divide-x divide-neutral-400 border-b bg-gray-50 font-semibold *:p-2 dark:divide-neutral-800 dark:bg-neutral-900">
          <div className="w-20 text-center">#</div>
          <div className="flex grow items-center justify-between">
            <p className="grow">Title</p>
          </div>
          <div className="w-10 text-center lg:w-20">Status</div>
        </div>
        <div className="divide-y">
          {Array.from({ length: 10 }).map((_, idx) => (
            <ProblemSkeleton key={idx} />
          ))}
        </div>
      </div>
      <div className="flex w-64 flex-col gap-4">
        <div className="text-center text-xl font-bold text-neutral-500">
          FILTERS
        </div>
        <Card className="px-4 py-2">
          <div className="text-center text-sm font-semibold text-neutral-400">
            OPTIONS
          </div>
          <div className="my-2 flex flex-col items-center justify-center gap-2">
            <div className="relative w-full">
              <Input
                className="h-8 text-neutral-500 placeholder:text-neutral-400"
                placeholder="Search"
              />
              <PiMagnifyingGlass className="absolute top-1/2 right-2 -translate-y-1/2 text-neutral-400" />
            </div>
          </div>
        </Card>
        <Card className="px-4 py-2">
          <div className="text-center text-sm font-semibold text-neutral-400">
            DIFFICULTY
          </div>
          <div className="my-2 flex flex-col items-center gap-2"></div>
        </Card>
        <Card className="px-4 py-2">
          <div className="text-center text-sm font-semibold text-neutral-400">
            TAGS
          </div>
        </Card>
      </div>
    </div>
  )
}

function ProblemSkeleton() {
  return (
    <div className="flex cursor-pointer divide-x transition-colors *:p-2 hover:bg-gray-100 dark:bg-neutral-950">
      <div className="flex w-20 animate-pulse items-center justify-center font-geist-mono">
        <div className="h-6 w-8 animate-pulse bg-neutral-100 dark:bg-neutral-800"></div>
      </div>
      <div className="flex grow flex-col">
        <div className="flex h-6 w-40 animate-pulse items-center justify-between bg-neutral-100 px-2 dark:bg-neutral-800" />
      </div>
      <div className="w-10 lg:w-20"></div>
    </div>
  )
}
