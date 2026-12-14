import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "mdx-no-more"

const config: ProblemConfig = {
  id: 14,
  slug: SLUG,
  title: "Bye Bye MDX, Hello MD!",
  description: `Rename all .mdx files to .md because your plugin can't handle the fancy stuff.`,
  difficulty: "hard",
  tags: ["files", "regex", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `find . -type f -name '*.mdx' | while IFS= read -r f; do mv "$f" "\${f%.mdx}.md"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find . -type f -name '*.mdx' -exec sh -c 'for f; do mv "$f" "\${f%.mdx}.md"; done' _ {} +`,
    },
    {
      // Trap: unquoted for loop splits "mdx-docs/migration guide.mdx"
      testcase: "all",
      pass: false,
      input: `for f in $(find . -type f -name '*.mdx'); do mv "$f" "\${f%.mdx}.md"; done`,
    },
    {
      // Trap: unanchored sed replaces "mdx" inside directory name "mdx-docs/" instead of trailing .mdx
      testcase: "all",
      pass: false,
      input: `find . -type f -name '*.mdx' | while IFS= read -r f; do mv "$f" "$(printf '%s' "$f" | sed 's/mdx/md/')"; done`,
    },
    {
      // Trap: top-level glob misses all nested .mdx files
      testcase: "all",
      pass: false,
      input: `for f in *.mdx; do mv "$f" "\${f%.mdx}.md"; done`,
    },
  ],
}

export default config
