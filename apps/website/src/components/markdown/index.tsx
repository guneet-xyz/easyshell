import { serializeMdx } from "@/lib/server/mdx"

import { MarkdownClient } from "./dynamic"

export async function Markdown({ source }: { source: string }) {
  const serialized = await serializeMdx(source)
  return <MarkdownClient source={serialized} />
}
