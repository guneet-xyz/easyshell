import type { MDXComponents } from "mdx/types"

export const customComponents: MDXComponents = {
  h1: ({ children }) => (
    <h1 className="mt-6 text-xl font-bold first:mt-0">{children}</h1>
  ),
  p: ({ children }) => (
    <p className="text-md my-2 dark:text-neutral-300">{children}</p>
  ),
  pre: ({ children }) => (
    <div className="text-md group relative m-4">
      <pre className="overflow-x-auto rounded-md border border-neutral-700/60 bg-neutral-900 p-4 text-neutral-100 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100 [&>code]:rounded-none [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit dark:[&>code]:bg-transparent dark:[&>code]:text-inherit">
        {children}
      </pre>
    </div>
  ),
  code: ({ children, className }) => {
    const language = className?.replace("language-", "")
    return (
      <>
        {language && (
          <p className="absolute top-0 right-0 rounded-tr-md rounded-bl-md bg-neutral-700 px-2 py-0.5 text-xs text-neutral-100 opacity-0 transition-opacity group-hover:opacity-100">
            {language}
          </p>
        )}
        <code className="rounded-md bg-neutral-200 px-1.5 py-0.5 text-sm dark:bg-neutral-800 dark:text-neutral-100">
          {children}
        </code>
      </>
    )
  },
  li: ({ children }) => (
    <li className="my-1 dark:text-neutral-300">{children}</li>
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
