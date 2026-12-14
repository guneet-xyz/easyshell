import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "backwards-day"

const config: ProblemConfig = {
  id: 40,
  slug: SLUG,
  title: "Backwards Day",
  description: `A spy wrote this message backwards. And upside down. Of course they did. 🕵️`,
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
      input: `tac message.txt | rev > decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `rev message.txt | tac > decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `rev < message.txt | sed -n '1!G;h;$p' > decoded.txt`,
    },
    {
      // Trap: only reverses characters, leaves lines upside down
      testcase: "all",
      pass: false,
      input: `rev message.txt > decoded.txt`,
    },
    {
      // Trap: only reverses line order, leaves characters backwards
      testcase: "all",
      pass: false,
      input: `tac message.txt > decoded.txt`,
    },
    {
      // Trap: drops blank lines
      testcase: "all",
      pass: false,
      input: `tac message.txt | rev | sed '/^$/d' > decoded.txt`,
    },
  ],
}

export default config
