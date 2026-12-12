export const MAX_AVATAR_BYTES = 1024 * 1024 // 1 MB
export const MAX_DISPLAY_NAME_LENGTH = 80
export const MIN_USERNAME_LENGTH = 3
export const MAX_USERNAME_LENGTH = 20

export const ALLOWED_AVATAR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
] as const

export type AllowedAvatarMimeType = (typeof ALLOWED_AVATAR_MIME_TYPES)[number]

export const AVATAR_MIME_TO_EXTENSION: Readonly<
  Record<AllowedAvatarMimeType, string>
> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
}

const USERNAME_PATTERN = /^[a-zA-Z\d][a-zA-Z\d_-]*[a-zA-Z\d]$/

export type UsernameValidationResult =
  | { valid: true }
  | {
      valid: false
      error: "too-short" | "too-long" | "invalid-characters"
      message: string
    }

export function validateUsernameLocal(
  username: string,
): UsernameValidationResult {
  if (username.length < MIN_USERNAME_LENGTH) {
    return {
      valid: false,
      error: "too-short",
      message: `Username must be at least ${MIN_USERNAME_LENGTH} characters.`,
    }
  }
  if (username.length > MAX_USERNAME_LENGTH) {
    return {
      valid: false,
      error: "too-long",
      message: `Username must be at most ${MAX_USERNAME_LENGTH} characters.`,
    }
  }
  if (!USERNAME_PATTERN.test(username)) {
    return {
      valid: false,
      error: "invalid-characters",
      message:
        "Use letters, numbers, dashes, or underscores, and start/end with a letter or number.",
    }
  }
  return { valid: true }
}

export type DisplayNameValidationResult =
  | { valid: true }
  | {
      valid: false
      error: "empty" | "whitespace" | "too-long"
      message: string
    }

export function validateDisplayNameLocal(
  name: string,
): DisplayNameValidationResult {
  if (name.length === 0) {
    return {
      valid: false,
      error: "empty",
      message: "Display name cannot be empty.",
    }
  }
  if (name !== name.trim()) {
    return {
      valid: false,
      error: "whitespace",
      message: "Display name cannot start or end with spaces.",
    }
  }
  if (name.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      valid: false,
      error: "too-long",
      message: `Display name must be at most ${MAX_DISPLAY_NAME_LENGTH} characters.`,
    }
  }
  return { valid: true }
}

export type AvatarFileValidationResult =
  | { valid: true; mimeType: AllowedAvatarMimeType }
  | {
      valid: false
      error: "empty" | "too-large" | "invalid-type"
      message: string
    }

export function isAllowedAvatarMimeType(
  value: string,
): value is AllowedAvatarMimeType {
  return (ALLOWED_AVATAR_MIME_TYPES as ReadonlyArray<string>).includes(value)
}

export function validateAvatarFile(file: {
  size: number
  type: string
}): AvatarFileValidationResult {
  if (file.size <= 0) {
    return {
      valid: false,
      error: "empty",
      message: "Image file is empty.",
    }
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return {
      valid: false,
      error: "too-large",
      message: "Image must be 1 MB or smaller.",
    }
  }
  if (!isAllowedAvatarMimeType(file.type)) {
    return {
      valid: false,
      error: "invalid-type",
      message: "Unsupported format. Use PNG, JPEG, WebP, or GIF.",
    }
  }
  return { valid: true, mimeType: file.type }
}

export interface DetectedImageFormat {
  mimeType: AllowedAvatarMimeType
  extension: string
}

/**
 * Inspects file magic bytes to verify the binary payload is genuinely a
 * supported raster image format (PNG, JPEG, GIF, or WebP).
 */
export function detectImageFormatFromBytes(
  bytes: Uint8Array,
): DetectedImageFormat | null {
  if (bytes.length < 12) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: "image/png", extension: "png" }
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", extension: "jpg" }
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mimeType: "image/gif", extension: "gif" }
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", extension: "webp" }
  }

  return null
}

/**
 * Returns the MIME content-type for an image filename served by `/images/[name]`.
 */
export function getImageContentTypeFromName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase()
  switch (ext) {
    case "png":
      return "image/png"
    case "gif":
      return "image/gif"
    case "webp":
      return "image/webp"
    case "jpg":
    case "jpeg":
    default:
      return "image/jpeg"
  }
}

/**
 * Extracts clean 1-2 character uppercase initials from a display name or username.
 */
export function getAvatarInitials(
  name?: string | null,
  username?: string | null,
): string {
  const trimmedName = name?.trim() ?? ""
  if (trimmedName.length > 0) {
    const words = trimmedName.split(/\s+/).filter(Boolean)
    if (words.length >= 2) {
      return `${words[0]![0]!}${words[1]![0]!}`.toUpperCase()
    }
    return words[0]!.slice(0, 2).toUpperCase()
  }

  const trimmedUsername = username?.trim() ?? ""
  if (trimmedUsername.length > 0) {
    return trimmedUsername.slice(0, 2).toUpperCase()
  }

  return "U"
}
