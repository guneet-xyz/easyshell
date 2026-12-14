import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "rm-that-file"

const config: ProblemConfig = {
  id: 7,
  slug: SLUG,
  title: "Remove That File",
  description: `A single file is standing in the way—time to delete it and clear the clutter! 🗑️`,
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
      input: `rm logs.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `rm -f /home/logs.txt`,
    },
    {
      // Trap: wildcard accidentally deletes logs-backup.txt too
      testcase: "all",
      pass: false,
      input: `rm logs*`,
    },
    {
      // Trap: deleting everything wipes readme.txt and config.yaml
      testcase: "all",
      pass: false,
      input: `rm -f *`,
    },
  ],
}

export default config
