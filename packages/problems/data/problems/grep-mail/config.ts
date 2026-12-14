import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "grep-mail"

const config: ProblemConfig = {
  id: 13,
  slug: SLUG,
  title: "Extract All the E-mails",
  description: `Your boss needs email addresses from a file to "gently encourage" potential investors and clients.`,
  difficulty: "easy",
  tags: ["regex", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `grep -oP '[^@\\s]+@[^@\\s]+' email.txt | sort -u > emails.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -oE '[^@[:space:]]+@[^@[:space:]]+' /home/email.txt | sort | uniq > /home/emails.txt`,
    },
    {
      // Trap: forgetting sort -u leaves duplicates and unsorted order
      testcase: "all",
      pass: false,
      input: `grep -oE '[^@[:space:]]+@[^@[:space:]]+' email.txt > emails.txt`,
    },
    {
      // Trap: uniq without sort misses non-adjacent duplicates
      testcase: "all",
      pass: false,
      input: `grep -oE '[^@[:space:]]+@[^@[:space:]]+' email.txt | uniq > emails.txt`,
    },
    {
      // Trap: forgetting -o includes entire lines ("Email: ...")
      testcase: "all",
      pass: false,
      input: `grep '@' email.txt | sort -u > emails.txt`,
    },
  ],
}

export default config
