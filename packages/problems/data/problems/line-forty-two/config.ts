import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "line-forty-two"

const config: ProblemConfig = {
  id: 38,
  slug: SLUG,
  title: "Line Forty-Two",
  description: `The answer to life, the universe and everything is on line 42. Obviously. 🌌`,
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
      input: `sed -n '42p' guide.txt > answer.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `head -n 42 guide.txt | tail -n 1 > answer.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk 'NR == 42' guide.txt > answer.txt`,
    },
    {
      // Trap: head -n 42 writes lines 1 through 42 instead of only line 42
      testcase: "all",
      pass: false,
      input: `head -n 42 guide.txt > answer.txt`,
    },
    {
      // Trap: tail -n 42 | head -n 1 gets the 42nd line from the END, not the start
      testcase: "all",
      pass: false,
      input: `tail -n 42 guide.txt | head -n 1 > answer.txt`,
    },
    {
      // Trap: grepping for "answer" hits decoy lines
      testcase: "all",
      pass: false,
      input: `grep -i 'answer' guide.txt > answer.txt`,
    },
    {
      // Trap: unquoted command substitution collapses leading & internal spaces
      testcase: "all",
      pass: false,
      input: `echo $(sed -n '42p' guide.txt) > answer.txt`,
    },
  ],
}

export default config
