import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "grep-version"

const config: ProblemConfig = {
  id: 15,
  slug: SLUG,
  title: "Grep Version",
  description: `Extract the version of your Python package.`,
  difficulty: "medium",
  tags: ["regex", "files", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `grep -oP '\\d+\\.\\d+\\.\\d+' "$(find . -name __about__.py)" > version.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat "$(find /home -name __about__.py)" | grep -oE '[0-9]+\\.[0-9]+\\.[0-9]+' > /home/version.txt`,
    },
    {
      // Trap: unquoted $(find ...) breaks on spaces in `parrot party`
      testcase: "all",
      pass: false,
      input: `grep -oE '[0-9]+\\.[0-9]+\\.[0-9]+' $(find . -name __about__.py) > version.txt`,
    },
    {
      // Trap: single-digit regex misses multi-digit version segments (10.13.20)
      testcase: "all",
      pass: false,
      input: `grep -oE '[0-9]\\.[0-9]\\.[0-9]' "$(find . -name __about__.py)" > version.txt`,
    },
    {
      // Trap: omitting -o writes the entire `__version__ = "10.13.20"` line
      testcase: "all",
      pass: false,
      input: `grep -E '[0-9]+\\.[0-9]+\\.[0-9]+' "$(find . -name __about__.py)" > version.txt`,
    },
  ],
}

export default config
