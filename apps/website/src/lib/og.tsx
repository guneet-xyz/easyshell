import { ImageResponse } from "next/og"
import type { ReactElement } from "react"

import { SITE_NAME, stripInlineMarkdown } from "@/lib/seo"

export const OG_IMAGE_SIZE = {
  width: 1200,
  height: 630,
} as const

export const OG_IMAGE_CONTENT_TYPE = "image/png" as const

export interface OgCardDescriptor {
  alt: string
  eyebrow: string
  routeBadge: string
  headline: string
  headlineAccent?: string
  subtitle: string
  highlights: ReadonlyArray<string>
  terminalCommand: string
  terminalStatus: string
}

export interface OgTrackInput {
  slug: string
  code: string
  title: string
  shortTitle?: string
  provider: string
  description: string
  exam: {
    duration: string
    passingScoreLabel: string
    domainCountLabel: string
  }
}

const UTC_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const PRESERVED_ACRONYMS = new Set([
  "LFCS",
  "CKAD",
  "CKA",
  "K8s",
  "VM",
  "PTY",
  "SRE",
  "HTTP",
  "API",
  "APIs",
  "UTC",
])

function formatHighlightLabel(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  return trimmed
    .split(/\s+/)
    .map((word) => {
      if (PRESERVED_ACRONYMS.has(word)) return word
      if (/^[a-z]/.test(word)) {
        return word.charAt(0).toUpperCase() + word.slice(1)
      }
      return word
    })
    .join(" ")
}

function truncateText(text: string, maxLength: number): string {
  const normalized = stripInlineMarkdown(text)
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
}

export function buildHomeOgDescriptor(): OgCardDescriptor {
  return {
    alt: `${SITE_NAME} — Master the Linux Terminal by Solving Real Tasks`,
    eyebrow: "REAL LINUX CONTAINERS · NO SIGN-UP",
    routeBadge: "easyshell.sh",
    headline: "Master the Linux Terminal",
    headlineAccent: "by Solving Real Tasks",
    subtitle:
      "133+ real browser Linux container labs across Bash, Unix pipelines, log forensics, and LFCS sysadmin tasks — no sign-up required.",
    highlights: [
      "133+ Real Container Labs",
      "Interactive Browser PTY",
      "No Sign-Up Required",
    ],
    terminalCommand:
      "awk '$9 ~ /^5/ {print $7}' access.log | sort | uniq -c | sort -rn",
    terminalStatus: "5/5 PASS",
  }
}

export function buildTrackOgDescriptor(
  track: OgTrackInput | null | undefined,
): OgCardDescriptor {
  if (!track) {
    return {
      alt: `Linux Certification Prep Tracks | ${SITE_NAME}`,
      eyebrow: "CERTIFICATION PREP · HANDS-ON LABS",
      routeBadge: "easyshell.sh/tracks",
      headline: "Linux Certification",
      headlineAccent: "Prep Tracks",
      subtitle:
        "Prepare for performance-based Linux exams across official domains in interactive Ubuntu 24.04 browser PTY containers.",
      highlights: [
        "Official Exam Domains",
        "Ubuntu 24.04 PTY Labs",
        "Live Container Grading",
      ],
      terminalCommand: "nginx -t && ss -tulpn && systemctl status app.service",
      terminalStatus: "LIVE VERIFY",
    }
  }

  const isLfcs =
    track.slug.toLowerCase() === "lfcs" || track.code.toUpperCase() === "LFCS"
  const isCkad =
    track.slug.toLowerCase() === "ckad" || track.code.toUpperCase() === "CKAD"

  const code = track.code.trim() || track.slug.toUpperCase()
  const provider = track.provider.trim() || "Linux Certification"
  const domainLabel = formatHighlightLabel(track.exam.domainCountLabel)
  const passingLabel = formatHighlightLabel(track.exam.passingScoreLabel)

  const subtitle = isLfcs
    ? "Master all 5 official LFCS exam domains with interactive Ubuntu 24.04 PTY labs, weighted readiness tracking, and live container verification."
    : truncateText(track.description, 165)

  const runtimeHighlight = isLfcs
    ? "Ubuntu 24.04 PTY Labs"
    : isCkad
      ? "Live K8s VM Labs"
      : "Interactive PTY Labs"

  return {
    alt: `${code} Certification Prep Track | ${SITE_NAME}`,
    eyebrow: `${provider.toUpperCase()} · ${code.toUpperCase()}`,
    routeBadge: `easyshell.sh/tracks/${track.slug}`,
    headline: `${code} Certification`,
    headlineAccent: "Prep Track",
    subtitle,
    highlights: [
      domainLabel || "Official Exam Domains",
      runtimeHighlight,
      passingLabel || track.exam.duration,
    ].filter((item) => item.length > 0),
    terminalCommand: isLfcs
      ? "nginx -t && ss -tulpn && setfacl -m u:ops:rx /srv/shared"
      : isCkad
        ? "kubectl get pods -A && kubectl rollout status deploy/web"
        : "find /etc -name '*.conf' -mtime -1 && ss -tulpn",
    terminalStatus: isLfcs ? "5 DOMAINS · LIVE" : `${code} · LIVE`,
  }
}

export function buildExamsOgDescriptor(): OgCardDescriptor {
  return {
    alt: `LFCS & CKAD Timed Mock Exams | ${SITE_NAME}`,
    eyebrow: "TIMED SIMULATION · SERVER COUNTDOWN",
    routeBadge: "easyshell.sh/exams",
    headline: "LFCS & CKAD",
    headlineAccent: "Timed Mock Exams",
    subtitle:
      "120m Full Mocks & 45m Quick Drills in live Linux containers and airgapped k3s VMs with server-authoritative countdowns and weighted 5-domain score reports.",
    highlights: [
      "LFCS (67%) & CKAD (66%)",
      "120m Full & 45m Quick Drills",
      "Real Container & K8s VM Grading",
    ],
    terminalCommand: "exam-verify --tracks lfcs,ckad --domains 5 --live-verify",
    terminalStatus: "LFCS · CKAD · FREE",
  }
}

export function buildDailyOgDescriptor(date?: string | null): OgCardDescriptor {
  const validDate =
    typeof date === "string" && UTC_DATE_PATTERN.test(date.trim())
      ? date.trim()
      : null

  return {
    alt: `EasyShell Daily Linux Challenge | ${SITE_NAME}`,
    eyebrow: validDate
      ? `DAILY LINUX CHALLENGE · UTC ${validDate}`
      : "DAILY LINUX CHALLENGE",
    routeBadge: "easyshell.sh/daily",
    headline: "EasyShell Daily",
    headlineAccent: "Linux Challenge",
    subtitle:
      "One rotating daily shell & log forensics task in a live Linux container — build streaks, track solve speed, and share result cards.",
    highlights: [
      "Daily Shell & Forensics",
      "Streaks & Solve Timer",
      "Shareable Result Cards",
    ],
    terminalCommand:
      "grep -E 'ERROR|500' incident.log | awk '{print $4}' | sort | uniq -c",
    terminalStatus: "DAILY · STREAK",
  }
}

export function buildSeriesOgDescriptor(): OgCardDescriptor {
  return {
    alt: `Curated Linux & Shell Skill Series | ${SITE_NAME}`,
    eyebrow: "STRUCTURED CURRICULUM · HANDS-ON",
    routeBadge: "easyshell.sh/series",
    headline: "Curated Linux & Shell",
    headlineAccent: "Skill Series",
    subtitle:
      "Structured tracks from Shell Basics, Text Surgery, and Data Wrangling to Log Forensics, HTTP APIs, and SRE workflows.",
    highlights: [
      "Shell Basics → HTTP APIs & SRE",
      "10 Structured Series",
      "Live Container Grading",
    ],
    terminalCommand:
      "jq -r '.events[] | select(.status == 500) | .route' prod.json | sort -u",
    terminalStatus: "10 SERIES · LIVE",
  }
}

export function renderOgCard(descriptor: OgCardDescriptor): ReactElement {
  const highlights = descriptor.highlights
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 3)

  return (
    <div
      style={{
        height: "100%",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#09090b",
        backgroundImage:
          "radial-gradient(circle at 84% 16%, rgba(16, 185, 129, 0.24), transparent 48%), radial-gradient(circle at 12% 88%, rgba(34, 197, 94, 0.14), transparent 44%)",
        padding: "50px 60px",
        color: "#fafafa",
        fontFamily: "sans-serif",
      }}
    >
      {/* Top Bar: Brand + Route Badge */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              borderRadius: 11,
              border: "1px solid rgba(52, 211, 153, 0.4)",
              backgroundColor: "rgba(16, 185, 129, 0.14)",
              fontFamily: "monospace",
              fontSize: 22,
              fontWeight: 700,
              color: "#4ade80",
            }}
          >
            &gt;_
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 36,
              fontWeight: 700,
              letterSpacing: "-0.02em",
            }}
          >
            <span style={{ color: "#fafafa" }}>easy</span>
            <span style={{ color: "#34d399" }}>shell</span>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            border: "1px solid rgba(52, 211, 153, 0.35)",
            backgroundColor: "rgba(16, 185, 129, 0.10)",
            borderRadius: 999,
            padding: "8px 18px",
            fontFamily: "monospace",
            fontSize: 19,
            color: "#a7f3d0",
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: 999,
              backgroundColor: "#34d399",
            }}
          />
          <span>{descriptor.routeBadge}</span>
        </div>
      </div>

      {/* Main Content: Eyebrow, Headline, Subtitle, Highlight Chips */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        <div
          style={{
            display: "flex",
            fontFamily: "monospace",
            fontSize: 17,
            fontWeight: 700,
            letterSpacing: "0.08em",
            color: "#34d399",
          }}
        >
          {descriptor.eyebrow}
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 58,
            fontWeight: 700,
            lineHeight: 1.07,
            letterSpacing: "-0.025em",
          }}
        >
          <span style={{ color: "#fafafa" }}>{descriptor.headline}</span>
          {descriptor.headlineAccent ? (
            <span style={{ color: "#4ade80" }}>
              {descriptor.headlineAccent}
            </span>
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            fontSize: 25,
            color: "#a1a1aa",
            lineHeight: 1.38,
            maxWidth: 980,
          }}
        >
          {descriptor.subtitle}
        </div>

        {highlights.length > 0 ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              marginTop: 4,
            }}
          >
            {highlights.map((chip) => (
              <div
                key={chip}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  border: "1px solid #27272a",
                  backgroundColor: "#141418",
                  borderRadius: 10,
                  padding: "8px 14px",
                  fontFamily: "monospace",
                  fontSize: 17,
                  color: "#e4e4e7",
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 999,
                    backgroundColor: "#22c55e",
                  }}
                />
                <span>{chip}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Bottom Terminal Strip */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          border: "1px solid #27272a",
          backgroundColor: "#111115",
          borderRadius: 14,
          padding: "16px 22px",
          fontFamily: "monospace",
          fontSize: 19,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            overflow: "hidden",
          }}
        >
          <span style={{ color: "#22c55e", fontWeight: 700 }}>$</span>
          <span style={{ color: "#e4e4e7" }}>{descriptor.terminalCommand}</span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            border: "1px solid rgba(74, 222, 128, 0.35)",
            backgroundColor: "rgba(34, 197, 94, 0.12)",
            borderRadius: 8,
            padding: "5px 12px",
            color: "#4ade80",
            fontSize: 17,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {descriptor.terminalStatus}
        </div>
      </div>
    </div>
  )
}

export function createOgImageResponse(
  descriptor: OgCardDescriptor,
): ImageResponse {
  return new ImageResponse(renderOgCard(descriptor), {
    ...OG_IMAGE_SIZE,
  })
}
