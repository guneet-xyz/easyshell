import { z } from "zod"

export const BUG_REPORT_CATEGORIES = [
  "terminal",
  "grading",
  "problem",
  "exam",
  "ui",
  "other",
] as const

export type BugReportCategory = (typeof BUG_REPORT_CATEGORIES)[number]

export const BUG_REPORT_CATEGORY_LABELS: Record<BugReportCategory, string> = {
  terminal: "Terminal",
  grading: "Grading / Verification",
  problem: "Problem Prompt",
  exam: "Mock Exam",
  ui: "UI / Layout",
  other: "Other",
}

export const BUG_REPORT_STATUSES = ["open", "triaged", "resolved"] as const

export type BugReportStatus = (typeof BUG_REPORT_STATUSES)[number]

export const BUG_REPORT_STATUS_LABELS: Record<BugReportStatus, string> = {
  open: "Open",
  triaged: "Triaged",
  resolved: "Resolved",
}

export const BREADCRUMB_CATEGORIES = [
  "console",
  "error",
  "navigation",
  "terminal",
  "evaluation",
  "network",
] as const

export type BreadcrumbCategory = (typeof BREADCRUMB_CATEGORIES)[number]

export const MIN_BUG_DESCRIPTION_LENGTH = 10
export const MAX_BUG_DESCRIPTION_LENGTH = 4000
export const MAX_BUG_PAGE_URL_LENGTH = 512
export const MAX_BUG_PROBLEM_SLUG_LENGTH = 255
export const MAX_BUG_BREADCRUMBS = 50
export const MAX_BUG_BREADCRUMB_MESSAGE_LENGTH = 500
export const MAX_BUG_REPLAY_BYTES = 512 * 1024 // 512 KiB
export const MAX_BUG_METADATA_BYTES = 16 * 1024 // 16 KiB
export const MAX_BUG_REPORT_BODY_BYTES = 640 * 1024 // 640 KiB hard cap

const textEncoder = new TextEncoder()

export function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

export const bugReportCategorySchema = z.enum(BUG_REPORT_CATEGORIES)
export const bugReportStatusSchema = z.enum(BUG_REPORT_STATUSES)
export const breadcrumbCategorySchema = z.enum(BREADCRUMB_CATEGORIES)

const breadcrumbDataValueSchema = z.union([
  z.string().max(256),
  z.number().finite(),
  z.boolean(),
  z.null(),
])

export const diagnosticBreadcrumbSchema = z.object({
  timestamp: z.string().min(1).max(64),
  category: breadcrumbCategorySchema,
  message: z.string().min(1).max(MAX_BUG_BREADCRUMB_MESSAGE_LENGTH),
  data: z
    .record(z.string().max(64), breadcrumbDataValueSchema)
    .refine((obj) => Object.keys(obj).length <= 16, {
      message: "Breadcrumb data may have at most 16 keys",
    })
    .optional(),
})

export type DiagnosticBreadcrumb = z.infer<typeof diagnosticBreadcrumbSchema>

export const createBugReportSchema = z.object({
  category: bugReportCategorySchema,
  description: z
    .string()
    .trim()
    .min(
      MIN_BUG_DESCRIPTION_LENGTH,
      `Please provide at least ${MIN_BUG_DESCRIPTION_LENGTH} characters describing the issue.`,
    )
    .max(
      MAX_BUG_DESCRIPTION_LENGTH,
      `Description must be at most ${MAX_BUG_DESCRIPTION_LENGTH} characters.`,
    ),
  pageUrl: z
    .string()
    .trim()
    .min(1, "Page URL is required.")
    .max(MAX_BUG_PAGE_URL_LENGTH),
  problemSlug: z
    .string()
    .trim()
    .max(MAX_BUG_PROBLEM_SLUG_LENGTH)
    .nullish()
    .transform((val) => (val && val.length > 0 ? val : null)),
  terminalSessionId: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((val) => val ?? null),
  metadata: z
    .record(z.string().max(64), z.unknown())
    .refine(
      (obj) => {
        try {
          return utf8ByteLength(JSON.stringify(obj)) <= MAX_BUG_METADATA_BYTES
        } catch {
          return false
        }
      },
      { message: "Diagnostic metadata exceeds size limit." },
    )
    .optional(),
  breadcrumbs: z
    .array(diagnosticBreadcrumbSchema)
    .max(
      MAX_BUG_BREADCRUMBS,
      `At most ${MAX_BUG_BREADCRUMBS} breadcrumbs are allowed.`,
    )
    .optional(),
  replayEvents: z
    .string()
    .nullish()
    .transform((val) => (val && val.length > 0 ? val : null))
    .refine(
      (val) => val === null || utf8ByteLength(val) <= MAX_BUG_REPLAY_BYTES,
      {
        message: `Replay payload exceeds the ${Math.round(MAX_BUG_REPLAY_BYTES / 1024)} KiB limit.`,
      },
    )
    .refine(
      (val) => {
        if (val === null) return true
        try {
          const parsed: unknown = JSON.parse(val)
          return Array.isArray(parsed)
        } catch {
          return false
        }
      },
      { message: "Replay payload must be a valid JSON array of events." },
    ),
})

export type CreateBugReportInput = z.infer<typeof createBugReportSchema>

export const updateBugReportStatusSchema = z.object({
  id: z.number().int().positive(),
  status: bugReportStatusSchema,
})
