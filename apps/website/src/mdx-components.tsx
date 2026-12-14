import type { MDXComponents } from "mdx/types"

import { CodeBlock } from "@/components/markdown/code-block"
import { cn } from "@/lib/utils"

export const customComponents: MDXComponents = {
  h1: ({ children }) => (
    <h1 className="mt-6 text-xl font-bold first:mt-0">{children}</h1>
  ),
  p: ({ children }) => (
    <p className="text-md my-2 text-neutral-700 dark:text-neutral-300">
      {children}
    </p>
  ),
  pre: ({ children, ...props }) => <CodeBlock {...props}>{children}</CodeBlock>,
  code: ({ children, className, ...props }) => (
    <code
      className={cn(
        "rounded-md border border-neutral-200/90 bg-neutral-100 px-1.5 py-0.5 font-geist-mono text-sm text-neutral-900 dark:border-transparent dark:bg-neutral-800 dark:text-neutral-100",
        className,
      )}
      {...props}
    >
      {children}
    </code>
  ),
  li: ({ children }) => (
    <li className="my-1 text-neutral-700 dark:text-neutral-300">{children}</li>
  ),
  ul: ({ children }) => <ul className="list-disc pl-4">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-4">{children}</ol>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-4 border-neutral-500 bg-neutral-100 p-2 pl-3 text-sm dark:border-neutral-600 dark:bg-neutral-800/80 dark:text-neutral-200 gruvbox:border-amber-400/70">
      {children}
    </blockquote>
  ),
}

export function useMDXComponents(components: MDXComponents): MDXComponents {
  return {
    ...customComponents,
    ...components,
  }
}
