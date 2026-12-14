import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "unwrap-the-present"

const config: ProblemConfig = {
  id: 59,
  slug: SLUG,
  title: "Unwrap the Present",
  description: `Grandma learned what a tarball is. Your birthday will never be the same. 🎁`,
  difficulty: "easy",
  tags: ["archives"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `tar -xzf present.tar.gz && rm present.tar.gz`,
    },
    {
      testcase: "all",
      pass: true,
      input: `gunzip -c present.tar.gz | tar -xf - && rm present.tar.gz`,
    },
    {
      testcase: "all",
      pass: true,
      input: `gunzip present.tar.gz\ntar -xf present.tar\nrm present.tar`,
    },
    {
      // Trap: forgot to remove present.tar.gz
      testcase: "all",
      pass: false,
      input: `tar -xzf present.tar.gz`,
    },
    {
      // Trap: left intermediate present.tar behind
      testcase: "all",
      pass: false,
      input: `gunzip present.tar.gz && tar -xf present.tar`,
    },
    {
      // Trap: mv unwrapped/* . skips hidden files (.money-for-you.txt, .cookies/)
      testcase: "all",
      pass: false,
      input: `mkdir unwrapped && tar -xzf present.tar.gz -C unwrapped && mv unwrapped/* . && rm -rf unwrapped present.tar.gz`,
    },
  ],
}

export default config
