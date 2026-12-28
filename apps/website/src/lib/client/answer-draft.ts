import { useEffect, useLayoutEffect, useState } from "react"

import { authClient } from "@/lib/auth-client"
import { refreshPage } from "@/lib/client/refresh-page"

const KEY_PREFIX = "easyshell:answer-draft:"

function readDraft(key: string): string {
  try {
    return window.sessionStorage.getItem(KEY_PREFIX + key) ?? ""
  } catch {
    return ""
  }
}

/** Returns false if the text would be lost when the page reloads. */
function saveDraft(key: string, text: string): boolean {
  try {
    const storage = window.sessionStorage
    if (text) storage.setItem(KEY_PREFIX + key, text)
    else storage.removeItem(KEY_PREFIX + key)
    return readDraft(key) === text
  } catch {
    return text === ""
  }
}

/** Whether `text` would be shown to this user after a reload. */
export function isAnswerDraftSaved(
  key: string,
  text: string,
  userId: string | undefined,
): boolean {
  return key.startsWith(`${userId}:`) && readDraft(key) === text
}

/** Stops a submitted answer from coming back when the page reloads. */
export function forgetAnswerDraft(key: string | undefined): void {
  if (key) saveDraft(key, "")
}

/**
 * State for an answer box that survives a reload. The text is kept per tab, for
 * the signed-in user or guest only. If the browser can't save it, it asks the
 * learner before leaving the page. `key` is undefined while it isn't saved.
 *
 * If the user changes while the page is open, the text stays on the page. An
 * account's text is never saved for anyone else, or shown to another account.
 */
export function useAnswerDraft(
  answerId: string,
  userId: string | null,
  isAnonymous: boolean,
) {
  const [draft, setDraft] = useState({
    text: "",
    userId: null as string | null,
    isAccount: false,
  })
  const { text } = draft
  const isSameUser = draft.userId === userId

  // The user can change in another tab. The menu notices when the learner comes
  // back, but the page doesn't, so nothing is loaded or saved until they agree.
  const { data: session, refetch } = authClient.useSession()
  const menuUserId = session?.user?.id
  const isConfirmed = userId === null || menuUserId === userId
  const key =
    userId && isSameUser && isConfirmed ? `${userId}:${answerId}` : undefined

  // An account's exam would be replaced by "Not Found", so it stays open, but only
  // its account can type in it. A guest's exam moves to the account that signs in.
  const isLocked =
    Boolean(menuUserId) &&
    !isConfirmed &&
    !isAnonymous &&
    answerId.startsWith("exam-")

  // Either one can be out of date. This asks once for each change.
  useEffect(() => {
    if (!userId || !menuUserId || menuUserId === userId) return
    let cancelled = false
    if (!isLocked) void refreshPage(() => cancelled)
    void refetch()
    return () => {
      cancelled = true
    }
  }, [isLocked, menuUserId, refetch, userId])

  // Not while rendering: a key press can interrupt the render that brings the new
  // user, and React would keep this change while the page has the old user.
  useLayoutEffect(() => {
    if (isSameUser || (text === "" && !isConfirmed)) return
    const isAccount = userId !== null && !isAnonymous
    if (text === "" || (draft.isAccount && isAccount)) {
      const saved = userId ? readDraft(`${userId}:${answerId}`) : ""
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDraft({ text: saved, userId, isAccount })
    } else if (userId && !draft.isAccount) {
      setDraft({ text, userId, isAccount })
    }
  }, [
    answerId,
    draft.isAccount,
    isAnonymous,
    isConfirmed,
    isSameUser,
    text,
    userId,
  ])

  useEffect(() => {
    if (!key || saveDraft(key, text)) return
    const askFirst = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", askFirst)
    return () => window.removeEventListener("beforeunload", askFirst)
  }, [key, text])

  return {
    key,
    text,
    isLocked,
    setText: (newText: string) =>
      setDraft((current) => ({ ...current, text: newText })),
  }
}
