import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "find-that-file"

const config: ProblemConfig = {
  id: 3,
  slug: SLUG,
  title: "Find That File",
  description: `Hunt down every target.txt file in the workspace and save their sorted paths—no more guessing where they're hiding! 🔍`,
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
      input: `find workspace -type f -name target.txt | sort > found.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find /home/workspace -type f -name target.txt | LC_ALL=C sort > /home/found.txt`,
    },
    {
      // Trap: overly broad glob includes not-target.txt and target.txt.bak
      testcase: "all",
      pass: false,
      input: `find workspace -type f -name '*target*' | sort > found.txt`,
    },
    {
      // Trap: unsorted (reversed) output
      testcase: "all",
      pass: false,
      input: `find workspace -type f -name target.txt | sort -r > found.txt`,
    },
    {
      // Trap: basenames only without directory paths
      testcase: "all",
      pass: false,
      input: `find workspace -type f -name target.txt -exec basename {} \\; | sort > found.txt`,
    },
  ],
}

export default config
