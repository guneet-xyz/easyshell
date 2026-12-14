import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "shhh-errors"

const config: ProblemConfig = {
  id: 28,
  slug: SLUG,
  title: "Shhh, Errors",
  description: `A fortune teller who won't stop complaining. Keep the fortunes, silence the drama. 🤫`,
  difficulty: "easy",
  tags: ["shell-basics"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `./fortune-teller.sh > fortunes.txt 2>/dev/null`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sh /home/fortune-teller.sh 2>/dev/null > /home/fortunes.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `exec 2>/dev/null\n./fortune-teller.sh > fortunes.txt`,
    },
    {
      // Trap: running without saving stdout to fortunes.txt
      testcase: "all",
      pass: false,
      input: `./fortune-teller.sh`,
    },
    {
      // Trap: merging stderr into fortunes.txt with 2>&1
      testcase: "all",
      pass: false,
      input: `./fortune-teller.sh > fortunes.txt 2>&1`,
    },
    {
      // Trap: redirecting stderr into fortunes.txt and discarding stdout
      testcase: "all",
      pass: false,
      input: `./fortune-teller.sh 2> fortunes.txt >/dev/null`,
    },
    {
      // Trap: filtering by text instead of separating streams
      testcase: "all",
      pass: false,
      input: `./fortune-teller.sh 2>&1 | grep -v -e WARNING -e ERROR > fortunes.txt`,
    },
  ],
}

export default config
