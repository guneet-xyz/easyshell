import { DrizzleQueryError } from "drizzle-orm"

/** The PostgreSQL or connection error code behind a failed query, if it is one. */
export function databaseErrorCode(err: unknown): string | undefined {
  let isQuery = false
  let current = err
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if (current instanceof DrizzleQueryError) isQuery = true
    if (isQuery || current.name === "PostgresError") {
      const { code } = current as { code?: unknown }
      if (typeof code === "string") return code
    }
    current = current.cause
  }
  return isQuery ? "unknown" : undefined
}

/**
 * The error's message, or only its code if a query failed. Drizzle's message
 * lists the query's values, and PostgreSQL's can quote one, so either can
 * contain a learner's script or output. This text ends up in logs, in answers to
 * runners and the website, and in errors shown to learners.
 */
export function errorText(err: unknown): string {
  const code = databaseErrorCode(err)
  if (code !== undefined) return `database error ${code}`
  return err instanceof Error ? err.message : String(err)
}

/**
 * Whether PostgreSQL refuses the values themselves, so that saving them again
 * can't work: invalid data (class 22), a broken constraint (23) or a value over
 * a size limit (54).
 */
export function isUnstorableData(err: unknown): boolean {
  return /^(22|23|54)/.test(databaseErrorCode(err) ?? "")
}
