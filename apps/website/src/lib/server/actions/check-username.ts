"use server"

import { eq } from "drizzle-orm"

import { lower, users } from "@easyshell/db/schema"

import { db } from "@/db"
import { validateUsernameLocal } from "@/lib/profile-validation"
import { auth } from "@/lib/server/auth"

export type UsernameAvailabilityResult =
  | {
      available: true
      isCurrent: boolean
      message: string
    }
  | {
      available: false
      reason:
        | "not-authenticated"
        | "too-short"
        | "too-long"
        | "invalid-characters"
        | "already-exists"
      message: string
    }

export async function checkUsernameAvailability(
  username: string,
): Promise<UsernameAvailabilityResult> {
  const user = (await auth())?.user
  if (!user || user.isAnonymous) {
    return {
      available: false,
      reason: "not-authenticated",
      message: "Not authenticated.",
    }
  }

  const local = validateUsernameLocal(username)
  if (!local.valid) {
    return {
      available: false,
      reason: local.error,
      message: local.message,
    }
  }

  if (username.toLowerCase() === user.username.toLowerCase()) {
    return {
      available: true,
      isCurrent: true,
      message: "This is your current username.",
    }
  }

  const existing = (
    await db
      .select({ userId: users.id })
      .from(users)
      .where(eq(lower(users.username), username.toLowerCase()))
      .limit(1)
  )[0]?.userId

  if (existing !== undefined && existing !== user.id) {
    return {
      available: false,
      reason: "already-exists",
      message: "Username is already taken.",
    }
  }

  return {
    available: true,
    isCurrent: false,
    message: "Username is available.",
  }
}
