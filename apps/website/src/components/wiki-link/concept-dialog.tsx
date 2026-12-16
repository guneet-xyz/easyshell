"use client"

import {
  AlertCircle,
  BookOpen,
  ExternalLink,
  RefreshCw,
  Terminal,
} from "lucide-react"
import type { MDXComponents } from "mdx/types"
import moment from "moment"
import { MDXRemote } from "next-mdx-remote"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { EasyTooltip } from "@/components/ui/tooltip"
import { getConceptBySlug } from "@/lib/concepts"
import {
  getWikiConcept,
  type WikiConceptResult,
} from "@/lib/server/actions/get-wiki-concept"
import { cn } from "@/lib/utils"
import { customComponents } from "@/mdx-components"

const conceptCache = new Map<string, WikiConceptResult>()
const inFlightConcepts = new Map<string, Promise<WikiConceptResult | null>>()

export function getCachedWikiConcept(
  slug: string,
): WikiConceptResult | undefined {
  return conceptCache.get(slug)
}

export function clearWikiConceptCache(): void {
  conceptCache.clear()
  inFlightConcepts.clear()
}

export async function loadWikiConcept(
  slug: string,
): Promise<WikiConceptResult | null> {
  const cached = conceptCache.get(slug)
  if (cached) return cached

  const existing = inFlightConcepts.get(slug)
  if (existing) return existing

  const request = getWikiConcept(slug)
    .then((result) => {
      if (result) {
        conceptCache.set(slug, result)
      }
      return result
    })
    .finally(() => {
      inFlightConcepts.delete(slug)
    })

  inFlightConcepts.set(slug, request)
  return request
}

const conceptMdxComponents: MDXComponents = {
  ...customComponents,
  h1: ({ children }) => (
    <h2 className="mt-5 mb-2 font-clash-display text-lg font-bold text-neutral-950 first:mt-0 dark:text-neutral-100">
      {children}
    </h2>
  ),
  h2: ({ children }) => (
    <h2 className="mt-5 mb-2 font-clash-display text-lg font-bold text-neutral-950 first:mt-0 dark:text-neutral-100">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-4 mb-1.5 font-clash-display text-base font-semibold text-neutral-900 dark:text-neutral-100">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="my-2 text-sm leading-relaxed text-neutral-800 dark:text-neutral-200">
      {children}
    </p>
  ),
  li: ({ children }) => (
    <li className="my-1 text-sm leading-relaxed text-neutral-800 dark:text-neutral-200">
      {children}
    </li>
  ),
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-neutral-950 dark:text-neutral-100">
      {children}
    </strong>
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-emerald-700 underline decoration-emerald-700/40 underline-offset-4 transition-colors hover:text-emerald-800 focus-visible:rounded-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-emerald-300 dark:decoration-emerald-400/40 dark:hover:text-emerald-200"
    >
      {children}
    </a>
  ),
}

function formatFallbackTitle(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function ConceptLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading concept reference"
      className="space-y-4 py-2"
    >
      <span className="sr-only">Loading concept reference...</span>
      <div className="space-y-2">
        <div className="h-5 w-40 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-3.5 w-full animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
        <div className="h-3.5 w-5/6 animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
      </div>
      <div className="h-28 w-full animate-pulse rounded-md border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900" />
      <div className="space-y-2">
        <div className="h-4 w-32 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
        <div className="h-3.5 w-11/12 animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
        <div className="h-3.5 w-3/4 animate-pulse rounded bg-neutral-200/80 dark:bg-neutral-800/80" />
      </div>
    </div>
  )
}

export function ConceptDialog({
  open,
  onOpenChange,
  slug,
  fallbackTitle,
  kind = "guide",
  summary,
  lastEdited,
  returnFocusToRef,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  slug: string
  fallbackTitle?: string
  kind?: "concept" | "guide"
  summary?: string
  lastEdited?: Date | string
  returnFocusToRef?: React.RefObject<HTMLElement | null>
}) {
  const [concept, setConcept] = useState<WikiConceptResult | null>(
    () => getCachedWikiConcept(slug) ?? null,
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const curatedFallback = getConceptBySlug(slug)
  const directFallbackHref = curatedFallback
    ? `/wiki/${curatedFallback.studyGuideSlug}`
    : kind === "guide"
      ? `/wiki/${slug}`
      : null

  useEffect(() => {
    if (!open) return

    const cached = getCachedWikiConcept(slug)
    if (cached) {
      setConcept(cached)
      setError(null)
      setLoading(false)
      return
    }

    let cancelled = false
    setConcept(null)
    setLoading(true)
    setError(null)

    void loadWikiConcept(slug)
      .then((result) => {
        if (cancelled) return
        if (!result) {
          setConcept(null)
          setError("This reference could not be loaded inline.")
          return
        }
        setConcept(result)
      })
      .catch(() => {
        if (cancelled) return
        setConcept(null)
        setError("Something went wrong while loading this reference.")
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [open, slug, reloadToken])

  const resolvedKind = concept?.kind ?? kind
  const resolvedTitle =
    concept?.title ??
    fallbackTitle ??
    curatedFallback?.title ??
    formatFallbackTitle(slug)
  const resolvedSummary =
    concept?.summary ??
    summary ??
    curatedFallback?.summary ??
    "Read this reference inline without interrupting your active terminal."
  const resolvedLastEdited = concept?.lastEdited ?? lastEdited
  const fullGuideHref = concept?.fullGuideHref ?? directFallbackHref

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[82dvh] flex-col gap-0 overflow-hidden border-neutral-200 bg-background p-0 shadow-xl sm:max-w-2xl dark:border-neutral-800"
        onCloseAutoFocus={(event) => {
          if (returnFocusToRef?.current) {
            event.preventDefault()
            returnFocusToRef.current.focus()
          }
        }}
      >
        <DialogHeader className="shrink-0 border-b border-neutral-200 px-6 pt-5 pr-12 pb-4 text-left dark:border-neutral-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2.5 py-0.5 font-clash-display text-[11px] font-semibold tracking-wide text-emerald-800 uppercase dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300">
              <BookOpen className="size-3 shrink-0" aria-hidden="true" />
              <span>
                {resolvedKind === "concept" ? "Concept" : "Study Guide"}
              </span>
            </span>
            {(concept?.category ?? curatedFallback?.category) ? (
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                {concept?.category ?? curatedFallback?.category}
              </span>
            ) : resolvedLastEdited ? (
              <span className="text-xs text-neutral-600 dark:text-neutral-300">
                Updated {moment(resolvedLastEdited).format("MMMM Do YYYY")}
              </span>
            ) : null}
          </div>
          <DialogTitle className="mt-1.5 font-clash-display text-xl leading-snug font-bold text-neutral-950 dark:text-neutral-100">
            {resolvedTitle}
          </DialogTitle>
          <DialogDescription className="text-sm text-neutral-600 dark:text-neutral-300">
            {resolvedSummary}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {loading ? (
            <ConceptLoadingSkeleton />
          ) : error ? (
            <div
              role="alert"
              className="rounded-md border border-amber-300 bg-amber-50/90 p-4 text-sm text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
                  aria-hidden="true"
                />
                <div className="space-y-2">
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
                    {directFallbackHref ? (
                      <a
                        href={directFallbackHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-700/30 bg-emerald-700 px-3 text-xs font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
                      >
                        <span>Open full guide</span>
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ) : concept ? (
            <div className="pb-2">
              <MDXRemote
                {...concept.serialized}
                components={conceptMdxComponents}
              />
            </div>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-3 border-t border-neutral-200 bg-neutral-50/70 px-6 py-3 sm:justify-between dark:border-neutral-800 dark:bg-neutral-950/50">
          <div className="hidden items-center gap-1.5 text-xs text-neutral-600 sm:inline-flex dark:text-neutral-300">
            <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Terminal stays active in the background</span>
          </div>
          <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
            {fullGuideHref ? (
              <a
                href={fullGuideHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-neutral-300 bg-background px-3 text-xs font-medium text-neutral-900 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                <span>Open full guide</span>
                <ExternalLink
                  className="size-3.5 shrink-0 text-neutral-600 dark:text-neutral-300"
                  aria-hidden="true"
                />
              </a>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ConceptDialogTrigger({
  slug,
  title,
  kind = "guide",
  summary,
  lastEdited,
  tooltip,
  className,
  children,
}: {
  slug: string
  title?: string
  kind?: "concept" | "guide"
  summary?: string
  lastEdited?: Date | string
  tooltip?: React.ReactNode
  className?: string
  children?: React.ReactNode
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)

  const triggerButton = (
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      className={className}
      onClick={() => setOpen(true)}
    >
      {children}
    </button>
  )

  return (
    <>
      {tooltip ? (
        <EasyTooltip dontInterceptClick tip={tooltip}>
          {triggerButton}
        </EasyTooltip>
      ) : (
        triggerButton
      )}

      <ConceptDialog
        open={open}
        onOpenChange={setOpen}
        slug={slug}
        fallbackTitle={title}
        kind={kind}
        summary={summary}
        lastEdited={lastEdited}
        returnFocusToRef={triggerRef}
      />
    </>
  )
}

export function ConceptLink({
  slug,
  className,
  children,
}: {
  slug: string
  className?: string
  children?: React.ReactNode
}) {
  const concept = getConceptBySlug(slug)
  if (!concept) {
    return (
      <code className="rounded-md border border-neutral-200/90 bg-neutral-100 px-1.5 py-0.5 font-geist-mono text-sm text-neutral-900 dark:border-transparent dark:bg-neutral-800 dark:text-neutral-100">
        {children ?? slug}
      </code>
    )
  }

  return (
    <ConceptDialogTrigger
      slug={concept.slug}
      title={concept.title}
      kind="concept"
      summary={concept.summary}
      tooltip={
        <div className="flex max-w-xs flex-col gap-0.5 text-left">
          <div className="font-clash-display text-sm font-bold">
            {concept.title}
          </div>
          <div className="text-xs opacity-90">{concept.summary}</div>
        </div>
      }
      className={cn(
        "mx-0.5 inline-flex cursor-pointer items-center gap-1 rounded-md border border-emerald-600/30 bg-emerald-50/90 px-2 py-0.5 align-baseline text-xs font-medium whitespace-nowrap text-emerald-900 shadow-2xs transition-colors hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60",
        className,
      )}
    >
      <BookOpen className="size-3 shrink-0" aria-hidden="true" />
      <span>{children ?? concept.title}</span>
    </ConceptDialogTrigger>
  )
}
