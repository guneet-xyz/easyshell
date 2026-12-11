import moment from "moment"
import type { Metadata } from "next"
import Link from "next/link"

import { Footer } from "@/components/footer"
import { Card } from "@/components/ui/card"
import { getWikiPages } from "@/lib/server/wiki"

export const metadata: Metadata = {
  title: "Wiki",
  description:
    "Linux, Bash, and shell command editorials and reference guides on easyshell.",
  alternates: {
    canonical: "/wiki",
  },
}

export default async function Page() {
  const pages = await getWikiPages()

  return (
    <div className="flex h-full flex-col items-center gap-8">
      <div
        className="w-full bg-gray-50 p-10 lg:p-10 dark:bg-emerald-950"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4' viewBox='0 0 4 4'%3E%3Cpath fill='%239C92AC' fill-opacity='0.4' d='M1 3h1v1H1V3zm2-2h1v1H3V1z'%3E%3C/path%3E%3C/svg%3E")`,
        }}
      >
        <h1 className="text-center font-clash-display text-3xl font-bold lg:text-6xl dark:text-emerald-100">
          Wiki
        </h1>
      </div>
      <div className="flex w-2/3 flex-col gap-4">
        {pages.map((page) => (
          <WikiPageCard key={page.slug} page={page} />
        ))}
      </div>
      <Footer className="mt-auto" />
    </div>
  )
}

function WikiPageCard({
  page,
}: {
  page: Awaited<ReturnType<typeof getWikiPages>>[number]
}) {
  if (page.type === "editorial" || page.type === "guide") {
    return (
      <WikiEntryCard
        title={page.title}
        slug={page.slug}
        lastEdited={page.lastEdited}
        label={page.type === "guide" ? "STUDY GUIDE" : "EDITORIAL"}
      />
    )
  }
  return null
}

async function WikiEntryCard({
  title,
  lastEdited,
  slug,
  label,
}: {
  title: string
  lastEdited: Date
  slug: string
  label: string
}) {
  return (
    <Link href={`/wiki/${slug}`} prefetch={true}>
      <Card className="flex w-full flex-col gap-4 border p-4 transition-colors hover:bg-neutral-100/60 dark:hover:bg-neutral-950/60">
        <div className="flex flex-col justify-center">
          <div className="font-clash-display text-4xl font-bold">{title}</div>
          <div className="flex justify-between font-clash-display text-neutral-500">
            <div>{moment(lastEdited).format("MMMM Do YYYY")}</div>
            <div>{label}</div>
          </div>
        </div>
      </Card>
    </Link>
  )
}
