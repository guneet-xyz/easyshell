export const GITHUB_NEW_ISSUE_URL =
  "https://github.com/guneet-xyz/easyshell/issues/new"
export const GITHUB_BUG_REPORT_LABELS = "bug,user-report"
export const MAX_GITHUB_BUG_REPORT_URL_LENGTH = 4000

export const BUG_REPORT_CATEGORIES = [
  {
    value: "terminal",
    label: "Terminal / Sandbox",
    description:
      "Shell, PTY, vim/nano, container startup, or connection issues",
  },
  {
    value: "grading",
    label: "Grading / Verification",
    description: "Incorrect pass/fail, missing checks, or stuck evaluation",
  },
  {
    value: "problem",
    label: "Problem Prompt / Editorial",
    description: "Unclear instructions, broken fixture, or editorial typo",
  },
  {
    value: "exam",
    label: "Mock Exam",
    description: "Timer, task switcher, flagging, or score report issue",
  },
  {
    value: "ui",
    label: "UI / Layout",
    description: "Visual glitch, mobile layout, theme, or navigation bug",
  },
  {
    value: "other",
    label: "Other",
    description: "Auth, account, performance, or anything else",
  },
] as const

export type BugReportCategory = (typeof BUG_REPORT_CATEGORIES)[number]["value"]

export const BUG_REPORT_CATEGORY_LABELS: Record<BugReportCategory, string> = {
  terminal: "Terminal / Sandbox",
  grading: "Grading / Verification",
  problem: "Problem Prompt / Editorial",
  exam: "Mock Exam",
  ui: "UI / Layout",
  other: "Other",
}

export interface GitHubBugReportContext {
  correlationId: string
  pageUrl: string
  category?: BugReportCategory | null
  title?: string | null
  description?: string | null
  expectedBehavior?: string | null
  problemSlug?: string | null
  terminalSessionId?: number | null
  lastSubmissionId?: number | null
  viewport?: { width: number; height: number } | string | null
  userAgent?: string | null
}

function redactSecrets(value: string): string {
  return value
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, "$1 [REDACTED]")
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
      "[REDACTED_JWT]",
    )
    .replace(
      /(https?:\/\/|wss?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
      "$1[REDACTED]@",
    )
    .replace(
      /([?&](?:token|ticket|secret|password|passwd|api_?key|access_token|refresh_token|key)=)([^&#\s]+)/gi,
      "$1[REDACTED]",
    )
}

function sanitizeLineValue(value: string, maxLength: number): string {
  const cleaned = redactSecrets(value)
    .replace(/[\r\n`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()

  if (cleaned.length > maxLength) {
    return `${cleaned.slice(0, Math.max(0, maxLength - 1))}…`
  }
  return cleaned
}

function sanitizeBlockValue(value: string, maxLength: number): string {
  const cleaned = redactSecrets(value).replace(/\r\n/g, "\n").trim()
  if (cleaned.length > maxLength) {
    return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
  }
  return cleaned
}

function formatViewport(
  viewport?: { width: number; height: number } | string | null,
): string | null {
  if (!viewport) return null
  if (typeof viewport === "string") {
    const clean = sanitizeLineValue(viewport, 32)
    return clean || null
  }
  const width = Math.round(viewport.width)
  const height = Math.round(viewport.height)
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null
  if (width <= 0 || height <= 0) return null
  return `${width}x${height}`
}

export function summarizeBrowser(userAgent?: string | null): string | null {
  if (!userAgent) return null
  const ua = userAgent.trim()
  if (!ua) return null

  let browser: string | null = null
  const edgeMatch = /\bEdgA?\/(\d+)/.exec(ua)
  const operaMatch = /\bOPR\/(\d+)/.exec(ua)
  const firefoxMatch = /\bFirefox\/(\d+)/.exec(ua)
  const chromeMatch = /\b(?:Chrome|CriOS)\/(\d+)/.exec(ua)
  const safariMatch = /\bVersion\/(\d+).*?\bSafari\//.exec(ua)

  if (edgeMatch?.[1]) {
    browser = `Edge ${edgeMatch[1]}`
  } else if (operaMatch?.[1]) {
    browser = `Opera ${operaMatch[1]}`
  } else if (firefoxMatch?.[1]) {
    browser = `Firefox ${firefoxMatch[1]}`
  } else if (chromeMatch?.[1]) {
    browser = `Chrome ${chromeMatch[1]}`
  } else if (safariMatch?.[1]) {
    browser = `Safari ${safariMatch[1]}`
  }

  let os: string | null = null
  if (/\b(?:iPhone|iPad|iPod)\b/i.test(ua)) {
    os = "iOS"
  } else if (/\bAndroid\b/i.test(ua)) {
    os = "Android"
  } else if (/\bMac OS X\b|\bMacintosh\b/i.test(ua)) {
    os = "macOS"
  } else if (/\bWindows\b/i.test(ua)) {
    os = "Windows"
  } else if (/\bCrOS\b/i.test(ua)) {
    os = "ChromeOS"
  } else if (/\bLinux\b/i.test(ua)) {
    os = "Linux"
  }

  if (browser && os) return `${browser} on ${os}`
  if (browser) return browser
  if (os) return os

  return sanitizeLineValue(ua, 80)
}

function buildIssueTitle(fields: {
  categoryLabel: string | null
  problemSlug: string | null
  summary: string | null
}): string {
  const prefix = fields.categoryLabel ? `[${fields.categoryLabel}] ` : ""
  let title: string
  if (fields.summary) {
    title = fields.problemSlug
      ? `${prefix}${fields.problemSlug}: ${fields.summary}`
      : `${prefix}${fields.summary}`
  } else if (fields.problemSlug) {
    title = `${prefix}Bug on ${fields.problemSlug}: `
  } else {
    title = `${prefix}Bug: `
  }

  if (title.length > 140) {
    return `${title.slice(0, 137)}...`
  }
  return title
}

function buildIssueBody(fields: {
  categoryLabel: string | null
  description: string | null
  expectedBehavior: string | null
  correlationId: string
  pageUrl: string
  problemSlug: string | null
  terminalSessionId: number | null
  lastSubmissionId: number | null
  viewport: string | null
  browser: string | null
}): string {
  const contextLines: string[] = []
  if (fields.categoryLabel) {
    contextLines.push(`- **Category:** ${fields.categoryLabel}`)
  }
  contextLines.push(
    `- **Correlation ID:** \`${fields.correlationId}\``,
    `- **Page:** \`${fields.pageUrl}\``,
  )

  if (fields.problemSlug) {
    contextLines.push(`- **Problem:** \`${fields.problemSlug}\``)
  }
  if (fields.terminalSessionId !== null) {
    contextLines.push(
      `- **Terminal Session ID:** \`#${fields.terminalSessionId}\``,
    )
  }
  if (fields.lastSubmissionId !== null) {
    contextLines.push(
      `- **Last Submission ID:** \`#${fields.lastSubmissionId}\``,
    )
  }
  if (fields.viewport) {
    contextLines.push(`- **Viewport:** \`${fields.viewport}\``)
  }
  if (fields.browser) {
    contextLines.push(`- **Browser:** \`${fields.browser}\``)
  }

  const sections: string[] = [
    "### What happened?",
    fields.description ||
      "<!-- Describe the bug clearly, including steps to reproduce -->",
    "",
  ]

  if (fields.expectedBehavior) {
    sections.push("### Expected behavior", fields.expectedBehavior, "")
  } else if (!fields.description) {
    sections.push(
      "### Expected behavior",
      "<!-- What did you expect to happen instead? -->",
      "",
    )
  }

  sections.push("### Diagnostic Context (auto-filled)", ...contextLines)

  return sections.join("\n")
}

function assembleUrl(title: string, body: string): string {
  const params = new URLSearchParams({
    labels: GITHUB_BUG_REPORT_LABELS,
    title,
    body,
  })
  return `${GITHUB_NEW_ISSUE_URL}?${params.toString()}`
}

/**
 * Builds a pre-filled GitHub New Issue URL with the user's bug report form
 * inputs and safe diagnostic context, guaranteed total length <=
 * `MAX_GITHUB_BUG_REPORT_URL_LENGTH`.
 */
export function buildGitHubBugReportUrl(ctx: GitHubBugReportContext): string {
  const correlationId = sanitizeLineValue(ctx.correlationId, 32) || "ES-UNKNOWN"
  const categoryLabel =
    ctx.category && ctx.category in BUG_REPORT_CATEGORY_LABELS
      ? BUG_REPORT_CATEGORY_LABELS[ctx.category]
      : null
  const summary = ctx.title ? sanitizeLineValue(ctx.title, 110) || null : null
  const problemSlug = ctx.problemSlug
    ? sanitizeLineValue(ctx.problemSlug, 128)
    : null
  const terminalSessionId =
    typeof ctx.terminalSessionId === "number" &&
    Number.isSafeInteger(ctx.terminalSessionId) &&
    ctx.terminalSessionId > 0
      ? ctx.terminalSessionId
      : null
  const lastSubmissionId =
    typeof ctx.lastSubmissionId === "number" &&
    Number.isSafeInteger(ctx.lastSubmissionId) &&
    ctx.lastSubmissionId > 0
      ? ctx.lastSubmissionId
      : null
  const viewport = formatViewport(ctx.viewport)
  const browser = summarizeBrowser(ctx.userAgent)

  let pageUrl = sanitizeLineValue(ctx.pageUrl || "/", 256) || "/"
  let description = ctx.description
    ? sanitizeBlockValue(ctx.description, 1500) || null
    : null
  let expectedBehavior = ctx.expectedBehavior
    ? sanitizeBlockValue(ctx.expectedBehavior, 800) || null
    : null

  const title = buildIssueTitle({ categoryLabel, problemSlug, summary })

  const makeBody = () =>
    buildIssueBody({
      categoryLabel,
      description,
      expectedBehavior,
      correlationId,
      pageUrl,
      problemSlug,
      terminalSessionId,
      lastSubmissionId,
      viewport,
      browser,
    })

  let url = assembleUrl(title, makeBody())
  if (url.length <= MAX_GITHUB_BUG_REPORT_URL_LENGTH) {
    return url
  }

  // First trim long free-form inputs so Diagnostic Context (Correlation ID) stays intact.
  if (expectedBehavior) {
    expectedBehavior = sanitizeBlockValue(expectedBehavior, 250) || null
  }
  if (description) {
    description = sanitizeBlockValue(description, 600) || null
  }
  pageUrl = sanitizeLineValue(pageUrl, 96) || "/"
  url = assembleUrl(title, makeBody())
  if (url.length <= MAX_GITHUB_BUG_REPORT_URL_LENGTH) {
    return url
  }

  // Further trim description if needed while keeping Diagnostic Context intact.
  if (description) {
    const baseDescription = description
    let low = 0
    let high = baseDescription.length
    let bestUrl: string | null = null
    while (low <= high) {
      const mid = Math.floor((low + high) / 2)
      description =
        mid > 0 ? `${baseDescription.slice(0, mid).trimEnd()}…` : null
      const candidate = assembleUrl(title, makeBody())
      if (candidate.length <= MAX_GITHUB_BUG_REPORT_URL_LENGTH) {
        bestUrl = candidate
        low = mid + 1
      } else {
        high = mid - 1
      }
    }
    description = baseDescription
    if (bestUrl) {
      return bestUrl
    }
  }

  // Final hard clamp on body to guarantee total URL length <= max.
  const body = buildIssueBody({
    categoryLabel,
    description: null,
    expectedBehavior: null,
    correlationId,
    pageUrl: sanitizeLineValue(pageUrl, 64) || "/",
    problemSlug: problemSlug ? sanitizeLineValue(problemSlug, 64) : null,
    terminalSessionId,
    lastSubmissionId,
    viewport,
    browser: browser ? sanitizeLineValue(browser, 48) : null,
  })
  url = assembleUrl(title, body)
  if (url.length <= MAX_GITHUB_BUG_REPORT_URL_LENGTH) {
    return url
  }

  let low = 0
  let high = body.length
  let best = assembleUrl(title, "")
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const candidate = assembleUrl(title, `${body.slice(0, mid)}…`)
    if (candidate.length <= MAX_GITHUB_BUG_REPORT_URL_LENGTH) {
      best = candidate
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return best
}
