import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "snail-mail"

const config: ProblemConfig = {
  id: 55,
  slug: SLUG,
  title: "Snail Mail",
  description: `Some requests are slower than a snail carrying a fridge. 🐌`,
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
      input: `awk '{print $NF, substr($6, 2), $7}' /home/access.log | sort -s -k1,1nr | head -n 5 > /home/slowest.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{print $NF, $6, $7}' access.log | tr -d '"' | sort -s -rn -k1,1 | head -5 > slowest.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{print NR, $NF, substr($6, 2), $7}' access.log | sort -k2,2nr -k1,1n | head -n 5 | cut -d' ' -f2- > /home/slowest.txt`,
    },
    {
      // Trap: sorts response times as text (9950 comes before 12000).
      testcase: "all",
      pass: false,
      input: `awk '{print $NF, substr($6, 2), $7}' access.log | sort -r | head -n 5 > slowest.txt`,
    },
    {
      // Trap: without -s, sort breaks 4200 ms ties lexicographically instead of keeping log order.
      testcase: "all",
      pass: false,
      input: `awk '{print $NF, substr($6, 2), $7}' access.log | sort -k1,1nr | head -n 5 > slowest.txt`,
    },
    {
      // Trap: plain sort -nr also breaks ties lexicographically.
      testcase: "all",
      pass: false,
      input: `awk '{print $NF, substr($6, 2), $7}' access.log | sort -nr | head -n 5 > slowest.txt`,
    },
    {
      // Trap: forgets to strip opening double quote from method ("POST, "GET).
      testcase: "all",
      pass: false,
      input: `awk '{print $NF, $6, $7}' access.log | sort -s -k1,1nr | head -n 5 > slowest.txt`,
    },
  ],
}

export default config
