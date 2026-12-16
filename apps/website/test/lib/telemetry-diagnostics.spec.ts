import { describe, expect, it } from "vitest"

import { LANDING_CTA_VALUES } from "@/lib/telemetry"
import {
  computeActivationFunnel,
  computeHighFrictionLabs,
  formatLandingCtaLabel,
  formatTelemetryPercent,
  LANDING_CTA_LABELS,
  roundRatePercent,
} from "@/lib/telemetry-diagnostics"

describe("roundRatePercent & formatTelemetryPercent", () => {
  it("computes rounded percentages and formats integers and decimals cleanly", () => {
    expect(roundRatePercent(1, 3)).toBe(33.3)
    expect(roundRatePercent(50, 100)).toBe(50)
    expect(roundRatePercent(0, 10)).toBe(0)

    expect(formatTelemetryPercent(33.3)).toBe("33.3%")
    expect(formatTelemetryPercent(50)).toBe("50%")
    expect(formatTelemetryPercent(0)).toBe("0%")
  })

  it("returns null / em-dash for zero denominators and invalid numbers", () => {
    expect(roundRatePercent(10, 0)).toBeNull()
    expect(roundRatePercent(0, 0)).toBeNull()
    expect(roundRatePercent(-5, 10)).toBeNull()
    expect(roundRatePercent(5, -2)).toBeNull()
    expect(roundRatePercent(Number.NaN, 10)).toBeNull()
    expect(roundRatePercent(5, Number.POSITIVE_INFINITY)).toBeNull()

    expect(formatTelemetryPercent(null)).toBe("—")
    expect(formatTelemetryPercent(Number.NaN)).toBe("—")
  })
})

describe("formatLandingCtaLabel", () => {
  it("maps every allowlisted LandingCta key to a crisp human-readable label", () => {
    expect(formatLandingCtaLabel("hero_live_sandbox")).toBe(
      "Hero · Try Live Sandbox",
    )
    expect(formatLandingCtaLabel("preview_try_lab")).toBe("Preview · Try Lab")
    expect(formatLandingCtaLabel("  lfcs_track_start  ")).toBe(
      "LFCS · Start Track",
    )

    for (const cta of LANDING_CTA_VALUES) {
      const label = formatLandingCtaLabel(cta)
      expect(label).toBe(LANDING_CTA_LABELS[cta])
      expect(label.length).toBeGreaterThan(0)
      expect(label).not.toContain("_")
    }
  })

  it("falls back cleanly to Title Case for unknown CTA keys and handles blank input", () => {
    expect(formatLandingCtaLabel("sidebar_new_cta")).toBe("Sidebar New CTA")
    expect(formatLandingCtaLabel("custom-banner_click")).toBe(
      "Custom Banner Click",
    )
    expect(formatLandingCtaLabel("lfcs_pty_sre_api")).toBe("LFCS PTY SRE API")
    expect(formatLandingCtaLabel("")).toBe("Unknown CTA")
    expect(formatLandingCtaLabel("   ")).toBe("Unknown CTA")
    expect(formatLandingCtaLabel("___---")).toBe("Unknown CTA")
  })
})

describe("computeActivationFunnel", () => {
  it("computes step counts, step-to-step conversion %, auth signals, daily shares, and bounded CTA breakdown", () => {
    const funnel = computeActivationFunnel(
      [
        { eventName: "landing.cta_click", count: 200 },
        { eventName: "problem.view", count: 150 },
        { eventName: "terminal.launch", count: 90 },
        { eventName: "submission.submit", count: 30 },
        { eventName: "submission.evaluate", count: 15 },
        { eventName: "auth.signup", count: 20 },
        { eventName: "auth.guest_to_registered", count: 8 },
        { eventName: "daily.share", count: 12 },
      ],
      [
        { cta: "preview_try_lab", count: 40 },
        { cta: "hero_live_sandbox", count: 120 },
        { cta: "invalid_unbounded_cta", count: 999 },
        { cta: null, count: 5 },
      ],
    )

    expect(funnel.hasAnyActivity).toBe(true)
    expect(funnel.steps).toEqual([
      {
        id: "landing_cta_click",
        label: "Landing CTA Click",
        eventLabel: "landing.cta_click",
        count: 200,
        stepConversionPct: null,
        overallConversionPct: null,
        barWidthPct: 100,
      },
      {
        id: "problem_view",
        label: "Problem View",
        eventLabel: "problem.view",
        count: 150,
        stepConversionPct: 75,
        overallConversionPct: 75,
        barWidthPct: 75,
      },
      {
        id: "terminal_launch",
        label: "Terminal Launch",
        eventLabel: "terminal.launch",
        count: 90,
        stepConversionPct: 60,
        overallConversionPct: 45,
        barWidthPct: 45,
      },
      {
        id: "submission",
        label: "Submit / Evaluate",
        eventLabel: "submission.submit + submission.evaluate",
        count: 45,
        stepConversionPct: 50,
        overallConversionPct: 22.5,
        barWidthPct: 23,
      },
    ])

    expect(funnel.submissionSubmitCount).toBe(30)
    expect(funnel.submissionEvaluateCount).toBe(15)
    expect(funnel.authSignupCount).toBe(20)
    expect(funnel.authGuestToRegisteredCount).toBe(8)
    expect(funnel.guestToRegisteredSharePct).toBe(40)
    expect(funnel.dailyShareCount).toBe(12)

    // Drops invalid/null CTAs and sorts descending by count
    expect(funnel.landingCtaBreakdown).toEqual([
      { cta: "hero_live_sandbox", count: 120 },
      { cta: "preview_try_lab", count: 40 },
    ])
  })

  it("handles empty / zero-denominator windows cleanly without NaN or Infinity", () => {
    const funnel = computeActivationFunnel([])

    expect(funnel.hasAnyActivity).toBe(false)
    expect(funnel.steps.every((s) => s.count === 0)).toBe(true)
    expect(funnel.steps.every((s) => s.stepConversionPct === null)).toBe(true)
    expect(funnel.steps.every((s) => s.overallConversionPct === null)).toBe(
      true,
    )
    expect(funnel.steps.every((s) => s.barWidthPct === 0)).toBe(true)
    expect(funnel.guestToRegisteredSharePct).toBeNull()
    expect(funnel.landingCtaBreakdown).toEqual([])
  })

  it("clamps bar widths to 100% when direct problem visits exceed landing CTA clicks", () => {
    const funnel = computeActivationFunnel([
      { eventName: "landing.cta_click", count: 10 },
      { eventName: "problem.view", count: 50 },
      { eventName: "terminal.launch", count: 25 },
      { eventName: "submission.submit", count: -4 },
    ])

    expect(funnel.steps[0]?.barWidthPct).toBe(20)
    expect(funnel.steps[1]?.barWidthPct).toBe(100)
    expect(funnel.steps[1]?.stepConversionPct).toBe(500)
    expect(funnel.steps[2]?.stepConversionPct).toBe(50)
    expect(funnel.steps[3]?.count).toBe(0)
  })
})

describe("computeHighFrictionLabs", () => {
  it("merges telemetry signals with graded submission pass/fail outcomes and ranks highest friction first", () => {
    const rows = computeHighFrictionLabs(
      [
        {
          problemSlug: "lfcs-fix-broken-nginx",
          problemViews: 100,
          terminalLaunches: 80,
          terminalResets: 12,
          terminalErrors: 6,
          hintReveals: 20,
          bugReportOpens: 2,
        },
        {
          problemSlug: "say-hello",
          problemViews: 500,
          terminalLaunches: 450,
          terminalResets: 0,
          terminalErrors: 0,
          hintReveals: 0,
          bugReportOpens: 0,
        },
      ],
      [
        {
          problemSlug: "lfcs-fix-broken-nginx",
          passedSubmissions: 15,
          failedSubmissions: 25,
        },
        {
          problemSlug: "say-hello",
          passedSubmissions: 400,
          failedSubmissions: 0,
        },
        {
          problemSlug: "awk-edge-cases",
          passedSubmissions: 2,
          failedSubmissions: 18,
        },
      ],
    )

    // say-hello had zero friction signals & zero failed submissions -> excluded
    expect(rows.map((r) => r.problemSlug)).toEqual([
      "lfcs-fix-broken-nginx",
      "awk-edge-cases",
    ])

    const nginx = rows[0]!
    expect(nginx).toMatchObject({
      problemSlug: "lfcs-fix-broken-nginx",
      problemViews: 100,
      terminalLaunches: 80,
      terminalResets: 12,
      terminalErrors: 6,
      hintReveals: 20,
      bugReportOpens: 2,
      passedSubmissions: 15,
      failedSubmissions: 25,
      totalGradedSubmissions: 40,
      passRatePct: 37.5,
      failRatePct: 62.5,
      launchRatePct: 80,
      errorRatePct: 7.5,
    })

    // Lab with only failed submissions (no telemetry events yet) still surfaces cleanly
    const awk = rows[1]!
    expect(awk).toMatchObject({
      problemSlug: "awk-edge-cases",
      problemViews: 0,
      terminalLaunches: 0,
      passedSubmissions: 2,
      failedSubmissions: 18,
      totalGradedSubmissions: 20,
      passRatePct: 10,
      failRatePct: 90,
      launchRatePct: null,
      errorRatePct: null,
    })
  })

  it("returns empty array when no friction exists, ignores blank slugs, and enforces limit", () => {
    expect(computeHighFrictionLabs([], [])).toEqual([])

    const rows = computeHighFrictionLabs(
      [
        { problemSlug: "", terminalErrors: 99 },
        { problemSlug: "   ", terminalErrors: 99 },
        { problemSlug: "lab-a", terminalErrors: 3 },
        { problemSlug: "lab-b", terminalErrors: 2 },
        { problemSlug: "lab-c", terminalErrors: 1 },
      ],
      [],
      { limit: 2 },
    )

    expect(rows.map((r) => r.problemSlug)).toEqual(["lab-a", "lab-b"])
    expect(rows[0]?.passRatePct).toBeNull()
    expect(rows[0]?.errorRatePct).toBeNull()
  })
})
