"use client"

import { MDXRemote, type MDXRemoteSerializeResult } from "next-mdx-remote"

import { ProblemLink } from "@/components/problem-link/client"
import { ConceptLink, WikiLink } from "@/components/wiki-link/client"
import { customComponents } from "@/mdx-components"

const wikiComponents: typeof customComponents = {
  ...customComponents,
  a: ({ children, href }) => (
    <a
      href={href}
      className="font-medium text-emerald-700 underline decoration-emerald-700/40 underline-offset-4 transition-colors hover:text-emerald-800 dark:text-emerald-400 dark:decoration-emerald-500/40 dark:hover:text-emerald-300"
    >
      {children}
    </a>
  ),
  h2: ({ children }) => <h2 className="mt-6 text-3xl font-bold">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-6 text-xl font-bold">{children}</h3>,
  ul: ({ children }) => (
    <ul className="list-inside list-disc pl-4">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="list-inside list-decimal pl-4">{children}</ol>
  ),
  ProblemLink: ({ slug }: { slug: string }) => <ProblemLink slug={slug} />,
  WikiLink: ({
    slug,
    children,
  }: {
    slug: string
    children?: React.ReactNode
  }) => <WikiLink slug={slug}>{children}</WikiLink>,
  ConceptLink: ({
    slug,
    children,
  }: {
    slug: string
    children?: React.ReactNode
  }) => <ConceptLink slug={slug}>{children}</ConceptLink>,
}

export default function MarkdownClient({
  source,
}: {
  source: MDXRemoteSerializeResult
}) {
  return <MDXRemote {...source} components={wikiComponents} />
}
