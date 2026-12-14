import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "penny-pincher"

const config: ProblemConfig = {
  id: 47,
  slug: SLUG,
  title: "Penny Pincher",
  description: `Where did all your money go? Let awk do the crying. 💸`,
  difficulty: "medium",
  tags: ["text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `awk -F, '$2 == "coffee" { s += $3 } END { printf "%.2f\\n", s }' expenses.csv > coffee-total.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `{ echo 0; grep '^[^,]*,coffee,' expenses.csv | cut -d, -f3; } | paste -sd+ | bc | xargs printf '%.2f\\n' > coffee-total.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `total=0
for amount in $(grep ',coffee,' expenses.csv | cut -d, -f3); do
  total=$(echo "$total + $amount" | bc)
done
printf '%.2f\\n' "$total" > coffee-total.txt`,
    },
    {
      // Trap: grep coffee matches decoy categories (coffee beans, iced coffee, coffee mugs, coffee machine repair)
      testcase: "all",
      pass: false,
      input: `grep coffee expenses.csv | cut -d, -f3 | awk '{ s += $1 } END { printf "%.2f\\n", s }' > coffee-total.txt`,
    },
    {
      // Trap: awk print omits trailing zero (writes 92.6 instead of 92.60)
      testcase: "all",
      pass: false,
      input: `awk -F, '$2 == "coffee" { s += $3 } END { print s }' expenses.csv > coffee-total.txt`,
    },
    {
      // Trap: regex ~ /coffee/ includes coffee beans, iced coffee, etc.
      testcase: "all",
      pass: false,
      input: `awk -F, '$2 ~ /coffee/ { s += $3 } END { printf "%.2f\\n", s }' expenses.csv > coffee-total.txt`,
    },
  ],
}

export default config
