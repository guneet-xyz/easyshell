import { buildTrackOgDescriptor, createOgImageResponse } from "@/lib/og"
import { getTrackBySlug } from "@/lib/tracks"

export const alt = "Linux Certification Prep Track | easyshell"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const track = getTrackBySlug(slug) ?? null
  return createOgImageResponse(buildTrackOgDescriptor(track))
}
