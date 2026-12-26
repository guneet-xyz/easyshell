"use client"

import { useCallback, useEffect, useState } from "react"

import { searchWikiText } from "@/lib/server/actions/search-wiki-text"

const SEARCH_DEBOUNCE_MS = 250

/** Searches the full text of wiki pages on the server as the query changes. */
export function useWikiTextSearch(query: string): {
  slugs: ReadonlyArray<string> | null
  status: "idle" | "loading" | "ready" | "error"
  retry: () => void
} {
  const [results, setResults] = useState<
    Readonly<Record<string, ReadonlyArray<string>>>
  >({})
  const [failedQuery, setFailedQuery] = useState<string | null>(null)

  const slugs = Object.hasOwn(results, query) ? results[query]! : null
  const failed = failedQuery === query
  const shouldSearch = query.length > 0 && slugs === null && !failed

  useEffect(() => {
    if (!shouldSearch) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      searchWikiText(query).then(
        (matches) => {
          if (!cancelled) setResults((prev) => ({ ...prev, [query]: matches }))
        },
        () => {
          if (!cancelled) setFailedQuery(query)
        },
      )
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query, shouldSearch])

  const retry = useCallback(() => setFailedQuery(null), [])

  if (!query) return { slugs: null, status: "idle", retry }
  if (slugs) return { slugs, status: "ready", retry }
  return { slugs: null, status: failed ? "error" : "loading", retry }
}
