import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "five-hundred-reasons"

const config: ProblemConfig = {
  id: 54,
  slug: SLUG,
  title: "Five Hundred Reasons",
  description: `Something keeps throwing 500s. Find the guilty endpoint. 🔥`,
  difficulty: "medium",
  tags: ["logs", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `awk '$9 ~ /^5/ {split($7, p, "?"); print p[1]}' /home/access.log | sort | uniq -c | sort -nr | head -n 1 | awk '{print $2}' > /home/top-5xx.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '$9 >= 500 && $9 < 600 {print $7}' access.log | cut -d'?' -f1 | sort | uniq -c | sort -rn | head -n 1 | awk '{print $2}' > top-5xx.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -E '" 5[0-9]{2} ' access.log | awk '{sub(/[?].*/, "", $7); c[$7]++} END {for (p in c) if (c[p] > max) {max = c[p]; top = p}; printf "%s", top}' > /home/top-5xx.txt`,
    },
    {
      // Trap: does not strip query strings (picks /api/upload).
      testcase: "all",
      pass: false,
      input: `awk '$9 ~ /^5/ {print $7}' access.log | sort | uniq -c | sort -nr | head -n 1 | awk '{print $2}' > top-5xx.txt`,
    },
    {
      // Trap: counts 4xx client errors too (picks /wp-admin).
      testcase: "all",
      pass: false,
      input: `awk '$9 >= 400 {split($7, p, "?"); print p[1]}' access.log | sort | uniq -c | sort -nr | head -n 1 | awk '{print $2}' > top-5xx.txt`,
    },
    {
      // Trap: only counts HTTP 500, ignoring 502/503/504 (picks /api/feed).
      testcase: "all",
      pass: false,
      input: `awk '$9 == 500 {split($7, p, "?"); print p[1]}' access.log | sort | uniq -c | sort -nr | head -n 1 | awk '{print $2}' > top-5xx.txt`,
    },
    {
      // Trap: greps for ' 5[0-9]{2} ' anywhere on the line, matching 500-byte 200 OK responses (picks /api/posts/500).
      testcase: "all",
      pass: false,
      input: `grep -E ' 5[0-9]{2} ' access.log | awk '{print $7}' | cut -d'?' -f1 | sort | uniq -c | sort -rn | head -n 1 | awk '{print $2}' > top-5xx.txt`,
    },
  ],
}

export default config
