import { ArrowRight, BookOpen, GraduationCap, Terminal } from "lucide-react"
import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"

import { Footer } from "@/components/footer"
import { Card } from "@/components/ui/card"
import { getProblems, getPublicProblemInfo } from "@/lib/server/problems"
import { getWikiPages } from "@/lib/server/wiki"
import { getAllTracks } from "@/lib/tracks"
import { groupStudyGuidesByTrack } from "@/lib/wiki-guides"

import {
  WikiWalkthroughsBrowser,
  type WikiWalkthroughItem,
} from "./_components/wiki-walkthroughs-browser"

export const metadata: Metadata = {
  title: "Wiki & Study Guides",
  description:
    "LFCS Linux and CKAD Kubernetes study guides and searchable step-by-step solution walkthroughs paired with live browser terminals on easyshell.",
  alternates: {
    canonical: "/wiki",
  },
}

export default async function Page() {
  const [pages, allProblemSlugs] = await Promise.all([
    getWikiPages(),
    getProblems(),
  ])

  const allProblemInfos = await Promise.all(
    allProblemSlugs.map((slug) => getPublicProblemInfo(slug)),
  )
  const problemBySlug = new Map(
    allProblemInfos.map((info) => [info.slug, info]),
  )
  const availableProblemSlugs = new Set(problemBySlug.keys())

  const studyGuideGroups = groupStudyGuidesByTrack(
    pages,
    getAllTracks(),
    availableProblemSlugs,
  )
  const totalGuides = studyGuideGroups.reduce(
    (sum, group) => sum + group.guides.length,
    0,
  )

  const searchableGuides: Array<WikiWalkthroughItem> = studyGuideGroups
    .flatMap((group) => group.guides)
    .map((guide) => ({
      slug: guide.slug,
      title: guide.title,
      lastEditedIso: guide.lastEdited.toISOString(),
      problemId: null,
      difficulty: null,
      description: guide.description,
      tags: [],
      isGuide: true,
    }))

  const walkthroughs: Array<WikiWalkthroughItem> = pages
    .filter((page) => page.type === "editorial")
    .map((page) => {
      const problem = problemBySlug.get(page.slug)
      return {
        slug: page.slug,
        title: page.title,
        lastEditedIso: page.lastEdited.toISOString(),
        problemId: problem?.id ?? null,
        difficulty: problem?.difficulty ?? null,
        description: problem?.description ?? null,
        tags: problem?.tags ?? [],
      }
    })
    .sort(
      (a, b) =>
        (a.problemId ?? Number.MAX_SAFE_INTEGER) -
          (b.problemId ?? Number.MAX_SAFE_INTEGER) ||
        a.title.localeCompare(b.title),
    )

  return (
    <div className="flex min-h-full flex-col items-center">
      {/* Hero */}
      <section className="relative isolate w-full overflow-hidden border-b border-neutral-200/80 bg-card/60 px-4 py-10 sm:px-6 lg:py-12 dark:border-neutral-800/80 dark:bg-emerald-950">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.14),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.08),transparent_50%)] dark:hidden"
        />
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-3 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-600/30 bg-emerald-100/80 px-3 py-1 font-geist-mono text-xs font-medium text-emerald-900 dark:border-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-200">
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>
              {totalGuides} Study Guides · {walkthroughs.length} Solution
              Walkthroughs
            </span>
          </div>
          <h1 className="font-clash-display text-3xl font-bold tracking-tight sm:text-5xl dark:text-emerald-100">
            Wiki &amp; Study Guides
          </h1>
          <p className="max-w-2xl text-sm text-neutral-600 sm:text-base dark:text-emerald-200/80">
            Linux (LFCS) and Kubernetes (CKAD) reference guides first, followed
            by searchable step-by-step solution walkthroughs paired with live
            container, Linux VM, and k3s terminals.
          </p>
        </div>
      </section>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-4 py-10 sm:px-6">
        {/* Section 1: Featured Study Guides */}
        <section id="study-guides" aria-labelledby="study-guides-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <GraduationCap
                  className="size-5 text-emerald-700 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <h2
                  id="study-guides-heading"
                  className="font-clash-display text-2xl font-bold text-neutral-950 dark:text-neutral-50"
                >
                  Featured Study Guides
                </h2>
              </div>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                High-frequency command cheat sheets and domain references mapped
                to the official LFCS and CKAD certification syllabi.
              </p>
            </div>
            <Link
              href="/tracks"
              prefetch={true}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 underline-offset-4 transition-colors hover:text-emerald-800 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              <span>Explore Certification Tracks</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-6 flex flex-col gap-8">
            {studyGuideGroups.map((group) => (
              <div
                key={group.key}
                data-study-guide-group={group.key}
                className="flex flex-col gap-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200/80 pb-2 dark:border-neutral-800">
                  <h3 className="font-clash-display text-lg font-bold text-neutral-950 dark:text-neutral-50">
                    {group.heading}{" "}
                    <span className="font-geist-mono text-sm font-normal text-neutral-500 dark:text-neutral-400">
                      ({group.guides.length})
                    </span>
                  </h3>
                  {group.trackSlug ? (
                    <Link
                      href={`/tracks/${group.trackSlug}`}
                      prefetch={true}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 underline-offset-4 transition-colors hover:text-emerald-800 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
                    >
                      <span>Explore {group.trackCode} Track</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {group.guides.map((guide) => (
                    <Link
                      key={guide.slug}
                      href={`/wiki/${guide.slug}`}
                      prefetch={true}
                      className="group block focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                    >
                      <Card className="flex h-full flex-col justify-between gap-4 border border-neutral-200/90 p-5 transition-colors group-hover:border-emerald-600/40 group-hover:bg-emerald-50/30 dark:border-neutral-800 dark:group-hover:border-emerald-500/40 dark:group-hover:bg-emerald-950/20">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2.5 py-0.5 font-clash-display text-[11px] font-semibold tracking-wide text-emerald-800 uppercase dark:border-emerald-500/35 dark:bg-emerald-950/70 dark:text-emerald-300">
                              <BookOpen className="size-3" aria-hidden="true" />
                              <span>
                                {guide.trackCode
                                  ? `${guide.trackCode} Study Guide`
                                  : "Study Guide"}
                              </span>
                            </span>
                            <div className="flex items-center gap-2 font-geist-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                              {guide.weight !== undefined ? (
                                <span>{guide.weight}% exam weight</span>
                              ) : null}
                              {guide.problemCount !== undefined &&
                              guide.problemCount > 0 ? (
                                <span>· {guide.problemCount} labs</span>
                              ) : null}
                            </div>
                          </div>

                          <h4 className="font-clash-display text-lg leading-snug font-bold text-neutral-950 transition-colors group-hover:text-emerald-700 dark:text-neutral-50 dark:group-hover:text-emerald-300">
                            {guide.title}
                          </h4>

                          <p className="line-clamp-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                            {guide.description}
                          </p>
                        </div>

                        <div className="flex items-center justify-between border-t border-neutral-200/70 pt-3 text-xs dark:border-neutral-800">
                          <span className="text-neutral-500 dark:text-neutral-400">
                            Updated{" "}
                            {moment(guide.lastEdited).format("MMM D, YYYY")}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 transition-transform group-hover:translate-x-0.5 dark:text-emerald-400">
                            <span>Read guide</span>
                            <ArrowRight
                              className="size-3.5"
                              aria-hidden="true"
                            />
                          </span>
                        </div>
                      </Card>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: Solution Walkthroughs & Editorials */}
        <section
          id="walkthroughs"
          aria-labelledby="walkthroughs-heading"
          className="border-t border-neutral-200/80 pt-10 dark:border-neutral-800"
        >
          <div className="mb-5">
            <div className="flex items-center gap-2">
              <Terminal
                className="size-5 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              <h2
                id="walkthroughs-heading"
                className="font-clash-display text-2xl font-bold text-neutral-950 dark:text-neutral-50"
              >
                Solution Walkthroughs &amp; Editorials
              </h2>
            </div>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              Step-by-step verified solutions for every problem. Unsolved
              walkthroughs require explicit confirmation before revealing
              spoilers.
            </p>
          </div>

          <WikiWalkthroughsBrowser
            items={[...searchableGuides, ...walkthroughs]}
          />
        </section>
      </main>

      <Footer className="mt-12" />
    </div>
  )
}
