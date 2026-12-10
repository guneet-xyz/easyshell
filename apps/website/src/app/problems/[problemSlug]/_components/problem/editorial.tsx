import { getWikiPages } from "@/lib/server/wiki"

import { EditorialBanner } from "./editorial-banner"

export async function ProblemEditorial({ slug }: { slug: string }) {
  const wikiPages = await getWikiPages()
  const editorial = wikiPages.find(
    (page) => page.slug === slug && page.type === "editorial",
  )

  if (!editorial) return null

  return <EditorialBanner slug={editorial.slug} title={editorial.title} />
}
