"use server"

import { searchWikiText as _searchWikiText } from "@/lib/server/wiki"

const MAX_QUERY_LENGTH = 200

/** Returns the slugs of matching wiki pages, never any of their text. */
export async function searchWikiText(query: string): Promise<Array<string>> {
  if (typeof query !== "string" || query.length > MAX_QUERY_LENGTH) return []
  return await _searchWikiText(query)
}
