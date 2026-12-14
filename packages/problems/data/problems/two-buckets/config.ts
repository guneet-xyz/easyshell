import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "two-buckets"

const config: ProblemConfig = {
  id: 29,
  slug: SLUG,
  title: "Two Buckets",
  description: `Good news in one bucket, bad news in the other. Your boss only reads the first one. 🪣🪣`,
  difficulty: "medium",
  tags: ["shell-basics"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `./deploy.sh > deploy.out 2> deploy.err`,
    },
    {
      testcase: "all",
      pass: true,
      input: `./deploy.sh 2>deploy.err >deploy.out`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sh /home/deploy.sh 1>/home/deploy.out 2>/home/deploy.err`,
    },
    {
      // Trap: merging both streams into deploy.out with 2>&1
      testcase: "all",
      pass: false,
      input: `./deploy.sh > deploy.out 2>&1`,
    },
    {
      // Trap: appending with >> and 2>> preserves stale logs from previous deploy
      testcase: "all",
      pass: false,
      input: `./deploy.sh >> deploy.out 2>> deploy.err`,
    },
    {
      // Trap: wrong redirection order 2>&1 > deploy.out
      testcase: "all",
      pass: false,
      input: `./deploy.sh 2>&1 > deploy.out`,
    },
    {
      // Trap: swapped buckets
      testcase: "all",
      pass: false,
      input: `./deploy.sh > deploy.err 2> deploy.out`,
    },
  ],
}

export default config
