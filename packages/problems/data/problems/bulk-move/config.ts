import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "bulk-move"

const config: ProblemConfig = {
  id: 6,
  slug: SLUG,
  title: "Bulk Move",
  description: `A scattered mess of log files? Gather them all into one place while leaving everything else untouched! 📂`,
  difficulty: "easy",
  tags: ["files"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `mkdir -p logs && find . -type f -name '*.log' ! -path './logs/*' -exec mv {} logs/ \\;`,
    },
    {
      testcase: "all",
      pass: true,
      input: `mkdir -p logs && find . -type f -name '*.log' ! -path './logs/*' | while IFS= read -r f; do mv "$f" logs/; done`,
    },
    {
      // Trap: top-level glob misses all nested .log files
      testcase: "all",
      pass: false,
      input: `mkdir -p logs && mv *.log logs/`,
    },
    {
      // Trap: unquoted command substitution splits filenames with spaces ("auth debug.log")
      testcase: "all",
      pass: false,
      input: `mkdir -p logs && mv $(find . -type f -name '*.log' ! -path './logs/*') logs/`,
    },
    {
      // Trap: copying leaves original .log files behind
      testcase: "all",
      pass: false,
      input: `mkdir -p logs && find . -type f -name '*.log' ! -path './logs/*' -exec cp {} logs/ \\;`,
    },
  ],
}

export default config
