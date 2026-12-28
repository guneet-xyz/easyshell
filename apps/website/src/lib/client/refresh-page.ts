import { loadWithRetry } from "@/lib/client/load-with-retry"
import { refreshPageData } from "@/lib/server/actions/refresh-page"

const MAX_REFRESH_MS = 15_000

/** Refreshes the page once. Fails if there is no answer in time. */
export async function loadPageData(): Promise<void> {
  let timer: number | undefined
  const timeLimit = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      // Next.js sends one request at a time, so nothing else could load. Setting
      // the address, even to the same one, makes it stop waiting.
      window.history.replaceState(null, "", window.location.href)
      reject(new Error("The page took too long to refresh."))
    }, MAX_REFRESH_MS)
  })
  try {
    await Promise.race([refreshPageData(), timeLimit])
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * Use this instead of `router.refresh()`, which loads the whole page again if an
 * updated website answers. That loses what the learner typed, and the page can
 * break while the old and new websites are both running.
 *
 * An updated website only rejects this request, so it asks until the old one
 * answers. Returns false if the page couldn't be refreshed.
 */
export async function refreshPage(
  isCancelled: () => boolean = () => false,
): Promise<boolean> {
  try {
    await loadWithRetry(loadPageData, isCancelled)
    return true
  } catch {
    return false
  }
}
