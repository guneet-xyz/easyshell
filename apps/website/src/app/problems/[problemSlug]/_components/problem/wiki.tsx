import { BookOpen } from "lucide-react"
import moment from "moment"

import { EditorialConfirmTrigger } from "@/components/editorial-confirm-dialog"
import { ConceptDialogTrigger } from "@/components/wiki-link/concept-dialog"
import { getRelevantConceptsForProblem } from "@/lib/concepts"
import { getProblemInfo } from "@/lib/server/problems"
import { getWikiPages } from "@/lib/server/wiki"
import { getAllTracks } from "@/lib/tracks"

export async function ProblemRelatedWiki({
  slug,
  isSolved = false,
}: {
  slug: string
  isSolved?: boolean
}) {
  const [wikiPages, problemInfo] = await Promise.all([
    getWikiPages(),
    getProblemInfo(slug),
  ])

  const domainGuideSlugs = new Set<string>()
  for (const track of getAllTracks()) {
    for (const domain of track.domains) {
      if (domain.studyGuideSlug && domain.problemSlugs.includes(slug)) {
        domainGuideSlugs.add(domain.studyGuideSlug)
      }
    }
  }

  const relatedGuides = wikiPages.filter(
    (page) => page.type === "guide" && domainGuideSlugs.has(page.slug),
  )
  const concepts = getRelevantConceptsForProblem({
    slug,
    runtime: problemInfo.runtime,
    tags: problemInfo.tags,
  })

  if (relatedGuides.length === 0 && concepts.length === 0) {
    return null
  }

  return (
    <div className="mx-4 mt-8 border-t dark:text-neutral-200">
      {relatedGuides.length > 0 ? (
        <>
          <div className="mt-6 mb-4 text-xl font-bold text-neutral-950 dark:text-neutral-100">
            Related Study Guides
          </div>
          <div className="space-y-2.5">
            {relatedGuides.map((page) => (
              <WikiPageCard key={page.slug} page={page} isSolved={isSolved} />
            ))}
          </div>
        </>
      ) : null}

      {concepts.length > 0 ? (
        <div className={relatedGuides.length > 0 ? "mt-5" : "mt-6"}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Quick Concept Guides
            </h3>
            <span className="text-xs text-neutral-600 dark:text-neutral-300">
              Opens inline — keeps your terminal active
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {concepts.map((concept) => (
              <ConceptDialogTrigger
                key={concept.slug}
                slug={concept.slug}
                title={concept.title}
                kind="concept"
                summary={concept.summary}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-neutral-300 bg-neutral-50 px-2.5 py-1.5 text-xs font-medium text-neutral-900 shadow-2xs transition-colors hover:border-emerald-600/40 hover:bg-emerald-50/70 hover:text-emerald-900 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-100 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-200"
              >
                <BookOpen
                  className="size-3.5 shrink-0 text-emerald-700 dark:text-emerald-300"
                  aria-hidden="true"
                />
                <span>{concept.title}</span>
              </ConceptDialogTrigger>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function WikiPageCard({
  page,
  isSolved,
}: {
  page: {
    slug: string
    title: string
    type: "editorial" | "guide"
    lastEdited: Date
  }
  isSolved: boolean
}) {
  const cardClasses =
    "flex w-full cursor-pointer flex-col rounded-md border bg-neutral-100 p-2.5 text-left text-neutral-900 shadow transition-colors hover:bg-neutral-200/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700/60"

  const cardBody = (
    <>
      <div className="font-clash-display font-semibold">{page.title}</div>
      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2 font-clash-display text-xs text-neutral-600 dark:text-neutral-300">
        <div>{moment(page.lastEdited).format("MMMM Do YYYY")}</div>
        <div className="flex items-center gap-1.5">
          {page.type === "editorial" && !isSolved ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
              SPOILERS
            </span>
          ) : null}
          {page.type === "guide" ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300">
              <BookOpen className="size-3 shrink-0" aria-hidden="true" />
              <span>STUDY GUIDE · READ INLINE</span>
            </span>
          ) : (
            <span>EDITORIAL</span>
          )}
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
    <ConceptDialogTrigger
      slug={page.slug}
      title={page.title}
      kind="guide"
      lastEdited={page.lastEdited}
      className={cardClasses}
    >
      {cardBody}
    </ConceptDialogTrigger>
  )
}
