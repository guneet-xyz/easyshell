import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "backup-before-you-wreck"

const config: ProblemConfig = {
  id: 48,
  slug: SLUG,
  title: "Backup Before You Wreck",
  description: `Your boss learned about backups. From you. The hard way. 💾`,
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
      input: `cp -r project project.bak`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cp -a project project.bak`,
    },
    {
      testcase: "all",
      pass: true,
      input: `mkdir project.bak && tar -C project -cf - . | tar -C project.bak -xf -`,
    },
    {
      // Trap: project/* skips hidden files and hidden directories (.gitignore, .config/, .vscode/)
      testcase: "all",
      pass: false,
      input: `mkdir project.bak && cp -r project/* project.bak/`,
    },
    {
      // Trap: pre-creating project.bak/ and copying project into it nests project.bak/project/
      testcase: "all",
      pass: false,
      input: `mkdir project.bak && cp -r project project.bak`,
    },
    {
      // Trap: unquoted command substitution breaks on filenames/dirs with spaces
      testcase: "all",
      pass: false,
      input: `for f in $(find project -type f); do mkdir -p "$(dirname "project.bak/\${f#project/}")" && cp "$f" "project.bak/\${f#project/}"; done`,
    },
    {
      // Trap: mv destroys the original project/ directory
      testcase: "all",
      pass: false,
      input: `mv project project.bak`,
    },
  ],
}

export default config
