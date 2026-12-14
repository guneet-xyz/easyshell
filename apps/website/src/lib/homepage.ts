import { getAllExamTemplates, type ExamTemplate } from "@/lib/exams"
import { stripInlineMarkdown } from "@/lib/seo"
import { selectDailyChallenge } from "@/lib/server/daily-challenge"

export const PREFERRED_STARTER_SANDBOX_SLUG = "say-hello"
export const DEFAULT_PROBLEM_COUNT_FALLBACK = 133
export const DEFAULT_SERIES_COUNT_FALLBACK = 10

export type HomepageDifficulty = "easy" | "medium" | "hard"

export interface HomepageProblemSummary {
  id: number
  slug: string
  title: string
  description: string
  difficulty: HomepageDifficulty
}

export interface TerminalScenario {
  id: string
  tabLabel: string
  track: string
  problemTitle: string
  problemSlug: string
  difficulty: HomepageDifficulty
  runtimeLabel: string
  gradingMode: "script" | "live_verify"
  cwd: string
  command: string
  output: ReadonlyArray<string>
  passedCount: number
  totalCount: number
  gradingSummaryLabel: string
  checks: ReadonlyArray<string>
}

export interface HomepageHeroCtaConfig {
  starterSlug: string | null
  starterHref: string
  starterTitle: string
  browseHref: string
  browseLabel: string
  lfcsHref: string
  lfcsLabel: string
}

export interface HomepageDailyHighlight {
  date: string
  id: number
  slug: string
  title: string
  description: string
  difficulty: HomepageDifficulty
  problemHref: string
  dailyHref: string
}

export interface HomepageExamHighlight {
  slug: string
  title: string
  shortTitle: string
  badge: string
  durationMinutes: number
  questionCount: number
  passingScore: number
  summaryLine: string
}

export const TERMINAL_PREVIEW_SCENARIOS: ReadonlyArray<TerminalScenario> = [
  {
    id: "log-forensics",
    tabLabel: "Log Forensics",
    track: "Log Detective",
    problemTitle: "Five Hundred Reasons",
    problemSlug: "five-hundred-reasons",
    difficulty: "medium",
    runtimeLabel: "alpine-shell",
    gradingMode: "live_verify",
    cwd: "/home",
    command:
      "awk '$9 ~ /^5/ {split($7, p, \"?\"); print p[1]}' /home/access.log | sort | uniq -c | sort -rn | head -n 1 | awk '{print $2}' > /home/top-5xx.txt && cat /home/top-5xx.txt",
    output: ["/api/search"],
    passedCount: 3,
    totalCount: 3,
    gradingSummaryLabel: "Passed 3/3 live container checks",
    checks: [
      "/home/top-5xx.txt clean path",
      "top 5xx endpoint matched",
      "access.log intact",
    ],
  },
  {
    id: "lfcs-admin",
    tabLabel: "LFCS Admin",
    track: "LFCS Services & Networking",
    problemTitle: "Fix Broken Nginx Site",
    problemSlug: "lfcs-fix-broken-nginx",
    difficulty: "medium",
    runtimeLabel: "ubuntu-24.04",
    gradingMode: "live_verify",
    cwd: "/etc/nginx",
    command:
      "ln -sf /etc/nginx/sites-available/app.conf /etc/nginx/sites-enabled/ && nginx -t && nginx",
    output: [
      "nginx: the configuration file /etc/nginx/nginx.conf syntax is ok",
      "nginx: configuration file /etc/nginx/nginx.conf test is successful",
      "GET http://127.0.0.1:8080/health -> 200 ok",
    ],
    passedCount: 4,
    totalCount: 4,
    gradingSummaryLabel: "Passed 4/4 live container checks",
    checks: [
      "nginx -t valid",
      "app.conf enabled",
      "port 8080 listening",
      "/health 200 ok",
    ],
  },
  {
    id: "text-surgery",
    tabLabel: "Text Surgery",
    track: "Text Surgery",
    problemTitle: "Top of the Pops",
    problemSlug: "top-of-the-pops",
    difficulty: "medium",
    runtimeLabel: "alpine-shell",
    gradingMode: "live_verify",
    cwd: "/home",
    command:
      "sort plays.log | uniq -c | sort -k1,1nr -k2 | head -n 3 | sed 's/^ *//' > top-songs.txt && cat top-songs.txt",
    output: ["18 Reptilia", "14 7 Rings", "14 Bohemian Rhapsody"],
    passedCount: 4,
    totalCount: 4,
    gradingSummaryLabel: "Passed 4/4 live container checks",
    checks: [
      "top-songs.txt created",
      "3 lines formatted",
      "tie-break exact",
      "plays.log intact",
    ],
  },
] as const

/**
 * Returns every problem slug directly referenced by static homepage entry points
 * (starter sandbox CTA and terminal preview scenarios) for catalog integrity checks.
 */
export function getReferencedHomepageProblemSlugs(): Array<string> {
  return Array.from(
    new Set([
      PREFERRED_STARTER_SANDBOX_SLUG,
      ...TERMINAL_PREVIEW_SCENARIOS.map((scenario) => scenario.problemSlug),
    ]),
  )
}

/**
 * Resolves the homepage Hero CTA configuration against the live problem catalog,
 * gracefully falling back to the lowest-ID easy problem or `/browse` if the
 * preferred starter slug is unavailable.
 */
export function resolveHeroCtaConfig(
  problems: ReadonlyArray<HomepageProblemSummary>,
  lfcsLabCount?: number,
): HomepageHeroCtaConfig {
  const sorted = [...problems].sort(
    (a, b) => a.id - b.id || a.slug.localeCompare(b.slug),
  )

  const preferred = sorted.find(
    (problem) => problem.slug === PREFERRED_STARTER_SANDBOX_SLUG,
  )
  const fallbackEasy = sorted.find((problem) => problem.difficulty === "easy")
  const chosen = preferred ?? fallbackEasy ?? sorted[0] ?? null

  const problemCount = problems.length
  const browseLabel =
    problemCount > 0 ? `Explore All ${problemCount} Labs` : "Explore All Labs"
  const lfcsLabel =
    typeof lfcsLabCount === "number" && lfcsLabCount > 0
      ? `LFCS Track (${lfcsLabCount} labs)`
      : "LFCS Track"

  return {
    starterSlug: chosen ? chosen.slug : null,
    starterHref: chosen ? `/problems/${chosen.slug}` : "/browse",
    starterTitle: chosen ? chosen.title : "Interactive Sandbox",
    browseHref: "/browse",
    browseLabel,
    lfcsHref: "/tracks/lfcs",
    lfcsLabel,
  }
}

/**
 * Builds today's Daily Challenge spotlight card model from the live problem
 * catalog and UTC date string. Returns `null` when the catalog is empty or the
 * date string is invalid so the homepage never crashes during SSR.
 */
export function buildHomepageDailyHighlight(
  problems: ReadonlyArray<HomepageProblemSummary>,
  dateStr: string,
): HomepageDailyHighlight | null {
  if (problems.length === 0) return null

  try {
    const selected = selectDailyChallenge(problems, dateStr)
    return {
      date: dateStr,
      id: selected.id,
      slug: selected.slug,
      title: selected.title,
      description: stripInlineMarkdown(selected.description),
      difficulty: selected.difficulty,
      problemHref: `/problems/${selected.slug}`,
      dailyHref: "/daily",
    }
  } catch {
    return null
  }
}

/**
 * Formats available timed mock exam templates into compact homepage highlight rows.
 */
export function buildHomepageExamHighlights(
  templates: ReadonlyArray<ExamTemplate> = getAllExamTemplates(),
): Array<HomepageExamHighlight> {
  return templates.map((template) => ({
    slug: template.slug,
    title: template.title,
    shortTitle: template.shortTitle,
    badge: template.badge,
    durationMinutes: template.durationMinutes,
    questionCount: template.questionCount,
    passingScore: template.passingScore,
    summaryLine: `${template.durationMinutes} min · ${template.questionCount} tasks · ${template.passingScore}% pass`,
  }))
}

/**
 * Filters `TERMINAL_PREVIEW_SCENARIOS` to those backed by verified problem slugs
 * when an available slug collection is supplied.
 */
export function resolveTerminalPreviewScenarios(
  availableSlugs?: ReadonlySet<string> | ReadonlyArray<string>,
): Array<TerminalScenario> {
  if (!availableSlugs) {
    return [...TERMINAL_PREVIEW_SCENARIOS]
  }
  const slugSet =
    availableSlugs instanceof Set ? availableSlugs : new Set(availableSlugs)
  return TERMINAL_PREVIEW_SCENARIOS.filter((scenario) =>
    slugSet.has(scenario.problemSlug),
  )
}

/**
 * Resolves the active `TerminalScenario` by ID, falling back to the first
 * scenario when `activeId` is unknown. Throws when given an empty scenario list.
 */
export function resolveActiveTerminalScenario(
  scenarios: ReadonlyArray<TerminalScenario>,
  activeId: string,
): TerminalScenario {
  if (scenarios.length === 0) {
    throw new Error("TerminalPreview requires at least one scenario")
  }
  return scenarios.find((item) => item.id === activeId) ?? scenarios[0]!
}

/**
 * Resolves the next roving-tabindex tab position for keyboard navigation
 * (`ArrowRight`, `ArrowLeft`, `Home`, `End`). Returns `null` for unhandled keys
 * or an empty tab list.
 */
export function resolveTerminalTabIndex(
  key: string,
  currentIndex: number,
  count: number,
): number | null {
  if (count <= 0) return null
  switch (key) {
    case "ArrowRight":
      return (currentIndex + 1) % count
    case "ArrowLeft":
      return (currentIndex - 1 + count) % count
    case "Home":
      return 0
    case "End":
      return count - 1
    default:
      return null
  }
}
