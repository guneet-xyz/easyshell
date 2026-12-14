import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "shout-it-out"

const config: ProblemConfig = {
  id: 37,
  slug: SLUG,
  title: "Shout It Out",
  description: `Marketing wants the announcement LOUDER. Much LOUDER. 📢`,
  difficulty: "easy",
  tags: ["text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `tr 'a-z' 'A-Z' < announcement.txt > shouted.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat announcement.txt | tr '[:lower:]' '[:upper:]' > shouted.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{ print toupper($0) }' announcement.txt > shouted.txt`,
    },
    {
      // Trap: copying without uppercasing
      testcase: "all",
      pass: false,
      input: `cp announcement.txt shouted.txt`,
    },
    {
      // Trap: tr does not accept a filename argument
      testcase: "all",
      pass: false,
      input: `tr 'a-z' 'A-Z' announcement.txt > shouted.txt`,
    },
    {
      // Trap: dropping blank lines loses formatting
      testcase: "all",
      pass: false,
      input: `tr 'a-z' 'A-Z' < announcement.txt | sed '/^$/d' > shouted.txt`,
    },
  ],
}

export default config
