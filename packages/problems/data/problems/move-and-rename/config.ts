import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "move-and-rename"

const config: ProblemConfig = {
  id: 5,
  slug: SLUG,
  title: "Move And Rename",
  description: `Sometimes, files end up in the wrong place with the wrong name.`,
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
      input: `mv index.htlm index.html`,
    },
    {
      testcase: "all",
      pass: true,
      input: `mv /home/index.htlm /home/index.html`,
    },
    {
      // Trap: cp leaves index.htlm behind
      testcase: "all",
      pass: false,
      input: `cp index.htlm index.html`,
    },
    {
      // Trap: deleting and touching loses original HTML content
      testcase: "all",
      pass: false,
      input: `rm index.htlm && touch index.html`,
    },
  ],
}

export default config
