import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "bot-hunter"

const config: ProblemConfig = {
  id: 58,
  slug: SLUG,
  title: "Bot Hunter",
  description: `Someone's hammering your API at 3 a.m. Unmask the bots. 🤖`,
  difficulty: "hard",
  tags: ["logs", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `awk '{print $1, substr($4, 2, 17)}' /home/access.log | sort | uniq -c | awk '$1 > 20 {print $2}' | sort -u > /home/bots.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{k = $1 " " substr($4, 2, 17); if (++c[k] == 21) print $1}' access.log | sort | uniq > bots.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed 's/:[0-9][0-9] +0000.*//' access.log | cut -d' ' -f1,4 | sort | uniq -c | awk '$1 >= 21 {print $2}' | sort -u > /home/bots.txt`,
    },
    {
      // Trap: counts requests over the whole log instead of per calendar minute (falsely bans Grandma).
      testcase: "all",
      pass: false,
      input: `awk '{print $1}' access.log | sort | uniq -c | awk '$1 > 20 {print $2}' | sort -u > bots.txt`,
    },
    {
      // Trap: uses >= 20 instead of > 20 (falsely bans 203.0.113.20 with exactly 20 reqs/min).
      testcase: "all",
      pass: false,
      input: `awk '{print $1, substr($4, 2, 17)}' access.log | sort | uniq -c | awk '$1 >= 20 {print $2}' | sort -u > bots.txt`,
    },
    {
      // Trap: merges same clock minute (HH:MM) across different days (falsely bans 192.0.2.77).
      testcase: "all",
      pass: false,
      input: `awk '{print $1, substr($4, 14, 5)}' access.log | sort | uniq -c | awk '$1 > 20 {print $2}' | sort -u > bots.txt`,
    },
    {
      // Trap: forgets final sort -u (203.0.113.66 appears twice because it bursts in two minutes).
      testcase: "all",
      pass: false,
      input: `awk '{print $1, substr($4, 2, 17)}' access.log | sort | uniq -c | awk '$1 > 20 {print $2}' > bots.txt`,
    },
  ],
}

export default config
