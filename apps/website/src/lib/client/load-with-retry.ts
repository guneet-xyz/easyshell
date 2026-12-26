import { unstable_isUnrecognizedActionError } from "next/navigation"

import { sleep } from "@/lib/utils"

const FIRST_RETRY_MS = 1_000
const MAX_RETRY_MS = 10_000
const MAX_SERVER_ERRORS = 5
/** One a second, so about 15 seconds. */
const MAX_OUTDATED_ANSWERS = 15

/** Next.js adds a digest to errors thrown by the server action itself. */
function isServerError(error: unknown) {
  return error instanceof Error && "digest" in error
}

/**
 * Calls `load` until it succeeds, so a dropped connection doesn't stop a page
 * that is waiting for a result. Waits longer after each failure. Rethrows once
 * cancelled, or when more requests won't help: the server keeps answering with
 * an error, or the website was updated and no longer knows this page's action.
 *
 * During an update the old and new websites both answer for a few seconds, and
 * a page loaded then can get scripts from the wrong one and break. So this only
 * gives up on an update after an unbroken run of rejections, which means the
 * old website has gone. Until then the old website may still have the result.
 */
export async function loadWithRetry<T>(
  load: () => Promise<T>,
  isCancelled: () => boolean,
  onOutdated?: () => void,
): Promise<T> {
  let delay = FIRST_RETRY_MS
  let serverErrors = 0
  let outdatedAnswers = 0
  for (;;) {
    try {
      return await load()
    } catch (error) {
      if (unstable_isUnrecognizedActionError(error)) {
        onOutdated?.()
        outdatedAnswers++
        if (isCancelled() || outdatedAnswers > MAX_OUTDATED_ANSWERS) throw error
        await sleep(FIRST_RETRY_MS)
        if (isCancelled()) throw error
        continue
      }
      if (isServerError(error)) {
        serverErrors++
        outdatedAnswers = 0
      }
      if (isCancelled() || serverErrors >= MAX_SERVER_ERRORS) throw error
      await sleep(delay)
      if (isCancelled()) throw error
      delay = Math.min(delay * 2, MAX_RETRY_MS)
    }
  }
}
