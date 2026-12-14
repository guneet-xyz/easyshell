import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "one-of-each"

const config: ProblemConfig = {
  id: 41,
  slug: SLUG,
  title: "One of Each",
  description: `Everyone RSVP'd three times. Grandma RSVP'd nine. The caterer is not amused. 🎉`,
  difficulty: "easy",
  tags: ["text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `sort -u rsvps.txt > guest-list.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sort rsvps.txt | uniq > guest-list.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '!seen[$0]++' rsvps.txt | sort > guest-list.txt`,
    },
    {
      // Trap: uniq alone only removes adjacent duplicates
      testcase: "all",
      pass: false,
      input: `uniq rsvps.txt > guest-list.txt`,
    },
    {
      // Trap: uniq before sort misses non-adjacent duplicates
      testcase: "all",
      pass: false,
      input: `uniq rsvps.txt | sort > guest-list.txt`,
    },
    {
      // Trap: sort -uf folds case and merges Alice/alice, Bob/BOB, Zed/zed
      testcase: "all",
      pass: false,
      input: `sort -uf rsvps.txt > guest-list.txt`,
    },
  ],
}

export default config
