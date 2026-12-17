import { buildExamsOgDescriptor, createOgImageResponse } from "@/lib/og"

export const alt = "LFCS & CKAD Timed Mock Exams | easyshell"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default function OpenGraphImage() {
  return createOgImageResponse(buildExamsOgDescriptor())
}
