import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "count-lines"

const config: ProblemConfig = {
  id: 20,
  slug: SLUG,
  title: "Count Lines",
  description: `Count the number of lines in a file`,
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
      input: `wc -l < notes.txt > line-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat notes.txt | wc -l > line-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `wc -l notes.txt | awk '{print $1}' > line-count.txt`,
    },
    {
      // Trap: passing filename to wc prints "<count> notes.txt" instead of only the number
      testcase: "all",
      pass: false,
      input: `wc -l notes.txt > line-count.txt`,
    },
    {
      // Trap: grep -c . skips blank lines
      testcase: "all",
      pass: false,
      input: `grep -c . notes.txt > line-count.txt`,
    },
    {
      // Trap: printing to stdout without saving /home/line-count.txt
      testcase: "all",
      pass: false,
      input: `wc -l < notes.txt`,
    },
  ],
}

export default config
