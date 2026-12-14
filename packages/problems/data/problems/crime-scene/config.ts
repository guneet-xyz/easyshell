import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "crime-scene"

const config: ProblemConfig = {
  id: 56,
  slug: SLUG,
  title: "Crime Scene",
  description: `Every FATAL error has a backstory. Show the two lines before it. 🔍`,
  difficulty: "easy",
  tags: ["logs", "regex"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `grep -B 2 FATAL /home/app.log > /home/fatal-context.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat app.log | grep --before-context=2 -e FATAL > fatal-context.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -F -B2 'FATAL' app.log > /home/fatal-context.txt`,
    },
    {
      // Trap: omits before-context lines.
      testcase: "all",
      pass: false,
      input: `grep FATAL app.log > fatal-context.txt`,
    },
    {
      // Trap: grabs lines AFTER the crash (-A 2) instead of before (-B 2).
      testcase: "all",
      pass: false,
      input: `grep -A 2 FATAL app.log > fatal-context.txt`,
    },
    {
      // Trap: case-insensitive -i wrongly matches lowercase "fatal" decoys.
      testcase: "all",
      pass: false,
      input: `grep -i -B 2 fatal app.log > fatal-context.txt`,
    },
    {
      // Trap: -w (whole-word) misses uppercase "FATALITY".
      testcase: "all",
      pass: false,
      input: `grep -w -B 2 FATAL app.log > fatal-context.txt`,
    },
  ],
}

export default config
