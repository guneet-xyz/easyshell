import accesslog from "highlight.js/lib/languages/accesslog"
import apache from "highlight.js/lib/languages/apache"
import awk from "highlight.js/lib/languages/awk"
import dns from "highlight.js/lib/languages/dns"
import dockerfile from "highlight.js/lib/languages/dockerfile"
import http from "highlight.js/lib/languages/http"
import nginx from "highlight.js/lib/languages/nginx"
import properties from "highlight.js/lib/languages/properties"
import { common } from "lowlight"
import type { MDXRemoteSerializeResult } from "next-mdx-remote"
import { serialize } from "next-mdx-remote/serialize"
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

function rehypeSyntaxHighlight() {
  return highlightTreeTransform
}

export async function serializeMdx(
  source: string,
): Promise<MDXRemoteSerializeResult> {
  if (typeof source !== "string") {
    throw new TypeError("MDX source must be a string")
  }

  return serialize(source, {
    mdxOptions: {
      rehypePlugins: [rehypeSyntaxHighlight],
    },
  })
}
