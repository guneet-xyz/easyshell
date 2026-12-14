import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "thirty-days-of-files"

const config: ProblemConfig = {
  id: 36,
  slug: SLUG,
  title: "Thirty Days of Files",
  description: `You promised to journal every day this month. Pre-create the guilt. 📅`,
  difficulty: "medium",
  tags: ["shell-basics", "scripting", "files"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `mkdir -p journal; for i in $(seq 1 "$(cat days.txt)"); do printf 'Day %d: TODO\\n' "$i" > "$(printf 'journal/day-%02d.txt' "$i")"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `n=$(cat /home/days.txt)
i=1
mkdir -p /home/journal
while [ "$i" -le "$n" ]; do
  echo "Day $i: TODO" > "$(printf '/home/journal/day-%02d.txt' "$i")"
  i=$((i + 1))
done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `mkdir -p journal\nawk -v n="$(cat days.txt)" 'BEGIN { for (i = 1; i <= n; i++) { f = sprintf("journal/day-%02d.txt", i); printf "Day %d: TODO\\n", i > f; close(f) } }'`,
    },
    {
      // Regression: interactive PTY sessions with HOME=/home write /home/.ash_history
      testcase: "all",
      pass: true,
      input: `printf 'ls\\n' > /home/.ash_history && mkdir -p journal && for i in $(seq 1 "$(cat days.txt)"); do printf 'Day %d: TODO\\n' "$i" > "$(printf 'journal/day-%02d.txt' "$i")"; done`,
    },
    {
      // Trap: unpadded filenames (day-1.txt instead of day-01.txt)
      testcase: "all",
      pass: false,
      input: `mkdir -p journal; for i in $(seq 1 "$(cat days.txt)"); do echo "Day $i: TODO" > "journal/day-$i.txt"; done`,
    },
    {
      // Trap: seq -w zero-pads the content too ("Day 01: TODO" instead of "Day 1: TODO")
      testcase: "all",
      pass: false,
      input: `mkdir -p journal; for i in $(seq -w 1 "$(cat days.txt)"); do echo "Day $i: TODO" > "journal/day-$i.txt"; done`,
    },
    {
      // Trap: hardcoding 30 instead of reading days.txt (28)
      testcase: "all",
      pass: false,
      input: `mkdir -p journal; for i in $(seq 1 30); do echo "Day $i: TODO" > "$(printf 'journal/day-%02d.txt' "$i")"; done`,
    },
  ],
}

export default config
