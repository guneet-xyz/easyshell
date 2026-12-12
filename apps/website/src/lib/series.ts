export type Difficulty = "easy" | "medium" | "hard"
export type ProblemSolveStatus = "solved" | "attempted"
export type SeriesProgressStatus = "not_started" | "in_progress" | "completed"
export type SeriesStatusFilter = "all" | SeriesProgressStatus
export type SeriesLevel = "Beginner" | "Intermediate" | "Advanced" | "Mixed"
export type SeriesLevelFilter = "all" | SeriesLevel
export type SeriesSortOption = "default" | "progress" | "name" | "problems"

export interface SeriesSection {
  title: string
  description: string
  problems: ReadonlyArray<string>
}

export interface SeriesDefinition {
  slug: string
  name: string
  description: string
  image?: string
  sections: ReadonlyArray<SeriesSection>
}

export interface DifficultyCounts {
  easy: number
  medium: number
  hard: number
}

export interface SeriesProgress {
  problemSlugs: Array<string>
  total: number
  solved: number
  attempted: number
  percentage: number
  status: SeriesProgressStatus
  nextUnsolvedSlug: string | null
  firstProblemSlug: string | null
  difficulties: DifficultyCounts
  level: SeriesLevel
}

export interface SectionProgress {
  total: number
  solved: number
  attempted: number
  percentage: number
}

export interface SeriesDirectoryItem {
  slug: string
  name: string
  description: string
  cleanDescription: string
  order: number
  sectionCount: number
  sectionTitles: Array<string>
  progress: SeriesProgress
}

export interface SeriesFilterOptions {
  search: string
  status: SeriesStatusFilter
  level: SeriesLevelFilter
  sort: SeriesSortOption
}

export interface SeriesDirectorySummary {
  totalSeries: number
  completedSeries: number
  inProgressSeries: number
  notStartedSeries: number
  totalUniqueProblems: number
  solvedUniqueProblems: number
  overallPercentage: number
}

export interface SeriesCardCta {
  label: "Start Series" | "Continue" | "Review Series"
  href: string
  kind: "start" | "continue" | "review"
}

export function stripInlineCode(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
}

export function getUniqueSeriesProblems(
  series: Pick<SeriesDefinition, "sections">,
): Array<string> {
  const seen = new Set<string>()
  const result: Array<string> = []

  for (const section of series.sections) {
    for (const slug of section.problems) {
      if (!seen.has(slug)) {
        seen.add(slug)
        result.push(slug)
      }
    }
  }

  return result
}

function lookupDifficulty(
  slug: string,
  difficultyBySlug?:
    ReadonlyMap<string, Difficulty> | Readonly<Record<string, Difficulty>>,
): Difficulty | undefined {
  if (!difficultyBySlug) return undefined
  if (difficultyBySlug instanceof Map) {
    return difficultyBySlug.get(slug)
  }
  return (difficultyBySlug as Readonly<Record<string, Difficulty>>)[slug]
}

export function computeDifficultyCounts(
  problemSlugs: ReadonlyArray<string>,
  difficultyBySlug?:
    ReadonlyMap<string, Difficulty> | Readonly<Record<string, Difficulty>>,
): DifficultyCounts {
  const counts: DifficultyCounts = { easy: 0, medium: 0, hard: 0 }

  for (const slug of problemSlugs) {
    const difficulty = lookupDifficulty(slug, difficultyBySlug)
    if (difficulty === "easy") counts.easy += 1
    else if (difficulty === "medium") counts.medium += 1
    else if (difficulty === "hard") counts.hard += 1
  }

  return counts
}

export function inferSeriesLevel(difficulties: DifficultyCounts): SeriesLevel {
  const total = difficulties.easy + difficulties.medium + difficulties.hard
  if (total === 0) return "Mixed"

  const weightedAverage =
    (difficulties.easy * 1 + difficulties.medium * 2 + difficulties.hard * 3) /
    total

  if (weightedAverage <= 1.5) return "Beginner"
  if (weightedAverage >= 2.3) return "Advanced"
  return "Intermediate"
}

export function computeSeriesProgress(
  series: Pick<SeriesDefinition, "sections">,
  problemStatuses?: Readonly<Record<string, ProblemSolveStatus>> | null,
  difficultyBySlug?:
    ReadonlyMap<string, Difficulty> | Readonly<Record<string, Difficulty>>,
): SeriesProgress {
  const problemSlugs = getUniqueSeriesProblems(series)
  const total = problemSlugs.length

  let solved = 0
  let attempted = 0
  let nextUnsolvedSlug: string | null = null

  for (const slug of problemSlugs) {
    const problemStatus = problemStatuses?.[slug]
    if (problemStatus === "solved") {
      solved += 1
    } else {
      if (problemStatus === "attempted") {
        attempted += 1
      }
      if (nextUnsolvedSlug === null) {
        nextUnsolvedSlug = slug
      }
    }
  }

  const percentage = total === 0 ? 0 : Math.round((solved / total) * 100)

  let status: SeriesProgressStatus
  if (total > 0 && solved === total) {
    status = "completed"
  } else if (solved > 0 || attempted > 0) {
    status = "in_progress"
  } else {
    status = "not_started"
  }

  const difficulties = computeDifficultyCounts(problemSlugs, difficultyBySlug)
  const level = inferSeriesLevel(difficulties)

  return {
    problemSlugs,
    total,
    solved,
    attempted,
    percentage,
    status,
    nextUnsolvedSlug,
    firstProblemSlug: problemSlugs[0] ?? null,
    difficulties,
    level,
  }
}

export function computeSectionProgress(
  sectionProblems: ReadonlyArray<string>,
  problemStatuses?: Readonly<Record<string, ProblemSolveStatus>> | null,
): SectionProgress {
  const uniqueSlugs = Array.from(new Set(sectionProblems))
  const total = uniqueSlugs.length
  let solved = 0
  let attempted = 0

  for (const slug of uniqueSlugs) {
    const status = problemStatuses?.[slug]
    if (status === "solved") solved += 1
    else if (status === "attempted") attempted += 1
  }

  const percentage = total === 0 ? 0 : Math.round((solved / total) * 100)

  return { total, solved, attempted, percentage }
}

export function buildSeriesDirectory(
  allSeries: ReadonlyArray<SeriesDefinition>,
  problemStatuses?: Readonly<Record<string, ProblemSolveStatus>> | null,
  difficultyBySlug?:
    ReadonlyMap<string, Difficulty> | Readonly<Record<string, Difficulty>>,
): Array<SeriesDirectoryItem> {
  return allSeries.map((series, index) => ({
    slug: series.slug,
    name: series.name,
    description: series.description,
    cleanDescription: stripInlineCode(series.description),
    order: index,
    sectionCount: series.sections.length,
    sectionTitles: series.sections.map((section) => section.title),
    progress: computeSeriesProgress(series, problemStatuses, difficultyBySlug),
  }))
}

export function filterAndSortSeries(
  items: ReadonlyArray<SeriesDirectoryItem>,
  options: SeriesFilterOptions,
): Array<SeriesDirectoryItem> {
  const query = options.search.trim().toLowerCase()

  const filtered = items.filter((item) => {
    if (options.status !== "all" && item.progress.status !== options.status) {
      return false
    }

    if (options.level !== "all" && item.progress.level !== options.level) {
      return false
    }

    if (query.length > 0) {
      const haystacks = [
        item.name,
        item.slug,
        item.cleanDescription,
        ...item.sectionTitles,
      ]
      const matches = haystacks.some((value) =>
        value.toLowerCase().includes(query),
      )
      if (!matches) return false
    }

    return true
  })

  return filtered.sort((a, b) => {
    switch (options.sort) {
      case "progress": {
        if (b.progress.percentage !== a.progress.percentage) {
          return b.progress.percentage - a.progress.percentage
        }
        if (b.progress.solved !== a.progress.solved) {
          return b.progress.solved - a.progress.solved
        }
        if (b.progress.attempted !== a.progress.attempted) {
          return b.progress.attempted - a.progress.attempted
        }
        return a.order - b.order
      }
      case "name":
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
      case "problems": {
        if (b.progress.total !== a.progress.total) {
          return b.progress.total - a.progress.total
        }
        return a.order - b.order
      }
      case "default":
      default:
        return a.order - b.order
    }
  })
}

export function summarizeSeriesDirectory(
  items: ReadonlyArray<SeriesDirectoryItem>,
  problemStatuses?: Readonly<Record<string, ProblemSolveStatus>> | null,
): SeriesDirectorySummary {
  let completedSeries = 0
  let inProgressSeries = 0
  let notStartedSeries = 0
  const uniqueProblems = new Set<string>()
  const uniqueSolved = new Set<string>()

  for (const item of items) {
    if (item.progress.status === "completed") completedSeries += 1
    else if (item.progress.status === "in_progress") inProgressSeries += 1
    else notStartedSeries += 1

    for (const slug of item.progress.problemSlugs) {
      uniqueProblems.add(slug)
      if (problemStatuses?.[slug] === "solved") {
        uniqueSolved.add(slug)
      }
    }
  }

  const totalUniqueProblems = uniqueProblems.size
  const solvedUniqueProblems = uniqueSolved.size
  const overallPercentage =
    totalUniqueProblems === 0
      ? 0
      : Math.round((solvedUniqueProblems / totalUniqueProblems) * 100)

  return {
    totalSeries: items.length,
    completedSeries,
    inProgressSeries,
    notStartedSeries,
    totalUniqueProblems,
    solvedUniqueProblems,
    overallPercentage,
  }
}

export function getSeriesCardCta(item: SeriesDirectoryItem): SeriesCardCta {
  if (item.progress.status === "completed") {
    return {
      label: "Review Series",
      href: `/series/${item.slug}`,
      kind: "review",
    }
  }

  if (
    item.progress.status === "in_progress" &&
    item.progress.nextUnsolvedSlug
  ) {
    return {
      label: "Continue",
      href: `/problems/${item.progress.nextUnsolvedSlug}`,
      kind: "continue",
    }
  }

  return {
    label: "Start Series",
    href: `/series/${item.slug}`,
    kind: "start",
  }
}
