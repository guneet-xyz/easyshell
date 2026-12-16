import { buildSeriesOgDescriptor, createOgImageResponse } from "@/lib/og"

export const alt = "Curated Linux & Shell Skill Series | easyshell"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default function OpenGraphImage() {
  return createOgImageResponse(buildSeriesOgDescriptor())
}
