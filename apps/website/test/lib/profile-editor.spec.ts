import { describe, expect, it } from "vitest"

import {
  hasProfileChanges,
  resolvePostSaveNavigation,
} from "@/lib/profile-editor"

describe("hasProfileChanges", () => {
  const baseline = {
    name: "Ada Lovelace",
    username: "ada",
    image: "/images/1234.png",
  }

  it("returns false when draft matches baseline", () => {
    expect(
      hasProfileChanges(baseline, {
        name: "Ada Lovelace",
        username: "ada",
        selectedFile: null,
        removeAvatar: false,
      }),
    ).toBe(false)
  })

  it("detects name, username, upload, and avatar removal changes", () => {
    expect(
      hasProfileChanges(baseline, {
        name: "Ada King",
        username: "ada",
        selectedFile: null,
        removeAvatar: false,
      }),
    ).toBe(true)

    expect(
      hasProfileChanges(baseline, {
        name: "Ada Lovelace",
        username: "ada_dev",
        selectedFile: null,
        removeAvatar: false,
      }),
    ).toBe(true)

    expect(
      hasProfileChanges(baseline, {
        name: "Ada Lovelace",
        username: "ada",
        selectedFile: new File(["x"], "avatar.png", { type: "image/png" }),
        removeAvatar: false,
      }),
    ).toBe(true)

    expect(
      hasProfileChanges(baseline, {
        name: "Ada Lovelace",
        username: "ada",
        selectedFile: null,
        removeAvatar: true,
      }),
    ).toBe(true)

    // Removing when there is no baseline avatar is a no-op
    expect(
      hasProfileChanges(
        { ...baseline, image: null },
        {
          name: "Ada Lovelace",
          username: "ada",
          selectedFile: null,
          removeAvatar: true,
        },
      ),
    ).toBe(false)
  })
})

describe("resolvePostSaveNavigation", () => {
  it("redirects to lowercase /profile/<newUsername> when username changes on profile page", () => {
    expect(
      resolvePostSaveNavigation({
        mode: "profile",
        previousUsername: "old_handle",
        nextUsername: "New_Handle",
      }),
    ).toEqual({
      type: "redirect",
      href: "/profile/new_handle",
    })
  })

  it("refreshes in place when username only changes case or is unchanged on profile page", () => {
    expect(
      resolvePostSaveNavigation({
        mode: "profile",
        previousUsername: "alice",
        nextUsername: "Alice",
      }),
    ).toEqual({ type: "refresh" })

    expect(
      resolvePostSaveNavigation({
        mode: "profile",
        previousUsername: "alice",
        nextUsername: "alice",
      }),
    ).toEqual({ type: "refresh" })
  })

  it("always refreshes in place on /settings even after username change", () => {
    expect(
      resolvePostSaveNavigation({
        mode: "settings",
        previousUsername: "old_handle",
        nextUsername: "new_handle",
      }),
    ).toEqual({ type: "refresh" })
  })

  it("redirects on partial-save username rename from profile page to avoid 404 on stale URL", () => {
    expect(
      resolvePostSaveNavigation({
        mode: "profile",
        previousUsername: "old_handle",
        nextUsername: "renamed_handle",
      }),
    ).toEqual({
      type: "redirect",
      href: "/profile/renamed_handle",
    })
  })
})
