"use client"

import { useEffect, useState } from "react"

import { isConceptSlug } from "@/lib/concepts"
import { getWikiMetadata } from "@/lib/server/actions/get-wiki-metadata"

import { WikiLinkBase } from "."

export {
  ConceptDialog,
  ConceptDialogTrigger,
  ConceptLink,
} from "./concept-dialog"

export function WikiLink({
  slug,
  className,
  children,
}: {
  slug: string
  className?: string
  children?: React.ReactNode
}) {
  const isConcept = isConceptSlug(slug)
  const [metadata, setMetadata] =
    useState<Awaited<ReturnType<typeof getWikiMetadata>>>(null)

  useEffect(() => {
    if (isConcept) return

    let cancelled = false
    void getWikiMetadata(slug).then((result) => {
      if (!cancelled) {
        setMetadata(result)
      }
    })

    return () => {
      cancelled = true
    }
  }, [slug, isConcept])

  return (
    <WikiLinkBase
      slug={slug}
      metadata={isConcept ? null : metadata}
      className={className}
    >
      {children}
    </WikiLinkBase>
  )
}
