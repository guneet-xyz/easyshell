import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "env-to-json"

const config: ProblemConfig = {
  id: 69,
  slug: SLUG,
  title: "Env to JSON",
  description: `The shiny new deploy tool only speaks JSON. Your .env file only speaks .env. Time to translate. 🔁`,
  difficulty: "medium",
  tags: ["json", "text-processing", "regex"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `jq -Rn '[inputs | select(test("^[^#].*=")) | capture("^(?<k>[^=]+)=(?<v>.*)$") | {(.k): .v}] | add // {}' .env > config.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -v '^#' /home/.env | grep . | jq -Rn 'reduce inputs as $line ({}; . + {($line | split("=")[0]): ($line | split("=")[1:] | join("="))})' > /home/config.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -v -e '^#' -e '^$' .env | sed 's/=/\\t/' | jq -Rn '[inputs | split("\\t") | {(.[0]): .[1]}] | add' > config.json`,
    },
    {
      // Trap: split("=")[1] truncates values containing '='
      testcase: "all",
      pass: false,
      input: `jq -Rn '[inputs | select(test("^[^#].*=")) | split("=") | {(.[0]): .[1]}] | add' .env > config.json`,
    },
    {
      // Trap: while IFS== read strips trailing '=' from values like CSRF_TOKEN=...=
      testcase: "all",
      pass: false,
      input: `grep -v '^#' .env | grep . | while IFS== read -r key value; do jq -n --arg k "$key" --arg v "$value" '{($k): $v}'; done | jq -s add > config.json`,
    },
    {
      // Trap: stripping quotes from MOTTO and NICKNAME
      testcase: "all",
      pass: false,
      input: `grep -v -e '^#' -e '^$' .env | sed 's/=/\\t/; s/["'"'"']//g' | jq -Rn '[inputs | split("\\t") | {(.[0]): .[1]}] | add' > config.json`,
    },
    {
      // Trap: trimming leading whitespace from INDENTED
      testcase: "all",
      pass: false,
      input: `jq -Rn '[inputs | select(test("^[^#].*=")) | capture("^(?<k>[^=]+)=(?<v>.*)$") | {(.k): (.v | gsub("^\\\\s+|\\\\s+$"; ""))}] | add' .env > config.json`,
    },
    {
      // Trap: building JSON manually with sed fails to escape quotes in MOTTO
      testcase: "all",
      pass: false,
      input: `grep -v -e '^#' -e '^$' .env | sed 's/^\\([^=]*\\)=\\(.*\\)$/  "\\1": "\\2",/' | sed '$ s/,$//' | { echo '{'; cat; echo '}'; } > config.json`,
    },
    {
      // Trap: forgetting to skip lines starting with '#'
      testcase: "all",
      pass: false,
      input: `jq -Rn '[inputs | select(length > 0) | capture("^(?<k>[^=]+)=(?<v>.*)$") | {(.k): .v}] | add' .env > config.json`,
    },
  ],
}

export default config
