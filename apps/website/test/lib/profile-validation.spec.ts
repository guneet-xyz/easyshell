import { describe, expect, it } from "vitest"

import {
  detectImageFormatFromBytes,
  getAvatarInitials,
  getImageContentTypeFromName,
  MAX_AVATAR_BYTES,
  MAX_DISPLAY_NAME_LENGTH,
  validateAvatarFile,
  validateDisplayNameLocal,
  validateUsernameLocal,
} from "@/lib/profile-validation"

describe("validateUsernameLocal", () => {
  it("accepts valid handles", () => {
    expect(validateUsernameLocal("alice")).toEqual({ valid: true })
    expect(validateUsernameLocal("dev_ops-99")).toEqual({ valid: true })
    expect(validateUsernameLocal("abc")).toEqual({ valid: true })
    expect(validateUsernameLocal("a".repeat(20))).toEqual({ valid: true })
  })

  it("rejects too-short, too-long, and malformed handles", () => {
    const shortRes = validateUsernameLocal("ab")
    expect(shortRes.valid).toBe(false)
    if (!shortRes.valid) expect(shortRes.error).toBe("too-short")

    const longRes = validateUsernameLocal("a".repeat(21))
    expect(longRes.valid).toBe(false)
    if (!longRes.valid) expect(longRes.error).toBe("too-long")

    for (const bad of [
      "-alice",
      "alice-",
      "_alice",
      "alice_",
      "al ice",
      "a@b",
    ]) {
      const res = validateUsernameLocal(bad)
      expect(res.valid).toBe(false)
      if (!res.valid) expect(res.error).toBe("invalid-characters")
    }
  })
})

describe("validateDisplayNameLocal", () => {
  it("accepts valid display names", () => {
    expect(validateDisplayNameLocal("Ada Lovelace")).toEqual({ valid: true })
    expect(validateDisplayNameLocal("A")).toEqual({ valid: true })
  })

  it("rejects empty, padded, and overly long display names", () => {
    const empty = validateDisplayNameLocal("")
    expect(empty.valid).toBe(false)
    if (!empty.valid) expect(empty.error).toBe("empty")

    const leading = validateDisplayNameLocal(" Ada")
    expect(leading.valid).toBe(false)
    if (!leading.valid) expect(leading.error).toBe("whitespace")

    const trailing = validateDisplayNameLocal("Ada ")
    expect(trailing.valid).toBe(false)
    if (!trailing.valid) expect(trailing.error).toBe("whitespace")

    const tooLong = validateDisplayNameLocal(
      "A".repeat(MAX_DISPLAY_NAME_LENGTH + 1),
    )
    expect(tooLong.valid).toBe(false)
    if (!tooLong.valid) expect(tooLong.error).toBe("too-long")
  })
})

describe("validateAvatarFile", () => {
  it("accepts allowed MIME types within the 1 MB limit", () => {
    expect(validateAvatarFile({ size: 2048, type: "image/png" })).toEqual({
      valid: true,
      mimeType: "image/png",
    })
    expect(
      validateAvatarFile({ size: MAX_AVATAR_BYTES, type: "image/webp" }),
    ).toEqual({
      valid: true,
      mimeType: "image/webp",
    })
  })

  it("rejects empty, oversized, and unsupported files", () => {
    const empty = validateAvatarFile({ size: 0, type: "image/png" })
    expect(empty.valid).toBe(false)
    if (!empty.valid) expect(empty.error).toBe("empty")

    const large = validateAvatarFile({
      size: MAX_AVATAR_BYTES + 1,
      type: "image/jpeg",
    })
    expect(large.valid).toBe(false)
    if (!large.valid) expect(large.error).toBe("too-large")

    const svg = validateAvatarFile({ size: 512, type: "image/svg+xml" })
    expect(svg.valid).toBe(false)
    if (!svg.valid) expect(svg.error).toBe("invalid-type")
  })
})

describe("detectImageFormatFromBytes", () => {
  it("detects PNG, JPEG, GIF, and WebP signatures", () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ])
    expect(detectImageFormatFromBytes(png)).toEqual({
      mimeType: "image/png",
      extension: "png",
    })

    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0,
    ])
    expect(detectImageFormatFromBytes(jpeg)).toEqual({
      mimeType: "image/jpeg",
      extension: "jpg",
    })

    const gif = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0,
    ])
    expect(detectImageFormatFromBytes(gif)).toEqual({
      mimeType: "image/gif",
      extension: "gif",
    })

    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04, 0x57, 0x45, 0x42, 0x50,
    ])
    expect(detectImageFormatFromBytes(webp)).toEqual({
      mimeType: "image/webp",
      extension: "webp",
    })
  })

  it("rejects non-image payloads and truncated buffers", () => {
    const html = new TextEncoder().encode("<html><script>alert(1)</script>")
    expect(detectImageFormatFromBytes(html)).toBeNull()
    expect(detectImageFormatFromBytes(new Uint8Array([0x89, 0x50]))).toBeNull()
  })
})

describe("getImageContentTypeFromName and getAvatarInitials", () => {
  it("maps known extensions to MIME types safely", () => {
    expect(getImageContentTypeFromName("abc.png")).toBe("image/png")
    expect(getImageContentTypeFromName("abc.webp")).toBe("image/webp")
    expect(getImageContentTypeFromName("abc.gif")).toBe("image/gif")
    expect(getImageContentTypeFromName("abc.jpg")).toBe("image/jpeg")
    expect(getImageContentTypeFromName("abc.unknown")).toBe("image/jpeg")
  })

  it("computes initials from multi-word name, single-word name, username, or fallback", () => {
    expect(getAvatarInitials("Ada Lovelace", "ada")).toBe("AL")
    expect(getAvatarInitials("Linus", "torvalds")).toBe("LI")
    expect(getAvatarInitials("", "shell_ninja")).toBe("SH")
    expect(getAvatarInitials(null, null)).toBe("U")
  })
})
