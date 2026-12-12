"use server"

import { eq } from "drizzle-orm"

import { users } from "@easyshell/db/schema"

import { db } from "@/db"
import { validateDisplayNameLocal } from "@/lib/profile-validation"
import { auth, isNameValid } from "@/lib/server/auth"

export async function changeName(name: string): Promise<{
  success: boolean
  message: string
  name?: string
}> {
  const user = (await auth())?.user
  if (!user || user.isAnonymous)
    return { success: false, message: "Not logged in." }

  if (name === user.name)
    return {
      success: false,
      message: "You already have that name.",
    }

  const localValidation = validateDisplayNameLocal(name)
  if (!localValidation.valid) {
    return {
      success: false,
      message: localValidation.message,
    }
  }

  const valid = await isNameValid(name)
  if (!valid.valid)
    return {
      success: false,
      message: valid.error,
    }

  await db
    .update(users)
    .set({
      name: name,
    })
    .where(eq(users.id, user.id))

  return {
    success: true,
    message: "Name updated.",
    name,
  }
}
