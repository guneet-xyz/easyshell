import type {
  GradingMode,
  LiveVerifyResult,
  ProblemRuntime,
} from "@easyshell/problems/schema"

import {
  computeTrackProgress,
  getTrackBySlug,
  type CertificationTrack,
  type TrackDomain,
} from "@/lib/tracks"

export interface ExamTemplate {
  slug: string
  trackSlug: string
  title: string
  shortTitle: string
  badge: string
  description: string
  durationMinutes: number
  durationSeconds: number
  questionCount: number
  passingScore: number
  /** Target question counts per domain slug (sum equals questionCount). */
  domainQuestionTargets: Readonly<Record<string, number>>
}

export interface ExamProblemCandidate {
  id: number
  slug: string
  runtime?: ProblemRuntime
  grading_mode?: GradingMode
}

export interface AssembledExamQuestion {
  position: number
  problemId: number
  problemSlug: string
  domainSlug: string
  domainTitle: string
  weight: number
  maxPoints: number
}

export interface ScoreableExamQuestion {
  domainSlug: string
  domainTitle: string
  earnedPoints: number
  maxPoints: number
  passed: boolean
}

export interface DomainScoreSummary {
  domainSlug: string
  domainTitle: string
  earnedPoints: number
  maxPoints: number
  percentage: number
  questionsPassed: number
  questionsTotal: number
}

export interface ExamScoreSummary {
  totalScore: number
  maxScore: number
  percentage: number
  passed: boolean
  passingScore: number
  domainScores: Array<DomainScoreSummary>
}

export const EXAM_TEMPLATES: ReadonlyArray<ExamTemplate> = [
  {
    slug: "lfcs-full-mock",
    trackSlug: "lfcs",
    title: "LFCS Full Mock Exam",
    shortTitle: "Full Mock Exam",
    badge: "Full Simulation",
    description:
      "Full 2-hour timed LFCS simulation with 15 performance-based tasks weighted across all 5 official exam domains (20/10/25/25/20).",
    durationMinutes: 120,
    durationSeconds: 120 * 60,
    questionCount: 15,
    passingScore: 67,
    domainQuestionTargets: {
      "essential-commands": 3,
      "users-and-groups": 2,
      "operations-and-deployment": 4,
      networking: 3,
      storage: 3,
    },
  },
  {
    slug: "lfcs-quick-mock",
    trackSlug: "lfcs",
    title: "LFCS Quick Practice Exam",
    shortTitle: "Quick Practice",
    badge: "Quick Drill",
    description:
      "Focused 45-minute timed drill sampling 6 tasks across all 5 LFCS domains to sharpen speed, accuracy, and domain readiness.",
    durationMinutes: 45,
    durationSeconds: 45 * 60,
    questionCount: 6,
    passingScore: 67,
    domainQuestionTargets: {
      "essential-commands": 1,
      "users-and-groups": 1,
      "operations-and-deployment": 2,
      networking: 1,
      storage: 1,
    },
  },
  {
    slug: "ckad-full-mock",
    trackSlug: "ckad",
    title: "CKAD Full Mock Exam",
    shortTitle: "Full Mock Exam",
    badge: "Full Simulation",
    description:
      "Full 2-hour timed CKAD simulation with 15 live airgapped k3s Firecracker VM tasks weighted across all 5 official CNCF exam domains (20/20/15/25/20).",
    durationMinutes: 120,
    durationSeconds: 120 * 60,
    questionCount: 15,
    passingScore: 66,
    domainQuestionTargets: {
      "application-design-and-build": 3,
      "application-deployment": 3,
      "application-observability": 3,
      "application-environment-config-security": 3,
      "services-and-networking": 3,
    },
  },
  {
    slug: "ckad-quick-mock",
    trackSlug: "ckad",
    title: "CKAD Quick Practice Exam",
    shortTitle: "Quick Practice",
    badge: "Quick Drill",
    description:
      "Focused 45-minute timed CKAD drill sampling 5 live k3s Kubernetes tasks (one per official domain) to test speed, accuracy, and domain readiness.",
    durationMinutes: 45,
    durationSeconds: 45 * 60,
    questionCount: 5,
    passingScore: 66,
    domainQuestionTargets: {
      "application-design-and-build": 1,
      "application-deployment": 1,
      "application-observability": 1,
      "application-environment-config-security": 1,
      "services-and-networking": 1,
    },
  },
] as const

const EXAM_TEMPLATE_MAP: Readonly<Record<string, ExamTemplate>> =
  Object.fromEntries(
    EXAM_TEMPLATES.map((template) => [template.slug, template]),
  )

export function getAllExamTemplates(): ReadonlyArray<ExamTemplate> {
  return EXAM_TEMPLATES
}

export function getExamTemplateBySlug(slug: string): ExamTemplate | undefined {
  return EXAM_TEMPLATE_MAP[slug]
}

export function getExamTemplatesByTrack(
  trackSlug: string,
): Array<ExamTemplate> {
  return EXAM_TEMPLATES.filter((template) => template.trackSlug === trackSlug)
}

export interface ExamTemplateCatalogEntry {
  template: ExamTemplate
  track: CertificationTrack | null
  trackCode: string
  syllabusHref: string
  syllabusLabel: string
  availableLabCount: number
}

export interface ExamTemplateCatalog {
  entries: Array<ExamTemplateCatalogEntry>
  resolvedTracks: Array<CertificationTrack>
  totalAvailableLabs: number
}

export function resolveExamTemplateCatalog(
  templates: ReadonlyArray<ExamTemplate>,
  availableProblems: Iterable<string>,
  resolveTrack: (
    slug: string,
  ) => CertificationTrack | undefined = getTrackBySlug,
): ExamTemplateCatalog {
  const availableSet = new Set(availableProblems)
  const trackCache = new Map<string, CertificationTrack | null>()
  const labCountCache = new Map<string, number>()
  const resolvedTracks: Array<CertificationTrack> = []
  const uniquePoolSlugs = new Set<string>()

  const getCachedTrack = (slug: string): CertificationTrack | null => {
    if (trackCache.has(slug)) {
      return trackCache.get(slug) ?? null
    }
    const found = resolveTrack(slug) ?? null
    trackCache.set(slug, found)
    if (found) {
      resolvedTracks.push(found)
      const progress = computeTrackProgress(found, availableSet, [])
      labCountCache.set(slug, progress.total)
      for (const domain of progress.domains) {
        for (const problemSlug of domain.availableSlugs) {
          uniquePoolSlugs.add(problemSlug)
        }
      }
    }
    return found
  }

  const entries: Array<ExamTemplateCatalogEntry> = templates.map((template) => {
    const track = getCachedTrack(template.trackSlug)
    const trackCode = track?.code ?? template.trackSlug.toUpperCase()
    return {
      template,
      track,
      trackCode,
      syllabusHref: track ? `/tracks/${track.slug}` : "/tracks",
      syllabusLabel: track ? `Study ${track.code} Syllabus` : "Study Syllabus",
      availableLabCount: track
        ? (labCountCache.get(template.trackSlug) ?? 0)
        : 0,
    }
  })

  return {
    entries,
    resolvedTracks,
    totalAvailableLabs: uniquePoolSlugs.size,
  }
}

function hashSeed(seed: string | number): number {
  const input = String(seed)
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function createPrng(seed?: string | number): () => number {
  if (seed === undefined) {
    return () => Math.random()
  }
  let state = hashSeed(seed) || 0x9e3779b9
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffleInPlace<T>(items: Array<T>, rand: () => number): Array<T> {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = items[i]!
    items[i] = items[j]!
    items[j] = tmp
  }
  return items
}

export function candidatePriorityTier(candidate: ExamProblemCandidate): number {
  const isLiveVerify = candidate.grading_mode === "live_verify"
  const isContainerOrVmRuntime =
    candidate.runtime === "linux-container" ||
    candidate.runtime === "linux-systemd" ||
    candidate.runtime === "k8s-cluster"

  if (isLiveVerify && isContainerOrVmRuntime) return 0
  if (isLiveVerify || isContainerOrVmRuntime) return 1
  return 2
}

function buildPrioritizedDomainCandidates(
  domain: TrackDomain,
  availableMap: ReadonlyMap<string, ExamProblemCandidate>,
  rand: () => number,
): Array<ExamProblemCandidate> {
  const seen = new Set<string>()
  const tier0: Array<ExamProblemCandidate> = []
  const tier1: Array<ExamProblemCandidate> = []
  const tier2: Array<ExamProblemCandidate> = []

  for (const slug of domain.problemSlugs) {
    if (seen.has(slug)) continue
    seen.add(slug)
    const candidate = availableMap.get(slug)
    if (!candidate) continue

    const tier = candidatePriorityTier(candidate)
    if (tier === 0) tier0.push(candidate)
    else if (tier === 1) tier1.push(candidate)
    else tier2.push(candidate)
  }

  shuffleInPlace(tier0, rand)
  shuffleInPlace(tier1, rand)
  shuffleInPlace(tier2, rand)

  return [...tier0, ...tier1, ...tier2]
}

/**
 * Distributes an integer `total` proportionally across `weights` using the
 * Largest Remainder (Hamilton) method, optionally enforcing a minimum floor
 * per entry when feasible.
 */
function distributeIntegers(
  total: number,
  weights: ReadonlyArray<number>,
  mins?: ReadonlyArray<number>,
): Array<number> {
  if (weights.length === 0 || total <= 0) {
    return weights.map(() => 0)
  }

  const effectiveMins = weights.map((_, i) => Math.max(0, mins?.[i] ?? 0))
  const minSum = effectiveMins.reduce((sum, m) => sum + m, 0)

  if (minSum >= total) {
    // Fallback if minimums exceed total: allocate proportionally without mins
    return distributeIntegers(total, weights)
  }

  const remainingTotal = total - minSum
  const weightSum = weights.reduce((sum, w) => sum + Math.max(0, w), 0)

  const exact = weights.map((w) =>
    weightSum > 0
      ? (Math.max(0, w) / weightSum) * remainingTotal
      : remainingTotal / weights.length,
  )
  const floors = exact.map((v) => Math.floor(v))
  const leftover = remainingTotal - floors.reduce((sum, f) => sum + f, 0)

  const order = exact
    .map((v, index) => ({
      index,
      remainder: v - floors[index]!,
      weight: weights[index]!,
    }))
    .sort(
      (a, b) =>
        b.remainder - a.remainder || b.weight - a.weight || a.index - b.index,
    )

  for (let i = 0; i < leftover; i++) {
    floors[order[i % order.length]!.index]! += 1
  }

  return floors.map((f, i) => effectiveMins[i]! + f)
}

function splitPointsEvenly(budget: number, count: number): Array<number> {
  if (count <= 0) return []
  const base = Math.floor(budget / count)
  const remainder = budget % count
  return Array.from({ length: count }, (_, idx) =>
    idx < remainder ? base + 1 : base,
  )
}

/**
 * Dynamically assembles exam questions from a certification track and the
 * currently available problem pool:
 * - Prefers `linux-container`, `linux-systemd`, and `k8s-cluster` / `live_verify`
 *   labs first within each domain
 * - Guarantees zero duplicate problems across domains
 * - Honors domain targets and gracefully backfills when a domain has fewer
 *   available labs than its target
 * - Assigns exact integer weights summing to 100 (matching official domain
 *   weights whenever all domains are represented)
 */
export function assembleExamQuestions(
  template: ExamTemplate,
  track: CertificationTrack,
  availableProblems: ReadonlyArray<ExamProblemCandidate>,
  seed?: string | number,
): Array<AssembledExamQuestion> {
  if (template.questionCount <= 0 || track.domains.length === 0) {
    return []
  }

  const rand = createPrng(seed)
  const availableMap = new Map<string, ExamProblemCandidate>()
  for (const problem of availableProblems) {
    availableMap.set(problem.slug, problem)
  }

  // Build prioritized candidate lists per domain
  const domainPools = track.domains.map((domain, trackIndex) => ({
    domain,
    trackIndex,
    candidates: buildPrioritizedDomainCandidates(domain, availableMap, rand),
    selected: [] as Array<ExamProblemCandidate>,
  }))

  // Determine initial per-domain question targets
  const explicitTargets = track.domains.map(
    (d) => template.domainQuestionTargets[d.slug],
  )
  const hasAllExplicitTargets = explicitTargets.every(
    (v): v is number => typeof v === "number" && v >= 0,
  )
  const targets = hasAllExplicitTargets
    ? explicitTargets
    : distributeIntegers(
        template.questionCount,
        track.domains.map((d) => d.weight),
        track.domains.map((_, i) =>
          domainPools[i]!.candidates.length > 0 ? 1 : 0,
        ),
      )

  const usedSlugs = new Set<string>()
  let totalSelected = 0

  const pickNextForDomain = (pool: (typeof domainPools)[number]): boolean => {
    for (const candidate of pool.candidates) {
      if (usedSlugs.has(candidate.slug)) continue
      usedSlugs.add(candidate.slug)
      pool.selected.push(candidate)
      totalSelected += 1
      return true
    }
    return false
  }

  // Sort domains by scarcity (fewest available candidates first) so constrained
  // domains claim shared slugs before abundant domains do.
  const scarcityOrder = [...domainPools].sort(
    (a, b) =>
      a.candidates.length - b.candidates.length || a.trackIndex - b.trackIndex,
  )

  // Pass 1: Ensure every non-empty domain with target > 0 gets at least 1 problem
  for (const pool of scarcityOrder) {
    if (totalSelected >= template.questionCount) break
    const target = targets[pool.trackIndex] ?? 0
    if (target <= 0 || pool.candidates.length === 0) continue
    pickNextForDomain(pool)
  }

  // Pass 2: Fill each domain up to its target count (scarcest first)
  for (const pool of scarcityOrder) {
    const target = targets[pool.trackIndex] ?? 0
    while (
      totalSelected < template.questionCount &&
      pool.selected.length < target
    ) {
      if (!pickNextForDomain(pool)) break
    }
  }

  // Pass 3: Backfill any remaining slots (e.g., if a domain had fewer available
  // labs than its target) proportionally by domain weight
  while (totalSelected < template.questionCount) {
    const eligible = domainPools.filter((pool) =>
      pool.candidates.some((c) => !usedSlugs.has(c.slug)),
    )
    if (eligible.length === 0) break

    eligible.sort((a, b) => {
      const ratioA = a.domain.weight / (a.selected.length + 1)
      const ratioB = b.domain.weight / (b.selected.length + 1)
      return ratioB - ratioA || a.trackIndex - b.trackIndex
    })

    if (!pickNextForDomain(eligible[0]!)) break
  }

  const activePools = domainPools.filter((pool) => pool.selected.length > 0)
  if (activePools.length === 0) {
    return []
  }

  // Compute exact integer domain weight budgets summing to 100.
  // When every domain in the track has at least 1 question and domain weights
  // already sum to 100 (and each domain budget >= its question count), use
  // exact official domain weights.
  const officialWeightSum = activePools.reduce(
    (sum, p) => sum + p.domain.weight,
    0,
  )
  const canUseExactOfficialWeights =
    activePools.length === track.domains.length &&
    officialWeightSum === 100 &&
    activePools.every((p) => p.domain.weight >= p.selected.length)

  const domainBudgets = canUseExactOfficialWeights
    ? activePools.map((p) => p.domain.weight)
    : distributeIntegers(
        100,
        activePools.map((p) => p.domain.weight),
        activePools.map((p) => p.selected.length),
      )

  const assembled: Array<AssembledExamQuestion> = []
  let position = 1

  for (let i = 0; i < activePools.length; i++) {
    const pool = activePools[i]!
    const budget = domainBudgets[i]!
    const questionWeights = splitPointsEvenly(budget, pool.selected.length)

    for (let j = 0; j < pool.selected.length; j++) {
      const candidate = pool.selected[j]!
      const weight = questionWeights[j]!
      assembled.push({
        position,
        problemId: candidate.id,
        problemSlug: candidate.slug,
        domainSlug: pool.domain.slug,
        domainTitle: pool.domain.name,
        weight,
        maxPoints: weight,
      })
      position += 1
    }
  }

  return assembled
}

export function computeQuestionPoints({
  weight,
  verificationResult,
  allTestcasesPassed,
}: {
  weight: number
  verificationResult?: LiveVerifyResult | null
  allTestcasesPassed?: boolean
}): { earnedPoints: number; passed: boolean } {
  const safeWeight = Math.max(0, Math.round(weight))

  if (verificationResult) {
    const passed = Boolean(verificationResult.passed)
    if (verificationResult.max_score > 0) {
      const ratio = verificationResult.score / verificationResult.max_score
      const earnedPoints = Math.min(
        safeWeight,
        Math.max(0, Math.round(ratio * safeWeight)),
      )
      return { earnedPoints, passed }
    }
    return { earnedPoints: passed ? safeWeight : 0, passed }
  }

  const passed = Boolean(allTestcasesPassed)
  return { earnedPoints: passed ? safeWeight : 0, passed }
}

export interface ExamAnswerTestcase {
  status: string
  /** At least two of its runs failed with an error that `SCRIPT_FAILURE` matches. */
  scriptFailure: boolean
  passed: boolean | null
  verificationResult: LiveVerifyResult | null
}

export interface GradedExamAnswer {
  submissionId: number
  state: "grading" | "graded" | "not_graded"
  /** A testcase was wrong, so the answer is, whatever the others turn out to be. */
  wrong: boolean
  /** A testcase has no result, and the learner's script may be why. */
  scriptFailure: boolean
  earnedPoints: number
  passed: boolean
  passedCount: number
  notGradedCount: number
  totalCount: number
}

/**
 * Matches the error of a run that failed after the learner's script had started:
 * the script may have shut the machine down, left too many files to read, or
 * printed something that can't be saved. Any other failure is easyshell's, such as
 * a runner that went offline. Runners up to v0.26.2 send `fs snapshot ` without
 * saying whose fault it was. Newer ones always put that before it.
 * PostgreSQL uses this too, so it must mean the same there.
 */
export const SCRIPT_FAILURE =
  /^(after the script started: |fs snapshot |The result couldn't be (saved|delivered)\.)/

export function gradeExamAnswer(
  submissionId: number,
  testcases: ReadonlyArray<ExamAnswerTestcase>,
  maxPoints: number,
): GradedExamAnswer {
  const failed = testcases.filter((testcase) => testcase.status === "failed")
  const finished = testcases.filter(
    (testcase) => testcase.status === "finished",
  )
  const passedCount = finished.filter((testcase) => testcase.passed).length
  const answer = {
    submissionId,
    wrong: finished.length > passedCount,
    scriptFailure: testcases.some(
      ({ status, scriptFailure }) => status !== "finished" && scriptFailure,
    ),
    earnedPoints: 0,
    passed: false,
    passedCount,
    notGradedCount: failed.length,
    totalCount: testcases.length,
  }

  const live = finished.find((testcase) => testcase.verificationResult)
  if (live) {
    const points = computeQuestionPoints({
      weight: maxPoints,
      verificationResult: live.verificationResult,
    })
    return { ...answer, ...points, wrong: !points.passed, state: "graded" }
  }
  if (testcases.length > 0 && passedCount === testcases.length) {
    const points = computeQuestionPoints({
      weight: maxPoints,
      allTestcasesPassed: true,
    })
    return { ...answer, ...points, state: "graded" }
  }
  if (
    testcases.length === 0 ||
    finished.length + failed.length < testcases.length
  ) {
    return { ...answer, state: "grading" }
  }
  if (answer.wrong) return { ...answer, state: "graded" }
  return { ...answer, state: "not_graded" }
}

/**
 * The best result of an exam question so far. An answer that isn't graded can
 * still get a result until time is up. After that the question is left out of the
 * score, unless the learner's own script may be why it wasn't graded.
 */
export function scoreExamQuestion(
  question: {
    submissionId: number | null
    earnedPoints: number
    maxPoints: number
    passed: boolean
  },
  answers: ReadonlyArray<GradedExamAnswer>,
  {
    ended,
    timeIsUp,
    liveEvaluation,
  }: { ended: boolean; timeIsUp: boolean; liveEvaluation: boolean },
): {
  submissionId: number | null
  earnedPoints: number
  maxPoints: number
  passed: boolean
  grading: boolean
} {
  let { submissionId, earnedPoints, passed } = question
  for (const answer of answers) {
    if (earnedPoints === 0 || answer.earnedPoints >= earnedPoints) {
      submissionId = answer.submissionId
    }
    earnedPoints = Math.max(earnedPoints, answer.earnedPoints)
    passed ||= answer.passed
  }
  const { maxPoints } = question
  const best = { submissionId, earnedPoints, maxPoints, passed }
  const undecided = answers.filter((answer) => !answer.wrong && !answer.passed)

  if (passed && earnedPoints >= maxPoints) return { ...best, grading: false }
  if (!timeIsUp) {
    const grading = ended
      ? undecided.length > 0
      : answers.some((answer) => answer.state === "grading")
    return { ...best, grading: grading || liveEvaluation }
  }
  const ungraded = undecided.filter((answer) => !answer.scriptFailure).at(-1)
  if (!ungraded) return { ...best, grading: false }
  return {
    submissionId: ungraded.submissionId,
    earnedPoints: 0,
    maxPoints: 0,
    passed: false,
    grading: false,
  }
}

export function computeExamScore(
  questions: ReadonlyArray<ScoreableExamQuestion>,
  passingScore = 67,
): ExamScoreSummary {
  let totalScore = 0
  let maxScore = 0

  const domainMap = new Map<
    string,
    {
      domainSlug: string
      domainTitle: string
      earnedPoints: number
      maxPoints: number
      questionsPassed: number
      questionsTotal: number
    }
  >()

  for (const question of questions) {
    const earned = Math.max(
      0,
      Math.min(question.maxPoints, question.earnedPoints),
    )
    const max = Math.max(0, question.maxPoints)

    totalScore += earned
    maxScore += max

    const existing = domainMap.get(question.domainSlug)
    if (existing) {
      existing.earnedPoints += earned
      existing.maxPoints += max
      if (max > 0) existing.questionsTotal += 1
      if (question.passed) existing.questionsPassed += 1
    } else {
      domainMap.set(question.domainSlug, {
        domainSlug: question.domainSlug,
        domainTitle: question.domainTitle,
        earnedPoints: earned,
        maxPoints: max,
        questionsPassed: question.passed ? 1 : 0,
        questionsTotal: max > 0 ? 1 : 0,
      })
    }
  }

  const percentage =
    maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0
  const passed = maxScore > 0 && percentage >= passingScore

  const domainScores: Array<DomainScoreSummary> = Array.from(
    domainMap.values(),
  ).map((domain) => ({
    domainSlug: domain.domainSlug,
    domainTitle: domain.domainTitle,
    earnedPoints: domain.earnedPoints,
    maxPoints: domain.maxPoints,
    percentage:
      domain.maxPoints > 0
        ? Math.round((domain.earnedPoints / domain.maxPoints) * 100)
        : 0,
    questionsPassed: domain.questionsPassed,
    questionsTotal: domain.questionsTotal,
  }))

  return {
    totalScore,
    maxScore,
    percentage,
    passed,
    passingScore,
    domainScores,
  }
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  const mm = String(minutes).padStart(2, "0")
  const ss = String(seconds).padStart(2, "0")
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${mm}:${ss}`
  }
  return `${mm}:${ss}`
}

export function formatElapsedDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  if (hours > 0) {
    return `${hours}h ${minutes}m`
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`
  }
  return `${seconds}s`
}
