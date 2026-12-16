import { isValidLandingCta, type LandingCta } from "@/lib/telemetry"

export const DEFAULT_HIGH_FRICTION_LABS_LIMIT = 20

export interface TelemetryEventCountInput {
  eventName: string
  count: number
}

export interface LandingCtaCountInput {
  cta: string | null | undefined
  count: number
}

export type ActivationFunnelStepId =
  "landing_cta_click" | "problem_view" | "terminal_launch" | "submission"

export interface ActivationFunnelStep {
  id: ActivationFunnelStepId
  label: string
  eventLabel: string
  count: number
  stepConversionPct: number | null
  overallConversionPct: number | null
  barWidthPct: number
}

export interface LandingCtaBreakdownRow {
  cta: LandingCta
  count: number
}

export interface ActivationFunnelSummary {
  steps: ActivationFunnelStep[]
  submissionSubmitCount: number
  submissionEvaluateCount: number
  authSignupCount: number
  authGuestToRegisteredCount: number
  guestToRegisteredSharePct: number | null
  dailyShareCount: number
  landingCtaBreakdown: LandingCtaBreakdownRow[]
  hasAnyActivity: boolean
}

export interface ProblemTelemetrySignalInput {
  problemSlug: string | null | undefined
  problemViews?: number
  terminalLaunches?: number
  terminalResets?: number
  terminalErrors?: number
  hintReveals?: number
  bugReportOpens?: number
}

export interface ProblemSubmissionOutcomeInput {
  problemSlug: string | null | undefined
  passedSubmissions?: number
  failedSubmissions?: number
}

export interface HighFrictionLabRow {
  problemSlug: string
  problemViews: number
  terminalLaunches: number
  terminalResets: number
  terminalErrors: number
  hintReveals: number
  bugReportOpens: number
  passedSubmissions: number
  failedSubmissions: number
  totalGradedSubmissions: number
  passRatePct: number | null
  failRatePct: number | null
  launchRatePct: number | null
  errorRatePct: number | null
  frictionScore: number
}

function sanitizeCount(raw: unknown): number {
  const value = typeof raw === "number" ? raw : Number(raw ?? 0)
  if (!Number.isFinite(value) || value <= 0) return 0
  return Math.floor(value)
}

/**
 * Computes a rounded percentage (1 decimal place) or `null` when the
 * denominator is zero or inputs are invalid.
 */
export function roundRatePercent(
  numerator: number,
  denominator: number,
): number | null {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    numerator < 0 ||
    denominator <= 0
  ) {
    return null
  }
  return Math.round((numerator / denominator) * 1000) / 10
}

export function formatTelemetryPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—"
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`
}

export const LANDING_CTA_LABELS: Readonly<Record<LandingCta, string>> = {
  hero_live_sandbox: "Hero · Try Live Sandbox",
  hero_browse: "Hero · Explore All Labs",
  hero_lfcs: "Hero · LFCS Track",
  preview_try_lab: "Preview · Try Lab",
  daily_solve: "Daily · Solve Today's Challenge",
  daily_hub: "Daily · Hub & Streak",
  exam_start: "Exams · Start Mock Exam",
  lfcs_track_start: "LFCS · Start Track",
  bottom_live_sandbox: "Footer · Try Live Sandbox",
  bottom_browse: "Footer · Explore All Labs",
}

const UPPERCASE_CTA_TOKENS = new Set(["cta", "lfcs", "pty", "sre", "api"])

/**
 * Formats a landing CTA telemetry key into a crisp human-readable label for
 * `/admin/telemetry`, falling back gracefully to Title Case for unknown keys.
 */
export function formatLandingCtaLabel(cta: string): string {
  const normalized = cta.trim()
  if (!normalized) return "Unknown CTA"
  if (isValidLandingCta(normalized)) {
    return LANDING_CTA_LABELS[normalized]
  }
  const words = normalized
    .split(/[_\-\s]+/)
    .filter((token) => token.length > 0)
    .map((token) => {
      const lower = token.toLowerCase()
      if (UPPERCASE_CTA_TOKENS.has(lower)) return lower.toUpperCase()
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
  return words.length > 0 ? words.join(" ") : "Unknown CTA"
}

/**
 * Computes the PM activation funnel (`landing.cta_click` -> `problem.view` ->
 * `terminal.launch` -> `submission.submit + submission.evaluate`) along with
 * registration, guest-to-registered conversion, daily share counts, and
 * bounded landing CTA breakdowns.
 */
export function computeActivationFunnel(
  featureCounts: ReadonlyArray<TelemetryEventCountInput>,
  landingCtaCounts: ReadonlyArray<LandingCtaCountInput> = [],
): ActivationFunnelSummary {
  const countsByEvent = new Map<string, number>()
  for (const row of featureCounts) {
    const prev = countsByEvent.get(row.eventName) ?? 0
    countsByEvent.set(row.eventName, prev + sanitizeCount(row.count))
  }

  const landingCtaCount = countsByEvent.get("landing.cta_click") ?? 0
  const problemViewCount = countsByEvent.get("problem.view") ?? 0
  const terminalLaunchCount = countsByEvent.get("terminal.launch") ?? 0
  const submissionSubmitCount = countsByEvent.get("submission.submit") ?? 0
  const submissionEvaluateCount = countsByEvent.get("submission.evaluate") ?? 0
  const submissionTotalCount = submissionSubmitCount + submissionEvaluateCount

  const authSignupCount = countsByEvent.get("auth.signup") ?? 0
  const authGuestToRegisteredCount =
    countsByEvent.get("auth.guest_to_registered") ?? 0
  const dailyShareCount = countsByEvent.get("daily.share") ?? 0

  const rawSteps: Array<{
    id: ActivationFunnelStepId
    label: string
    eventLabel: string
    count: number
  }> = [
    {
      id: "landing_cta_click",
      label: "Landing CTA Click",
      eventLabel: "landing.cta_click",
      count: landingCtaCount,
    },
    {
      id: "problem_view",
      label: "Problem View",
      eventLabel: "problem.view",
      count: problemViewCount,
    },
    {
      id: "terminal_launch",
      label: "Terminal Launch",
      eventLabel: "terminal.launch",
      count: terminalLaunchCount,
    },
    {
      id: "submission",
      label: "Submit / Evaluate",
      eventLabel: "submission.submit + submission.evaluate",
      count: submissionTotalCount,
    },
  ]

  const maxStepCount = rawSteps.reduce(
    (max, step) => (step.count > max ? step.count : max),
    0,
  )

  const steps: ActivationFunnelStep[] = rawSteps.map((step, index) => {
    const prevStep = index > 0 ? rawSteps[index - 1] : null
    const stepConversionPct = prevStep
      ? roundRatePercent(step.count, prevStep.count)
      : null
    const overallConversionPct =
      index > 0 ? roundRatePercent(step.count, landingCtaCount) : null
    const barWidthPct =
      maxStepCount > 0
        ? Math.min(100, Math.round((step.count / maxStepCount) * 100))
        : 0

    return {
      ...step,
      stepConversionPct,
      overallConversionPct,
      barWidthPct,
    }
  })

  const ctaTotals = new Map<LandingCta, number>()
  for (const row of landingCtaCounts) {
    if (!isValidLandingCta(row.cta)) continue
    const count = sanitizeCount(row.count)
    if (count <= 0) continue
    ctaTotals.set(row.cta, (ctaTotals.get(row.cta) ?? 0) + count)
  }

  const landingCtaBreakdown: LandingCtaBreakdownRow[] = Array.from(
    ctaTotals.entries(),
  )
    .map(([cta, count]) => ({ cta, count }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count
      return a.cta.localeCompare(b.cta)
    })

  const hasAnyActivity =
    maxStepCount > 0 ||
    authSignupCount > 0 ||
    authGuestToRegisteredCount > 0 ||
    dailyShareCount > 0

  return {
    steps,
    submissionSubmitCount,
    submissionEvaluateCount,
    authSignupCount,
    authGuestToRegisteredCount,
    guestToRegisteredSharePct: roundRatePercent(
      authGuestToRegisteredCount,
      authSignupCount,
    ),
    dailyShareCount,
    landingCtaBreakdown,
    hasAnyActivity,
  }
}

/**
 * Combines per-problem telemetry (`problem.view`, `terminal.launch`,
 * `terminal.reset`, `terminal.error`, `hint.reveal`, `bug_report.open`) with
 * graded submission pass/fail outcomes to surface the highest-friction labs.
 */
export function computeHighFrictionLabs(
  signals: ReadonlyArray<ProblemTelemetrySignalInput>,
  submissionOutcomes: ReadonlyArray<ProblemSubmissionOutcomeInput> = [],
  options?: { limit?: number },
): HighFrictionLabRow[] {
  const limit = Math.max(
    0,
    Math.floor(options?.limit ?? DEFAULT_HIGH_FRICTION_LABS_LIMIT),
  )
  if (limit === 0) return []

  const bySlug = new Map<
    string,
    {
      problemViews: number
      terminalLaunches: number
      terminalResets: number
      terminalErrors: number
      hintReveals: number
      bugReportOpens: number
      passedSubmissions: number
      failedSubmissions: number
    }
  >()

  const getOrCreate = (rawSlug: string | null | undefined) => {
    const slug = rawSlug?.trim()
    if (!slug) return null
    let entry = bySlug.get(slug)
    if (!entry) {
      entry = {
        problemViews: 0,
        terminalLaunches: 0,
        terminalResets: 0,
        terminalErrors: 0,
        hintReveals: 0,
        bugReportOpens: 0,
        passedSubmissions: 0,
        failedSubmissions: 0,
      }
      bySlug.set(slug, entry)
    }
    return entry
  }

  for (const row of signals) {
    const entry = getOrCreate(row.problemSlug)
    if (!entry) continue
    entry.problemViews += sanitizeCount(row.problemViews)
    entry.terminalLaunches += sanitizeCount(row.terminalLaunches)
    entry.terminalResets += sanitizeCount(row.terminalResets)
    entry.terminalErrors += sanitizeCount(row.terminalErrors)
    entry.hintReveals += sanitizeCount(row.hintReveals)
    entry.bugReportOpens += sanitizeCount(row.bugReportOpens)
  }

  for (const row of submissionOutcomes) {
    const entry = getOrCreate(row.problemSlug)
    if (!entry) continue
    entry.passedSubmissions += sanitizeCount(row.passedSubmissions)
    entry.failedSubmissions += sanitizeCount(row.failedSubmissions)
  }

  const rows: HighFrictionLabRow[] = []
  for (const [problemSlug, counts] of bySlug.entries()) {
    const frictionScore =
      counts.terminalErrors * 5 +
      counts.bugReportOpens * 6 +
      counts.terminalResets * 2 +
      counts.failedSubmissions * 2 +
      counts.hintReveals * 1

    if (frictionScore <= 0) continue

    const totalGradedSubmissions =
      counts.passedSubmissions + counts.failedSubmissions

    rows.push({
      problemSlug,
      ...counts,
      totalGradedSubmissions,
      passRatePct: roundRatePercent(
        counts.passedSubmissions,
        totalGradedSubmissions,
      ),
      failRatePct: roundRatePercent(
        counts.failedSubmissions,
        totalGradedSubmissions,
      ),
      launchRatePct: roundRatePercent(
        counts.terminalLaunches,
        counts.problemViews,
      ),
      errorRatePct: roundRatePercent(
        counts.terminalErrors,
        counts.terminalLaunches,
      ),
      frictionScore,
    })
  }

  return rows
    .sort((a, b) => {
      if (b.frictionScore !== a.frictionScore) {
        return b.frictionScore - a.frictionScore
      }
      if (b.terminalErrors !== a.terminalErrors) {
        return b.terminalErrors - a.terminalErrors
      }
      if (b.failedSubmissions !== a.failedSubmissions) {
        return b.failedSubmissions - a.failedSubmissions
      }
      if (b.terminalResets !== a.terminalResets) {
        return b.terminalResets - a.terminalResets
      }
      return a.problemSlug.localeCompare(b.problemSlug)
    })
    .slice(0, limit)
}
