export type TagCount = {
  tag: string
  count: number
}

export const DEFAULT_VISIBLE_TAG_LIMIT = 12

/**
 * Matches a problem against the browse page's opt-in tag filter.
 *
 * When no tags are selected (`selectedTags.size === 0`), every problem matches.
 * Selecting one or more tags narrows the list to problems carrying at least one
 * selected tag.
 */
export function matchesProblemTagFilter(
  problemTags: ReadonlyArray<string>,
  selectedTags: ReadonlySet<string>,
): boolean {
  if (selectedTags.size === 0) {
    return true
  }
  return problemTags.some((tag) => selectedTags.has(tag))
}

/**
 * Counts how many problems carry each tag and sorts deterministically by
 * problem count descending, breaking ties alphabetically.
 */
export function getTagCounts(
  problems: ReadonlyArray<{ tags: ReadonlyArray<string> }>,
): Array<TagCount> {
  const counts = new Map<string, number>()

  for (const problem of problems) {
    for (const tag of new Set(problem.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/**
 * Returns the tags to display in the sidebar filter card.
 *
 * When collapsed, shows the top `limit` tags plus any currently selected tags
 * that fall beyond the cutoff so active filters never disappear from view.
 */
export function getVisibleTags(
  tagCounts: ReadonlyArray<TagCount>,
  selectedTags: ReadonlySet<string>,
  expanded: boolean,
  limit: number = DEFAULT_VISIBLE_TAG_LIMIT,
): Array<TagCount> {
  if (expanded || tagCounts.length <= limit) {
    return [...tagCounts]
  }

  return tagCounts.filter(
    (entry, index) => index < limit || selectedTags.has(entry.tag),
  )
}
