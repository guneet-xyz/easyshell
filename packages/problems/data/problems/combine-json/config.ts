import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "combine-json"

const config: ProblemConfig = {
  id: 17,
  slug: SLUG,
  title: "Combine multiple JSON files",
  description: `Combine a pile of product JSONs.`,
  difficulty: "medium",
  tags: ["json", "files"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `find products -type f -name '*.json' -exec cat {} + | jq -s 'sort_by(.id)' > products.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find /home/products -type f -name '*.json' -print0 | xargs -0 cat | jq --slurp 'sort_by(.id)' > /home/products.json`,
    },
    {
      // Trap: top-level glob misses nested and spaced directories
      testcase: "all",
      pass: false,
      input: `cat products/*.json | jq -s 'sort_by(.id)' > products.json`,
    },
    {
      // Trap: unquoted command substitution breaks on spaces in `more products/13 and 14`
      testcase: "all",
      pass: false,
      input: `cat $(find products -name '*.json') | jq -s 'sort_by(.id)' > products.json`,
    },
    {
      // Trap: forgetting sort_by(.id) leaves products unsorted
      testcase: "all",
      pass: false,
      input: `find products -type f -name '*.json' -exec cat {} + | jq -s '.' > products.json`,
    },
  ],
}

export default config
