import type { MDXComponents } from "mdx/types"

import { ProblemLink } from "@/components/problem-link/server"
import { WikiLinkBase } from "@/components/wiki-link"
import { ConceptLink } from "@/components/wiki-link/concept-dialog"
import { renderServerMdx } from "@/lib/server/mdx"
import { getWikiMetadata } from "@/lib/server/wiki"
import { customComponents } from "@/mdx-components"

async function ServerWikiLink({
  slug,
  children,
}: {
  slug: string
  children?: React.ReactNode
}) {
  const metadata = await getWikiMetadata(slug)
  return (
    <WikiLinkBase slug={slug} metadata={metadata}>
      {children}
    </WikiLinkBase>
  )
}

export const wikiMdxComponents: MDXComponents = {
  ...customComponents,
  a: ({ children, href }) => {
    const isExternal =
      typeof href === "string" &&
      (href.startsWith("http://") || href.startsWith("https://"))
    return (
      <a
        href={href}
        target={isExternal ? "_blank" : undefined}
        rel={isExternal ? "noopener noreferrer" : undefined}
        className="font-medium text-emerald-700 underline decoration-emerald-700/40 underline-offset-4 transition-colors hover:text-emerald-800 focus-visible:rounded-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-emerald-400 dark:decoration-emerald-500/40 dark:hover:text-emerald-300"
      >
        {children}
      </a>
    )
  },
  h1: ({ children }) => (
    <h2 className="mt-8 mb-3 font-clash-display text-2xl font-bold tracking-tight text-neutral-950 first:mt-0 dark:text-neutral-50">
      {children}
    </h2>
  ),
  h2: ({ children }) => (
    <h2 className="mt-8 mb-3 font-clash-display text-2xl font-bold tracking-tight text-neutral-950 first:mt-0 dark:text-neutral-50">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-6 mb-2 font-clash-display text-lg font-semibold text-neutral-900 dark:text-neutral-100">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="my-3 text-[15px] leading-7 text-neutral-700 dark:text-neutral-300">
      {children}
    </p>
  ),
  ul: ({ children }) => (
    <ul className="my-3 list-disc space-y-1.5 pl-6">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-3 list-decimal space-y-1.5 pl-6">{children}</ol>
  ),
  li: ({ children }) => (
    <li className="text-[15px] leading-7 text-neutral-700 dark:text-neutral-300">
      {children}
    </li>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-neutral-950 dark:text-neutral-100">
      {children}
    </strong>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-4 rounded-r-md border-l-4 border-emerald-600/60 bg-neutral-100/90 px-4 py-2.5 text-sm leading-relaxed text-neutral-800 dark:border-emerald-500/60 dark:bg-neutral-900/80 dark:text-neutral-200 gruvbox:border-amber-400/70">
      {children}
    </blockquote>
  ),
  ProblemLink: ({ slug }: { slug: string }) => <ProblemLink slug={slug} />,
  WikiLink: ({
    slug,
    children,
  }: {
    slug: string
    children?: React.ReactNode
  }) => <ServerWikiLink slug={slug}>{children}</ServerWikiLink>,
  ConceptLink: ({
    slug,
    children,
  }: {
    slug: string
    children?: React.ReactNode
  }) => <ConceptLink slug={slug}>{children}</ConceptLink>,
}

export async function Markdown({ source }: { source: string }) {
  return renderServerMdx(source, wikiMdxComponents)
}
