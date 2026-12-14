import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "status-report"

const config: ProblemConfig = {
  id: 52,
  slug: SLUG,
  title: "Status Report",
  description: `Your boss wants a status report. You take it literally. 📊`,
  difficulty: "easy",
  tags: ["logs", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `awk '{print $9}' /home/access.log | sort | uniq -c | awk '{print $2, $1}' > /home/status-report.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{c[$9]++} END {for (s in c) print s, c[s]}' access.log | sort -n > status-report.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cut -d'"' -f3 access.log | cut -d' ' -f2 | sort -n | uniq -c | while read count status; do echo "$status $count"; done > /home/status-report.txt`,
    },
    {
      // Trap: keeps uniq -c column order (<count> <status>) with leading padding.
      testcase: "all",
      pass: false,
      input: `awk '{print $9}' access.log | sort | uniq -c > status-report.txt`,
    },
    {
      // Trap: grepping any 3-digit token matches paths (/api/posts/404), byte sizes, and latencies too.
      testcase: "all",
      pass: false,
      input: `grep -oE '\\b[1-5][0-9]{2}\\b' access.log | sort | uniq -c | awk '{print $2, $1}' > status-report.txt`,
    },
    {
      // Trap: counting with grep -c " $s " inflates counts with 3-digit byte sizes.
      testcase: "all",
      pass: false,
      input: `awk '{print $9}' access.log | sort -u | while read s; do echo "$s $(grep -c " $s " access.log)"; done > status-report.txt`,
    },
  ],
}

export default config
