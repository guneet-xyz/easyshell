"use server"

import crypto from "node:crypto"
import { encode } from "base64-arraybuffer"
import { and, eq } from "drizzle-orm"

import { images, users } from "@easyshell/db/schema"

import { db } from "@/db"
import {
  detectImageFormatFromBytes,
  MAX_AVATAR_BYTES,
  validateAvatarFile,
} from "@/lib/profile-validation"
import { auth } from "@/lib/server/auth"

export interface SetUserImageResult {
  success: boolean
  message: string
  imageUrl?: string
}

function extractUploadedImageName(
  imageUrl: string | null | undefined,
): string | null {
  if (!imageUrl || !imageUrl.startsWith("/images/")) return null
  const name = imageUrl.slice("/images/".length)
  if (name.length === 0 || name.includes("/")) return null
  return name
}

export async function setUserImage(file: File): Promise<SetUserImageResult> {
  try {
    const user = (await auth())?.user
    if (!user || user.isAnonymous) {
      return { success: false, message: "Not authenticated." }
    }

    const validation = validateAvatarFile(file)
    if (!validation.valid) {
      return {
        success: false,
        message: validation.message,
      }
    }

    const imageBuffer = await file.arrayBuffer()
    const bytes = new Uint8Array(imageBuffer)
    if (bytes.byteLength === 0) {
      return {
        success: false,
        message: "Image file is empty.",
      }
    }
    if (bytes.byteLength > MAX_AVATAR_BYTES) {
      return {
        success: false,
        message: "Image must be 1 MB or smaller.",
      }
    }

    const detected = detectImageFormatFromBytes(bytes)
    if (!detected) {
      return {
        success: false,
        message: "Invalid or corrupted image file.",
      }
    }

    const name = `${crypto.randomUUID()}.${detected.extension}`
    const imageUrl = `/images/${name}`
    const base64 = encode(imageBuffer)
    const previousImageName = extractUploadedImageName(user.image)

    await db.transaction(async (tx) => {
      await tx.insert(images).values({
        name,
        base64,
        uploadedBy: user.id,
      })

      await tx
        .update(users)
        .set({
          image: imageUrl,
        })
        .where(eq(users.id, user.id))

      if (previousImageName && previousImageName !== name) {
        await tx
          .delete(images)
          .where(
            and(
              eq(images.name, previousImageName),
              eq(images.uploadedBy, user.id),
            ),
          )
      }
    })

    return {
      success: true,
      message: "Image uploaded successfully.",
      imageUrl,
    }
  } catch {
    return {
      success: false,
      message: "An unknown error occurred.",
    }
  }
}

export async function removeUserImage(): Promise<{
  success: boolean
  message: string
}> {
  try {
    const user = (await auth())?.user
    if (!user || user.isAnonymous) {
      return { success: false, message: "Not authenticated." }
    }

    const previousImageName = extractUploadedImageName(user.image)

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          image: null,
        })
        .where(eq(users.id, user.id))

      if (previousImageName) {
        await tx
          .delete(images)
          .where(
            and(
              eq(images.name, previousImageName),
              eq(images.uploadedBy, user.id),
            ),
          )
      }
    })

    return {
      success: true,
      message: "Profile photo removed.",
    }
  } catch {
    return {
      success: false,
      message: "Failed to remove profile photo.",
    }
  }
}
