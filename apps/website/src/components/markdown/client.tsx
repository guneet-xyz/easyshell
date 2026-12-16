"use client"

import { MDXRemote, type MDXRemoteSerializeResult } from "next-mdx-remote"

import { ConceptLink, WikiLink } from "@/components/wiki-link/client"
import { customComponents } from "@/mdx-components"

const markdownComponents: typeof customComponents = {
  ...customComponents,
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
  return <MDXRemote {...source} components={markdownComponents} />
}
