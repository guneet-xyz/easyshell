import { unstable_isUnrecognizedActionError } from "next/navigation"

import { authClient } from "@/lib/auth-client"

/** Why the page stopped waiting for a submission's result. */
export type ResultProblem = "updated" | "signed-out" | "error"

const RELOADED_KEY_PREFIX = "easyshell:result-reloaded:"
const FIELDS_WITHOUT_TEXT = ["checkbox", "radio", "hidden"]

function hasTypedText(): boolean {
  // A closed dialog keeps its draft but has no fields on the page.
  if (document.querySelector("[data-unsent-draft]")) return true
  const fields = document.querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement
  >("input, textarea")
  return Array.from(fields).some(
    (field) => field.value !== "" && !FIELDS_WITHOUT_TEXT.includes(field.type),
  )
}

/**
 * Reloads at most once per submission, in case the next page is out of date
 * too. Some browsers ignore writes to storage, so check that it was saved.
 */
function reloadOnce(submissionId: number): boolean {
  if (hasTypedText()) return false
  try {
    const key = `${RELOADED_KEY_PREFIX}${submissionId}`
    if (window.sessionStorage.getItem(key)) return false
    window.sessionStorage.setItem(key, "1")
    if (window.sessionStorage.getItem(key) !== "1") return false
  } catch {
    return false
  }
  window.location.reload()
  return true
}

/** Returns what to tell the learner, or null when the page is reloading. */
export async function recoverResult(
  error: unknown,
  submissionId: number,
): Promise<ResultProblem | null> {
  if (unstable_isUnrecognizedActionError(error)) {
    return reloadOnce(submissionId) ? null : "updated"
  }
  const session = await authClient.getSession().catch(() => null)
  return session && !session.error && !session.data ? "signed-out" : "error"
}
