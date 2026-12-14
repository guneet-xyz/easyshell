import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "between-the-lines"

const config: ProblemConfig = {
  id: 45,
  slug: SLUG,
  title: "Between the Lines",
  description: `The good stuff is always between BEGIN and END. Skip the bread, keep the filling. 🥪`,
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
      input: `awk '/^-----END SECRET-----$/ { f = 0 } f; /^-----BEGIN SECRET-----$/ { f = 1 }' vault.txt > secrets.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed -n '/^-----BEGIN SECRET-----$/,/^-----END SECRET-----$/p' vault.txt | sed -e '/^-----BEGIN SECRET-----$/d' -e '/^-----END SECRET-----$/d' > secrets.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '$0 == "-----BEGIN SECRET-----" { inside = 1; next } $0 == "-----END SECRET-----" { inside = 0; next } inside { print }' vault.txt > secrets.txt`,
    },
    {
      // Trap: unanchored sed range includes marker lines and matches decoy prose
      testcase: "all",
      pass: false,
      input: `sed -n '/BEGIN SECRET/,/END SECRET/p' vault.txt > secrets.txt`,
    },
    {
      // Trap: unanchored awk regex triggers on decoy disclaimers
      testcase: "all",
      pass: false,
      input: `awk '/END SECRET/ { f = 0 } f; /BEGIN SECRET/ { f = 1 }' vault.txt > secrets.txt`,
    },
    {
      // Trap: start-anchored without end anchor ($) triggers on "-----BEGIN SECRET----- is how a block starts..."
      testcase: "all",
      pass: false,
      input: `awk '/^-----END SECRET-----/ { f = 0 } f; /^-----BEGIN SECRET-----/ { f = 1 }' vault.txt > secrets.txt`,
    },
    {
      // Trap: grep -v -e '-----' -e '^$' strips legitimate blank lines and dashes inside secret blocks
      testcase: "all",
      pass: false,
      input: `sed -n '/^-----BEGIN SECRET-----$/,/^-----END SECRET-----$/p' vault.txt | grep -v -e '-----' -e '^$' > secrets.txt`,
    },
  ],
}

export default config
