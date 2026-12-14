import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "csv-to-json-2"

const config: ProblemConfig = {
  id: 24,
  slug: SLUG,
  title: "CSV to JSON 2",
  description: `Convert each row of a CSV file into a JSON object and output a JSON list.`,
  difficulty: "hard",
  tags: ["csv", "json", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `tail -n +2 clients.csv | jq -Rs 'split("\\n") | map(select(length > 0) | split(",") | {id: (.[0] | tonumber), email: .[1], name: .[2]})' > clients.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `
ids=$(tail -n +2 clients.csv | awk -F, '{print $1}' | jq --slurp)
emails=$(tail -n +2 clients.csv | awk -F, '{print $2}' | jq -R . | jq --slurp)
names=$(tail -n +2 clients.csv | awk -F, '{print $3}' | jq -R . | jq --slurp)
printf '%s\\n%s\\n%s\\n' "$ids" "$emails" "$names" | jq -s 'transpose[] | {id: .[0], email: .[1], name: .[2]}' | jq --slurp > /home/clients.json
`,
    },
    {
      // Compact JSON with different object key order should pass semantic equality
      testcase: "all",
      pass: true,
      input: `tail -n +2 /home/clients.csv | jq -Rcs 'split("\\n") | map(select(length > 0) | split(",") | {name: .[2], id: (.[0] | tonumber), email: .[1]})' > /home/clients.json`,
    },
    {
      // Trap: leaving id as a string instead of a JSON number
      testcase: "all",
      pass: false,
      input: `tail -n +2 clients.csv | jq -Rs 'split("\\n") | map(select(length > 0) | split(",") | {id: .[0], email: .[1], name: .[2]})' > clients.json`,
    },
    {
      // Trap: forgetting to skip the CSV header row
      testcase: "all",
      pass: false,
      input: `jq -Rs 'split("\\n") | map(select(length > 0) | split(",") | {id: .[0], email: .[1], name: .[2]})' clients.csv > clients.json`,
    },
    {
      // Trap: forgetting select(length > 0) causes tonumber to fail on the trailing empty line
      testcase: "all",
      pass: false,
      input: `tail -n +2 clients.csv | jq -Rs 'split("\\n") | map(split(",") | {id: (.[0] | tonumber), email: .[1], name: .[2]})' > clients.json`,
    },
    {
      // Trap: sorting objects out of original CSV row order
      testcase: "all",
      pass: false,
      input: `tail -n +2 clients.csv | jq -Rs 'split("\\n") | map(select(length > 0) | split(",") | {id: (.[0] | tonumber), email: .[1], name: .[2]}) | sort_by(.name)' > clients.json`,
    },
  ],
}

export default config
