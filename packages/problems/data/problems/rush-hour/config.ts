import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "rush-hour"

const config: ProblemConfig = {
  id: 53,
  slug: SLUG,
  title: "Rush Hour",
  description: `When does everyone doomscroll? Find the busiest hour. ⏰`,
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
      input: `awk '{print substr($4, 14, 2)}' /home/access.log | sort | uniq -c | sort -k1,1nr -k2,2n | head -n 1 | awk '{print $2, $1}' > /home/rush-hour.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cut -d'[' -f2 access.log | cut -d: -f2 | sort | uniq -c | sort -k1,1nr -k2,2 | head -n 1 | awk '{print $2, $1}' > rush-hour.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{h = substr($4, 14, 2); c[h]++} END {for (h in c) if (c[h] > max || (c[h] == max && h < best)) {max = c[h]; best = h}; printf "%s %d", best, max}' access.log > /home/rush-hour.txt`,
    },
    {
      // Trap: groups by day and hour instead of hour-of-day (picks 14/Nov/2026:03 spike).
      testcase: "all",
      pass: false,
      input: `awk '{print substr($4, 2, 14)}' access.log | sort | uniq -c | sort -k1,1nr -k2,2 | head -n 1 | awk '{print substr($2, 13, 2), $1}' > rush-hour.txt`,
    },
    {
      // Trap: plain sort -nr breaks ties in favor of the latest hour (21 instead of 07).
      testcase: "all",
      pass: false,
      input: `awk '{print substr($4, 14, 2)}' access.log | sort | uniq -c | sort -nr | head -n 1 | awk '{print $2, $1}' > rush-hour.txt`,
    },
    {
      // Trap: splitting the whole line on ':' hits colons in IPv6 addresses.
      testcase: "all",
      pass: false,
      input: `cut -d: -f2 access.log | sort | uniq -c | sort -k1,1nr -k2,2n | head -n 1 | awk '{print $2, $1}' > rush-hour.txt`,
    },
    {
      // Trap: strips leading zero from hour ("7 96" instead of "07 96").
      testcase: "all",
      pass: false,
      input: `awk '{h = substr($4, 14, 2) + 0; c[h]++} END {for (h in c) if (c[h] > max || (c[h] == max && h < best)) {max = c[h]; best = h}; print best, max}' access.log > rush-hour.txt`,
    },
  ],
}

export default config
