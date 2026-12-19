import { createHash } from "node:crypto"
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
  blockJS: true,
  blockDangerousJS: true,
  mdxOptions: {
    rehypePlugins: [rehypeSyntaxHighlight],
  },
}

/**
 * Maximum number of compiled MDX entries retained per server-side LRU cache.
 * Comfortably holds the static wiki (~189 pages), problem catalog (~179
 * problems), curated concepts, and exam prompts in memory while bounding heap
 * usage under unbounded or test inputs.
 */
export const MAX_MDX_CACHE_ENTRIES = 512

const MDX_CACHE_OPTIONS_TAG = "blockJS:1|blockDangerousJS:1|parseFrontmatter:0"

class BoundedAsyncLruCache<V> {
  private readonly entries = new Map<string, V>()
  private readonly inFlight = new Map<string, Promise<V>>()

  constructor(private readonly maxEntries: number) {}

  getOrLoad(key: string, loader: () => Promise<V>): Promise<V> {
    if (this.entries.has(key)) {
      const cached = this.entries.get(key)!
      // Refresh recency (Map preserves insertion order: oldest first, newest last)
      this.entries.delete(key)
      this.entries.set(key, cached)
      return Promise.resolve(cached)
    }

    const pending = this.inFlight.get(key)
    if (pending) {
      return pending
    }

    const promise = Promise.resolve()
      .then(loader)
      .then(
        (value) => {
          if (this.inFlight.get(key) === promise) {
            this.inFlight.delete(key)
            this.set(key, value)
          }
          return value
        },
        (error: unknown) => {
          if (this.inFlight.get(key) === promise) {
            this.inFlight.delete(key)
          }
          throw error
        },
      )

    this.inFlight.set(key, promise)
    return promise
  }

  private set(key: string, value: V): void {
    if (this.maxEntries <= 0) return

    if (this.entries.has(key)) {
      this.entries.delete(key)
    } else {
      while (this.entries.size >= this.maxEntries) {
        const oldestKey = this.entries.keys().next().value
        if (oldestKey === undefined) break
        this.entries.delete(oldestKey)
      }
    }

    this.entries.set(key, value)
  }

  clear(): void {
    this.entries.clear()
    this.inFlight.clear()
  }
}

type CompiledServerMdxComponent = React.ComponentType<{
  components?: MDXComponents
}>

const serializedMdxCache = new BoundedAsyncLruCache<MDXRemoteSerializeResult>(
  MAX_MDX_CACHE_ENTRIES,
)
const serverMdxComponentCache =
  new BoundedAsyncLruCache<CompiledServerMdxComponent>(MAX_MDX_CACHE_ENTRIES)

function buildMdxCacheKey(mode: "serialize" | "rsc", source: string): string {
  const envMode = process.env.NODE_ENV === "production" ? "prod" : "dev"
  const hash = createHash("sha256")
    .update(mode)
    .update("\0")
    .update(envMode)
    .update("\0")
    .update(MDX_CACHE_OPTIONS_TAG)
    .update("\0")
    .update(source)
    .digest("hex")
  return `${mode}:${envMode}:${hash}`
}

/**
 * Clears all in-memory compiled MDX caches. Intended for test isolation.
 */
export function clearMdxCache(): void {
  serializedMdxCache.clear()
  serverMdxComponentCache.clear()
}

export async function serializeMdx(
  source: string,
): Promise<MDXRemoteSerializeResult> {
  if (typeof source !== "string") {
    throw new TypeError("MDX source must be a string")
  }

  const key = buildMdxCacheKey("serialize", source)
  return serializedMdxCache.getOrLoad(key, () =>
    serialize(source, MDX_SERIALIZE_OPTIONS),
  )
}

const MDX_RSC_JSX_OPTS = Object.freeze({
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
})

async function compileServerMdxComponent(
  source: string,
): Promise<CompiledServerMdxComponent> {
  const { compiledSource, frontmatter, scope } = await serialize(
    source,
    MDX_SERIALIZE_OPTIONS,
    true,
  )

  const fullScope: Record<string, unknown> = Object.assign(
    { opts: MDX_RSC_JSX_OPTS },
    { frontmatter },
    scope,
  )
  const keys = Object.keys(fullScope)
  const values = Object.values(fullScope)

  const hydrateFn = Reflect.construct(
    Function,
    keys.concat(compiledSource),
  ) as (...args: Array<unknown>) => {
    default: CompiledServerMdxComponent
  }
  return hydrateFn.apply(hydrateFn, values).default
}

/**
 * Compiles and evaluates MDX on the server using the application's own
 * `react/jsx-runtime` (which Next.js 16 binds to the active RSC runtime).
 *
 * Unlike `next-mdx-remote/rsc` (whose CJS `jsx-runtime.cjs` resolves an
 * external React 18 runtime that clashes with Next.js 16's RSC React element
 * symbol), this renders 100% real SSR HTML with zero React element mismatches
 * while keeping `next-mdx-remote`'s `blockJS` / `blockDangerousJS` guards.
 *
 * The compiled MDXContent component function is cached in a bounded LRU map
 * keyed by SHA-256 of the source; fresh React elements are instantiated on each
 * call so dynamic `components` props are always honored.
 */
export async function renderServerMdx(
  source: string,
  components: MDXComponents = {},
): Promise<React.ReactElement> {
  if (typeof source !== "string") {
    throw new TypeError("MDX source must be a string")
  }

  const key = buildMdxCacheKey("rsc", source)
  const Content = await serverMdxComponentCache.getOrLoad(key, () =>
    compileServerMdxComponent(source),
  )
  return React.createElement(Content, { components })
}
