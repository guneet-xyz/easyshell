import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "move-that-file"

const config: ProblemConfig = {
  id: 4,
  slug: SLUG,
  title: "Move That File",
  description: `Move a file from one location to another—because sometimes, things just need to be somewhere else. 🚀`,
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
      input: `mkdir -p datadir && mv payload.json datadir/`,
    },
    {
      testcase: "all",
      pass: true,
      input: `mkdir datadir && mv payload.json datadir/payload.json`,
    },
    {
      // Trap: moving without creating datadir/ first renames payload.json to a regular file named datadir
      testcase: "all",
      pass: false,
      input: `mv payload.json datadir`,
    },
    {
      // Trap: copying leaves the original payload.json behind
      testcase: "all",
      pass: false,
      input: `mkdir -p datadir && cp payload.json datadir/payload.json`,
    },
    {
      // Trap: creating an empty placeholder instead of moving real contents
      testcase: "all",
      pass: false,
      input: `mkdir -p datadir && rm payload.json && touch datadir/payload.json`,
    },
  ],
}

export default config
