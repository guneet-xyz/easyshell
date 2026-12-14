import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ini-detective"

const config: ProblemConfig = {
  id: 70,
  slug: SLUG,
  title: "INI Detective",
  description: `Which port is the database on? The config file knows, and it's not making it easy. 🔧`,
  difficulty: "medium",
  tags: ["text-processing", "regex"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `awk -F= '/^\\[/ {s = $0} s == "[database]" && $1 ~ /^[ \\t]*port[ \\t]*$/ {gsub(/[ \\t]/, "", $2); print $2}' config.ini > db-port.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed -n '/^\\[database\\]/,/^\\[/p' /home/config.ini | grep -E '^ *port *=' | cut -d= -f2 | tr -d ' \\t' > /home/db-port.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk -F' *= *' '/^\\[/ {in_db = ($0 == "[database]")} in_db && $1 == "port" {print $2}' config.ini > db-port.txt`,
    },
    {
      // Trap: global grep hits top-level port = 1 before any section
      testcase: "all",
      pass: false,
      input: `grep port config.ini | head -1 > db-port.txt`,
    },
    {
      // Trap: unanchored [database matches [database_replica]
      testcase: "all",
      pass: false,
      input: `grep -A5 '\\[database' config.ini | grep '^port' | head -1 | cut -d= -f2 | tr -d ' ' > db-port.txt`,
    },
    {
      // Trap: loose grep port inside [database] hits commented '; port = 1234' or 'port_admin'
      testcase: "all",
      pass: false,
      input: `sed -n '/^\\[database\\]/,/^\\[/p' config.ini | grep port | head -1 | cut -d= -f2 | tr -d ' ' > db-port.txt`,
    },
  ],
}

export default config
