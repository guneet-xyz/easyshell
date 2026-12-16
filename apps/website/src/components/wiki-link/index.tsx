import { BookOpen } from "lucide-react"
import moment from "moment"
import Link from "next/link"

import { EasyTooltip } from "@/components/ui/tooltip"
import { getConceptBySlug } from "@/lib/concepts"
import type { getWikiMetadata } from "@/lib/server/actions/get-wiki-metadata"
import { cn } from "@/lib/utils"

import { ConceptDialogTrigger } from "./concept-dialog"

export function WikiLinkBase({
  metadata,
  slug,
  className,
  children,
}: {
  metadata: Awaited<ReturnType<typeof getWikiMetadata>> | null
  slug: string
  className?: string
  children?: React.ReactNode
}) {
  const concept = getConceptBySlug(slug)
  const isEditorial = metadata?.type === "editorial"
  const shouldOpenInlineDialog =
    !isEditorial && (concept !== null || metadata?.type === "guide")

  const tooltipContent =
    !isEditorial && concept ? (
      <div className="flex max-w-xs flex-col gap-0.5 text-left">
        <div className="font-clash-display text-sm font-bold">
          {concept.title}
        </div>
        <div className="text-xs opacity-90">{concept.summary}</div>
        <div className="pt-0.5 font-clash-display text-[10px] font-semibold tracking-wide uppercase opacity-80">
          Concept · Read inline
        </div>
      </div>
    ) : metadata ? (
      <div className="flex flex-col justify-center text-left">
        <div className="font-clash-display text-base font-bold">
          {metadata.title}
        </div>
        <div className="flex justify-between gap-3 font-clash-display text-xs opacity-80">
          <div>{moment(metadata.lastEdited).format("MMMM Do YYYY")}</div>
          <div>
            {metadata.type === "editorial"
              ? "EDITORIAL"
              : metadata.type === "guide"
                ? "STUDY GUIDE"
                : null}
          </div>
        </div>
      </div>
    ) : undefined

  if (shouldOpenInlineDialog) {
    return (
      <ConceptDialogTrigger
        slug={slug}
        title={concept?.title ?? metadata?.title}
        kind={concept ? "concept" : "guide"}
        summary={concept?.summary}
        lastEdited={metadata?.lastEdited}
        tooltip={tooltipContent}
        className={cn(
          "ml-1 inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-md border border-emerald-600/30 bg-emerald-50/90 px-2 py-0.5 align-baseline whitespace-nowrap text-neutral-900 shadow-xs transition-colors hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-neutral-100 dark:hover:bg-emerald-900/60",
          className,
        )}
      >
        <BookOpen
          className="size-3 shrink-0 text-emerald-700 dark:text-emerald-300"
          aria-hidden="true"
        />
        <span className="font-clash-display text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          {concept ? "CONCEPT" : "GUIDE"}
        </span>
        <span className="inline font-geist-mono text-xs font-medium">
          {children ?? concept?.title ?? slug}
        </span>
      </ConceptDialogTrigger>
    )
  }

  return (
    <EasyTooltip dontInterceptClick tip={tooltipContent}>
      <Link
        href={`/problems/${slug}`}
        className={cn(
          "ml-1 inline w-fit space-x-1 rounded-md border bg-neutral-100 px-2 py-1 whitespace-nowrap text-neutral-900 shadow-xs transition-colors hover:bg-neutral-200/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700/70",
          className,
        )}
        prefetch={true}
      >
        <span className="font-clash-display text-xs font-semibold text-neutral-600 dark:text-neutral-300">
          WIKI
        </span>
        <span className="inline font-geist-mono text-xs font-medium">
          {children ?? slug}
        </span>
      </Link>
    </EasyTooltip>
  )
}
