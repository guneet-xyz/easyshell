import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "wipe-that-folder"

const config: ProblemConfig = {
  id: 8,
  slug: SLUG,
  title: "Wipe That Folder",
  description: `A whole folder needs to be erased. Make sure it’s gone—completely! 🚮`,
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
      input: `rm -r logs`,
    },
    {
      testcase: "all",
      pass: true,
      input: `rm -rf /home/logs`,
    },
    {
      // Trap: trailing wildcard leaves logs/ itself and hidden .hidden.log behind
      testcase: "all",
      pass: false,
      input: `rm -rf logs/*`,
    },
    {
      // Trap: deleting *.log everywhere touches system/ and user/ and leaves logs/ behind
      testcase: "all",
      pass: false,
      input: `find . -type f -name '*.log' -delete`,
    },
  ],
}

export default config
