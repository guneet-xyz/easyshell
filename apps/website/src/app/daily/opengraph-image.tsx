import { buildDailyOgDescriptor, createOgImageResponse } from "@/lib/og"

export const alt = "EasyShell Daily Linux Challenge | easyshell"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default function OpenGraphImage() {
  return createOgImageResponse(buildDailyOgDescriptor())
}
