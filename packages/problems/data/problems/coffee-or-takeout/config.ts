import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "coffee-or-takeout"

const config: ProblemConfig = {
  id: 30,
  slug: SLUG,
  title: "Coffee or Takeout",
  description: `Brew coffee only if the water boils. Otherwise, give up and order takeout. ☕`,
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
      input: `for d in mornings/*; do { "$d/boil-water.sh" && "$d/brew-coffee.sh" || echo 'Ordering takeout 🍜'; } > "$d/result.txt"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `for d in /home/mornings/*; do (cd "$d" && { ./boil-water.sh && ./brew-coffee.sh || printf 'Ordering takeout 🍜\\n'; }) > "$d/result.txt"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `for d in mornings/*; do { if "$d/boil-water.sh" && "$d/brew-coffee.sh"; then :; else echo 'Ordering takeout 🍜'; fi; } > "$d/result.txt"; done`,
    },
    {
      // Trap: using ; instead of && brews coffee on cold water on Tuesday
      testcase: "all",
      pass: false,
      input: `for d in mornings/*; do { "$d/boil-water.sh"; "$d/brew-coffee.sh" || echo 'Ordering takeout 🍜'; } > "$d/result.txt"; done`,
    },
    {
      // Trap: using ; before takeout orders takeout even on successful mornings
      testcase: "all",
      pass: false,
      input: `for d in mornings/*; do { "$d/boil-water.sh" && "$d/brew-coffee.sh"; echo 'Ordering takeout 🍜'; } > "$d/result.txt"; done`,
    },
    {
      // Trap: wrong operator order (|| before &&) brews coffee after ordering takeout
      testcase: "all",
      pass: false,
      input: `for d in mornings/*; do { "$d/boil-water.sh" || echo 'Ordering takeout 🍜' && "$d/brew-coffee.sh"; } > "$d/result.txt"; done`,
    },
    {
      // Trap: forgetting { ...; } grouping around redirection only redirects echo
      testcase: "all",
      pass: false,
      input: `for d in mornings/*; do "$d/boil-water.sh" && "$d/brew-coffee.sh" || echo 'Ordering takeout 🍜' > "$d/result.txt"; done`,
    },
  ],
}

export default config
