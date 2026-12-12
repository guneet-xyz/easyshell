import moment from "moment"
import Link from "next/link"

import { EditorialConfirmTrigger } from "@/components/editorial-confirm-dialog"
import { getWikiPages } from "@/lib/server/wiki"

export async function ProblemRelatedWiki({
  slug,
  isSolved = false,
}: {
  slug: string
  isSolved?: boolean
}) {
  const wikiPages = await getWikiPages()
  const editorial = wikiPages.find(
    (page) => page.slug === slug && page.type === "editorial",
  )

  const relatedWikiPages = [...(editorial ? [editorial] : [])]
  return (
    <div className="mx-4 mt-8 border-t dark:text-gray-300">
      <div className="mt-6 mb-4 text-xl font-bold">Related Wiki</div>
      {relatedWikiPages.length === 0 ? (
        <div>This problem does not have any related wiki pages.</div>
      ) : (
        <div>
          {relatedWikiPages.map((page) => (
            <WikiPage key={page.slug} page={page} isSolved={isSolved} />
          ))}
        </div>
      )}
    </div>
  )
}

function WikiPage({
  page,
  isSolved,
}: {
  page: Awaited<ReturnType<typeof getWikiPages>>[number]
  isSolved: boolean
}) {
  const cardClasses =
    "flex w-full cursor-pointer flex-col rounded-md border bg-neutral-100 p-2 text-left shadow transition-colors hover:bg-neutral-200/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-800 dark:bg-neutral-800 dark:hover:bg-neutral-700/50"

  const cardBody = (
    <>
      <div className="font-clash-display font-semibold">{page.title}</div>
      <div className="flex flex-wrap items-center justify-between gap-2 font-clash-display text-xs text-neutral-500">
        <div>{moment(page.lastEdited).format("MMMM Do YYYY")}</div>
        <div className="flex items-center gap-1.5">
          {page.type === "editorial" && !isSolved ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
              SPOILERS
            </span>
          ) : null}
          <span>{page.type === "editorial" ? "EDITORIAL" : null}</span>
        </div>
      </div>
    </>
  )

  if (page.type === "editorial") {
    return (
      <EditorialConfirmTrigger
        slug={page.slug}
        title={page.title}
        isSolved={isSolved}
        className={cardClasses}
      >
        {cardBody}
      </EditorialConfirmTrigger>
    )
  }

  return (
    <Link prefetch={true} href={`/wiki/${page.slug}`} className={cardClasses}>
      {cardBody}
    </Link>
  )
}
