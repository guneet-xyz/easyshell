export type QuickJumpCategory =
  "problem" | "series" | "track" | "guide" | "page"

export interface QuickJumpItem {
  id: string
  category: QuickJumpCategory
  title: string
  subtitle?: string
  href: string
  badge?: string
  difficulty?: "easy" | "medium" | "hard"
  problemId?: number
  slug?: string
  keywords: ReadonlyArray<string>
}

export interface QuickJumpGroup {
  category: QuickJumpCategory
  label: string
  items: Array<QuickJumpItem>
}

export const QUICK_JUMP_CATEGORY_ORDER: ReadonlyArray<QuickJumpCategory> = [
  "problem",
  "series",
  "track",
  "guide",
  "page",
]

export const QUICK_JUMP_CATEGORY_LABELS: Record<QuickJumpCategory, string> = {
  problem: "Problems",
  series: "Series",
  track: "Certification Tracks",
  guide: "Study Guides",
  page: "Pages",
}

export const QUICK_JUMP_PAGES: ReadonlyArray<QuickJumpItem> = [
  {
    id: "page:/browse",
    category: "page",
    title: "Browse Problems",
    subtitle: "Search, filter, and paginate the full problem catalog",
    href: "/browse",
    badge: "/browse",
    keywords: ["browse", "problems", "catalog", "filter", "search", "all"],
  },
  {
    id: "page:/daily",
    category: "page",
    title: "Daily Challenge",
    subtitle: "Today's featured shell challenge and streak tracker",
    href: "/daily",
    badge: "/daily",
    keywords: ["daily", "today", "challenge", "streak"],
  },
  {
    id: "page:/series",
    category: "page",
    title: "Practice Series",
    subtitle: "Structured themed problem collections",
    href: "/series",
    badge: "/series",
    keywords: ["series", "collections", "paths", "courses"],
  },
  {
    id: "page:/tracks",
    category: "page",
    title: "Certification Tracks",
    subtitle: "Official exam-weighted tracks and hands-on syllabi",
    href: "/tracks",
    badge: "/tracks",
    keywords: [
      "tracks",
      "track",
      "certification",
      "lfcs",
      "ckad",
      "kubernetes",
      "linux foundation",
      "sysadmin",
      "syllabus",
    ],
  },
  {
    id: "page:/exams",
    category: "page",
    title: "Mock Exams",
    subtitle: "Timed performance-based certification exam simulations",
    href: "/exams",
    badge: "/exams",
    keywords: ["exams", "mock", "timed", "simulation", "test", "lfcs", "ckad"],
  },
  {
    id: "page:/wiki",
    category: "page",
    title: "Wiki & Guides",
    subtitle: "Study guides and reference articles",
    href: "/wiki",
    badge: "/wiki",
    keywords: ["wiki", "guides", "docs", "reference", "study", "editorials"],
  },
]

export interface QuickJumpCatalogInput {
  problems: ReadonlyArray<{
    id: number
    slug: string
    title: string
    difficulty: "easy" | "medium" | "hard"
    tags: ReadonlyArray<string>
    seriesNames?: ReadonlyArray<string>
    seriesSlugs?: ReadonlyArray<string>
    trackSlugs?: ReadonlyArray<string>
  }>
  series: ReadonlyArray<{
    slug: string
    name: string
    description?: string
    problemCount: number
  }>
  tracks: ReadonlyArray<{
    slug: string
    code: string
    title: string
    shortTitle: string
    domainNames?: ReadonlyArray<string>
  }>
  guides: ReadonlyArray<{
    slug: string
    title: string
  }>
}

export function buildQuickJumpCatalog(
  input: QuickJumpCatalogInput,
): Array<QuickJumpItem> {
  const sortedProblems = [...input.problems].sort(
    (a, b) => a.id - b.id || a.slug.localeCompare(b.slug),
  )

  const problemItems: Array<QuickJumpItem> = sortedProblems.map((p) => {
    const primarySeries = p.seriesNames?.[0]
    const subtitleParts = [p.slug]
    if (primarySeries) subtitleParts.push(primarySeries)
    return {
      id: `problem:${p.slug}`,
      category: "problem",
      title: p.title,
      subtitle: subtitleParts.join(" · "),
      href: `/problems/${p.slug}`,
      badge: `#${p.id}`,
      difficulty: p.difficulty,
      problemId: p.id,
      slug: p.slug,
      keywords: [
        String(p.id),
        `#${p.id}`,
        p.slug,
        p.difficulty,
        ...p.tags,
        ...(p.seriesNames ?? []),
        ...(p.seriesSlugs ?? []),
        ...(p.trackSlugs ?? []),
      ],
    }
  })

  const seriesItems: Array<QuickJumpItem> = input.series.map((s) => ({
    id: `series:${s.slug}`,
    category: "series",
    title: s.name,
    subtitle: `${s.problemCount} ${s.problemCount === 1 ? "problem" : "problems"}`,
    href: `/series/${s.slug}`,
    badge: "Series",
    slug: s.slug,
    keywords: [
      s.slug,
      s.name,
      "series",
      ...(s.description ? [s.description.replaceAll("`", "")] : []),
    ],
  }))

  const trackItems: Array<QuickJumpItem> = input.tracks.map((t) => ({
    id: `track:${t.slug}`,
    category: "track",
    title: t.shortTitle,
    subtitle: t.title,
    href: `/tracks/${t.slug}`,
    badge: t.code,
    slug: t.slug,
    keywords: [
      t.slug,
      t.code,
      t.title,
      t.shortTitle,
      "track",
      "certification",
      ...(t.domainNames ?? []),
    ],
  }))

  const guideItems: Array<QuickJumpItem> = input.guides.map((g) => ({
    id: `guide:${g.slug}`,
    category: "guide",
    title: g.title,
    subtitle: `/wiki/${g.slug}`,
    href: `/wiki/${g.slug}`,
    badge: "Guide",
    slug: g.slug,
    keywords: [g.slug, g.title, "guide", "wiki", "study"],
  }))

  return [
    ...problemItems,
    ...seriesItems,
    ...trackItems,
    ...guideItems,
    ...QUICK_JUMP_PAGES,
  ]
}

function normalizeCompact(text: string): string {
  return text.toLowerCase().replaceAll("-", "").replaceAll(" ", "")
}

function scoreQuickJumpItem(
  item: QuickJumpItem,
  tokens: ReadonlyArray<string>,
  fullQuery: string,
): number | null {
  const titleLower = item.title.toLowerCase()
  const titleCompact = normalizeCompact(item.title)
  const slugLower = (item.slug ?? "").toLowerCase()
  const slugCompact = normalizeCompact(item.slug ?? "")
  const subtitleLower = (item.subtitle ?? "").toLowerCase()
  const keywordsLower = item.keywords.map((k) => k.toLowerCase())
  const idStr = item.problemId !== undefined ? String(item.problemId) : null

  let score = 0

  for (const token of tokens) {
    const cleanNumeric = token.startsWith("#") ? token.slice(1) : token
    const compactToken = normalizeCompact(token)

    let tokenScore = 0

    if (idStr !== null && (idStr === token || `#${idStr}` === token)) {
      tokenScore = Math.max(tokenScore, 140)
    } else if (
      idStr !== null &&
      token.startsWith("#") &&
      cleanNumeric.length > 0 &&
      idStr.startsWith(cleanNumeric)
    ) {
      tokenScore = Math.max(tokenScore, 110)
    }

    if (titleLower === token || slugLower === token) {
      tokenScore = Math.max(tokenScore, 120)
    } else if (titleLower.startsWith(token) || slugLower.startsWith(token)) {
      tokenScore = Math.max(tokenScore, 95)
    } else if (
      titleLower.includes(token) ||
      slugLower.includes(token) ||
      (compactToken.length > 0 &&
        (titleCompact.includes(compactToken) ||
          slugCompact.includes(compactToken)))
    ) {
      tokenScore = Math.max(tokenScore, 70)
    } else if (keywordsLower.some((k) => k === token)) {
      tokenScore = Math.max(tokenScore, 60)
    } else if (
      keywordsLower.some((k) => k.startsWith(token)) ||
      subtitleLower.includes(token)
    ) {
      tokenScore = Math.max(tokenScore, 45)
    } else if (keywordsLower.some((k) => k.includes(token))) {
      tokenScore = Math.max(tokenScore, 30)
    }

    if (tokenScore === 0) {
      return null
    }
    score += tokenScore
  }

  // Exact full-phrase bonus
  if (titleLower === fullQuery || slugLower === fullQuery) {
    score += 60
  } else if (titleLower.startsWith(fullQuery)) {
    score += 30
  }

  return score
}

const DEFAULT_EMPTY_LIMITS: Record<QuickJumpCategory, number> = {
  page: 6,
  track: 4,
  series: 4,
  guide: 3,
  problem: 5,
}

const DEFAULT_SEARCH_LIMITS: Record<QuickJumpCategory, number> = {
  problem: 8,
  series: 4,
  track: 5,
  guide: 4,
  page: 4,
}

const EMPTY_QUERY_CATEGORY_ORDER: ReadonlyArray<QuickJumpCategory> = [
  "page",
  "track",
  "series",
  "guide",
  "problem",
]

export function searchQuickJumpItems(
  items: ReadonlyArray<QuickJumpItem>,
  query: string,
  options?: {
    maxPerCategory?: Partial<Record<QuickJumpCategory, number>>
  },
): Array<QuickJumpGroup> {
  const trimmed = query.trim().toLowerCase()

  if (trimmed.length === 0) {
    const groups: Array<QuickJumpGroup> = []
    for (const category of EMPTY_QUERY_CATEGORY_ORDER) {
      const limit =
        options?.maxPerCategory?.[category] ?? DEFAULT_EMPTY_LIMITS[category]
      const matching = items
        .filter((item) => item.category === category)
        .slice(0, limit)
      if (matching.length > 0) {
        groups.push({
          category,
          label: QUICK_JUMP_CATEGORY_LABELS[category],
          items: matching,
        })
      }
    }
    return groups
  }

  const tokens = trimmed.split(/\s+/).filter((t) => t.length > 0)
  if (tokens.length === 0) {
    return []
  }

  const scoredByCategory = new Map<
    QuickJumpCategory,
    Array<{ item: QuickJumpItem; score: number }>
  >()

  for (const item of items) {
    const score = scoreQuickJumpItem(item, tokens, trimmed)
    if (score === null) continue
    const bucket = scoredByCategory.get(item.category) ?? []
    bucket.push({ item, score })
    scoredByCategory.set(item.category, bucket)
  }

  const groups: Array<QuickJumpGroup> = []
  for (const category of QUICK_JUMP_CATEGORY_ORDER) {
    const bucket = scoredByCategory.get(category)
    if (!bucket || bucket.length === 0) continue

    bucket.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      if (
        a.item.problemId !== undefined &&
        b.item.problemId !== undefined &&
        a.item.problemId !== b.item.problemId
      ) {
        return a.item.problemId - b.item.problemId
      }
      return a.item.title.localeCompare(b.item.title)
    })

    const limit =
      options?.maxPerCategory?.[category] ?? DEFAULT_SEARCH_LIMITS[category]

    groups.push({
      category,
      label: QUICK_JUMP_CATEGORY_LABELS[category],
      items: bucket.slice(0, limit).map((entry) => entry.item),
    })
  }

  return groups
}

export function flattenQuickJumpGroups(
  groups: ReadonlyArray<QuickJumpGroup>,
): Array<QuickJumpItem> {
  const flat: Array<QuickJumpItem> = []
  for (const group of groups) {
    for (const item of group.items) {
      flat.push(item)
    }
  }
  return flat
}

export interface KeydownLikeEvent {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  defaultPrevented?: boolean
}

export interface ActiveElementLike {
  tagName?: string
  className?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
}

const TERMINAL_SELECTOR =
  '.xterm, .xterm-helper-textarea, [data-testid="pty-terminal-canvas"]'

export function isTerminalElement(
  element: ActiveElementLike | null | undefined,
): boolean {
  if (!element) return false
  if (typeof element.closest === "function") {
    if (element.closest(TERMINAL_SELECTOR)) {
      return true
    }
  }
  if (
    typeof element.className === "string" &&
    element.className.includes("xterm")
  ) {
    return true
  }
  return false
}

/**
 * Decides whether a global keydown event should toggle the Quick Jump palette.
 *
 * - Responds only to `Cmd+K` (`metaKey`) or `Ctrl+K` (`ctrlKey`) without Alt/Shift.
 * - While focus is inside an active xterm.js PTY terminal, `Ctrl+K` is ignored so
 *   shell/readline (`kill-line`) and terminal editors work undisturbed. `Cmd+K`
 *   (macOS) is still allowed since it is not a Unix control sequence.
 * - If the palette is already open, `Cmd+K` / `Ctrl+K` toggles it closed.
 */
export function shouldOpenQuickJumpOnKeydown(
  event: KeydownLikeEvent,
  activeElement: ActiveElementLike | null | undefined,
  isOpen: boolean,
): boolean {
  if (event.defaultPrevented) return false
  if (event.altKey || event.shiftKey) return false
  if (event.key.toLowerCase() !== "k") return false
  if (!event.metaKey && !event.ctrlKey) return false

  if (isOpen) {
    return true
  }

  if (event.ctrlKey && !event.metaKey && isTerminalElement(activeElement)) {
    return false
  }

  return true
}
