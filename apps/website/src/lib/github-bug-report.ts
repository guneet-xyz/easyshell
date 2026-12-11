export const GITHUB_NEW_ISSUE_URL =
  "https://github.com/guneet-xyz/easyshell/issues/new"
export const GITHUB_BUG_REPORT_LABELS = "bug,user-report"
export const MAX_GITHUB_BUG_REPORT_URL_LENGTH = 3500

export interface GitHubBugReportContext {
  correlationId: string
  pageUrl: string
  problemSlug?: string | null
  terminalSessionId?: number | null
  lastSubmissionId?: number | null
  viewport?: { width: number; height: number } | string | null
  userAgent?: string | null
}

function sanitizeLineValue(value: string, maxLength: number): string {
  const cleaned = value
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
    .replace(/[\r\n`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()

  if (cleaned.length > maxLength) {
    return `${cleaned.slice(0, Math.max(0, maxLength - 1))}…`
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

function buildIssueBody(fields: {
  correlationId: string
  pageUrl: string
  problemSlug: string | null
  terminalSessionId: number | null
  lastSubmissionId: number | null
  viewport: string | null
  browser: string | null
}): string {
  const contextLines: string[] = [
    `- **Correlation ID:** \`${fields.correlationId}\``,
    `- **Page:** \`${fields.pageUrl}\``,
  ]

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

  return [
    "### What happened?",
    "<!-- Describe the bug clearly, including steps to reproduce -->",
    "",
    "### Expected behavior",
    "<!-- What did you expect to happen instead? -->",
    "",
    "### Diagnostic Context (auto-filled)",
    ...contextLines,
  ].join("\n")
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
 * Builds a pre-filled GitHub New Issue URL with safe diagnostic context and
 * guaranteed total length <= `MAX_GITHUB_BUG_REPORT_URL_LENGTH`.
 */
export function buildGitHubBugReportUrl(ctx: GitHubBugReportContext): string {
  const correlationId = sanitizeLineValue(ctx.correlationId, 32) || "ES-UNKNOWN"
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
  let title = problemSlug ? `Bug on ${problemSlug}: ` : "Bug: "
  if (title.length > 140) {
    title = `${title.slice(0, 137)}...: `
  }

  let body = buildIssueBody({
    correlationId,
    pageUrl,
    problemSlug,
    terminalSessionId,
    lastSubmissionId,
    viewport,
    browser,
  })

  let url = assembleUrl(title, body)
  if (url.length <= MAX_GITHUB_BUG_REPORT_URL_LENGTH) {
    return url
  }

  // Clamp pageUrl and body progressively if encoded URL exceeds limit.
  pageUrl = sanitizeLineValue(pageUrl, 96) || "/"
  body = buildIssueBody({
    correlationId,
    pageUrl,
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

  // Final hard clamp on body to guarantee total URL length <= max.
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
