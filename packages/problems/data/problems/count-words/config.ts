import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "count-words"

const config: ProblemConfig = {
  id: 21,
  slug: SLUG,
  title: "Count Words",
  description: `Count the number of words in a file.`,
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
      input: `wc -w < notes.txt > word-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat notes.txt | wc -w > word-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `wc -w notes.txt | awk '{print $1}' > word-count.txt`,
    },
    {
      // Trap: passing filename directly to wc includes "notes.txt" in the output
      testcase: "all",
      pass: false,
      input: `wc -w notes.txt > word-count.txt`,
    },
    {
      // Trap: counting lines instead of words
      testcase: "all",
      pass: false,
      input: `wc -l < notes.txt > word-count.txt`,
    },
    {
      // Trap: printing to stdout without writing /home/word-count.txt
      testcase: "all",
      pass: false,
      input: `wc -w < notes.txt`,
    },
  ],
}

export default config
