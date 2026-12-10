/**
 * Matches a problem against the browse page's tag filter.
 *
 * Problems with empty `tags: []` stay visible whenever no tags have been
 * deselected (the default "all tags selected" state), so untagged problems are
 * never silently hidden by default.
 */
export function matchesProblemTagFilter(
  problemTags: ReadonlyArray<string>,
  selectedTags: ReadonlySet<string>,
  totalTagCount: number,
): boolean {
  if (problemTags.length === 0) {
    return selectedTags.size === totalTagCount
  }
  return problemTags.some((tag) => selectedTags.has(tag))
}
