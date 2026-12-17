"use server"

import type { MDXRemoteSerializeResult } from "next-mdx-remote"

import { serializeMdx } from "@/lib/server/mdx"
import { getWikiFull } from "@/lib/server/wiki"

const SAFE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,126}[a-z0-9])?$/

export interface ProblemEditorialResult {
  slug: string
  title: string
  lastEdited: string
  standaloneHref: string
  serialized: MDXRemoteSerializeResult
}

/**
 * Lazily fetches and serializes a problem's editorial MDX for rendering inside
 * the in-workspace Editorial tab.
 *
 * Security / validation:
 * - Strictly rejects malformed or unknown slugs (returns `null`).
 * - Strictly serves only `editorial` wiki pages (`page.type === "editorial"`).
 */
export async function getProblemEditorial(
  slug: string,
): Promise<ProblemEditorialResult | null> {
  if (typeof slug !== "string") return null
  const normalizedSlug = slug.trim()
  if (!SAFE_SLUG_PATTERN.test(normalizedSlug)) return null

  const wikiPage = await getWikiFull(normalizedSlug)
  if (!wikiPage || wikiPage.type !== "editorial") {
    return null
  }

  const serialized = await serializeMdx(wikiPage.body)
  return {
    slug: normalizedSlug,
    title: wikiPage.title,
    lastEdited: wikiPage.lastEdited.toISOString(),
    standaloneHref: `/wiki/${normalizedSlug}`,
    serialized,
  }
}
