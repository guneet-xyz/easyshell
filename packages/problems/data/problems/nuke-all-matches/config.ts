import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "nuke-all-matches"

const config: ProblemConfig = {
  id: 9,
  slug: SLUG,
  title: "Nuke All Matches",
  description: `Some files are just junk, and they’re everywhere! Find them all and wipe them out. 💥`,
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
      input: `find . -type f -name '*.log' -exec rm {} +`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find /home -type f -name '*.log' -delete`,
    },
    {
      // Trap: BusyBox sh has no globstar (**), so **/*.log only matches one level deep
      testcase: "all",
      pass: false,
      input: `rm -f *.log **/*.log`,
    },
    {
      // Trap: wiping logs/ destroys non-.log files inside logs/ and leaves other .log files behind
      testcase: "all",
      pass: false,
      input: `rm -rf logs`,
    },
    {
      // Trap: unquoted command substitution breaks on "logs/2024/crash report.log"
      testcase: "all",
      pass: false,
      input: `rm $(find . -type f -name '*.log')`,
    },
  ],
}

export default config
