"use server"

import crypto from "node:crypto"
import { encode } from "base64-arraybuffer"
import { and, eq } from "drizzle-orm"

import { images, users } from "@easyshell/db/schema"

import { db } from "@/db"
import {
  detectImageFormatFromBytes,
  validateAvatarFile,
} from "@/lib/profile-validation"
import { auth } from "@/lib/server/auth"

export interface SetUserImageResult {
  success: boolean
  message: string
  imageUrl?: string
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

    const previousImage = user.image ?? null

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          image: null,
        })
        .where(eq(users.id, user.id))

      if (previousImage && previousImage.startsWith("/images/")) {
        const previousName = previousImage.slice("/images/".length)
        if (previousName.length > 0 && !previousName.includes("/")) {
          await tx
            .delete(images)
            .where(
              and(
                eq(images.name, previousName),
                eq(images.uploadedBy, user.id),
              ),
            )
        }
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
