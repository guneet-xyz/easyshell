import { decode } from "base64-arraybuffer"
import { eq } from "drizzle-orm"

import { images } from "@easyshell/db/schema"

import { db } from "@/db"
import { getImageContentTypeFromName } from "@/lib/profile-validation"

const UUID_FILENAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpe?g|png|gif|webp)$/i

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params

  const base64 = (
    await db
      .select({ base64: images.base64 })
      .from(images)
      .where(eq(images.name, name))
      .limit(1)
  )[0]?.base64

  if (!base64) {
    return new Response(null, { status: 404 })
  }

  const bytes = decode(base64)
  const contentType = getImageContentTypeFromName(name)
  const cacheControl = UUID_FILENAME_PATTERN.test(name)
    ? "public, max-age=31536000, immutable"
    : "public, max-age=3600"

  return new Response(bytes, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  })
}
