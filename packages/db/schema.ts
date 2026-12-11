import { relations, sql } from "drizzle-orm"
import {
  AnyPgColumn,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTableCreator,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core"

export function lower(col: AnyPgColumn) {
  return sql`lower(${col})`
}

/**
 * This is an example of how to use the multi-project schema feature of Drizzle ORM. Use the same
 * database instance for multiple projects.
 *
 * @see https://orm.drizzle.team/docs/goodies#multi-project-schema
 */
export const createTable = pgTableCreator((name) => `easyshell_${name}`)

export const users = createTable(
  "user",
  {
    id: varchar("id", { length: 255 })
      .notNull()
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: varchar("name", { length: 255 }),
    username: varchar("username", { length: 255 }),
    email: varchar("email", { length: 255 }).notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    isAnonymous: boolean("is_anonymous").notNull().default(false),
    image: text("image"),
    // better-auth's createdAt (mapped in its user field config).
    joinedAt: timestamp("joined_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("idx_email").on(t.email),
    uniqueIndex("idx_email_lower").on(lower(t.email)),
    uniqueIndex("idx_username").on(t.username),
    uniqueIndex("idx_username_lower").on(lower(t.username)),
    index("user_is_anonymous_joined_at_idx").on(t.isAnonymous, t.joinedAt),
  ],
)

// better-auth session, account and verification tables.
export const sessions = createTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    token: text("token").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("session_token_idx").on(t.token),
    index("session_user_id_idx").on(t.userId),
  ],
)

export const accounts = createTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      mode: "date",
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      mode: "date",
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
)

export const verification = createTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
)

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}))

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}))

export const terminalSessions = createTable(
  "terminal_session",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id),
    problemId: integer("problem_id").notNull(),
    testcaseId: integer("testcase_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    deletedAt: timestamp("deleted_at", { mode: "date", withTimezone: true }),
  },
  (ts) => [index("terminal_session_user_id_idx").on(ts.userId)],
)

export const terminalSessionLogs = createTable(
  "terminal_session_log",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    sessionId: integer("session_id").notNull(),
    stdin: text("stdin").notNull(),
    stdout: text("stdout").notNull(),
    stderr: text("stderr").notNull(),
    startedAt: timestamp("started_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    finishedAt: timestamp("finished_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
  },
  (tsl) => [
    index("terminal_session_log_session_id_idx").on(tsl.sessionId),
    foreignKey({
      name: "terminal_session_log_session_id_fk",
      columns: [tsl.sessionId],
      foreignColumns: [terminalSessions.id],
    }),
  ],
)

export const submissions = createTable("submissions", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  userId: varchar("user_id", { length: 255 })
    .notNull()
    .references(() => users.id),
  problemId: integer("problem_id").notNull(),
  input: text("input").notNull(),
  submittedAt: timestamp("submitted_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow(),
})

export type LiveVerifyCheckRecord = {
  name: string
  passed: boolean
  message?: string
  weight?: number
}

export type LiveVerifyResultRecord = {
  passed: boolean
  score: number
  max_score: number
  checks: LiveVerifyCheckRecord[]
}

export const submissionTestcases = createTable(
  "submission_testcase",
  {
    submissionId: integer("submission_id").notNull(),
    testcaseId: integer("testcase_id").notNull(),
    stdout: text("stdout").notNull(),
    stderr: text("stderr").notNull(),
    exitCode: integer("exit_code").notNull(),
    startedAt: timestamp("started_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    finishedAt: timestamp("finished_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    fs: jsonb("fs").$type<Record<string, string>>(),
    passed: boolean("success").notNull(),
    verificationResult: jsonb(
      "verification_result",
    ).$type<LiveVerifyResultRecord | null>(),
  },
  (submission) => [
    foreignKey({
      name: "submission_testcase_submission_id_fk",
      columns: [submission.submissionId],
      foreignColumns: [submissions.id],
    }),
    primaryKey({
      columns: [submission.submissionId, submission.testcaseId],
    }),
  ],
)
export const queueItemStatus = pgEnum("queue_item_status", [
  "pending",
  "running",
  "finished",
  "failed",
  "cancelled",
])

export const submissionTestcaseQueue = createTable(
  "submission_testcase_queue",
  {
    submissionId: integer("submission_id").notNull(),
    testcaseId: integer("testcase_id").notNull(),
    status: queueItemStatus("status").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    claimedAt: timestamp("claimed_at", { mode: "date", withTimezone: true }),
    claimedBy: varchar("claimed_by", { length: 64 }),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (item) => [
    foreignKey({
      name: "submission_testcase_queue_fk",
      columns: [item.submissionId],
      foreignColumns: [submissions.id],
    }),
    primaryKey({ columns: [item.submissionId, item.testcaseId] }),
  ],
)

export const bookmarks = createTable(
  "bookmark",
  {
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id),
    problemId: integer("problem_id").notNull(),
  },
  (bookmark) => [
    index("bookmark_user_id_idx").on(bookmark.userId),
    primaryKey({
      columns: [bookmark.userId, bookmark.problemId],
    }),
  ],
)

export const userHintReveals = createTable(
  "user_hint_reveal",
  {
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    problemId: integer("problem_id").notNull(),
    hintIndex: integer("hint_index").notNull(),
    revealedAt: timestamp("revealed_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.problemId, t.hintIndex] }),
    index("user_hint_reveal_user_problem_idx").on(t.userId, t.problemId),
  ],
)

export const userDailyActivity = createTable(
  "user_daily_activity",
  {
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activityDate: varchar("activity_date", { length: 10 }).notNull(),
    solvesCount: integer("solves_count").notNull().default(0),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.activityDate] }),
    index("user_daily_activity_user_date_idx").on(t.userId, t.activityDate),
  ],
)

export const images = createTable("images", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  base64: text("base64").notNull(),
  uploadedBy: varchar("uploaded_by", { length: 255 })
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .notNull()
    .defaultNow(),
})

export const runnerStatus = pgEnum("runner_status", [
  "active",
  "draining",
  "stale",
  "deregistered",
])

export const executionMode = pgEnum("execution_mode", ["session", "submission"])

export const jobStatus = pgEnum("job_status", [
  "dispatched",
  "accepted",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "lost",
])

export const runners = createTable(
  "runner",
  {
    id: varchar("id", { length: 64 }).notNull().primaryKey(),
    name: varchar("name", { length: 255 }).notNull(),
    publicUrl: varchar("public_url", { length: 2048 }).notNull(),
    secretHash: varchar("secret_hash", { length: 128 }).notNull(),
    secretCiphertext: text("secret_ciphertext").notNull(),
    secretNonce: varchar("secret_nonce", { length: 64 }).notNull(),
    status: runnerStatus("status").notNull().default("active"),
    region: varchar("region", { length: 64 }),
    labels: jsonb("labels")
      .notNull()
      .default(sql`'{}'::jsonb`),
    version: varchar("version", { length: 64 }),
    registeredAt: timestamp("registered_at", {
      mode: "date",
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", {
      mode: "date",
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    deregisteredAt: timestamp("deregistered_at", {
      mode: "date",
      withTimezone: true,
    }),
    revokedAt: timestamp("revoked_at", {
      mode: "date",
      withTimezone: true,
    }),
  },
  (t) => [index("idx_runner_status_last_seen").on(t.status, t.lastSeenAt)],
)

export const runnerCapabilities = createTable(
  "runner_capability",
  {
    runnerId: varchar("runner_id", { length: 64 }).notNull(),
    mode: executionMode("mode").notNull(),
    concurrency: integer("concurrency").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.runnerId, t.mode] }),
    foreignKey({
      name: "runner_capability_runner_id_fk",
      columns: [t.runnerId],
      foreignColumns: [runners.id],
    }),
  ],
)

export const runnerHeartbeats = createTable(
  "runner_heartbeat",
  {
    runnerId: varchar("runner_id", { length: 64 }).notNull().primaryKey(),
    reportedAt: timestamp("reported_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    sessionConcurrencyUsed: integer("session_concurrency_used").notNull(),
    sessionConcurrencyMax: integer("session_concurrency_max").notNull(),
    submissionConcurrencyUsed: integer("submission_concurrency_used").notNull(),
    submissionConcurrencyMax: integer("submission_concurrency_max").notNull(),
  },
  (t) => [
    foreignKey({
      name: "runner_heartbeat_runner_id_fk",
      columns: [t.runnerId],
      foreignColumns: [runners.id],
    }),
  ],
)

export const executionJobs = createTable(
  "execution_job",
  {
    id: varchar("id", { length: 64 }).notNull().primaryKey(),
    containerName: varchar("container_name", { length: 64 }).notNull().unique(),
    runnerId: varchar("runner_id", { length: 64 }).notNull(),
    mode: executionMode("mode").notNull(),
    image: varchar("image", { length: 512 }).notNull(),
    submissionId: integer("submission_id"),
    testcaseId: integer("testcase_id"),
    terminalSessionId: integer("terminal_session_id"),
    status: jobStatus("status").notNull().default("dispatched"),
    attempt: integer("attempt").notNull().default(1),
    dispatchedAt: timestamp("dispatched_at", {
      mode: "date",
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    acceptedAt: timestamp("accepted_at", {
      mode: "date",
      withTimezone: true,
    }),
    lastPushAt: timestamp("last_push_at", {
      mode: "date",
      withTimezone: true,
    }),
    lastPollAt: timestamp("last_poll_at", {
      mode: "date",
      withTimezone: true,
    }),
    result: jsonb("result"),
    errorMessage: text("error_message"),
    finishedAt: timestamp("finished_at", {
      mode: "date",
      withTimezone: true,
    }),
  },
  (t) => [
    index("idx_execution_job_runner_status").on(t.runnerId, t.status),
    index("idx_execution_job_status_dispatched").on(t.status, t.dispatchedAt),
    foreignKey({
      name: "execution_job_runner_id_fk",
      columns: [t.runnerId],
      foreignColumns: [runners.id],
    }),
  ],
)

export const terminalSessionRunners = createTable(
  "terminal_session_runner",
  {
    terminalSessionId: integer("terminal_session_id").notNull().primaryKey(),
    runnerId: varchar("runner_id", { length: 64 }).notNull(),
    containerName: varchar("container_name", { length: 64 }).notNull().unique(),
    executionJobId: varchar("execution_job_id", { length: 64 })
      .notNull()
      .unique(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "terminal_session_runner_session_id_fk",
      columns: [t.terminalSessionId],
      foreignColumns: [terminalSessions.id],
    }),
    foreignKey({
      name: "terminal_session_runner_runner_id_fk",
      columns: [t.runnerId],
      foreignColumns: [runners.id],
    }),
    foreignKey({
      name: "terminal_session_runner_job_id_fk",
      columns: [t.executionJobId],
      foreignColumns: [executionJobs.id],
    }),
  ],
)

export type ExamDomainScoreRecord = {
  domainSlug: string
  domainTitle: string
  earnedPoints: number
  maxPoints: number
  percentage: number
  questionsPassed: number
  questionsTotal: number
}

export const examAttemptStatus = pgEnum("exam_attempt_status", [
  "in_progress",
  "completed",
  "expired",
])

export const examAttempts = createTable(
  "exam_attempt",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    examSlug: varchar("exam_slug", { length: 100 }).notNull(),
    trackSlug: varchar("track_slug", { length: 100 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    passingScore: integer("passing_score").notNull().default(67),
    startedAt: timestamp("started_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    submittedAt: timestamp("submitted_at", {
      mode: "date",
      withTimezone: true,
    }),
    status: examAttemptStatus("status").notNull().default("in_progress"),
    totalScore: integer("total_score").notNull().default(0),
    maxScore: integer("max_score").notNull().default(100),
    domainScores: jsonb("domain_scores").$type<
      ExamDomainScoreRecord[] | null
    >(),
  },
  (t) => [
    index("exam_attempt_user_id_started_at_idx").on(t.userId, t.startedAt),
    index("exam_attempt_user_id_status_idx").on(t.userId, t.status),
  ],
)

export const examAttemptQuestions = createTable(
  "exam_attempt_question",
  {
    id: serial("id").primaryKey(),
    attemptId: integer("attempt_id")
      .notNull()
      .references(() => examAttempts.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    problemId: integer("problem_id").notNull(),
    problemSlug: varchar("problem_slug", { length: 255 }).notNull(),
    domainSlug: varchar("domain_slug", { length: 100 }).notNull(),
    domainTitle: varchar("domain_title", { length: 255 }).notNull(),
    weight: integer("weight").notNull(),
    flagged: boolean("flagged").notNull().default(false),
    submissionId: integer("submission_id").references(() => submissions.id, {
      onDelete: "set null",
    }),
    earnedPoints: integer("earned_points").notNull().default(0),
    maxPoints: integer("max_points").notNull(),
    passed: boolean("passed").notNull().default(false),
  },
  (t) => [
    uniqueIndex("exam_attempt_question_attempt_position_idx").on(
      t.attemptId,
      t.position,
    ),
    index("exam_attempt_question_attempt_id_idx").on(t.attemptId),
  ],
)

export type BugReportMetadataRecord = {
  userAgent?: string
  viewport?: { width: number; height: number }
  terminalStatus?: string
  lastEvaluation?: {
    passed: boolean
    score: number
    maxScore: number
    submissionId?: number
  }
  [key: string]: unknown
}

export type BugReportBreadcrumbCategory =
  "console" | "error" | "navigation" | "terminal" | "evaluation" | "network"

export type BugReportBreadcrumbRecord = {
  timestamp: string
  category: BugReportBreadcrumbCategory
  message: string
  data?: Record<string, string | number | boolean | null>
}

export type TelemetryPropertiesRecord = Record<
  string,
  string | number | boolean | null
>

export const bugReportCategory = pgEnum("bug_report_category", [
  "terminal",
  "grading",
  "problem",
  "exam",
  "ui",
  "other",
])

export const bugReportStatus = pgEnum("bug_report_status", [
  "open",
  "triaged",
  "resolved",
])

export const bugReports = createTable(
  "bug_report",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 255 }).references(() => users.id, {
      onDelete: "set null",
    }),
    category: bugReportCategory("category").notNull(),
    description: text("description").notNull(),
    pageUrl: varchar("page_url", { length: 512 }).notNull(),
    problemSlug: varchar("problem_slug", { length: 255 }),
    terminalSessionId: integer("terminal_session_id"),
    status: bugReportStatus("status").notNull().default("open"),
    metadata: jsonb("metadata").$type<BugReportMetadataRecord | null>(),
    breadcrumbs: jsonb("breadcrumbs").$type<
      BugReportBreadcrumbRecord[] | null
    >(),
    replayEvents: text("replay_events"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("bug_report_status_created_at_idx").on(t.status, t.createdAt)],
)

export const telemetryEvents = createTable(
  "telemetry_event",
  {
    id: serial("id").primaryKey(),
    userId: varchar("user_id", { length: 255 }).references(() => users.id, {
      onDelete: "set null",
    }),
    eventName: varchar("event_name", { length: 100 }).notNull(),
    route: varchar("route", { length: 255 }).notNull(),
    problemSlug: varchar("problem_slug", { length: 255 }),
    properties: jsonb("properties").$type<TelemetryPropertiesRecord | null>(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("telemetry_event_name_created_at_idx").on(t.eventName, t.createdAt),
    index("telemetry_event_problem_name_idx").on(t.problemSlug, t.eventName),
    index("telemetry_event_created_at_idx").on(t.createdAt),
  ],
)
