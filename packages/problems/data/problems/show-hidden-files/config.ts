import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "show-hidden-files"

const config: ProblemConfig = {
  id: 23,
  slug: SLUG,
  title: "Show Hidden Files",
  description: `Reveal all the sneaky hidden files and folders inside workspace/ and save their sorted paths.`,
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
      input: `find workspace -path '*/.*' | sort > hidden-files.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find /home/workspace -path '*/.*' | LC_ALL=C sort > /home/hidden-files.txt`,
    },
    {
      // Trap: -name '.*' misses non-dot files inside hidden directories (e.g. .hidden_folder/data.txt)
      testcase: "all",
      pass: false,
      input: `find workspace -name '.*' | sort > hidden-files.txt`,
    },
    {
      // Trap: ls -a includes ., .., and visible files, and is not recursive
      testcase: "all",
      pass: false,
      input: `ls -a workspace | sort > hidden-files.txt`,
    },
    {
      // Trap: unsorted (reversed) output
      testcase: "all",
      pass: false,
      input: `find workspace -path '*/.*' | sort -r > hidden-files.txt`,
    },
  ],
}

export default config
