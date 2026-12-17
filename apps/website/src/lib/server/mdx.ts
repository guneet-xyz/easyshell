import accesslog from "highlight.js/lib/languages/accesslog"
import apache from "highlight.js/lib/languages/apache"
import awk from "highlight.js/lib/languages/awk"
import dns from "highlight.js/lib/languages/dns"
import dockerfile from "highlight.js/lib/languages/dockerfile"
import http from "highlight.js/lib/languages/http"
import nginx from "highlight.js/lib/languages/nginx"
import properties from "highlight.js/lib/languages/properties"
import { common } from "lowlight"
import type { MDXComponents } from "mdx/types"
import type { MDXRemoteSerializeResult } from "next-mdx-remote"
import { serialize } from "next-mdx-remote/serialize"
import React from "react"
import * as jsxRuntime from "react/jsx-runtime"
import rehypeHighlight, {
  type Options as RehypeHighlightOptions,
} from "rehype-highlight"

/**
 * Shared syntax-highlighting configuration for all MDX content (problem
 * statements, hints, editorials, LFCS study guides, and mock exam prompts).
 *
 * - `detect: false` keeps plain unfenced-language blocks (` ``` `) as crisp
 *   monospace text instead of mis-guessing arbitrary shell output.
 * - `rehype-highlight` v7 ignores unregistered languages cleanly without
 *   throwing, so custom/unlisted fence labels degrade to plain monospace code.
 * - `plainText` skips highlighting for raw data/output fences (`csv`, `stdout`,
 *   `text`, etc.).
 */
export const REHYPE_HIGHLIGHT_OPTIONS: Readonly<RehypeHighlightOptions> = {
  detect: false,
  languages: {
    ...common,
    accesslog,
    apache,
    awk,
    dns,
    dockerfile,
    http,
    nginx,
    properties,
  },
  aliases: {
    ini: ["conf", "cfg", "systemd", "service"],
    bash: ["env", "dotenv"],
  },
  plainText: ["text", "txt", "plain", "plaintext", "stdout", "csv"],
}

// Instantiate the stateless lowlight tree transform once per server process so
// we don't re-register ~45 grammars on every request.
const highlightTreeTransform = rehypeHighlight(REHYPE_HIGHLIGHT_OPTIONS)

export function rehypeSyntaxHighlight() {
  return highlightTreeTransform
}

export const MDX_SERIALIZE_OPTIONS = {
  mdxOptions: {
    rehypePlugins: [rehypeSyntaxHighlight],
  },
}

export async function serializeMdx(
  source: string,
): Promise<MDXRemoteSerializeResult> {
  if (typeof source !== "string") {
    throw new TypeError("MDX source must be a string")
  }

  return serialize(source, MDX_SERIALIZE_OPTIONS)
}

/**
 * Compiles and evaluates MDX on the server using the application's own
 * `react/jsx-runtime` (which Next.js 16 binds to the active RSC runtime).
 *
 * Unlike `next-mdx-remote/rsc` (whose CJS `jsx-runtime.cjs` resolves an
 * external React 18 runtime that clashes with Next.js 16's RSC React element
 * symbol), this renders 100% real SSR HTML with zero React element mismatches
 * while keeping `next-mdx-remote`'s `blockJS` / `blockDangerousJS` guards.
 */
export async function renderServerMdx(
  source: string,
  components: MDXComponents = {},
): Promise<React.ReactElement> {
  if (typeof source !== "string") {
    throw new TypeError("MDX source must be a string")
  }

  const { compiledSource, frontmatter, scope } = await serialize(
    source,
    MDX_SERIALIZE_OPTIONS,
    true,
  )

  const opts = {
    Fragment: jsxRuntime.Fragment,
    jsx: jsxRuntime.jsx,
    jsxs: jsxRuntime.jsxs,
    jsxDEV: (
      type: Parameters<typeof jsxRuntime.jsx>[0],
      props: Parameters<typeof jsxRuntime.jsx>[1],
      key: Parameters<typeof jsxRuntime.jsx>[2],
      isStaticChildren?: boolean,
    ) =>
      isStaticChildren
        ? jsxRuntime.jsxs(type, props, key)
        : jsxRuntime.jsx(type, props, key),
  }

  const fullScope: Record<string, unknown> = Object.assign(
    { opts },
    { frontmatter },
    scope,
  )
  const keys = Object.keys(fullScope)
  const values = Object.values(fullScope)

  const hydrateFn = Reflect.construct(
    Function,
    keys.concat(compiledSource),
  ) as (...args: Array<unknown>) => {
    default: React.ComponentType<{ components?: MDXComponents }>
  }
  const Content = hydrateFn.apply(hydrateFn, values).default
  return React.createElement(Content, { components })
}
