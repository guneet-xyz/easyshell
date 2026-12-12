export interface ProfileFormSnapshot {
  name: string
  username: string
  image: string | null
}

export interface ProfileDraftState {
  name: string
  username: string
  selectedFile: File | null
  removeAvatar: boolean
}

/**
 * Determines whether the user has any unsaved edits compared to the persisted baseline.
 */
export function hasProfileChanges(
  baseline: ProfileFormSnapshot,
  draft: ProfileDraftState,
): boolean {
  if (draft.name !== baseline.name) return true
  if (draft.username !== baseline.username) return true
  if (draft.selectedFile !== null) return true
  if (draft.removeAvatar && baseline.image !== null) return true
  return false
}

export type PostSaveNavigation =
  { type: "redirect"; href: string } | { type: "refresh" }

/**
 * Computes the safe client-side navigation after saving profile edits.
 *
 * When invoked on `/profile/[username]` and the username changed, redirects
 * cleanly to `/profile/<new-username-lowercase>` instead of reloading the
 * stale URL (which would 404).
 */
export function resolvePostSaveNavigation({
  mode,
  previousUsername,
  nextUsername,
}: {
  mode: "settings" | "profile"
  previousUsername: string
  nextUsername: string
}): PostSaveNavigation {
  if (
    mode === "profile" &&
    previousUsername.toLowerCase() !== nextUsername.toLowerCase()
  ) {
    return {
      type: "redirect",
      href: `/profile/${encodeURIComponent(nextUsername.toLowerCase())}`,
    }
  }
  return { type: "refresh" }
}
