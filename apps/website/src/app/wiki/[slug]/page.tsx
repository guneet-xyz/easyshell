import { ArrowRight, BookOpen, ChevronRight, Terminal } from "lucide-react"
import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { Footer } from "@/components/footer"
import {
  buildWikiMetadata,
  buildWikiTechArticleJsonLd,
  extractMarkdownExcerpt,
  serializeJsonLd,
} from "@/lib/seo"
import { auth } from "@/lib/server/auth"
import { getPublicProblemInfo } from "@/lib/server/problems"
import { getUserProblemStatuses } from "@/lib/server/queries"
import { getSeriesForProblem } from "@/lib/server/series"
import { getWikiFull } from "@/lib/server/wiki"
import { getAllTracks } from "@/lib/tracks"
import { cn } from "@/lib/utils"

import { Markdown } from "./_components/markdown"
import { WikiEditorialGate } from "./_components/wiki-editorial-gate"

function difficultyBadgeClass(difficulty: "easy" | "medium" | "hard"): string {
  switch (difficulty) {
    case "easy":
      return "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300"
    case "medium":
      return "border-amber-600/30 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-950/70 dark:text-amber-300"
    case "hard":
      return "border-rose-600/30 bg-rose-50 text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/70 dark:text-rose-300 gruvbox:text-rose-200"
  }
}

function findGuideTrackDescription(slug: string): string | undefined {
  for (const track of getAllTracks()) {
    for (const domain of track.domains) {
      if (domain.studyGuideSlug === slug) {
        return domain.description
      }
    }
  }
  return undefined
}

async function getEditorialProblemContext(slug: string) {
  try {
    const [problem, series] = await Promise.all([
      getPublicProblemInfo(slug),
      getSeriesForProblem(slug),
    ])
    return {
      problem,
      seriesNames: series.map((item) => item.name),
    }
  } catch {
    return null
  }
}

async function getUserEditorialSolvedStatus(
  problemId: number,
): Promise<boolean> {
  try {
    const session = await auth()
    const userId = session?.user?.id
    if (!userId) return false
    const statuses = await getUserProblemStatuses(userId, [problemId])
    return statuses[problemId] === "solved"
  } catch {
    return false
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const page = await getWikiFull(slug)
  if (!page) {
    return buildWikiMetadata(null)
  }

  if (page.type === "editorial") {
    const context = await getEditorialProblemContext(slug)
    return buildWikiMetadata({
      slug,
      title: page.title,
      type: page.type,
      description: context?.problem.description,
      difficulty: context?.problem.difficulty,
      tags: context?.problem.tags,
      series: context?.seriesNames,
    })
  }

  return buildWikiMetadata({
    slug,
    title: page.title,
    type: page.type,
    description: findGuideTrackDescription(slug),
    bodyExcerpt: extractMarkdownExcerpt(page.body),
  })
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const page = await getWikiFull(slug)
  if (!page) notFound()

  const isEditorial = page.type === "editorial"
  const context = isEditorial ? await getEditorialProblemContext(slug) : null
  const isSolved =
    isEditorial && context
      ? await getUserEditorialSolvedStatus(context.problem.id)
      : false
  const guideDescription = !isEditorial
    ? findGuideTrackDescription(slug)
    : undefined

  const seoMeta = buildWikiMetadata({
    slug,
    title: page.title,
    type: page.type,
    description: isEditorial ? context?.problem.description : guideDescription,
    difficulty: context?.problem.difficulty,
    tags: context?.problem.tags,
    series: context?.seriesNames,
    bodyExcerpt: isEditorial ? undefined : extractMarkdownExcerpt(page.body),
  })

  const jsonLd = buildWikiTechArticleJsonLd({
    slug,
    title: page.title,
    description:
      typeof seoMeta.description === "string"
        ? seoMeta.description
        : `${page.title} on easyshell`,
    type: page.type,
    dateModified: page.lastEdited,
    tags: context?.problem.tags,
    series: context?.seriesNames,
    difficulty: context?.problem.difficulty,
  })

  return (
    <div className="flex min-h-full flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <article className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400"
        >
          <Link
            href="/wiki"
            prefetch={true}
            className="transition-colors hover:text-emerald-700 dark:hover:text-emerald-300"
          >
            Wiki
          </Link>
          <ChevronRight
            className="size-3.5 shrink-0 opacity-60"
            aria-hidden="true"
          />
          <Link
            href={isEditorial ? "/wiki#walkthroughs" : "/wiki#study-guides"}
            prefetch={true}
            className="transition-colors hover:text-emerald-700 dark:hover:text-emerald-300"
          >
            {isEditorial ? "Solution Walkthrough" : "Study Guides"}
          </Link>
        </nav>

        {/* Header */}
        <header className="mt-4 border-b border-neutral-200 pb-6 dark:border-neutral-800">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-clash-display text-[11px] font-semibold tracking-wide uppercase",
                isEditorial
                  ? "border-neutral-300 bg-neutral-100 text-neutral-800 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                  : "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300",
              )}
            >
              <BookOpen className="size-3 shrink-0" aria-hidden="true" />
              <span>
                {isEditorial ? "Solution Walkthrough" : "Study Guide"}
              </span>
            </span>

            {context?.problem.difficulty ? (
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-2.5 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
                  difficultyBadgeClass(context.problem.difficulty),
                )}
              >
                {context.problem.difficulty}
              </span>
            ) : null}

            <time
              dateTime={page.lastEdited.toISOString()}
              className="text-xs text-neutral-500 dark:text-neutral-400"
            >
              Updated {moment(page.lastEdited).format("MMMM D, YYYY")}
            </time>
          </div>

          <h1 className="mt-3 font-clash-display text-3xl leading-tight font-bold tracking-tight text-neutral-950 sm:text-4xl dark:text-neutral-50">
            {page.title}
          </h1>

          {isEditorial && context?.problem.description ? (
            <p className="mt-2 text-base leading-relaxed text-neutral-600 dark:text-neutral-300">
              {context.problem.description}
            </p>
          ) : !isEditorial && guideDescription ? (
            <p className="mt-2 text-base leading-relaxed text-neutral-600 dark:text-neutral-300">
              {guideDescription}
            </p>
          ) : null}
        </header>

        {/* Top Editorial Conversion Banner */}
        {isEditorial ? (
          <div className="mt-6 flex flex-col justify-between gap-4 rounded-xl border border-emerald-600/25 bg-emerald-50/60 p-4 sm:flex-row sm:items-center dark:border-emerald-500/25 dark:bg-emerald-950/30">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-950 dark:text-neutral-100">
                  <Terminal
                    className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <span>
                    {context
                      ? `#${context.problem.id} ${context.problem.title}`
                      : page.title}
                  </span>
                </span>
                {context?.problem.difficulty ? (
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md border px-2 py-0.5 font-geist-mono text-[11px] font-medium capitalize",
                      difficultyBadgeClass(context.problem.difficulty),
                    )}
                  >
                    {context.problem.difficulty}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-300">
                Spoiler note: this page walks through the complete solution. Try
                it live in a real container first or follow along side-by-side.
              </p>
            </div>

            <Link
              href={`/problems/${slug}`}
              prefetch={true}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              <span>Practice this live in a real terminal</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        ) : null}

        {/* Server-rendered MDX body (100% real SSR HTML; editorial gated until solved/confirmed) */}
        {isEditorial ? (
          <WikiEditorialGate slug={slug} title={page.title} isSolved={isSolved}>
            <Markdown source={page.body} />
          </WikiEditorialGate>
        ) : (
          <div className="mt-8">
            <Markdown source={page.body} />
          </div>
        )}

        {/* Bottom Conversion / Next Steps Card */}
        {isEditorial ? (
          <section
            aria-labelledby="wiki-practice-cta-heading"
            className="mt-12 rounded-xl border border-neutral-200 bg-neutral-50/90 p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
          >
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <h2
                  id="wiki-practice-cta-heading"
                  className="font-clash-display text-xl font-bold text-neutral-950 dark:text-neutral-50"
                >
                  Want to test these commands yourself?
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-300">
                  Open this lab in a real browser Linux terminal with instant
                  automated verification and side-by-side editorial access.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <Link
                  href={`/problems/${slug}`}
                  prefetch={true}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
                >
                  <span>Launch Live Terminal</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
                <Link
                  href="/wiki"
                  prefetch={true}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-background px-4 py-2 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <span>Browse Study Guides</span>
                </Link>
              </div>
            </div>
          </section>
        ) : (
          <section
            aria-labelledby="guide-practice-cta-heading"
            className="mt-12 rounded-xl border border-neutral-200 bg-neutral-50/90 p-6 dark:border-neutral-800 dark:bg-neutral-950/70"
          >
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <h2
                  id="guide-practice-cta-heading"
                  className="font-clash-display text-xl font-bold text-neutral-950 dark:text-neutral-50"
                >
                  Ready to put this guide into practice?
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-300">
                  Work through hands-on LFCS labs mapped to official exam
                  domains in live Linux containers.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <Link
                  href="/tracks/lfcs"
                  prefetch={true}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:bg-emerald-700 dark:hover:bg-emerald-600"
                >
                  <span>Open LFCS Track</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
                <Link
                  href="/wiki"
                  prefetch={true}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-background px-4 py-2 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <span>All Study Guides</span>
                </Link>
              </div>
            </div>
          </section>
        )}
      </article>

      <Footer className="mt-12" />
    </div>
  )
}
