import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "exit-stage-left"

const config: ProblemConfig = {
  id: 34,
  slug: SLUG,
  title: "Exit Stage Left",
  description: `The CI pipeline can't read. Run every check script, capture its exit code, and build the status report. 🚦`,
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
      input: `for s in checks/*.sh; do
  "./$s" >/dev/null 2>&1
  code=$?
  name=$(basename "$s")
  if [ "$code" -eq 0 ]; then
    echo "$name $code PASS"
  else
    echo "$name $code FAIL"
  fi
done > exit-codes.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `for s in /home/checks/*.sh; do
  "$s" >/dev/null 2>&1
  rc=$?
  status=FAIL
  [ "$rc" -eq 0 ] && status=PASS
  printf '%s %d %s\\n' "\${s##*/}" "$rc" "$status"
done > /home/exit-codes.txt`,
    },
    {
      // Trap: reading $? AFTER basename overwrites $? with 0
      testcase: "all",
      pass: false,
      input: `for s in checks/*.sh; do
  "./$s" >/dev/null 2>&1
  name=$(basename "$s")
  code=$?
  if [ "$code" -eq 0 ]; then
    echo "$name $code PASS"
  else
    echo "$name $code FAIL"
  fi
done > exit-codes.txt`,
    },
    {
      // Trap: only treating exit code 1 as FAIL (misses 2 and 42)
      testcase: "all",
      pass: false,
      input: `for s in checks/*.sh; do
  "./$s" >/dev/null 2>&1
  code=$?
  name=$(basename "$s")
  if [ "$code" -eq 1 ]; then
    echo "$name $code FAIL"
  else
    echo "$name $code PASS"
  fi
done > exit-codes.txt`,
    },
    {
      // Trap: forgetting >/dev/null 2>&1 leaks check script stdout into exit-codes.txt
      testcase: "all",
      pass: false,
      input: `for s in checks/*.sh; do
  "./$s"
  code=$?
  name=$(basename "$s")
  if [ "$code" -eq 0 ]; then
    echo "$name $code PASS"
  else
    echo "$name $code FAIL"
  fi
done > exit-codes.txt`,
    },
  ],
}

export default config
