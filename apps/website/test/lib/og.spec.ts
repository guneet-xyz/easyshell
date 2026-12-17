import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

vi.mock("@/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: undefined,
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

// ── Import the SUTs after mocks are registered ───────────────────────────────

const {
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  buildDailyOgDescriptor,
  buildExamsOgDescriptor,
  buildHomeOgDescriptor,
  buildSeriesOgDescriptor,
  buildTrackOgDescriptor,
  createOgImageResponse,
  renderOgCard,
} = await import("@/lib/og")
const { getTrackBySlug } = await import("@/lib/tracks")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("OG card descriptor builders", () => {
  it("exposes standard 1200x630 PNG dimensions", () => {
    expect(OG_IMAGE_SIZE).toEqual({ width: 1200, height: 630 })
    expect(OG_IMAGE_CONTENT_TYPE).toBe("image/png")
  })

  it("builds the homepage OG descriptor with real container proof points", () => {
    const card = buildHomeOgDescriptor()

    expect(card.alt).toContain(
      "Master the Linux Terminal by Solving Real Tasks",
    )
    expect(card.routeBadge).toBe("easyshell.sh")
    expect(card.headline).toBe("Master the Linux Terminal")
    expect(card.headlineAccent).toBe("by Solving Real Tasks")
    expect(card.subtitle).toContain("133+")
    expect(card.subtitle).toContain("no sign-up required")
    expect(card.highlights).toHaveLength(3)
    expect(card.terminalCommand.length).toBeGreaterThan(0)
    expect(card.terminalStatus).toContain("PASS")
  })

  it("builds the LFCS track OG descriptor from the track registry", () => {
    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()

    const card = buildTrackOgDescriptor(lfcs)
    expect(card.alt).toBe("LFCS Certification Prep Track | easyshell")
    expect(card.routeBadge).toBe("easyshell.sh/tracks/lfcs")
    expect(card.headline).toBe("LFCS Certification")
    expect(card.headlineAccent).toBe("Prep Track")
    expect(card.subtitle).toContain("5 official LFCS exam domains")
    expect(card.subtitle).toContain("Ubuntu 24.04 PTY labs")
    expect(card.highlights).toEqual([
      "5 Official Domains",
      "Ubuntu 24.04 PTY Labs",
      "67% Passing Score",
    ])
  })

  it("strips inline markdown and truncates long descriptions for non-LFCS tracks", () => {
    const card = buildTrackOgDescriptor({
      slug: "rhcsa",
      code: "RHCSA",
      title: "Red Hat Certified System Administrator",
      provider: "Red Hat",
      description:
        "Configure `systemd`, SELinux, LVM, and firewall rules inside real containers. ".repeat(
          4,
        ),
      exam: {
        duration: "3 hours",
        passingScoreLabel: "70% passing score",
        domainCountLabel: "6 exam objectives",
      },
    })

    expect(card.routeBadge).toBe("easyshell.sh/tracks/rhcsa")
    expect(card.eyebrow).toBe("RED HAT · RHCSA")
    expect(card.subtitle).not.toContain("`")
    expect(card.subtitle.length).toBeLessThanOrEqual(165)
    expect(card.subtitle.endsWith("…")).toBe(true)
    expect(card.highlights).toContain("Interactive PTY Labs")
    expect(card.terminalStatus).toBe("RHCSA · LIVE")
  })

  it("builds a Kubernetes-tailored OG descriptor for CKAD tracks", () => {
    const card = buildTrackOgDescriptor({
      slug: "ckad",
      code: "CKAD",
      title: "Certified Kubernetes Application Developer",
      provider: "CNCF",
      description:
        "Master pods, deployments, probes, ConfigMaps, and NetworkPolicies in live Kubernetes VMs.",
      exam: {
        duration: "2 hours",
        passingScoreLabel: "66% passing score",
        domainCountLabel: "5 official domains",
      },
    })

    expect(card.routeBadge).toBe("easyshell.sh/tracks/ckad")
    expect(card.eyebrow).toBe("CNCF · CKAD")
    expect(card.highlights).toEqual([
      "5 Official Domains",
      "Live K8s VM Labs",
      "66% Passing Score",
    ])
    expect(card.terminalCommand).toContain("kubectl")
    expect(card.terminalStatus).toBe("CKAD · LIVE")
  })

  it("failure/fallback path: returns a generic certification descriptor when track is null", () => {
    const card = buildTrackOgDescriptor(null)

    expect(card.alt).toContain("Certification Prep Tracks")
    expect(card.routeBadge).toBe("easyshell.sh/tracks")
    expect(card.headline).toBe("Linux Certification")
    expect(card.headlineAccent).toBe("Prep Tracks")
    expect(card.highlights.length).toBeGreaterThan(0)
  })

  it("builds the timed mock exams OG descriptor", () => {
    const card = buildExamsOgDescriptor()

    expect(card.alt).toContain("LFCS & CKAD Timed Mock Exams")
    expect(card.routeBadge).toBe("easyshell.sh/exams")
    expect(card.headline).toBe("LFCS & CKAD")
    expect(card.headlineAccent).toBe("Timed Mock Exams")
    expect(card.subtitle).toContain("120m Full Mocks")
    expect(card.subtitle).toContain("45m Quick Drills")
    expect(card.highlights).toContain("Real Container & K8s VM Grading")
  })

  it("builds the daily challenge OG descriptor with optional valid UTC date and ignores invalid dates", () => {
    const defaultCard = buildDailyOgDescriptor()
    expect(defaultCard.alt).toContain("EasyShell Daily Linux Challenge")
    expect(defaultCard.routeBadge).toBe("easyshell.sh/daily")
    expect(defaultCard.eyebrow).toBe("DAILY LINUX CHALLENGE")
    expect(defaultCard.subtitle).toContain("streaks")

    const datedCard = buildDailyOgDescriptor("2026-12-16")
    expect(datedCard.eyebrow).toBe("DAILY LINUX CHALLENGE · UTC 2026-12-16")

    const invalidDateCard = buildDailyOgDescriptor("not-a-date")
    expect(invalidDateCard.eyebrow).toBe("DAILY LINUX CHALLENGE")
  })

  it("builds the skill series OG descriptor", () => {
    const card = buildSeriesOgDescriptor()

    expect(card.alt).toContain("Curated Linux & Shell Skill Series")
    expect(card.routeBadge).toBe("easyshell.sh/series")
    expect(card.headline).toBe("Curated Linux & Shell")
    expect(card.headlineAccent).toBe("Skill Series")
    expect(card.subtitle).toContain("Shell Basics")
    expect(card.subtitle).toContain("HTTP APIs")
    expect(card.subtitle).toContain("SRE")
  })
})

describe("renderOgCard & createOgImageResponse", () => {
  it("renders brand, copy, trimmed highlights (max 3), and terminal bar cleanly", () => {
    const html = renderToStaticMarkup(
      renderOgCard({
        alt: "Test Card",
        eyebrow: "TEST EYEBROW",
        routeBadge: "easyshell.sh/test",
        headline: "Primary Headline",
        headlineAccent: "Accent Line",
        subtitle: "Concise subtitle for social previews.",
        highlights: ["One", "  ", "Two", "Three", "Four (capped)"],
        terminalCommand: "echo ok",
        terminalStatus: "PASS",
      }),
    )

    expect(html).toContain("easy")
    expect(html).toContain("shell")
    expect(html).toContain("easyshell.sh/test")
    expect(html).toContain("TEST EYEBROW")
    expect(html).toContain("Primary Headline")
    expect(html).toContain("Accent Line")
    expect(html).toContain("Concise subtitle for social previews.")
    expect(html).toContain("One")
    expect(html).toContain("Two")
    expect(html).toContain("Three")
    expect(html).not.toContain("Four (capped)")
    expect(html).toContain("echo ok")
    expect(html).toContain("PASS")
  })

  it("omits optional accent line and highlights row when empty", () => {
    const html = renderToStaticMarkup(
      renderOgCard({
        alt: "Minimal",
        eyebrow: "MINIMAL",
        routeBadge: "easyshell.sh",
        headline: "Only Headline",
        subtitle: "Subtitle only.",
        highlights: ["", "   "],
        terminalCommand: "true",
        terminalStatus: "OK",
      }),
    )

    expect(html).toContain("Only Headline")
    expect(html).toContain("Subtitle only.")
    expect(html).toContain("OK")
  })

  it("generates an actual offline PNG ImageResponse via next/og", async () => {
    const response = createOgImageResponse(buildHomeOgDescriptor())

    expect(response).toBeInstanceOf(Response)
    expect(response.headers.get("content-type")).toContain("image/png")

    const bytes = new Uint8Array(await response.arrayBuffer())
    // PNG magic header: 0x89 0x50 0x4E 0x47 (\x89PNG)
    expect(bytes.byteLength).toBeGreaterThan(1000)
    expect(bytes[0]).toBe(0x89)
    expect(bytes[1]).toBe(0x50)
    expect(bytes[2]).toBe(0x4e)
    expect(bytes[3]).toBe(0x47)
  })
})
