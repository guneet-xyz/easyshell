"use client"

import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ExternalLink,
  FileText,
  RefreshCw,
} from "lucide-react"
import type { MDXComponents } from "mdx/types"
import moment from "moment"
import { MDXRemote } from "next-mdx-remote"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  PiBookOpenDuotone,
  PiCheckCircleDuotone,
  PiLockSimpleDuotone,
} from "react-icons/pi"

import { useEditorialConfirmed } from "@/components/editorial-confirm-dialog"
import { ProblemLink } from "@/components/problem-link/client"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ConceptLink, WikiLink } from "@/components/wiki-link/client"
import { useProblemStatus } from "@/lib/client/problem-status-sync"
import { writeEditorialConfirmed } from "@/lib/client/spoiler-confirm"
import { trackEvent } from "@/lib/client/telemetry"
import type { ProblemSolveStatus } from "@/lib/series"
import {
  getProblemEditorial,
  type ProblemEditorialResult,
} from "@/lib/server/actions/get-problem-editorial"
import { cn } from "@/lib/utils"
import { customComponents } from "@/mdx-components"

export type LeftPaneTab = "description" | "editorial"

export interface NextProblemLink {
  id: number
  slug: string
  title: string
  href: string
}

const editorialCache = new Map<string, ProblemEditorialResult>()
const inFlightEditorials = new Map<
  string,
  Promise<ProblemEditorialResult | null>
>()
const trackedEditorialViews = new Set<string>()

export function getCachedProblemEditorial(
  slug: string,
): ProblemEditorialResult | undefined {
  return editorialCache.get(slug)
}

export function clearProblemEditorialCache(): void {
  editorialCache.clear()
  inFlightEditorials.clear()
  trackedEditorialViews.clear()
}

export async function loadProblemEditorial(
  slug: string,
): Promise<ProblemEditorialResult | null> {
  const cached = editorialCache.get(slug)
  if (cached) return cached

  const existing = inFlightEditorials.get(slug)
  if (existing) return existing

  const request = getProblemEditorial(slug)
    .then((result) => {
      if (result) {
        editorialCache.set(slug, result)
      }
      return result
    })
    .finally(() => {
      inFlightEditorials.delete(slug)
    })

  inFlightEditorials.set(slug, request)
  return request
}

export function resolveInitialLeftPaneTab(
  requestedTab: string | null,
  hasEditorial: boolean,
): LeftPaneTab {
  if (hasEditorial && requestedTab === "editorial") {
    return "editorial"
  }
  return "description"
}

export function resolveNextLeftPaneTab({
  currentTab,
  prevSlug,
  slug,
  requestedTab,
  hasEditorial,
}: {
  currentTab: LeftPaneTab
  prevSlug: string
  slug: string
  requestedTab: string | null
  hasEditorial: boolean
}): LeftPaneTab {
  if (!hasEditorial) {
    return "description"
  }
  if (prevSlug !== slug) {
    return resolveInitialLeftPaneTab(requestedTab, hasEditorial)
  }
  if (requestedTab === "editorial") {
    return "editorial"
  }
  if (requestedTab === "description") {
    return "description"
  }
  return currentTab
}

export function shouldAutoRevealEditorial({
  isSolved,
  hasConfirmed,
  revealParam,
}: {
  isSolved: boolean
  hasConfirmed: boolean
  revealParam: string | null
}): boolean {
  return isSolved || hasConfirmed || revealParam === "1"
}

const editorialMdxComponents: MDXComponents = {
  ...customComponents,
  h1: ({ children }) => (
    <h2 className="mt-6 mb-2 font-clash-display text-xl font-bold text-neutral-950 first:mt-0 dark:text-neutral-100">
      {children}
    </h2>
  ),
  h2: ({ children }) => (
    <h2 className="mt-6 mb-2 font-clash-display text-lg font-bold text-neutral-950 first:mt-0 dark:text-neutral-100">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-4 mb-1.5 font-clash-display text-base font-semibold text-neutral-900 dark:text-neutral-100">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="my-2.5 text-sm leading-relaxed text-neutral-800 dark:text-neutral-200">
      {children}
    </p>
  ),
  li: ({ children }) => (
    <li className="my-1.5 text-sm leading-relaxed text-neutral-800 dark:text-neutral-200">
      {children}
    </li>
  ),
  ul: ({ children }) => (
    <ul className="my-2.5 list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2.5 list-decimal space-y-1 pl-5">{children}</ol>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-neutral-950 dark:text-neutral-100">
      {children}
    </strong>
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target={href?.startsWith("http") ? "_blank" : undefined}
      rel={href?.startsWith("http") ? "noopener noreferrer" : undefined}
      className="font-medium text-emerald-700 underline decoration-emerald-700/40 underline-offset-4 transition-colors hover:text-emerald-800 focus-visible:rounded-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-emerald-300 dark:decoration-emerald-400/40 dark:hover:text-emerald-200"
    >
      {children}
    </a>
  ),
  ProblemLink: ({ slug }: { slug: string }) => <ProblemLink slug={slug} />,
  WikiLink: ({
    slug,
    children,
  }: {
    slug: string
    children?: React.ReactNode
  }) => <WikiLink slug={slug}>{children}</WikiLink>,
  ConceptLink: ({
    slug,
    children,
  }: {
    slug: string
    children?: React.ReactNode
  }) => <ConceptLink slug={slug}>{children}</ConceptLink>,
}

function EditorialLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading editorial walkthrough"
      className="space-y-4 py-2"
    >
      <span className="sr-only">Loading editorial walkthrough...</span>
      <div className="space-y-2">
        <div className="h-5 w-44 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-3.5 w-full animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
        <div className="h-3.5 w-5/6 animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
      </div>
      <div className="h-32 w-full animate-pulse rounded-md border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900" />
      <div className="space-y-2">
        <div className="h-4 w-36 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-3.5 w-11/12 animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
        <div className="h-3.5 w-4/5 animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
      </div>
    </div>
  )
}

export function ProblemEditorialPanel({
  slug,
  title,
  isSolved,
  revealRequested = false,
  nextProblem = null,
  onBackToDescription,
}: {
  slug: string
  title: string
  isSolved: boolean
  revealRequested?: boolean
  nextProblem?: NextProblemLink | null
  onBackToDescription: () => void
}) {
  const storedConfirmed = useEditorialConfirmed(slug, isSolved)
  const [localRevealed, setLocalRevealed] = useState(false)
  const [editorial, setEditorial] = useState<ProblemEditorialResult | null>(
    () => getCachedProblemEditorial(slug) ?? null,
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const hasConfirmed = storedConfirmed || localRevealed
  const isUnlocked = shouldAutoRevealEditorial({
    isSolved,
    hasConfirmed,
    revealParam: revealRequested ? "1" : null,
  })

  const trackEditorialOpenOnce = useCallback(
    (options: { solved: boolean; confirmed: boolean }) => {
      if (trackedEditorialViews.has(slug)) return
      trackedEditorialViews.add(slug)
      trackEvent("editorial.view", {
        problemSlug: slug,
        properties: {
          stage: "open",
          source: "workspace-tab",
          solved: options.solved,
          confirmed: options.confirmed,
        },
      })
    },
    [slug],
  )

  useEffect(() => {
    if (!isUnlocked) return

    trackEditorialOpenOnce({
      solved: isSolved,
      confirmed: !isSolved,
    })

    const cached = getCachedProblemEditorial(slug)
    if (cached) {
      setEditorial(cached)
      setError(null)
      setLoading(false)
      return
    }

    let cancelled = false
    setEditorial(null)
    setLoading(true)
    setError(null)

    void loadProblemEditorial(slug)
      .then((result) => {
        if (cancelled) return
        if (!result) {
          setEditorial(null)
          setError("This editorial could not be loaded right now.")
          return
        }
        setEditorial(result)
      })
      .catch(() => {
        if (cancelled) return
        setEditorial(null)
        setError("Something went wrong while loading this editorial.")
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [isUnlocked, isSolved, slug, reloadToken, trackEditorialOpenOnce])

  const handleRevealClick = () => {
    writeEditorialConfirmed(slug)
    setLocalRevealed(true)
    trackEditorialOpenOnce({ solved: false, confirmed: true })
  }

  if (!isUnlocked) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
        <div
          data-testid="editorial-spoiler-shield"
          className="mx-auto max-w-lg rounded-xl border border-neutral-200 bg-neutral-50/90 p-6 shadow-2xs dark:border-neutral-800 dark:bg-neutral-950/70"
        >
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-950/60 dark:text-amber-300">
              <PiLockSimpleDuotone className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-clash-display text-lg font-bold text-neutral-950 dark:text-neutral-100">
                Ready to see the solution walkthrough?
              </h2>
              <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                Full verified solution &amp; commands · Contains spoilers
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            The editorial for{" "}
            <span className="font-medium text-neutral-950 dark:text-neutral-100">
              {title}
            </span>{" "}
            walks through the complete solution right next to your live
            terminal. If you only want a small nudge, try the Hints in the
            Description tab first — viewing editorials does not affect your
            hint-usage status.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-700 dark:hover:bg-emerald-600"
              onClick={handleRevealClick}
            >
              <PiBookOpenDuotone className="size-4" aria-hidden="true" />
              <span>Reveal Editorial</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={onBackToDescription}
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Back to Description</span>
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3 dark:border-neutral-800">
        {isSolved ? (
          <span
            data-testid="editorial-solved-pill"
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300"
          >
            <PiCheckCircleDuotone className="size-3.5" aria-hidden="true" />
            <span>Solved — Compare Approaches</span>
          </span>
        ) : (
          <span
            data-testid="editorial-unlocked-pill"
            className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
          >
            <PiBookOpenDuotone className="size-3.5" aria-hidden="true" />
            <span>Solution Walkthrough</span>
          </span>
        )}
        {editorial?.lastEdited ? (
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            Updated {moment(editorial.lastEdited).format("MMM D, YYYY")}
          </span>
        ) : null}
      </div>

      <div className="mt-4">
        {loading ? (
          <EditorialLoadingSkeleton />
        ) : error ? (
          <div
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50/90 p-4 text-sm text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
                aria-hidden="true"
              />
              <div className="space-y-2.5">
                <p className="font-medium">{error}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => setReloadToken((count) => count + 1)}
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    <span>Try again</span>
                  </Button>
                  <a
                    href={`/wiki/${slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
                  >
                    <span>Open standalone page</span>
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        ) : editorial ? (
          <article className="pb-2">
            <h2 className="font-clash-display text-xl font-bold text-neutral-950 dark:text-neutral-50">
              {editorial.title}
            </h2>
            <div className="mt-3">
              <MDXRemote
                {...editorial.serialized}
                components={editorialMdxComponents}
              />
            </div>
          </article>
        ) : null}
      </div>

      <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4 pb-2 dark:border-neutral-800">
        <div className="flex flex-wrap items-center gap-2">
          {nextProblem ? (
            <Link
              href={nextProblem.href}
              prefetch={true}
              title={`Next: #${nextProblem.id} ${nextProblem.title}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              <span>Next Problem</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={onBackToDescription}
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Back to Description</span>
          </Button>
        </div>

        <a
          href={`/wiki/${slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-neutral-300 bg-background px-3 text-xs font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <span>Open standalone page</span>
          <ExternalLink
            className="size-3.5 shrink-0 text-neutral-500 dark:text-neutral-400"
            aria-hidden="true"
          />
        </a>
      </footer>
    </div>
  )
}

export function ProblemWorkspaceTabs({
  slug,
  title,
  hasEditorial,
  initialProblemStatus,
  userId,
  nextProblem = null,
  descriptionContent,
}: {
  slug: string
  title: string
  hasEditorial: boolean
  initialProblemStatus: ProblemSolveStatus | null
  userId: string | null
  nextProblem?: NextProblemLink | null
  descriptionContent: React.ReactNode
}) {
  const searchParams = useSearchParams()
  const requestedTab = searchParams.get("tab")
  const revealRequested = searchParams.get("reveal") === "1"

  const liveStatus = useProblemStatus(slug, initialProblemStatus, userId)
  const isSolved = liveStatus === "solved"
  const storedConfirmed = useEditorialConfirmed(slug, isSolved)

  const [activeTab, setActiveTab] = useState<LeftPaneTab>(() =>
    resolveInitialLeftPaneTab(requestedTab, hasEditorial),
  )
  const prevSlugRef = useRef(slug)

  useEffect(() => {
    const prevSlug = prevSlugRef.current
    prevSlugRef.current = slug
    setActiveTab((currentTab) =>
      resolveNextLeftPaneTab({
        currentTab,
        prevSlug,
        slug,
        requestedTab,
        hasEditorial,
      }),
    )
  }, [slug, requestedTab, hasEditorial])

  if (!hasEditorial) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {descriptionContent}
      </div>
    )
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => {
        if (value === "description" || value === "editorial") {
          setActiveTab(value)
        }
      }}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="mx-2 mb-2 shrink-0">
        <TabsList className="w-full" aria-label="Problem workspace sections">
          <TabsTrigger
            value="description"
            className="grow gap-1.5 text-sm"
            data-testid="left-tab-description"
          >
            <FileText className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Description</span>
          </TabsTrigger>
          <TabsTrigger
            value="editorial"
            className="grow gap-1.5 text-sm"
            data-testid="left-tab-editorial"
          >
            <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Editorial</span>
            {isSolved ? (
              <PiCheckCircleDuotone
                className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
            ) : !storedConfirmed && !revealRequested ? (
              <PiLockSimpleDuotone
                className="size-3.5 shrink-0 text-neutral-500 dark:text-neutral-400"
                aria-hidden="true"
              />
            ) : null}
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent
        value="description"
        forceMount
        className={cn(
          "mt-0 flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden",
        )}
      >
        {descriptionContent}
      </TabsContent>

      <TabsContent
        value="editorial"
        className="mt-0 min-h-0 flex-1 overflow-hidden data-[state=active]:flex data-[state=active]:flex-col"
      >
        {activeTab === "editorial" ? (
          <ProblemEditorialPanel
            key={slug}
            slug={slug}
            title={title}
            isSolved={isSolved}
            revealRequested={revealRequested}
            nextProblem={nextProblem}
            onBackToDescription={() => setActiveTab("description")}
          />
        ) : null}
      </TabsContent>
    </Tabs>
  )
}
