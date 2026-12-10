const UTC_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000
// Fixed epoch: 2026-01-01 UTC
const EPOCH_DAY = Math.floor(Date.UTC(2026, 0, 1) / MS_PER_DAY)
const DAILY_SHUFFLE_SEED = 0x5e11da11

export interface StreakSummary {
  currentStreak: number
  longestStreak: number
  solvedToday: boolean
  totalActiveDays: number
  lastActiveDate: string | null
}

/**
 * Formats a Date as a UTC `YYYY-MM-DD` string.
 */
export function getUtcDateString(date: Date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

/**
 * Parses a strict `YYYY-MM-DD` UTC date string into an integer day number
 * (days since 1970-01-01 UTC). Returns `null` for invalid calendar dates.
 */
export function parseUtcDayNumber(dateStr: string): number | null {
  const match = UTC_DATE_RE.exec(dateStr)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utcMs = Date.UTC(year, month - 1, day)
  const check = new Date(utcMs)

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }

  return Math.floor(utcMs / MS_PER_DAY)
}

/**
 * Shifts a `YYYY-MM-DD` UTC date string by `deltaDays` days.
 */
export function shiftUtcDate(dateStr: string, deltaDays: number): string {
  const dayNumber = parseUtcDayNumber(dateStr)
  if (dayNumber === null) {
    throw new Error(`Invalid UTC date string: ${dateStr}`)
  }
  return getUtcDateString(new Date((dayNumber + deltaDays) * MS_PER_DAY))
}

/**
 * Deterministic PRNG (Mulberry32) used to produce a stable full-cycle
 * permutation of all problems so Daily Challenges never repeat within a full
 * catalog cycle.
 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

function buildDeterministicPermutation(length: number, seed: number): number[] {
  const indices = Array.from({ length }, (_, idx) => idx)
  const nextRand = mulberry32(seed)
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1))
    const tmp = indices[i]!
    indices[i] = indices[j]!
    indices[j] = tmp
  }
  return indices
}

/**
 * Deterministically selects a Daily Challenge problem for a given UTC
 * `YYYY-MM-DD` date.
 *
 * The catalog is canonically sorted by `(id, slug)` and traversed via a fixed
 * seeded Fisher-Yates permutation, so:
 * - Every `N` consecutive days visits every single problem exactly once with
 *   zero repeats (including across cycle boundaries).
 * - Selection is independent of input array ordering.
 */
export function selectDailyChallenge<T extends { id: number; slug: string }>(
  problems: ReadonlyArray<T>,
  dateStr: string,
): T {
  if (problems.length === 0) {
    throw new Error(
      "Cannot select a daily challenge from an empty problem list",
    )
  }

  const dayNumber = parseUtcDayNumber(dateStr)
  if (dayNumber === null) {
    throw new Error(`Invalid UTC date string: ${dateStr}`)
  }

  const canonical = [...problems].sort(
    (a, b) => a.id - b.id || a.slug.localeCompare(b.slug),
  )
  const count = canonical.length
  const permutation = buildDeterministicPermutation(count, DAILY_SHUFFLE_SEED)
  const dayOffset = dayNumber - EPOCH_DAY
  const slot = ((dayOffset % count) + count) % count
  return canonical[permutation[slot]!]!
}

/**
 * Computes current and longest solve streaks from a collection of UTC
 * `YYYY-MM-DD` activity dates.
 *
 * A streak stays active if the user solved at least one problem today OR
 * yesterday (so a streak is not prematurely reset before the user has solved
 * today's problem).
 */
export function calculateStreak(
  activityDates: ReadonlyArray<string>,
  todayStr: string = getUtcDateString(),
): StreakSummary {
  const todayDay = parseUtcDayNumber(todayStr)
  if (todayDay === null) {
    throw new Error(`Invalid UTC date string: ${todayStr}`)
  }

  const uniqueDayNumbers = new Set<number>()
  for (const raw of activityDates) {
    const parsed = parseUtcDayNumber(raw)
    if (parsed !== null && parsed <= todayDay) {
      uniqueDayNumbers.add(parsed)
    }
  }

  if (uniqueDayNumbers.size === 0) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      solvedToday: false,
      totalActiveDays: 0,
      lastActiveDate: null,
    }
  }

  const sortedDays = Array.from(uniqueDayNumbers).sort((a, b) => a - b)

  let longestStreak = 1
  let run = 1
  for (let i = 1; i < sortedDays.length; i++) {
    if (sortedDays[i]! === sortedDays[i - 1]! + 1) {
      run++
      if (run > longestStreak) longestStreak = run
    } else {
      run = 1
    }
  }

  const solvedToday = uniqueDayNumbers.has(todayDay)
  const anchor = solvedToday
    ? todayDay
    : uniqueDayNumbers.has(todayDay - 1)
      ? todayDay - 1
      : null

  let currentStreak = 0
  if (anchor !== null) {
    let cursor = anchor
    while (uniqueDayNumbers.has(cursor)) {
      currentStreak++
      cursor--
    }
  }

  const lastDay = sortedDays[sortedDays.length - 1]!

  return {
    currentStreak,
    longestStreak,
    solvedToday,
    totalActiveDays: sortedDays.length,
    lastActiveDate: getUtcDateString(new Date(lastDay * MS_PER_DAY)),
  }
}

export function formatElapsedTime(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  if (safe < 60) return `${safe}s`
  const mins = Math.floor(safe / 60)
  const remSecs = safe % 60
  if (mins < 60) {
    return remSecs > 0 ? `${mins}m ${remSecs}s` : `${mins}m`
  }
  const hours = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`
}

export function formatDailyShareText({
  date,
  problemId,
  problemTitle,
  solved,
  streak,
  hintsUsed,
  elapsedSeconds,
}: {
  date: string
  problemId: number
  problemTitle: string
  solved: boolean
  streak: number
  hintsUsed: number
  elapsedSeconds?: number | null
}): string {
  const statusLabel = solved ? "Solved" : "In progress"
  const streakLabel = streak === 1 ? "Streak: 1 day" : `Streak: ${streak} days`
  const hintsLabel =
    hintsUsed === 0
      ? "No hints"
      : hintsUsed === 1
        ? "1 hint"
        : `${hintsUsed} hints`

  const parts = [statusLabel]
  if (
    solved &&
    elapsedSeconds !== undefined &&
    elapsedSeconds !== null &&
    Number.isFinite(elapsedSeconds) &&
    elapsedSeconds >= 0
  ) {
    parts.push(formatElapsedTime(elapsedSeconds))
  }
  parts.push(streakLabel, hintsLabel)

  return [
    `easyshell Daily #${date} — #${problemId} ${problemTitle}`,
    parts.join(" · "),
    "https://easyshell.sh/daily",
  ].join("\n")
}
