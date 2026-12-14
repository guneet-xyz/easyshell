import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "json-to-csv"

const config: ProblemConfig = {
  id: 67,
  slug: SLUG,
  title: "JSON to CSV",
  description: `Finance wants the users as a spreadsheet. By lunch. Of course they do. 📈`,
  difficulty: "medium",
  tags: ["json", "csv"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `jq -r '["id", "name", "email"], (.[] | [.id, .name, .email]) | @csv' users.json > users.csv`,
    },
    {
      testcase: "all",
      pass: true,
      input: `printf '"id","name","email"\\n' > /home/users.csv && jq -r '.[] | [.id, .name, .email] | @csv' /home/users.json >> /home/users.csv`,
    },
    {
      // Trap: manual string interpolation breaks on commas and embedded quotes
      testcase: "all",
      pass: false,
      input: `echo id,name,email > users.csv && jq -r '.[] | "\\(.id),\\(.name),\\(.email)"' users.json >> users.csv`,
    },
    {
      // Trap: unquoted header row
      testcase: "all",
      pass: false,
      input: `echo id,name,email > users.csv && jq -r '.[] | [.id, .name, .email] | @csv' users.json >> users.csv`,
    },
    {
      // Trap: re-sorting rows instead of preserving original users.json order
      testcase: "all",
      pass: false,
      input: `jq -r '["id", "name", "email"], (sort_by(.id)[] | [.id, .name, .email]) | @csv' users.json > users.csv`,
    },
  ],
}

export default config
