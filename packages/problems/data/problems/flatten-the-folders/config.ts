import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "flatten-the-folders"

const config: ProblemConfig = {
  id: 50,
  slug: SLUG,
  title: "Flatten the Folders",
  description: `Seventeen nested folders for one PDF? Not on your watch. 🥞`,
  difficulty: "hard",
  tags: ["files", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `find inbox -mindepth 2 -type f | while IFS= read -r f; do rel=\${f#inbox/}; mv -- "$f" "inbox/$(printf '%s' "$rel" | tr '/' '-')"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cd inbox && find . -mindepth 2 -type f | while IFS= read -r f; do mv -- "$f" "$(printf '%s' "\${f#./}" | tr / -)"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find inbox -mindepth 2 -type f -exec sh -c 'r=\${1#inbox/}; mv -- "$1" "inbox/$(printf %s "$r" | tr / -)"' sh {} \\;`,
    },
    {
      // Trap: plain mv loses folder prefixes and overwrites invoice.pdf collisions
      testcase: "all",
      pass: false,
      input: `find inbox -mindepth 2 -type f -exec mv {} inbox/ \\;`,
    },
    {
      // Trap: -name '*.*' drops extensionless TPS-COVER-SHEET
      testcase: "all",
      pass: false,
      input: `find inbox -mindepth 2 -type f -name '*.*' | while IFS= read -r f; do mv -- "$f" "inbox/$(printf '%s' "\${f#inbox/}" | tr / -)"; done`,
    },
    {
      // Trap: ! -name '.*' skips hidden .DS_Store files
      testcase: "all",
      pass: false,
      input: `find inbox -mindepth 2 -type f ! -name '.*' | while IFS= read -r f; do mv -- "$f" "inbox/$(printf '%s' "\${f#inbox/}" | tr / -)"; done`,
    },
    {
      // Trap: unquoted for loop splits paths with spaces ("Cat Pictures/Mr Whiskers/at the beach.jpg")
      testcase: "all",
      pass: false,
      input: `for f in $(find inbox -mindepth 2 -type f); do mv "$f" "inbox/$(printf '%s' "\${f#inbox/}" | tr / -)"; done`,
    },
    {
      // Trap: sed without g flag only replaces the first slash
      testcase: "all",
      pass: false,
      input: `find inbox -mindepth 2 -type f | while IFS= read -r f; do mv -- "$f" "inbox/$(printf '%s' "\${f#inbox/}" | sed 's|/|-|')"; done`,
    },
  ],
}

export default config
