// ==========================================
// services/sanitize-pg.ts — PostgreSQL text sanitization
//
// PostgreSQL strictly rejects U+0000 (NUL) in both UTF-8 `text` columns
// (ERROR 22021: invalid byte sequence for encoding "UTF8": 0x00) and `jsonb`
// columns (ERROR 22P05: unsupported Unicode escape sequence).
//
// Untrusted container output (`stdout`, `stderr`, `/home` snapshots containing
// binary files such as `.tar.gz`/`.zip`/ELF, verifier check messages, or error
// strings) can legitimately contain NUL bytes. Strip `\u0000` recursively
// before every Postgres write while preserving all object keys (e.g.
// `fs["present.tar.gz"]`) and prototype safety (`__proto__` keys).
//
// `jsonb` also rejects half of a surrogate pair (U+D800 to U+DFFF on its own,
// 22P02), so those become U+FFFD.
// ==========================================

const UNPAIRED_SURROGATE = /\p{Surrogate}/gu

/**
 * Strips all U+0000 (NUL) code units from a string and replaces unpaired
 * surrogates with U+FFFD, so PostgreSQL `text` and `jsonb` columns accept it.
 */
export function sanitizeTextForPostgres(value: string): string {
  const text = value.includes("\u0000") ? value.replaceAll("\u0000", "") : value
  return text.replace(UNPAIRED_SURROGATE, "\uFFFD")
}

/**
 * Recursively sanitizes every string value and object key inside a
 * JSON-serializable payload before writing it to PostgreSQL `jsonb`.
 *
 * Uses `Object.defineProperty` so keys such as `"__proto__"` (or keys that
 * become `"__proto__"` after NUL removal) remain safe own enumerable data
 * properties without mutating `Object.prototype`.
 */
export function sanitizeJsonForPostgres<T>(value: T): T {
  if (typeof value === "string") {
    return sanitizeTextForPostgres(value) as T
  }
  if (value === null || typeof value !== "object" || value instanceof Date) {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonForPostgres(item)) as T
  }

  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    Object.defineProperty(out, sanitizeTextForPostgres(key), {
      value: sanitizeJsonForPostgres(entry),
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return out as T
}
