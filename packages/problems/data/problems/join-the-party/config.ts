import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "join-the-party"

const config: ProblemConfig = {
  id: 71,
  slug: SLUG,
  title: "Join the Party",
  description: `Orders in one file, customers in another, and your boss wants names. Join the party. 🤝`,
  difficulty: "hard",
  tags: ["csv", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `awk -F, 'FNR == 1 {next} NR == FNR {n[$1] = $2; next} {t[$2] += $3} END {for (c in t) printf "%s,%.2f\\n", n[c], t[c]}' customers.csv orders.csv | sort -t, -k2,2nr -k1,1 > leaderboard.csv`,
    },
    {
      testcase: "all",
      pass: true,
      input: `tail -n +2 /home/customers.csv | while IFS=, read -r id name; do
  awk -F, -v id="$id" -v name="$name" 'NR > 1 && $2 == id {total += $3; found = 1} END {if (found) printf "%s,%.2f\\n", name, total}' /home/orders.csv
done | sort -t, -k2,2nr -k1,1 > /home/leaderboard.csv`,
    },
    {
      // Trap: forgetting FNR == 1 {next} includes header row as a bogus customer
      testcase: "all",
      pass: false,
      input: `awk -F, 'NR == FNR {n[$1] = $2; next} {t[$2] += $3} END {for (c in t) printf "%s,%.2f\\n", n[c], t[c]}' customers.csv orders.csv | sort -t, -k2,2nr -k1,1 > leaderboard.csv`,
    },
    {
      // Trap: using print instead of printf "%.2f" drops trailing decimals
      testcase: "all",
      pass: false,
      input: `awk -F, 'FNR == 1 {next} NR == FNR {n[$1] = $2; next} {t[$2] += $3} END {for (c in t) print n[c] "," t[c]}' customers.csv orders.csv | sort -t, -k2,2nr -k1,1 > leaderboard.csv`,
    },
    {
      // Trap: iterating over customers instead of totals includes zero-order customers
      testcase: "all",
      pass: false,
      input: `awk -F, 'FNR == 1 {next} NR == FNR {n[$1] = $2; next} {t[$2] += $3} END {for (c in n) printf "%s,%.2f\\n", n[c], t[c]}' customers.csv orders.csv | sort -t, -k2,2nr -k1,1 > leaderboard.csv`,
    },
    {
      // Trap: sorting ascending instead of descending
      testcase: "all",
      pass: false,
      input: `awk -F, 'FNR == 1 {next} NR == FNR {n[$1] = $2; next} {t[$2] += $3} END {for (c in t) printf "%s,%.2f\\n", n[c], t[c]}' customers.csv orders.csv | sort -t, -k2,2n -k1,1 > leaderboard.csv`,
    },
  ],
}

export default config
