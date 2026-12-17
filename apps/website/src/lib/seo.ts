import type { Metadata } from "next"

import { env } from "@/env"

export const DEFAULT_SITE_URL = "https://easyshell.sh"
export const SITE_NAME = "easyshell"
export const SITE_TITLE =
  "easyshell — Interactive Linux, Shell & DevOps Practice"
export const SITE_DESCRIPTION =
  "Practice Linux, Bash, shell scripting, and DevOps skills in live browser sandbox terminals with real container grading across structured tracks."
export const GITHUB_REPO_URL = "https://github.com/guneet-xyz/easyshell"

export function getSiteUrl(): string {
  const configured = env.NEXT_PUBLIC_APP_URL?.trim()
  const base =
    configured && configured.length > 0 ? configured : DEFAULT_SITE_URL
  return base.replace(/\/+$/, "")
}

export function absoluteUrl(path: string): string {
  const base = getSiteUrl()
  if (!path || path === "/") return `${base}/`
  const normalized = path.startsWith("/") ? path : `/${path}`
  return `${base}${normalized}`
}

export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
}

function capitalize(value: string): string {
  if (!value) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export interface ProblemMetadataInput {
  slug: string
  title: string
  description: string
  difficulty: string
  tags: Array<string>
}

export function buildProblemMetadata(
  problem: ProblemMetadataInput | null,
): Metadata {
  if (!problem) {
    return {
      title: "Problem Not Found",
      description:
        "The requested shell challenge could not be found on easyshell.",
      robots: { index: false, follow: false },
    }
  }

  const cleanDescription = stripInlineMarkdown(problem.description)
  const difficultyLabel = capitalize(problem.difficulty)
  const description = cleanDescription
    ? `${cleanDescription} (${difficultyLabel} Linux & shell challenge with live browser terminal grading.)`
    : `Solve ${problem.title}, a ${problem.difficulty} Linux and shell challenge with live browser terminal grading on ${SITE_NAME}.`
  const canonicalPath = `/problems/${problem.slug}`
  const socialTitle = `${problem.title} | ${SITE_NAME}`

  return {
    title: problem.title,
    description,
    keywords: problem.tags,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "article",
      siteName: SITE_NAME,
      images: ["/opengraph-image"],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: ["/opengraph-image"],
    },
  }
}

export interface SeriesMetadataInput {
  slug: string
  name: string
  description: string
  sections: Array<{ problems: Array<string> }>
}

export function buildSeriesCatalogMetadata(): Metadata {
  const title = "Practice Series"
  const description =
    "Browse curated Linux, Bash, and shell scripting problem series with hands-on browser sandboxes, difficulty breakdowns, and progress tracking."
  const canonicalPath = "/series"
  const socialTitle = `${title} | ${SITE_NAME}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "website",
      siteName: SITE_NAME,
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
    },
  }
}

export function buildSeriesMetadata(
  series: SeriesMetadataInput | null,
): Metadata {
  if (!series) {
    return {
      title: "Track Not Found",
      description:
        "The requested practice track could not be found on easyshell.",
      robots: { index: false, follow: false },
    }
  }

  const uniqueProblemCount = new Set(
    series.sections.flatMap((section) => section.problems),
  ).size
  const cleanDescription = stripInlineMarkdown(series.description)
  const suffix =
    uniqueProblemCount > 0
      ? ` ${uniqueProblemCount} hands-on shell challenges in live Linux sandboxes.`
      : ""
  const description = `${cleanDescription}${suffix}`.trim()
  const title = `${series.name} Track`
  const canonicalPath = `/series/${series.slug}`
  const socialTitle = `${title} | ${SITE_NAME}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "website",
      siteName: SITE_NAME,
      images: ["/series/opengraph-image"],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: ["/series/opengraph-image"],
    },
  }
}

export interface TrackMetadataInput {
  slug: string
  code: string
  title: string
  shortTitle: string
  description: string
  exam: {
    duration: string
    passingScoreLabel: string
    domainCountLabel: string
  }
}

export function buildTracksCatalogMetadata(): Metadata {
  const title = "Certification Tracks"
  const description =
    "Hands-on Linux certification preparation tracks mapped to official exam domains and weights, starting with LFCS in live browser sandboxes."
  const canonicalPath = "/tracks"
  const socialTitle = `${title} | ${SITE_NAME}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "website",
      siteName: SITE_NAME,
      images: ["/opengraph-image"],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: ["/opengraph-image"],
    },
  }
}

export function buildTrackMetadata(track: TrackMetadataInput | null): Metadata {
  if (!track) {
    return {
      title: "Certification Track Not Found",
      description:
        "The requested certification track could not be found on easyshell.",
      robots: { index: false, follow: false },
    }
  }

  const cleanDescription = stripInlineMarkdown(track.description)
  const description =
    `${cleanDescription} (${track.exam.duration}, ${track.exam.passingScoreLabel}, ${track.exam.domainCountLabel}.)`.trim()
  const title = `${track.code} — ${track.title}`
  const canonicalPath = `/tracks/${track.slug}`
  const socialTitle = `${track.shortTitle} | ${SITE_NAME}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "website",
      siteName: SITE_NAME,
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
    },
  }
}

export function buildExamsCatalogMetadata(): Metadata {
  const title = "LFCS & CKAD Timed Mock Exams"
  const description =
    "Take free timed LFCS & CKAD mock exams in live browser Linux containers and Kubernetes VMs with server-authoritative countdowns and weighted 5-domain score reports."
  const canonicalPath = "/exams"
  const socialTitle = `${title} | ${SITE_NAME}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "website",
      siteName: SITE_NAME,
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
    },
  }
}

export function buildDailyMetadata(): Metadata {
  const title = "Daily Linux Challenge"
  const description =
    "Solve today's rotating Linux shell and log forensics challenge in a live browser sandbox, build your daily streak, and share your result card."
  const canonicalPath = "/daily"
  const socialTitle = `${title} | ${SITE_NAME}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "website",
      siteName: SITE_NAME,
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
    },
  }
}

const MAX_META_DESCRIPTION_LENGTH = 160

function truncateAtWordBoundary(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, " ").trim()
  if (normalized.length <= maxLength) return normalized
  if (maxLength <= 1) return normalized.slice(0, maxLength)

  const slice = normalized.slice(0, maxLength - 1)
  const lastSpace = slice.lastIndexOf(" ")
  const trimmed = (
    lastSpace > Math.floor(maxLength * 0.5) ? slice.slice(0, lastSpace) : slice
  ).replace(/[,:;.\-\s]+$/, "")
  return `${trimmed}…`
}

function ensureSentenceEnding(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ""
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`
}

export function extractMarkdownExcerpt(
  markdown: string,
  maxLength = 120,
): string {
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, " ")
  const lines = withoutFences
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith("#") &&
        !line.startsWith(">") &&
        !/^[-*+]\s/.test(line) &&
        !/^\d+\.\s/.test(line) &&
        !line.startsWith("|"),
    )

  const candidate = lines[0] ?? ""
  const plain = stripInlineMarkdown(
    candidate
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/<[^>]+>/g, " ")
      .replace(/(\*\*|__|\*|_)/g, ""),
  )

  return truncateAtWordBoundary(plain, maxLength)
}

export interface WikiMetadataInput {
  slug: string
  title: string
  type: "editorial" | "guide" | string
  description?: string
  difficulty?: string
  tags?: Array<string>
  series?: Array<string>
  bodyExcerpt?: string
}

export function buildWikiMetadata(page: WikiMetadataInput | null): Metadata {
  if (!page) {
    return {
      title: "Wiki Page Not Found",
      description: "The requested wiki page could not be found on easyshell.",
      robots: { index: false, follow: false },
    }
  }

  const isEditorial = page.type === "editorial"
  const title = isEditorial ? `${page.title} Editorial` : page.title

  let description: string
  if (isEditorial) {
    const cleanSummary = page.description
      ? stripInlineMarkdown(page.description)
      : ""
    if (cleanSummary) {
      const suffix =
        " Step-by-step Linux solution walkthrough and live terminal lab on easyshell."
      const maxExcerptBudget = MAX_META_DESCRIPTION_LENGTH - suffix.length
      const boundedSummary =
        ensureSentenceEnding(cleanSummary).length <= maxExcerptBudget
          ? ensureSentenceEnding(cleanSummary)
          : truncateAtWordBoundary(cleanSummary, Math.max(40, maxExcerptBudget))
      description = `${boundedSummary}${suffix}`.trim()
      if (description.length > MAX_META_DESCRIPTION_LENGTH) {
        description = truncateAtWordBoundary(
          description,
          MAX_META_DESCRIPTION_LENGTH,
        )
      }
    } else {
      description = truncateAtWordBoundary(
        `Step-by-step Linux solution walkthrough and editorial for ${page.title} on ${SITE_NAME}.`,
        MAX_META_DESCRIPTION_LENGTH,
      )
    }
  } else {
    const cleanSummary = page.description
      ? stripInlineMarkdown(page.description)
      : page.bodyExcerpt
        ? stripInlineMarkdown(page.bodyExcerpt)
        : ""
    if (cleanSummary) {
      const suffix = ` Linux reference guide on ${SITE_NAME}.`
      const maxExcerptBudget = MAX_META_DESCRIPTION_LENGTH - suffix.length
      const boundedSummary =
        ensureSentenceEnding(cleanSummary).length <= maxExcerptBudget
          ? ensureSentenceEnding(cleanSummary)
          : truncateAtWordBoundary(cleanSummary, Math.max(40, maxExcerptBudget))
      description = truncateAtWordBoundary(
        `${boundedSummary}${suffix}`.trim(),
        MAX_META_DESCRIPTION_LENGTH,
      )
    } else {
      description = truncateAtWordBoundary(
        `${page.title} — Linux and shell reference guide on ${SITE_NAME}.`,
        MAX_META_DESCRIPTION_LENGTH,
      )
    }
  }

  const canonicalPath = `/wiki/${page.slug}`
  const socialTitle = `${title} | ${SITE_NAME}`
  const keywords = Array.from(
    new Set([...(page.tags ?? []), ...(page.series ?? [])].filter(Boolean)),
  )

  return {
    title,
    description,
    ...(keywords.length > 0 ? { keywords } : {}),
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: socialTitle,
      description,
      url: canonicalPath,
      type: "article",
      siteName: SITE_NAME,
      images: ["/opengraph-image"],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: ["/opengraph-image"],
    },
  }
}

export interface WikiJsonLdInput {
  slug: string
  title: string
  description: string
  type: "editorial" | "guide" | string
  dateModified: Date | string
  tags?: Array<string>
  series?: Array<string>
  difficulty?: string
}

function mapDifficultyToProficiency(difficulty?: string): string | undefined {
  switch (difficulty) {
    case "easy":
      return "Beginner"
    case "medium":
      return "Intermediate"
    case "hard":
      return "Advanced"
    default:
      return undefined
  }
}

export function buildWikiTechArticleJsonLd(
  input: WikiJsonLdInput,
): Record<string, unknown> {
  const isEditorial = input.type === "editorial"
  const headline = isEditorial ? `${input.title} Editorial` : input.title
  const url = absoluteUrl(`/wiki/${input.slug}`)
  const siteUrl = getSiteUrl()
  const modifiedDate =
    input.dateModified instanceof Date
      ? input.dateModified.toISOString()
      : new Date(input.dateModified).toISOString()

  const aboutNames = Array.from(
    new Set(
      [...(input.series ?? []), ...(input.tags ?? [])]
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  )
  const about = (
    aboutNames.length > 0 ? aboutNames : ["Linux", "Shell Scripting"]
  ).map((name) => ({
    "@type": "Thing",
    name,
  }))

  const proficiencyLevel = mapDifficultyToProficiency(input.difficulty)

  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline,
    description: input.description,
    dateModified: modifiedDate,
    url,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    author: {
      "@type": "Organization",
      name: SITE_NAME,
      url: siteUrl,
    },
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      url: siteUrl,
    },
    about,
    ...(proficiencyLevel ? { proficiencyLevel } : {}),
  }
}

/**
 * Safely serializes JSON-LD for embedding inside a `<script type="application/ld+json">`
 * element, escaping characters that could terminate the script tag or break parsing.
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}
