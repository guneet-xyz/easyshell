import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "who-knocked"

const config: ProblemConfig = {
  id: 51,
  slug: SLUG,
  title: "Who Knocked?",
  description: `Your Twitter clone went viral overnight. How many humans (or toasters) showed up? 🚪`,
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
      input: `cut -d' ' -f1 /home/access.log | sort -u | wc -l > /home/unique-visitors.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{print $1}' access.log | sort | uniq | wc -l > unique-visitors.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '!seen[$1]++' access.log | wc -l | tr -d '\\n' > /home/unique-visitors.txt`,
    },
    {
      // Trap: counts total requests instead of unique IPs.
      testcase: "all",
      pass: false,
      input: `wc -l < access.log > unique-visitors.txt`,
    },
    {
      // Trap: includes filename in wc -l output.
      testcase: "all",
      pass: false,
      input: `wc -l access.log > unique-visitors.txt`,
    },
    {
      // Trap: uniq only merges adjacent lines without sorting first.
      testcase: "all",
      pass: false,
      input: `cut -d' ' -f1 access.log | uniq | wc -l > unique-visitors.txt`,
    },
    {
      // Trap: mutating /home/access.log fails fixture integrity check.
      testcase: "all",
      pass: false,
      input: `cut -d' ' -f1 access.log | sort -u | wc -l > unique-visitors.txt && rm access.log`,
    },
  ],
}

export default config
