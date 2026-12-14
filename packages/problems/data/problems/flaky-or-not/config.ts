import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "flaky-or-not"

const config: ProblemConfig = {
  id: 25,
  slug: SLUG,
  title: "Flaky or Not",
  description: `Retry a wildly unreliable script until it finally flies, and save the token it returns!`,
  difficulty: "easy",
  tags: ["shell-basics", "scripting"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `until ./flaky.sh > result.txt 2>/dev/null; do :; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `while ! /home/flaky.sh > /home/result.txt 2>/dev/null; do true; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `while true; do
  ./flaky.sh > result.txt 2>/dev/null
  if [ $? -eq 0 ]; then
    break
  fi
done`,
    },
    {
      // Trap: running flaky.sh only once without retrying
      testcase: "all",
      pass: false,
      input: `./flaky.sh > result.txt 2>/dev/null`,
    },
    {
      // Trap: appending with >> keeps failure output from attempts 1-5
      testcase: "all",
      pass: false,
      input: `until ./flaky.sh >> result.txt 2>/dev/null; do :; done`,
    },
    {
      // Trap: merging stderr with 2>&1 leaks DEBUG message into result.txt
      testcase: "all",
      pass: false,
      input: `until ./flaky.sh > result.txt 2>&1; do :; done`,
    },
    {
      // Trap: writing the token directly without actually running flaky.sh until success
      testcase: "all",
      pass: false,
      input: `echo "TOKEN: flaky-finally-flew-4829" > result.txt`,
    },
  ],
}

export default config
