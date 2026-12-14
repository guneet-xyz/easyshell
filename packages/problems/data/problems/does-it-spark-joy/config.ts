import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "does-it-spark-joy"

const config: ProblemConfig = {
  id: 46,
  slug: SLUG,
  title: "Does It Spark Joy?",
  description: `Trailing whitespace does not spark joy. Thank it, and let it go. ✨`,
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
      input: `awk '{ sub(/[ \\t]+$/, "") } !(/^$/ && p) { print } { p = /^$/ }' notes.md > t && mv t notes.md`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed -i 's/[[:blank:]]*$//' notes.md
sed -i '/^$/N;/^\\n$/D' notes.md`,
    },
    {
      // Regression: live PTY sessions create shell/tool history dotfiles under /home
      testcase: "all",
      pass: true,
      input: `printf 'ls\\n' > /home/.ash_history && awk '{ sub(/[ \\t]+$/, "") } !(/^$/ && p) { print } { p = /^$/ }' notes.md > t && mv t notes.md`,
    },
    {
      // Trap: stripping trailing whitespace without collapsing consecutive blank lines
      testcase: "all",
      pass: false,
      input: `sed -i 's/[[:blank:]]*$//' notes.md`,
    },
    {
      // Trap: collapsing blank lines without stripping trailing whitespace
      testcase: "all",
      pass: false,
      input: `awk '!(/^$/ && p) { print } { p = /^$/ }' notes.md > t && mv t notes.md`,
    },
    {
      // Trap: wrong order — collapsing blank lines BEFORE stripping whitespace-only lines
      testcase: "all",
      pass: false,
      input: `awk '!(/^$/ && p) { print } { p = /^$/ }' notes.md | sed 's/[[:blank:]]*$//' > t && mv t notes.md`,
    },
    {
      // Trap: deleting leading blank lines completely instead of shrinking them to one
      testcase: "all",
      pass: false,
      input: `sed -i 's/[[:blank:]]*$//' notes.md
sed -i '/^$/N;/^\\n$/D' notes.md
sed -i '/./,$!d' notes.md`,
    },
    {
      // Trap: leaving a temporary file behind in /home
      testcase: "all",
      pass: false,
      input: `awk '{ sub(/[ \\t]+$/, "") } !(/^$/ && p) { print } { p = /^$/ }' notes.md > notes.tmp && cp notes.tmp notes.md`,
    },
  ],
}

export default config
