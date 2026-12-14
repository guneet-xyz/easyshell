import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "count-files"

const config: ProblemConfig = {
  id: 19,
  slug: SLUG,
  title: "Count Files",
  description: `Count every regular file (including hidden ones) inside workspace/ and save the total.`,
  difficulty: "easy",
  tags: ["files", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `find workspace -type f | wc -l > file-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find /home/workspace -type f | wc -l > /home/file-count.txt`,
    },
    {
      // Trap: omitting -type f counts directories too (52 instead of 37)
      testcase: "all",
      pass: false,
      input: `find workspace | wc -l > file-count.txt`,
    },
    {
      // Trap: skipping hidden files and hidden directories (29 instead of 37)
      testcase: "all",
      pass: false,
      input: `find workspace -type f ! -path '*/.*' | wc -l > file-count.txt`,
    },
    {
      // Trap: non-recursive ls misses subdirectories and hidden files
      testcase: "all",
      pass: false,
      input: `ls -1 workspace | wc -l > file-count.txt`,
    },
  ],
}

export default config
