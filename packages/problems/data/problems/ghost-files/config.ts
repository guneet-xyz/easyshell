import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ghost-files"

const config: ProblemConfig = {
  id: 63,
  slug: SLUG,
  title: "Ghost Files",
  description: `Your project is haunted by files with nothing inside. Who you gonna call? 👻`,
  difficulty: "easy",
  tags: ["files", "storage"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `find project -type f -empty -delete`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find /home/project -type f -size 0 -exec rm {} +`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find project -type f | while IFS= read -r f; do [ -s "$f" ] || rm "$f"; done`,
    },
    {
      // Trap: omitting -type f also deletes empty directories
      testcase: "all",
      pass: false,
      input: `find project -empty -delete`,
    },
    {
      // Trap: unquoted command substitution breaks on filenames with spaces
      testcase: "all",
      pass: false,
      input: `rm $(find project -type f -empty) 2>/dev/null || true`,
    },
    {
      // Trap: top-level glob skips subdirectories and hidden files
      testcase: "all",
      pass: false,
      input: `for f in project/*; do [ -f "$f" ] && [ ! -s "$f" ] && rm "$f"; done`,
    },
    {
      // Trap: -size -2c deletes 1-byte files (boo.txt, invisible-ink.txt, scratch/newline.txt)
      testcase: "all",
      pass: false,
      input: `find project -type f -size -2c -delete`,
    },
    {
      // Trap: plain xargs rm splits filenames containing spaces
      testcase: "all",
      pass: false,
      input: `find project -type f -empty | xargs rm 2>/dev/null || true`,
    },
  ],
}

export default config
