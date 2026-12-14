import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "csv-to-json"

const config: ProblemConfig = {
  id: 22,
  slug: SLUG,
  title: "CSV to JSON",
  description: `Extract a CSV column and convert it to JSON.`,
  difficulty: "medium",
  tags: ["csv", "json", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `tail -n +2 clients.csv | cut -d, -f2 | jq -R . | jq -s > emails.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `tail -n +2 /home/clients.csv | awk -F, '{print $2}' | jq -R . | jq -cs > /home/emails.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `tail -n +2 clients.csv | cut -d, -f2 | sed 's/^/"/;s/$/"/' | jq -s > emails.json`,
    },
    {
      // Trap: forgot to skip the CSV header row
      testcase: "all",
      pass: false,
      input: `cut -d, -f2 clients.csv | jq -R . | jq -s > emails.json`,
    },
    {
      // Trap: extracted names (column 3) instead of emails (column 2)
      testcase: "all",
      pass: false,
      input: `tail -n +2 clients.csv | cut -d, -f3 | jq -R . | jq -s > emails.json`,
    },
    {
      // Trap: sorted emails out of original CSV row order
      testcase: "all",
      pass: false,
      input: `tail -n +2 clients.csv | cut -d, -f2 | sort | jq -R . | jq -s > emails.json`,
    },
  ],
}

export default config
