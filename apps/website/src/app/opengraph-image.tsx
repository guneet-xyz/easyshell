import { buildHomeOgDescriptor, createOgImageResponse } from "@/lib/og"

export const alt = "easyshell — Master the Linux Terminal by Solving Real Tasks"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default function OpenGraphImage() {
  return createOgImageResponse(buildHomeOgDescriptor())
}
