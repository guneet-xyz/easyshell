"use server"

import type { MDXRemoteSerializeResult } from "next-mdx-remote"

import { getConceptBySlug } from "@/lib/concepts"
import { serializeMdx } from "@/lib/server/mdx"
import { getWikiFull } from "@/lib/server/wiki"

const SAFE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,126}[a-z0-9])?$/

export interface WikiConceptResult {
  slug: string
  title: string
  kind: "concept" | "guide"
  summary?: string
  category?: string
  lastEdited?: string
  fullGuideHref: string | null
  serialized: MDXRemoteSerializeResult
}

/**
 * Lazily fetches and serializes a non-editorial concept or wiki study guide
 * for rendering inside the inline ConceptDialog.
 *
 * Security / spoiler guard:
 * - Strictly rejects malformed or unknown slugs (returns `null`).
 * - Strictly rejects `editorial` wiki pages (`page.type !== "guide"`) so the
 *   inline dialog can NEVER bypass #514's editorial spoiler confirmation.
 */
export async function getWikiConcept(
  slug: string,
): Promise<WikiConceptResult | null> {
  if (typeof slug !== "string") return null
  const normalizedSlug = slug.trim()
  if (!SAFE_SLUG_PATTERN.test(normalizedSlug)) return null

  const curatedConcept = getConceptBySlug(normalizedSlug)
  if (curatedConcept) {
    const serialized = await serializeMdx(curatedConcept.body)
    return {
      slug: curatedConcept.slug,
      title: curatedConcept.title,
      kind: "concept",
      summary: curatedConcept.summary,
      category: curatedConcept.category,
      fullGuideHref: `/wiki/${curatedConcept.studyGuideSlug}`,
      serialized,
    }
  }

  const wikiPage = await getWikiFull(normalizedSlug)
  if (!wikiPage) return null

  // CRITICAL SPOILER GUARD: Only non-editorial guide pages may be served inline.
  if (wikiPage.type !== "guide") {
    return null
  }

  const serialized = await serializeMdx(wikiPage.body)
  return {
    slug: normalizedSlug,
    title: wikiPage.title,
    kind: "guide",
    lastEdited: wikiPage.lastEdited.toISOString(),
    fullGuideHref: `/wiki/${normalizedSlug}`,
    serialized,
  }
}
